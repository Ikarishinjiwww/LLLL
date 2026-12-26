/* rx-views.js ― 新课契约（rx-content/1）的加载与视图族。旧两课不经过本文件。
 * 依赖既有原语：el()・setView()/registerFrame()・t()/L()・lsGet/lsSet/nk（写入受单写者守卫）。 */
'use strict';

function isRxCourse(){ return !!(App.course && App.course.contract===RX.CONTRACT); }

/* 与旧课 loadCourse 同一顺序：先取齐并校验，全部通过才切换；失败时原课原画面不动。 */
async function loadRxCourse(meta){
  const seq=++loadSeq;
  const hadCourse=!!(App.course&&App.idx);
  let cv,tv;
  try{
    cv=await fetchJSONv(meta.dir+'/course.json');
    tv=await fetchJSONv(meta.dir+'/content.json');
  }catch(e){
    if(seq!==loadSeq) return false;
    if(hadCourse){ toast(navigator.onLine===false?t('swCourseOff'):t('loadErr')); return false; }
    renderLoadError(meta.dir+'/content.json',e); return false;
  }
  if(seq!==loadSeq) return false;
  const v=RX.validate(cv.data,tv.data,meta.id);
  if(v.fatal.length){
    if(hadCourse){ toast(t('loadErr')); return false; }
    renderLoadError(meta.dir+'/content.json',new Error(v.fatal.join(' / '))); return false;
  }
  examDropClean(); // 前の課の定稿済み模試の残り記録は、ロックを返す前に消し直す（X17b-01）
  releaseWriter();
  App.course=meta; lsSet('quiz:lastCourse',meta.id);
  try{ if(App.rxRun && App.rxRun.cid!==meta.id){ rxClearTimer(); App.rxRun=null; } }catch(e){} // 切課が成った：前の課の練習（限時の再試行を含む）を打ち切る（CR-23）。失敗なら残す（CR-33）
  applySkin(meta);
  viewStack=[]; App.session=null; App.reader=null; App.readerReturn=null;
  resetBuddy();
  refreshChrome();
  /* 旧课的全局结构给出合法的空值：仍可能被共用部件（设置・键盘・切课统计）读到，不能为 undefined */
  App.questions=[]; App.concepts={}; App.manual=null; App.validation={errors:[],warnings:[],fatal:false};
  App.idx=C.buildIndices([],{}); App.errView=null;
  const ix=RX.buildIndex(tv.data);
  App.rx={ course:cv.data, content:tv.data, ix:ix, diag:v.diag.concat(ix.diag) };
  loadProgress();
  renderHome();
  requestWriter(false); // 旧課と同じ：書き手の待ち行列へ（空いていればすぐ書き手になり、becomeWriter が読み直す）
  showImportSkipped(); // 旧課と同じ：取り込み直後の再読み込みで一度だけ結果を知らせる（新課では呼ばれていなかった）
  rxVaultInit(); // 真题层：取封套、本机有钥匙则免口令解开（不阻塞首页）
  rxPrefetchOthers(); // 跨课链接用：背景取其他新课的公开内容
  if(typeof swPackNudge==='function') swPackNudge(meta); // 离线包：保存过的课缺了新内容就提示一次重存（offline.js）
  return true;
}

/* ---------- ホーム（回の一覧） ---------- */
function renderRxHome(){ // 新課ホーム＝臨床ホームと同じ骨格・同じ部品（検索条→問候・試験日・演習｜復習の切替・進捗卡→両側の中身→一言）。中身だけ新課の機能に差し替える（総指揮 10-18：既存の設計を搬す、新しい視覚言語を作らない）
  registerFrame(renderHome,'home'); rxHideFor(null); // 隠した答えは回を離れたら元に戻す（保存しない）
  clearCareTimer(); clearRunnerTimer();
  const pad=el('div',{class:'h2pad'});
  var a2i=a2hsImportCardNode();
  if(a2i){ pad.appendChild(a2i); }
  else { var later=false; try{ later=sessionStorage.getItem('quiz:a2hs-later')==='1'; }catch(e){} if(!later){ var a2=a2hsBannerNode(); if(a2) pad.appendChild(a2); } }
  pad.appendChild(rxSearchBarNode());
  pad.appendChild(rxHomeHeroNode());
  const tc=el('div',{class:'hometab',id:'homeTabContent'});
  tc.appendChild(App.homeTab==='review' ? rxReviewTabNode() : rxExamTabNode());
  pad.appendChild(tc);
  pad.appendChild(el('p',{class:'careline1b jp'},[ kaoWrap(homeLine('care',function(){ return pick(t('carePool')); })) ]));
  setView(el('div',{class:'home2 rx-home'},[ pad ]),true); // rx-home＝新課ホームの印（回帰契約・smoke が見る）
}
function rxMasteryAll(){ const ix=App.rx.ix, sched=lsGet(nk('rx:sched'),null); let a=0,b=0,c=0; ix.lectures.forEach(function(L){ const m=RX.mastery(L,sched); a+=m.mastered; b+=m.learning; c+=m.new; }); return {mastered:a,learning:b,new:c,total:a+b+c}; }
function rxHomeHeroNode(){ // 臨床 homeHeroNode と同じ：問候 → 試験日の一行 → 演習／復習の切替；右列は進捗卡（新課＝命題の覚えた数）
  const left=daysUntilExam();
  const sub=(left!=null&&left>0)?t('examIn').replace('{n}','<b>'+left+'</b>'):(left!=null&&left<=0)?t('examDay'):t('setExam')+' ›';
  return el('div',{class:'hero1b'},[
    el('div',{class:'h1l'},[ el('div',{class:'greet1b jp'},kaoWrap(homeLine('greet',greetMsg))), el('button',{class:'greetsub jp',html:sub,onclick:openExamDate}) ]),
    homeSwitchNode(),
    el('div',{class:'h1r'},[ rxStatCapNode() ])
  ]);
}
function rxStatCapNode(){ // 臨床 statCapNode と同じ作り：題数の代わりに命題の覚えた数
  const m=rxMasteryAll(), pct=m.total?Math.round(m.mastered/m.total*100):0;
  return el('div',{class:'stc'},[ el('div',{class:'stc-pr'},[
    el('div',{class:'prh'},[ el('span',{class:'prl',text:t('rxProgTitle')}), el('span',{class:'prn',text:m.mastered+' / '+m.total}) ]),
    el('div',{class:'prbar'},[ el('i',{style:'width:'+pct+'%'+(pct>0?';min-width:10px':'')}) ]),
    el('div',{class:'prf'},[ el('span',{class:'prp',text:pct+'% '+t('progDone')}), el('span',{class:'prr',text:tf('rxProgLeft',{n:m.total-m.mastered})}) ])
  ]) ]);
}
function rxSubcard(icon,title,desc,onclick){ return el('button',{class:'subcard',onclick:onclick},[ el('span',{class:'scic',html:NEW_ICONS[icon]}), el('span',{class:'sctx'},[ el('b',{class:'jp',text:title}), el('small',{class:'jp',text:desc}) ]) ]); }
function rxExamTabNode(){ // 演習側：今日の復習（旗卡）→ 期末の模擬試験・過去問（小卡）→ 回をえらぶ（回格）
  const q=rxQueue(), n=q.list.length;
  const flag=flagNode({icon:'refresh',pill:t('rxFlagReviewPill'),title:t('rxDailyTitle'),desc:n?(tf('rxDailyN',{n:n})+(n>RX_REVIEW_BATCH?'　'+tf('rxReviewBatch',{k:RX_REVIEW_BATCH}):'')):t('rxDailyNone'),cta:t('rxFlagReviewCta'),onCta:rxReviewRun});
  if(!n){ const b=flag.querySelector('.fcta'); if(b) b.remove(); } // 無いときは押せないボタンを出さない（U-52 と同じ）
  const vs=rxVaultState(); // 真題層の四状態で小卡の文言と押したときの行き先を分ける（Q-074；none・invalid は以前「押しても何も起きない」だった）
  const mockD={unlocked:'rxSubMockD',locked:'rxSubMockLock',none:'rxVaultNoneMock',invalid:'rxVaultBadMock'}[vs]||'rxVaultNoneMock';
  const pastD={unlocked:'rxSubPastD',locked:'rxUnlockBtn',none:'rxVaultNoneD',invalid:'rxVaultBadD'}[vs]||'rxVaultNoneD';
  const act=function(kind){ return function(){ const st=rxVaultState(); // 押した時点の状態で分ける（描いたあとに封套が届く・撤销されることがある）
    if(st==='unlocked'){ if(kind==='mock'){ if(!((App.rx.quiz&&App.rx.quiz.items)||[]).length){ toast(t('rxVaultNoneD')); return; } rxMockRun({from:'home'}); } else rxPastSheet(); } // 首页から：結果頁に「ホームへ戻る」（CR433-36）
    else if(st==='locked') rxUnlockDialog();
    else if(st==='invalid') openSettings(); // 設定に rxQuizBad の説明と診断がある
    else toast(t(kind==='mock'?'rxVaultNoneMock':'rxVaultNoneD')); }; };
  const mock=rxSubcard('exam',t('rxModeMock'),t(mockD),act('mock'));
  const past=rxSubcard('lock',t('rxModePast'),t(pastD),act('past'));
  mock.classList.add('is-mock','is-'+vs); past.classList.add('is-past','is-'+vs); // 状態の印：契約・検索の目印
  if(vs==='none'){ mock.setAttribute('aria-disabled','true'); past.setAttribute('aria-disabled','true'); } // invalid は押すと設定が開くので無効扱いにしない（CR433-31）
  const any=App.rx.ix.lectures.some(function(L){ return rxModesFor(L).some(function(m){ return m.key!=='quiz' && !m.locked; }); }); // 全範囲の演習（清单 79）：過去問のパスワードが無くても使えるので二つの小卡の上に一段。過去問のほかに演習の無い課では出さない
  const all=any?rxSubcard('grid',t('rxAllPrac'),t('rxAllPracD'),function(){ rxModeSheet(App.rx.ix.lectures); }):null; if(all) all.classList.add('is-all');
  const w=homeTabWrap([ flag, el('div',{class:'subrow'},[ all, mock, past ].filter(Boolean)) ],[ rxRangePanelNode() ]); w.classList.add('rx-examtab'); return w; // rx-examtab：012 H-1 の間隔を演習側だけに
}
function rxModeSheet(Lc){ // 回格→練法面板（Q-074）。回の配列なら全範囲の演習（清单 79）：行は回ページの演習欄と同じ源（rxModesFor）。一つだけなら直開、無ければ知らせる。面板は modal（viewStack に積まない）
  const all=Array.isArray(Lc), cid=App.course&&App.course.id;
  const cur=function(){ return !App.rx||!App.course||App.course.id!==cid?null:all?App.rx.ix.lectures:App.rx.ix.lecById[Lc.id]; }; // いまの索引から引き直す（面板を開いている間に切課・撤销があり得る）
  const L=cur(); if(!L) return;
  const modes=rxModesFor(L), fr=viewStack[viewStack.length-1], from=(!all && fr && fr.key==='rx-lec:'+Lc.id)?null:'home'; // 回のページで開いた面板（目次・「前に読んでいたところ」・回の終わり）から始めた練習は、回のページへ戻る：結果の戻る鈕もそう書く（S4 12-26）
  const pend=!all&&L.questions_pending===true, none=!all&&RX.qnone(L); // 題が未そろいの回（009 D-7）：練法が一つでも面板を出して一行知らせる（直開だと誰も読めない）。過去問のほかに演習の無い回（011 Q-2）も同じく常に面板
  if(!modes.length && !none){ toast(t('rxNoModes')); return; }
  if(modes.length===1 && !modes[0].locked && !pend && !none){ rxModeStart(modes[0],L,{from:from}); return; }
  const rows=modes.map(function(m){
    if(m.locked) return el('button',{class:'rx-pkrow jp is-locked','data-mode':m.key,'aria-label':m.label+'（'+t('rxLocked')+'）',onclick:function(){ closeModal(); setTimeout(rxUnlockDialog,0); }},[
      rxModeHead(m), rxModeDesc(m) ].filter(Boolean));
    return el('button',{class:'rx-pkrow jp','data-mode':m.key,onclick:function(){ // 押した時点で課・回・練法を引き直す
      const L2=cur(), m2=L2&&rxModesFor(L2).find(function(x){ return x.key===m.key; }); closeModal(); if(!m2||m2.locked) return; rxModeStart(m2,L2,{from:from}); }},[
      rxModeHead(m), rxModeDesc(m) ].filter(Boolean));
  });
  const foot=el('div',{class:'rx-pick-foot'},[ rows.length?el('span',{class:'pk-hint jp',text:t('rxPickModeHint')}):null, // 選ぶものが無いときは「えらぶとすぐ始まります」を出さない（011 Q-2）
    all?null:el('button',{class:'btn ghost sm jp','data-pick-read':'1',text:t('rxPickReadNote')+' ›',onclick:function(){ closeModal(); const L2=cur(); if(!L2) return; const top=viewStack[viewStack.length-1]; if(top && top.key==='rx-lec:'+L2.id && rxAtOf(L2.id).c) return; rxOpenLec(L2.id); }}) ].filter(Boolean)); // 演習側からも読本へ一跳（前に読んだ所から）；押した時点で回を引き直す。その回を読んでいる途中で開いた面板なら、閉じるだけ（読んでいた所のまま）
  openModal(modalShell(all?t('rxAllPrac'):t('rxKaiN').replace('{n}',L.kai)+'　'+(L.title||''),[ rows.length?el('p',{class:'sethelp jp rx-pick-sub',text:t('rxPickModeSub')}):null, rows.length?el('div',{class:'rx-pick','data-pick':'modes','data-lec':all?'all':L.id},rows):null,
    pend?el('p',{class:'rx-hint rx-qpend jp',text:t('rxQPendingNote')}):null, none?el('p',{class:'rx-hint rx-qpend rx-qnone jp',text:t('rxQNoneNote')}):null, foot ].filter(Boolean))); // 入口が一つも無い（解錠済みで本回に過去問が無い等）ときは「演習の種類をえらぶ」と空の一覧を出さず、説明と「この回のノートを読む ›」だけ
}
function rxPastSheet(){ // 過去問→選回面板（Q-074）：題のある回だけ（題数つき）、単回なら直開。範囲は読書の続きの回に引きずられない
  const ix=App.rx&&App.rx.ix; if(!ix || rxVaultState()!=='unlocked') return;
  const lecs=ix.lectures.filter(function(L){ return rxQuizOf(L.id).length; });
  const start=function(L){ const L2=App.rx&&App.rx.ix.lecById[L.id]; if(!L2 || rxVaultState()!=='unlocked') return; const m=rxModesFor(L2).find(function(x){ return x.key==='quiz'; }); if(m) rxModeStart(m,L2,{from:'home'}); };
  if(!lecs.length){ toast(t('rxVaultNoneD')); return; }
  if(lecs.length===1){ start(lecs[0]); return; }
  const rows=lecs.map(function(L){ return el('button',{class:'rx-pkrow jp','data-lec':L.id,onclick:function(){ closeModal(); start(L); }},[
    el('span',{class:'pk-t',text:t('rxKaiN').replace('{n}',L.kai)+'　'+(L.title||'')}), el('span',{class:'pk-n',text:tf('rxQCount',{n:rxQuizOf(L.id).length})}), el('span',{class:'pk-a','aria-hidden':'true',text:'›'}) ]); });
  openModal(modalShell(t('rxPastPickTitle'),[ el('p',{class:'sethelp jp rx-pick-sub',text:t('rxPastPickSub')}), el('div',{class:'rx-pick','data-pick':'past'},rows) ]));
}
function rxRangePanelNode(){ // 臨床 rangePanelNode の回格だけ（随机・苦手は新課に無い）：回ごとの覚えた割合、押すと回ページの演習の入口へ
  const ix=App.rx.ix, sched=lsGet(nk('rx:sched'),null), sub=el('div',{class:'rmap'});
  ix.lectures.forEach(function(L){ const m=RX.mastery(L,sched), tot=m.mastered+m.learning+m.new, has=(m.mastered+m.learning)>0, p=tot?Math.round(m.mastered/tot*100):0;
    sub.appendChild(el('button',{class:'kt',onclick:function(){ rxModeSheet(L); }},[ // 回格→練法面板（Q-074）：回ページを経由せず、選んだ練法をそのまま始める
      el('div',{class:'kh'},[ el('span',{class:'kn',text:tf('kaiN',{n:L.kai})}), tot?el('span',{class:'kb '+(has?(p>=80?'hi':p>=50?'mid':'lo'):'todo'),text:has?tf('rxKaiDone',{p:p}):t('rxUntouched')}):el('span',{class:'kb-sp','aria-hidden':'true',text:t('rxUntouched')}) ]), // kb-sp：徽標と同じ寸法の見えない詰め物（標題行の高さを隣の回格と揃える：S6 011 十七 Q 乙） // 011 Q-4：数える命題が 0 の回（questions_none）は徽標・棒・「a / b 命題」を出さない（永遠の「未着手」にしない） // 未着手は新課の鍵 rxUntouched（zh「未开始」：S6 11-18）。kb-sp の詰め物も同じ字で寸法をそろえる
      el('div',{class:'ktt jp',text:L.title||'',title:L.title||''}),
      tot?rxMasteryBar(L):null, // 覚えた・学習中・未着手の三色（回一覧と同じ棒：新課の良い所を回格にも）
      tot?el('div',{class:'ksv mono',text:tf('rxKaiSolved',{a:m.mastered,b:tot}).replace(/(\d) \/ (\d)/,'$1\u00a0/\u00a0$2')}):null, // 数字の間は折らない空白（012 第15批 K-22：狭い格では「120 / 184」ごと二行目へ）
      L.questions_pending===true?el('div',{class:'kpend jp',text:t('rxQPendingKai')}):null, // 題が未そろいの回：「a / b 命題」の下に小字一行（009 D-7）
      RX.qnone(L)?el('div',{class:'kpend jp',text:t('rxQNoneKai')}):null // 011 Q-3：過去問のほかに演習の無い回も同じ位置に小字一行
    ].filter(Boolean))); });
  return el('div',{class:'spanel rx-range',id:'reviewHub'},[ // 012 H-1：見出しは「▦ 回ごとの進みぐあい」一層（新課は面板が回格一つで、上の「回をえらぶ」は同じことの言い直しだった）。rxRangeTitle・rxRangeSub は旧課だけ
    el('div',{class:'rmaphd'},[ el('span',{class:'mhic',html:NEW_ICONS.grid}), el('div',{class:'rmaphd-t'},[ el('b',{class:'jp',text:t('kaiReachLabel')}), el('small',{class:'jp',text:t('rxKaiReachSub')}) ]) ]),
    el('div',{class:'rmapgroups'},[ el('div',{class:'rchap'},[ sub ]) ])
  ]);
}
function rxReviewTabNode(){ // 復習側：読む（旗卡＋続きから）→ 覚える・答え方の原則（小卡）→ 回一覧 → 学習の振り返り
  const ix=App.rx.ix, rd=lsGet(nk('rx:read'),null), rl=rd&&ix.lecById[rd.lec], rc=rl&&rd.card&&ix.cards[rd.card]&&ix.cards[rd.card].card;
  const chip=rl?(t('flagManualCont')+'　'+t('rxKaiN').replace('{n}',rl.kai)+'　'+(rc?(rc.title||''):(rl.title||''))):null;
  const flag=flagNode({icon:'book',pill:t('flagManualPill'),title:t('rxFlagReadTitle'),desc:t('rxFlagReadD'),cta:t('flagManualCta'),onCta:function(){ const L=ix.lectures[0]; App.rxViewTmp={lec:L.id,view:'read'}; renderRxLecture(L.id,null,{fast:true,page:0}); if(rxAtOf(L.id).c) rxHoldAt(L.id,null); else App.rxHold=null; },chip:chip,onChip:rl?function(){ rxResume(rd); }:null});
  const list=el('div',{class:'rx-lecs'});
  ix.lectures.forEach(function(Lc){
    list.appendChild(el('button',{class:'rx-lec jp','data-lec':Lc.id,onclick:function(){ rxOpenLec(Lc.id); }},[
      el('span',{class:'rx-lec-n',text:t('rxKaiN').replace('{n}',Lc.kai)}), el('span',{class:'rx-lec-t'},rxPhraseKids(Lc.title)), el('span',{class:'rx-lec-go','aria-hidden':'true',text:'›'}),
      Lc.questions_pending===true?el('span',{class:'kpend jp',text:t('rxQPendingKai')}):null, // 回格と同じ一行（009 D-7）。回一覧では標題の下・meta の上：宽屏の二列で meta と棒が格の底に揃ったまま（S6 11-17 ①）
      RX.qnone(Lc)?el('span',{class:'kpend jp',text:t('rxQNoneKai')}):null ].concat(rxMasteryTot(Lc)?[ el('span',{class:'rx-lec-m jp'},rxMasteryKids(Lc)), rxMasteryBar(Lc) ]:[]).filter(Boolean))); // 011 Q-3・Q-4：数える命題が 0 の回は「覚えた・学習中・未着手」と棒を出さない
  });
  const side=[ flag ]; // 答法規則の入口（小卡）は外した（S6 11-22：規則頁は配布しない）
  return homeTabWrap(side,[ list, rxLookbackNode() ]);
}
function rxWeekActivity(){ // 新課の今週：rx:log の事件を日ごとに数える（時刻の無い旧い記録は数えない）
  const days=[], now=new Date(); now.setHours(0,0,0,0);
  for(let i=6;i>=0;i--){ const d=new Date(now); d.setDate(d.getDate()-i); days.push({start:d.getTime(),n:0}); }
  const log=lsGet(nk('rx:log'),null); let any=false;
  (Array.isArray(log)?log:[]).forEach(function(e){ const tt=(e&&(e.t||e.at))||0; if(!tt) return; any=true; for(let i=0;i<7;i++){ if(tt>=days[i].start && tt<days[i].start+86400000){ days[i].n++; break; } } });
  return {days:days,total:days.reduce(function(s,d){return s+d.n;},0),any:any};
}
const RX_PH_LONG=12, RX_PH_END=/([はがのをにへとでもなるたや])(?!他)(?=[\u3400-\u9FFF々ァ-ヴ])/g, RX_PH_ENDC=/([はがのをにへとでもなるたやだ])(?!他)(?=[\u3400-\u9FFF々ァ-ヴA-Za-z0-9])/g; // RX_PH_ENDC＝カード名用：数字・英字の前でも折れる（「…生存率と｜10年生存率」「…薬の｜3つの作用」）// 句読点の無い長い段だけで使う折り目：助詞・連体形の終わりの字のあとに漢字・片仮名が来る所。送り仮名（取り｜扱い・受け｜入れ）の「り・け」は入れない。「その他」は割らない
function rxPhraseKids(s,card){ // card＝カード名（右に「答えを隠す」が並び一行が短い：320 で 9〜10 字）：短い段でも文節で折れる・長い「（…）」は中でも折れる・終わりの「とは」だけを次の行に出さない（小改清单 117）
  // #12：回名は「・」「、」「）」の後ろでだけ折る（その後ろに <wbr>、CSS は .rx-lec-t の keep-all）。文字は純テキストのまま（標記は解釈しない）
  const out=[]; let cur='', nb=null; // nb：「（…）」は一つの塊（折らない）。WebKit は keep-all でも「（」の直後で折った（「障害（｜1）」：11-18 R12）
  const flush=function(){ if(!cur) return; // 句読点の無い段が RX_PH_LONG 字を超えたら文節の切れ目でも折れる：320 の一行（15 字）に入らない段は、折り目が無いと anywhere で語の中から折れた（「主な疾｜病」：医学 第11〜13回、12-24）
    (cur.length>(card?5:RX_PH_LONG)?cur.replace(card?RX_PH_ENDC:RX_PH_END,'$1\n').split('\n'):[cur]).forEach(function(p,i){ if(i) out.push(el('wbr')); out.push(p); }); cur=''; };
  const S=String(s||''); let at=-1, skip=0;
  for(const ch of S){ at+=ch.length; if(skip>0){ skip-=ch.length; continue; } // skip：前の塊に入れた字
    if(ch==='（' && !nb){ flush(); if(card && at) out.push(el('wbr')); if(card && !(S.indexOf('）',at)-at<8)){ cur+=ch; continue; } nb='（'; continue; }
    if(nb!==null){ nb+=ch; if(ch==='）'){ const k=card?/^[ぁ-ん]{1,3}$/.exec(S.slice(at+1)):null; if(k) nb+=k[0]; const kn=card&&!k?/^[、。・：」』]+/.exec(S.slice(at+1)):null; if(kn){ nb+=kn[0]; skip=kn[0].length; } out.push(el('span',{class:'rx-nb',text:nb})); out.push(el('wbr')); nb=null; if(k) break; } continue; }
    cur+=ch; if((card?'・、：':'・、').indexOf(ch)>=0){ flush(); out.push(el('wbr')); }
  }
  if(nb) cur+=nb; flush();
  return card?[].concat.apply([],out.map(rxKinsoku)):out;
}
const RX_KN=/[「『（]+[^\s「『（][、。，・」』）]*|[^\s「『（][、。，・」』）]+/g;
function rxKinsoku(p){ // カード名：「「」「（」は次の字と、「、」「・」「」」は前の字と一緒に（清单 136）。WebKit は keep-all でも開き括弧の後ろで折り、長い一段を字の間で折るときは「、」が行の頭に来た
  if(typeof p!=='string') return [p]; RX_KN.lastIndex=0; const o=[], op=/^[「『（]/; let m, at=0, w=true; // w：直前に折り所を置いた。折らない一塊の外側に <wbr>：WebKit は塊の境で折らず、「作用する｜か」と字の間で折った（SCL1）
  while((m=RX_KN.exec(p))){ if(m.index>at){ o.push(p.slice(at,m.index)); w=false; } const k=m[0]; if(op.test(k) && !(w && o.length)){ o.push(el('wbr')); } o.push(el('span',{class:'rx-kn',text:k})); at=m.index+k.length; w=/[、。，・」』）]$/.test(k) && at<p.length; if(w) o.push(el('wbr')); }
  if(at<p.length) o.push(p.slice(at)); return o; }
function rxLookbackNode(){ // 臨床 lookbackNode と同じ面板：左＝回ごとの覚えた割合、右＝今週＋よく引っかかる誤りの型（間違いノートへの橋は新課に無い）
  const ix=App.rx.ix, sched=lsGet(nk('rx:sched'),null);
  const panel=el('div',{class:'spanel'},[ el('div',{class:'sph'},[ el('b',{text:t('lookbackTitle')}), el('small',{class:'jp',text:t('rxLookbackSub')}) ]) ]);
  const L1=el('div',null,[ el('div',{class:'lookh',text:t('rxLookField')}) ]);
  const grid=el('div',{class:'chgrid'}); let anyM=false;
  ix.lectures.forEach(function(L){ const m=RX.mastery(L,sched), tot=m.mastered+m.learning+m.new, has=(m.mastered+m.learning)>0, p=tot?Math.round(m.mastered/tot*100):0; if(has) anyM=true;
    grid.appendChild(el('div',{class:'chrow2'},[ el('div',{class:'chn jp',text:tf('kaiN',{n:L.kai})+'　'+(L.title||'')}) ].concat(RX.qnone(L)?[ el('div',{class:'chq jp',text:t('rxQNoneKai')}) ]:tot?[ el('div',{class:'chb'},[ el('i',{style:'width:'+(has?p:0)+'%'}) ]), el('div',{class:'chv',text:has?p+'%':t('rxUntouched')}) ]:[ el('div',{class:'chsp','aria-hidden':'true',text:t('rxUntouched')}) ]))); }); // 011 Q-4（S6 十七）：過去問のほかに演習の無い回は棒と割合の代わりに rxQNoneKai（永遠の「未着手」にしない）；誤文が一つも無い回（数える命題 0：S6 12-06）は回名だけ（棒・「未着手」・rxQNoneKai を出さず、棒と割合の場所は見えない詰め物 .chsp：網格の列と行の高さを保つ） // 012 第15批 K-34：一字の「未」を新課の鍵 rxUntouched に
  if(anyM) L1.appendChild(grid); else L1.appendChild(el('div',{class:'gnone jp',style:'padding:6px 0',text:t('lookbackEmpty')}));
  const R1=el('div',null);
  const wa=rxWeekActivity();
  if(wa.any){ R1.appendChild(el('div',{class:'lookh',text:t('rxLookWeekTop')})); // 新課は「最近7日間」（自然週ではない：快審第三十七批 第 17 条）
    const mx=Math.max.apply(null,wa.days.map(function(d){return d.n;}).concat([1])), wrow=el('div',{class:'weekrow'}), wfmt=new Intl.DateTimeFormat(App.lang==='zh'?'zh-CN':'ja-JP',{weekday:'short'});
    wa.days.forEach(function(d,i){ const day=wfmt.format(new Date(d.start)); wrow.appendChild(el('div',{class:'wk-col'+(i===6?' today':'')+(d.n?'':' zero'),title:day+' '+d.n},[ el('span',{class:'wk-v mono',text:d.n?String(d.n):''}), el('span',{class:'wk-bw'},[ el('i',{class:'wk-b',style:d.n?('height:'+Math.max(10,Math.round(d.n/mx*100))+'%'):''}) ]), el('span',{class:'wk-d jp',text:day}) ])); });
    R1.appendChild(wrow); R1.appendChild(el('div',{class:'weekn jp',html:t('rxLookWeekN')+' <b>'+wa.total+'</b> '+t('unitQ')})); }
  // 「よく間違える点」（篡改型ごとの数）は出さない：篡改型は誤文の作り方の内部分類で、学生には何に気をつけるかが伝わらない（11-22 定・S6 12-04）
  panel.appendChild(el('div',{class:'lookgrid'},[ L1, R1.childNodes.length?R1:null ]));
  return panel;
}

/* ---------- 回视图：一枚要点 → カード群 → 深読み → 講義と標準のずれ ---------- */
function rxStars(imp){ const n=Math.max(0,Math.min(3,imp|0)); return n?'★'.repeat(n):''; }

/* ===== 呈現修復（ux/render 第一步：S6 方案 f29e174 ほか）：回のページの「読む」「覚える」 =====
 * 覚える：命題はどのカードでも全文の行。同じ命題が別のカードにもう一度出ても見た目は同じ（考試行も付く）。期末框と「講義と標準的な説明の違いを見る」は本拠（方案 2-1 の順）の一か所だけ（清単 64、S6 12-24。以前の灰色の短い参照はやめた）。
 *   三栏は畳む：本拠の行の下に「試験では：…」を二行まで（全文は DOM に残す）＋比較を開くボタン。triple.tag が memo の命題は二行を出さずボタンだけ（方案 4-4）。
 * 読む：讲解块（第二步：ix.explain）・図・表・症例を前に、命題は「根拠を見る（n）」に畳む。讲解块の無いカードは ★★★ の命題だけ全文（降級：方案 4-2）。
 * 表示の選択は課ごとに quiz:<課>:rx:view（偏好：書けない只読のタブではこの起動の間だけ。只読の説明は出さない）。覚えていなければ讲解块のある回は「読む」、無い回は「覚える」。 */
let RXR=null; // 描画中だけ：{view, home:{命題:カード id}, done:{}}
function rxViewPref(){ const cid=App.course&&App.course.id, m=App.rxViewMem||{}; if(cid && m[cid]) return m[cid]; const v=lsGet(nk('rx:view'),null); return (v==='read'||v==='mem')?v:null; }
function rxHasExplain(Lc){ const ex=App.rx.ix.explain; return !!ex && (Lc.cards||[]).some(function(c){ return ex[c.id] && ex[c.id].length; }); }
function rxViewOf(Lc){ const tv=App.rxViewTmp; if(tv && tv.lec===Lc.id) return tv.view; return rxViewPref()||(rxHasExplain(Lc)?'read':'mem'); } // rxViewTmp：落点のための臨時の表示（偏好には書かない。別の回を開くか、利用者が切り替えると消える）
function rxSetView(v){ App.rxViewTmp=null; (App.rxViewMem||(App.rxViewMem={}))[App.course.id]=v; lsSet(nk('rx:view'),v); } // 書き手でなければ lsSet は書かない（偏好なので只読の説明も帯も出さない）
function rxHomeMap(Lc,ix,out){ // 本拠：非「発展」の栏 → 表の行・カード級・段落（発展卡以外）→ 「発展」の栏 → 発展卡（栏と段落）→ 図の答えられること（S6 12-04：講義側を先に。両方に挂かる命題は講義の内容）。out を渡すと、本拠が講義の外（補足のカード・「発展」の栏・回末の発展卡）の命題に印を付ける
  ix=ix||App.rx.ix; const H={}, set=function(pid,k,o){ if(pid && ix.props[pid] && !(pid in H)){ H[pid]=k; if(out && (o || ix.cards[k].card.outside_final===true)) out[pid]=1; } };
  const fp=function(c,dev){ (c.fields||[]).forEach(function(f){ if(dev!==undefined && dev!==/^発展/.test(f.label||'')) return; (f.props||[]).forEach(function(pid){ set(pid,c.id,dev===true||c.kind==='deep'); }); }); }; // dev：true＝「発展」の栏だけ／false＝それ以外だけ／省略＝全部
  const bp=function(c){ (c.blocks||[]).forEach(function(b){ (b.props||[]).forEach(function(pid){ set(pid,c.id,c.kind==='deep'); }); }); };
  const cs=RX.orderOf(Lc).map(function(id){ return ix.cards[id]&&ix.cards[id].card; }).filter(Boolean);
  cs.forEach(function(c){ if(c.kind!=='deep') fp(c,false); });
  cs.forEach(function(c){ if(c.rows && c.cols) c.rows.forEach(function(r){ (r.props||[]).forEach(function(pid){ set(pid,c.id); }); }); (c.props||[]).forEach(function(pid){ set(pid,c.id); }); if(c.kind!=='deep') bp(c); });
  cs.forEach(function(c){ if(c.kind!=='deep') fp(c,true); }); // 「発展」の栏は講義側（非発展の栏・表の行）の後：両方に挂かる命題の本拠は講義側（S6 12-04：講義の内容として出す）
  cs.forEach(function(c){ if(c.kind==='deep'){ fp(c); bp(c); } }); // 発展は最後（S6・S2 11-21）：正規のカードに挂かっていれば本拠は必ず正規のカード。期末框も本拠に出る
  cs.forEach(function(c){ (c.answers||[]).forEach(function(pid){ set(pid,c.id); }); });
  return H; }
const RX_HOME_W=(typeof WeakMap==='function')?new WeakMap():null;
function rxHomes(ix,lid,fresh){ // その回の本拠と「講義の外」の印：{home:{命題:カード id}, out:{命題:1}}。索引ごとに一度だけ作る（回のページを描くときは作り直す：fresh）
  let per=RX_HOME_W&&RX_HOME_W.get(ix); if(!per){ per={}; if(RX_HOME_W) RX_HOME_W.set(ix,per); }
  if(!per[lid] || fresh){ const Lc=ix.lecById[lid], out={}; per[lid]={home:Lc?rxHomeMap(Lc,ix,out):{}, out:out}; }
  return per[lid]; }
function rxHomeOf(pid){ // 命題の本拠のカード（回ページを描いていなくても引ける：練習・検索・結果の「カードで確かめる」の落点を同じ一枚に。S6 12-04、S2 処理単第 9 条）。本拠が無ければ回の順で最初に挂かるカード
  const ix=App.rx&&App.rx.ix, e=ix&&ix.props[pid]; if(!e) return null;
  const h=rxHomes(ix,e.lec).home[pid]; return (h && ix.cards[h])?h:RX.firstCardOf(ix,pid); }
function rxOutside(pid,ix){ // 講義以外の資料から補った命題か（清単 63、S6 12-24）。★ を画くか「•」を画くかはここ一か所で決める：カード・要点・図と写真の下・練習の解説・結果・検索の落点・概念ページとも
  ix=ix||(App.rx&&App.rx.ix); const e=ix&&ix.props[pid]; return !!(e && rxHomes(ix,e.lec).out[pid]); }
function rxMark(p,ix){ // 学習項目の頭の記号：講義の項目は ★（多いほど講義で重視）、講義以外の資料で補った項目は「•」（字は ◦、点は CSS で画く）
  const o=rxOutside(p.id,ix); return el('span',{class:'rx-stars'+(o?' rx-dev-mk':''),'aria-hidden':'true',text:o?'◦':rxStars(p.imp)}); }
function rxGroups(c){ // カードの学習項目の組と順：「覚える」と「読む」の一覧は両方ここから取る（同じ順・同じ栏名：清単 56・64）。稿の順＝栏 → 表の行 → カード級 → 段落。図・写真の answers は図の直下に出すので入れない
  // dev＝「発展」の栏（画面では「講義以外の資料から」）。その栏に講義の項目が挂かっていれば、栏名の外、すぐ前に出す（63：この名の下には講義の項目を置かない）。回末の発展卡には、本拠が講義のカードの項目を並べない（正規のカードにある：64）
  const ix=App.rx.ix, ce=ix.cards[c.id], H=ce?rxHomes(ix,ce.lec).home:{}, out=[];
  const ok=function(pid,i,a){ return !!ix.props[pid] && a.indexOf(pid)===i && !(c.kind==='deep' && H[pid] && H[pid]!==c.id); };
  (c.fields||[]).forEach(function(f){ const dev=/^発展/.test(f.label||''), ps=(f.props||[]).filter(ok), lec=dev?ps.filter(function(pid){ return !rxOutside(pid); }):[];
    const lb=rxFLabel(f.label); if(lec.length) out.push({label:'',props:lec,dev:false,f:null});
    out.push({label:lb!==(c.title||'')?lb:'',props:dev?ps.filter(function(pid){ return lec.indexOf(pid)<0; }):ps,dev:dev,f:f}); }); // 栏名がカードの題と同じ（回末の独立カード）なら画かない：題のすぐ下に同じ字が二度（読整屏 #45）
  let tail=[]; if(c.rows && c.cols) tail=tail.concat(RX.tableProps(c)); tail=tail.concat(c.props||[]); (c.blocks||[]).forEach(function(b){ tail=tail.concat(b.props||[]); });
  tail=tail.filter(ok); if(tail.length) out.push({label:'',props:tail,dev:false,f:null,tail:true}); // カード下の一覧（方案 2-1 第 3 項）：一覧の中では重ねない
  return out; }
function rxPL(pid,where,opt){ // 回のページの命題一行。覚える：本拠の最初の一行だけ期末框・比較の钮つき、二度目からは文と考試行だけ（opt.again）
  const e=App.rx.ix.props[pid]; if(!e) return null; if(!RXR || RXR.view!=='mem') return rxPropLine(e.prop,opt);
  const first=RXR.home[pid]===where && !RXR.done[pid]; if(first) RXR.done[pid]=1;
  return rxPropLine(e.prop,first?opt:Object.assign({},opt,{again:true})); }
function rxPropRef(p,x){ // x＝考試行の代わりに置く節点（null＝出さない）。省いたとき：考試行、期末と国試で答えの違う項目は框（組の中のどの条目も同じ形：清单 104）
  // 練習の解説の根拠：学習項目の全文（本文と同じ字・★ は一行目：清単 74）＋考試行＋「カードで見る」。考試の字がある命題は真下に必ず考試行（文だけ読むと、期末の答えが違う命題で誤答になる：S6 12-24）。框と比較の钮は本拠のカードにだけ
  const ix=App.rx.ix, card=rxHomeOf(p.id), id='rxref-'+(++rxRefSeq), k=x===undefined?rxExamK(p):null, ex=k?(k.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):(x||null); // data-prop は付けない（検索の選び先にしない：S1 と合意）。読み上げ名＝見える字＋学習項目の文（同じ名の鏈接が並ぶため：WCAG 2.4.4・2.5.3）
  return el('div',{class:'rx-pref','data-prop-ref':p.id},[
    el('div',{class:'rx-prop'},[ rxMark(p), el('span',{class:'rx-pt jp',id:id+'-t',text:p.text}) ]), ex,
    (card && ix.cards[card])?el('button',{class:'rx-tri-go jp',id:id+'-a','aria-labelledby':id+'-a '+id+'-t',text:t('rxRefGo'),onclick:function(){ renderRxLecture(ix.cards[card].lec); rxGoCard(card,p.id,{anchor:'prop',hold:true}); }}):null ].filter(Boolean)); }
let rxRefSeq=0;
function rxExamRows(ex){ // 考試行の行：配布の串は「期末：〈text〉」「国試：〈text〉」（改行区切り；旧い配布は「／」）。標記を表示の字に換え、二行の text が同じなら一行に（S6 11-22：規則の短句・鏈接は無し）
  const rows=[]; rxExamSegs(ex).forEach(function(sg){ const m=String(sg).match(/^(期末|国試)：/); rows.push({k:m?m[1]:null, text:m?String(sg).slice(m[0].length):String(sg)}); });
  const a=rows.filter(function(r){ return r.k==='期末'; })[0], b=rows.filter(function(r){ return r.k==='国試'; })[0];
  if(a && b && rows.length===2 && a.text.trim()===b.text.trim()) return [{label:t('rxExamBoth'), text:a.text}];
  return rows.map(function(r){ return {label:r.k==='期末'?t('rxExamFinal'):r.k==='国試'?t('rxExamKokushi'):null, text:r.text}; }); }
function rxExamKids(ex){ const out=[]; rxExamRows(ex).forEach(function(r,i){ if(i) out.push(el('br')); if(r.label) out.push(el('b',{class:'rx-ex-lb',text:r.label+'：'})); rxNlKids(r.text).forEach(function(y){ out.push(y); }); }); return out; } // 一行に一つの試験（S2・S6 11-22：「／」は付けない） // 行頭の試験名は太字（S6 11-23：脚注に見えて読み飛ばされた）
function rxTriExamLine(p){ return el('div',{class:'rx-tri1 jp','data-tri-for':p.id},[ el('span',{class:'rx-tri1-x'},rxExamKids(p.triple&&p.triple.exam)) ]); } // 全文を表示（X-1 A：以前は CSS で二行まで） に // 頭の「試験では：」は外す（S6 11-22：各行の「期末試験：」「公認心理師試験：」で足りる）
function rxTriTog(tr,o){ // 比較を開く・閉じる（その場で三栏）。o.pid：どの命題のものか（検索の着地で開く）。o.noExam：考試行・期末框のすぐ下に置くとき、開いた中に試験欄を重ねない（S6 12-04：三栏の命題は考試行を露した所の真下にも必ず置く。11-22「一処だけ」を取り消し）
  o=o||{}; const box=el('div',{class:'rx-tri-box'});
  const b=el('button',{class:'rx-tri-tog jp','aria-expanded':'false','data-tog-for':o.pid||null,text:t('rxTriSee'),onclick:function(){ rxTriSet(b,box,tr,b.getAttribute('aria-expanded')!=='true'); b.focus(); }});
  b.__o=o; b.__set=function(on){ rxTriSet(b,box,tr,on); };
  return [b,box]; }
function rxTriSet(b,box,tr,open){ box.textContent=''; if(open) box.appendChild(rxTriple(tr,b.__o)); b.setAttribute('aria-expanded',String(open)); b.textContent=t(open?'rxTriClose':'rxTriSee'); }
function rxViewSeg(Lc){ // 「読む」｜「覚える」：切り替えても、押したボタンは指の下から動かない（「覚える」だけの一行はカードの上に入る：カードの位置を守ると、頁の頭で押したとき画面ごと 95px 上がっていた）
  const v=RXR.view, seg=el('div',{class:'setseg rx-viewseg',role:'group','aria-label':t('rxViewLabel')});
  [['read','rxViewRead'],['mem','rxViewMem']].forEach(function(x){
    seg.appendChild(el('button',{class:'segbtn'+(v===x[0]?' on':''),'data-view':x[0],'aria-pressed':String(v===x[0]),text:t(x[1]),onclick:function(){
      if(rxViewOf(Lc)===x[0]) return; const y=seg.getBoundingClientRect().top; App.rxCont=null; rxSetView(x[0]); renderRxLecture(Lc.id); rxKeepSeg(y); }})); });
  return seg; }
function rxKeepSeg(y){ // 押した切り替えの行を、押したときの高さに留める（描き直しの直後・次の一枚・表の組み直しのあと）
  const go=function(){ const n=document.querySelector('#view .rx-lec-main .rx-viewseg'); if(n && n.getClientRects().length) window.scrollBy(0,n.getBoundingClientRect().top-y); };
  go(); requestAnimationFrame(go); setTimeout(go,120); }

function renderRxLecture(lecId,focusCard,opts){ // opts.fast：利用者が回を「開く」一回目だけ、首屏の外を布局せずに画く（V-06）。着地・戻る・描き直しは常に全布局。opts.cont：前に読んだカードから開く（rxOpenLec）。opts.keep：同じ画面の描き直し（幅の変化・再読み込み）
  rxGpClose(); if(opts&&opts.cont&&focusCard) App.rxCont={lec:lecId,card:focusCard}; else if(focusCard||opts) App.rxCont=null; // 「前に読んでいたところ」の行と、開いている要点（二行下）：その場の描き直し（引数なし）では保ち、別の所へ移れば消す
  registerFrame(function(){ renderRxLecture(lecId); },'rx-lec:'+lecId);
  if(focusCard||(opts&&!opts.keep)) App.rxSumOpen=null; // registerFrame のあと：離れる画面の「要点を開いていた」が先に書き留められ、戻ったとき開いたまま（S4 12-26）
  const ix=App.rx.ix, Lc=ix.lecById[lecId];
  if(!Lc){ goHome(); return; }
  const below=viewStack[viewStack.length-2]; // 戻り先の名前を戻るボタンに（演習から根拠へ来た／別の課から来た：U-11・U-10）
  const backLabel=(below&&below.key==='rx-run')?t('rxBackToRun'):((below&&below.xname)?t('rxBackToCourse').replace('{c}',below.xname):null);
  const kids=[ sectionHead('',goBack,backLabel), // 画面名は直下の h1（第N回 回名）。「ホーム」は戻り先で、この画面の名前ではない（U-31）
    el('h1',{class:'rx-h jp',text:t('rxKaiN').replace('{n}',Lc.kai)+'　'+(Lc.title||'')}) ];
  if(Lc.syllabus) kids.push(el('p',{class:'rx-syl jp',text:Lc.syllabus}));
  kids.push(rxStarKey(Lc)); // ★ の見方（11-23 の一句 → d 甲′ S6 12-06：説明頁も入口も作らず回頁の頭。読む・覚える とも）
  const tools=rxLectureTools(Lc); kids.push(tools); // 頁内の「目次」薬丸は撤去（#38 ②・Q-075）：顶栏の #tocBtn（rx-lec-view で常駐、App.tocOpen＝rxOpenToc）と ≥1200 の左の常設目次（.rx-stoc）が同じ目次を開く
  if(App.rxViewTmp && App.rxViewTmp.lec!==Lc.id) App.rxViewTmp=null;
  rxHideFor(Lc.id); RXR={view:rxViewOf(Lc), home:rxHomes(ix,Lc.id,true).home, done:{}}; App.rxHome={lec:Lc.id, map:RXR.home, view:RXR.view};
  kids.push(rxViewSeg(Lc));
  const prac=rxPracticeBar(Lc); if(prac){ prac.id='rx-prac'; kids.push(prac); } // 演習の入口は要点より前（要点 10 件で首屏の外へ押し出されていた：U-56）
  const gl=rxGlossBlock(Lc); if(gl) kids.push(gl); // 用語ミニ表：要点の前。「覚える」にも出す（F10c：読者が「覚える」で探した。以前は方案 4-3 で「読む」だけ）
  const sum=rxSummaryBlock(Lc); if(sum){ sum.id='rx-sum'; kids.push(sum); }
  const order=RX.orderOf(Lc).map(function(id){ return ix.cards[id]&&ix.cards[id].card; }).filter(Boolean);
  const mainAll=order.filter(function(c){ return c.kind!=='deep'; }), deep=order.filter(function(c){ return c.kind==='deep'; });
  // 窄幅（<1024）は塊ごとに翻頁（臨時方案 3）：ページ＝カード境界の規則で切る（rxPages）。焦点のカードがあればそのページ、無ければ覚えているページ。宽幅は一頁に鋪開（pages=null）
  const pages=readWide()?null:rxPages(Lc,mainAll), pageN=pages?pages.length:1;
  let pgIdx=0; if(pages){ if(opts&&typeof opts.page==='number') pgIdx=opts.page; else if(opts&&opts.page==='last') pgIdx=pageN-1; else if(focusCard){ const k=pages.findIndex(function(pg){ return pg.indexOf(focusCard)>=0; }); pgIdx=k>=0?k:(deep.some(function(c){ return c.id===focusCard; })?pageN-1:((App.rxPage||{})[Lc.id]||0)); } else pgIdx=(App.rxPage||{})[Lc.id]||0; /* 発展・ずれ・次の回は最後の頁にある */ pgIdx=Math.max(0,Math.min(pgIdx,pageN-1)); (App.rxPage||(App.rxPage={}))[Lc.id]=pgIdx; }
  const main=pages?mainAll.filter(function(c){ return pages[pgIdx].indexOf(c.id)>=0; }):mainAll, first=!pages||pgIdx===0, last=!pages||pgIdx===pageN-1;
  if(!first){ [sum,gl,prac].forEach(function(n){ const i=n?kids.indexOf(n):-1; if(i>=0) kids.splice(i,1); }); } // 2 頁目以降：要点・演習・用語表は 1 頁目にある
  if(main.length && !pages) kids.push(el('h2',{class:'rx-bh jp',text:t('rxCards')})); // カードの無い回に空の見出しを出さない（break-ui B-3）。翻頁（窄幅）では見出しごと出さない：頁の数は頁底の翻頁条だけ（S6 11-23：同じ所に二つの計数、「カード」が二義）
  const all=(RXR.view==='mem' && main.length)?rxHideAllBar(Lc,main.concat(last?deep:[]).map(function(c){ return 'rxc-'+c.id; })):null; if(all) kids.push(all); // 「覚える」：どの頁でも最初のカードのすぐ上（S6 12-24）
  const gw=RXR.view==='read'?rxGwMatcher(Lc):null, cont=App.rxCont&&App.rxCont.lec===Lc.id?App.rxCont.card:null; // gw：本文に出てくる用語（「覚える」には点線を付けない：意味が見えると思い出す練習にならない）
  const cardN=function(c){ const n=rxCard(c); if(gw) rxGwMark(n,gw); return n; };
  let ofHead=false; main.forEach(function(c){ if(c.outside_final===true && !ofHead){ ofHead=true; // 国試向けの補足（009 D-8）：内容側が主カードの末尾・発展の前に置く。引擎は並べ替えない
    kids.push(el('h2',{class:'rx-bh jp',id:'rx-outside',text:t('rxOutsideH')}), el('p',{class:'rx-hint rx-of-d jp',text:t('rxOutsideD')})); }
    if(c.id===cont) kids.push(rxContRow(Lc)); kids.push(cardN(c)); });
  if(last && deep.length){
    const d=el('details',{class:'rx-deep',id:'rx-deep'},[ el('summary',{class:'rx-bh jp',text:t('rxDeep')}), el('p',{class:'rx-hint rx-of-d jp',text:t('rxOutsideD')}) ]);
    deep.forEach(function(c){ if(c.id===cont) d.appendChild(rxContRow(Lc)); const cd=cardN(c), ct=(c.title||'').trim(); if(ct===t('rxDeep').trim() || ct==='発展') cd.classList.add('rx-dup-t'); d.appendChild(cd); }); // 「発展」の直下に同名の見出しが重なるときは見出しを一つに
    kids.push(d);
  }
  const nx=ix.lectures[ix.lectures.indexOf(Lc)+1], pv=ix.lectures[ix.lectures.indexOf(Lc)-1]; // 回の終わりから次の回へ（U-39）
  if(pages) kids.push(rxPager(Lc,pgIdx,pageN,pv,nx)); // 窄幅：旧課読本と同じ翻頁条
  if(last) kids.push(el('div',{class:'rx-next'},[ // 読整屏第 8 条（S6 11-18）：読み終えたら次の一手。本回の演習（練法面板）を先に、その次に次の回（無ければホーム）
    el('button',{class:'btn jp rx-next-prac',text:t('rxThisPrac'),onclick:function(){ rxModeSheet(Lc); }}),
    nx?el('button',{class:'btn ghost jp',text:t('rxNextLec'),onclick:function(){ rxOpenLec(nx.id); }}):el('button',{class:'btn ghost jp rx-next-home',text:t('rxGoHome'),onclick:function(){ goHome(); }}), // 次の回は前に読んだ所から、まだなら 1 頁目から（CR432-9・長回 1）
    nx?el('div',{class:'rx-next-t jp',text:t('rxKaiN').replace('{n}',nx.kai)+'　'+(nx.title||'')}):null ].filter(Boolean)));
  if(gw) kids.push(el('div',{class:'rx-gp-live',role:'status'})); // 用語の意味を出す所（読み上げは入った字を読む）
  const mainCol=el('div',{class:'rx-lec-main'},kids); if(gw) rxGwBind(mainCol,gw);
  const fast=!!(opts&&opts.fast)&&!focusCard&&!App.rxLand;
  const page=el('div',{class:'rx-lecture rx-lec-grid rx-v-'+RXR.view+(fast?' rx-cv':''),'data-lec':Lc.id},[ rxSideToc(Lc,mainCol), mainCol, rxRail(Lc) ]); // 宽屏（≥1200 目次｜本文、≥1440 ＋辅助栏）：U-41 样张。窄屏は目次と辅助栏を出さず従来どおり
  RXR=null; // 本拠の印し分けはこの描画のあいだだけ（概念ページ・演習の根拠・結果は全文のまま）
  setView(page); document.body.classList.add('rx-lec-view','rx-wide'); rxFitTables(page); rxSideTocFit(page); if(RX_FIT_RO){ RX_FIT_RO.disconnect(); RX_FIT_RO.observe(mainCol); } App.rxTocLec=Lc; App.tocOpen=function(){ rxOpenToc(Lc); }; // 表は、版面の幅を決める類（rx-wide）を付けてから測る（清单 131） // 目次は顶栏の 44px ボタン（≥1200 は左の常設目次）
  if(fast) requestAnimationFrame(function(){ requestAnimationFrame(function(){ page.classList.remove('rx-cv'); rxFitTables(page); }); }); // 首屏の外は布局が後回し（rx-cv）：幅は布局してから測り直す // 一度画いてから残りを布局（INP は最初の画までで決まる）
  rxMarkLanding(); rxSpy();
  if(opts&&opts.cont&&focusCard) rxContLand(Lc.id); else if(focusCard){ const n=document.getElementById('rxc-'+focusCard); if(n){ const dt=n.closest('details'); if(dt) dt.open=true; n.scrollIntoView({block:'start'}); } }
}

/* ===== 窄幅の分塊（臨時方案 3）：カード境界の規則で回を数頁に切る。カード id は書かない（データの順序と種類から毎回導く）。
 * 規則：図・写真のカードは直前のカードと同じ頁（答えが前のカードを指す）；頁の長さは本文の字数の当量で約 1800 字を目安、ただし 1 頁 2 枚以上・4 枚以下；
 * 要点・演習・用語表は 1 頁目、発展・ずれ・次の回は末頁（renderRxLecture 側）。S7 の分頁境界（dc11e5aa）は節境界が基本だが、データに節が無いあいだは長さで切る。 ===== */
const RX_PAGE_CHARS=1800, RX_PAGE_MIN=2, RX_PAGE_MAX=4;
function rxCardWeight(c){ const A=function(x){ return Array.isArray(x)?x:[]; }, S=function(x){ return (typeof x==='string')?x.length:0; }; let n=S(c.title)+S(c.names); A(c.fields).forEach(function(f){ n+=S(f&&f.text)+S(f&&f.label); }); A(c.explain).forEach(function(b){ n+=S(b&&b.text); }); A(c.blocks).forEach(function(b){ n+=S(b&&b.text); }); A(c.rows).forEach(function(r){ A(r&&r.cells).forEach(function(x){ n+=S(x); }); }); A(c.symptoms).forEach(function(x){ n+=S(x); }); /* 配列でない・文字列でない欄は数えない（残缺データでも落ちない：HF1 の規則、夹具 N2） */ if(c.kind==='figure'||c.kind==='photo') n+=400; return n+120; }
function rxPages(Lc,main){ // main＝発展以外のカード（order の順）。戻り値＝[[id,...],...]
  const pages=[]; let cur=[], w=0, of=false, curOf=false; // of：国試向けの補足（outside_final）の節に入った。その最初のカードの前で必ず改頁（009 D-8）
  main.forEach(function(c){ const glue=(c.kind==='figure'||c.kind==='photo'); const cw=rxCardWeight(c), brk=(c.outside_final===true && !of);
    if(brk) of=true;
    if(cur.length && (brk || (!glue && ((w+cw>RX_PAGE_CHARS && cur.length>=RX_PAGE_MIN) || cur.length>=RX_PAGE_MAX)))){ pages.push(cur); cur=[]; w=0; curOf=false; }
    if(brk) curOf=true; cur.push(c.id); w+=cw; });
  if(cur.length){ if(pages.length && !curOf && cur.length<RX_PAGE_MIN && pages[pages.length-1].length+cur.length<=RX_PAGE_MAX) pages[pages.length-1]=pages[pages.length-1].concat(cur); else pages.push(cur); } // 末尾の 1 枚だけの頁は前の頁に寄せる（国試向けの補足の頁は寄せない）
  return pages.length?pages:[[]];
}
function rxPageCount(L){ return readWide()?1:rxPages(L,RX.orderOf(L).map(function(id){ return App.rx.ix.cards[id]&&App.rx.ix.cards[id].card; }).filter(function(c){ return c&&c.kind!=='deep'; })).length; }
const RX_DOTS_MAX=10; // これを超える頁数は点を描かない（402pt 幅で約 12 点を超えると中段で切れる：前端計画 009 D-1）
function rxPager(Lc,page,total,pv,nx){ // 旧課 readerPager と同じ形（.rdr-pager）：前へ／次へ・点・n/m。端は隣の回へ
  let dots; if(total>RX_DOTS_MAX) dots=el('div',{class:'rdr-prog','aria-hidden':'true'},[ el('i',{class:'rdr-prog-f',style:'width:'+((page+1)/total*100)+'%'}) ]); // 点の代わりに細い進度線（長さ＝今の頁／総頁数）
  else { dots=el('div',{class:'rdr-dots','aria-hidden':'true'}); for(let i=0;i<total;i++) dots.appendChild(el('span',{class:i===page?'on':''})); }
  const pgn=el('span',{class:'rdr-pgn',role:'text','aria-label':t('dotPage').replace('{n}',String(page+1)).replace('{m}',String(total)),text:(page+1)+'/'+total});
  const go=function(pg){ if(rxReadTimer) rxReadFlush(); renderRxLecture(Lc.id,null,{fast:true,page:pg}); if(pg>page) App.rxHold=null; rxReadSave(); window.scrollTo(0,0); // 1 頁目は頁の頭。2 頁目以降は「読む／覚える」の行を顶栏のすぐ下に（題と ★ の説明は上に残る：清单 54、S6 12-24。毎回半屏ぶんの旧い頁頭を見ていた）
    const n=pg>0&&[].slice.call(document.querySelectorAll('#view .rx-lec-main .rx-viewseg')).filter(function(x){ return !x.closest('.nav-leave-fwd,.nav-leave-back'); }).pop(), tb=document.querySelector('.topbar'); if(n) window.scrollTo(0,Math.max(0,n.getBoundingClientRect().top+window.scrollY-(tb?tb.getBoundingClientRect().bottom:0)-8)); };
  let prev; if(page>0){ prev=el('button',{text:'‹ '+t('rdrPrev'),onclick:function(){ go(page-1); }}); }
  else { prev=el('button',{text:'‹ '+t('rdrPrev')}); prev.disabled=true; } // 読整屏第 8 条（S6 11-18）：翻頁条は本回の頁だけ。1 頁目の「前へ」に前の回（「‹ 第6回」）を出さない
  let next; if(page<total-1){ next=el('button',{text:t('rdrNext')+' ›',onclick:function(){ go(page+1); }}); }
  else { next=el('button',{text:t('rdrNext')+' ›'}); next.disabled=true; } // 末頁の「次へ」も押せない：次の回へは下の終わりの一块から
  return el('div',{class:'rdr-pager rx-pager'},[ prev, el('div',{class:'rdr-pmid'},[ dots, pgn ]), next ]);
}
function rxPageOf(L,cardId){ // 窄幅でそのカードが何頁目か（発展・無ければ最後の頁）。宽幅は 0
  if(readWide()) return 0; const ix=App.rx.ix, main=RX.orderOf(L).map(function(x){ return ix.cards[x]&&ix.cards[x].card; }).filter(function(c){ return c&&c.kind!=='deep'; });
  const pages=rxPages(L,main), k=pages.findIndex(function(pg){ return pg.indexOf(cardId)>=0; }); return k>=0?k:pages.length-1; }
function rxRelayout(){ // 幅の境界をまたいだとき（core.js）：またぐ前に視口の上端線にかかっていたカードを錨にして描き直し、同じ相対位置へ（S4-041：宽→窄で 1 頁目に落ちて位置が消えていた。iPad の横⇄縦がちょうど 1024 をまたぐ）
  const L=App.rxTocLec; if(!L) return;
  const tb=document.querySelector('.topbar'), line=(tb?tb.getBoundingClientRect().bottom:52)+8;
  let id=null, off=0;
  const cards=[].slice.call(document.querySelectorAll('#view .rx-lecture .rx-card')).filter(function(c){ return !c.closest('.nav-leave-fwd,.nav-leave-back') && c.id && c.id.indexOf('rxc-')===0; });
  const cur=cards.filter(function(c){ return c.getBoundingClientRect().bottom>line+24; })[0];
  const rec=[App.rxCur,App.rxCurPrev].filter(function(c){ return c && c.lec===L.id && c.card && c.w!==innerWidth && document.getElementById('rxc-'+c.card); })[0]; // 幅が変わる前の記録（今の幅で記された物は視口が戻ったあとの滚り＝信用しない）
  if(rec){ id=rec.card; off=-(rec.off||0); } // 幅が変わる前の記録（滚りごとに同期で記す＝CR432-6 の「速い滚りの直後」も新しい）。change の時点では新しい幅で版面が組み直され scrollY だけ残る（Chromium）か scrollY が 0 に戻っている（WebKit）ので、生の位置は錨にならない
  else if(cur){ id=cur.id.slice(4); off=cur.getBoundingClientRect().top-line; } // 記録が無い（開いてから一度も滚っていない）：今の位置から
  if(!id){ renderRxLecture(L.id,null,{page:(App.rxPage||{})[L.id]||0,keep:true}); return; }
  // off<0＝カードの途中を読んでいた
  renderRxLecture(L.id,null,{page:rxPageOf(L,id),keep:true});
  const n=document.getElementById('rxc-'+id); if(!n) return; const dt=n.closest('details'); if(dt) dt.open=true;
  const place=function(){ const m=document.getElementById('rxc-'+id); if(!m) return; const keep=Math.max(off,-(m.getBoundingClientRect().height-40)); // 途中なら途中のまま（幅が変わってカードが短くなった分は末尾 40px で止める）
    const t2=document.querySelector('.topbar'), ln=(t2?t2.getBoundingClientRect().bottom:52)+8; // 上端線は毎回測り直す（WebKit は change の瞬間、固定の顶栏の矩形が古い scrollY 分ずれて返る）
    window.scrollTo(0, Math.max(0, m.getBoundingClientRect().top+window.scrollY-ln-keep)); };
  // WebKit は媒体クエリの change を視口の再布局より先に届け、その後 scrollY を 0 に戻す（実測 80ms 後）：描いた直後・次のフレーム・120／300／600ms 後に合わせ直す。利用者が滚り始めたら止める
  if(App._rxRelayoutStop) App._rxRelayoutStop();
  const evs=['wheel','touchstart','keydown','pointerdown'], timers=[]; let on=true;
  const stop=function(){ if(!on) return; on=false; timers.forEach(clearTimeout); evs.forEach(function(ev){ window.removeEventListener(ev,stop,{capture:true}); }); App._rxRelayoutStop=null; };
  App._rxRelayoutStop=stop; evs.forEach(function(ev){ window.addEventListener(ev,stop,{capture:true,passive:true}); });
  const again=function(){ if(on) place(); };
  place(); requestAnimationFrame(again); [120,300,600].forEach(function(ms){ timers.push(setTimeout(again,ms)); }); timers.push(setTimeout(function(){ stop(); rxCurUpdate(); },700)); // 合わせ終わり：落ち着いた位置を錨に記す
}
/* ===== 用語ミニ表（方案 4-3・Q-027：日本語で）。回級 glossary:[{term,yomi,gloss,note}] を「読む」の回首・要点の前に、畳んだ details で出す。
 * 4.3.0.2（S4-037）：データは 4.3.0 で配布済みなのに app が一度も読んでいなかった。表示だけ。検索（ix.glossary・落点）は 4.3.2 で。
 * 開關 RX_FLAGS.glossary（既定 true）：false なら表を出さない（検索側も同じ開關を見る約束）。 */
var RX_FLAGS=Object.assign({glossary:true},(typeof window!=='undefined'&&window.RX_FLAGS)||{});
function rxGlossRows(Lc){ // term と gloss の両方がある条だけ（N6：gloss 欠は飛ばす）。各欄は文字列として純テキストで扱う（標記は解釈しない）
  const str=function(x){ return typeof x==='string'?x.trim():''; };
  return (Array.isArray(Lc&&Lc.glossary)?Lc.glossary:[]).map(function(g){ return (g&&typeof g==='object')?{term:str(g.term),yomi:str(g.yomi),gloss:str(g.gloss),note:str(g.note)}:null; })
    .filter(function(g){ return g && g.term && g.gloss; });
}
function rxGlossBlock(Lc){
  if(RX_FLAGS.glossary===false) return null; // 既定 true（オブジェクトごと差し替えられても出す）
  const rows=rxGlossRows(Lc); if(!rows.length) return null;
  const cols=String(t('rxGlossCols')).split('／'); // 用語／読み／意味／注意（宽屏の表頭；窄屏は CSS で各行を縦に積む）
  // 窄屏は CSS で table・tr・td を block にする：表の意味が消えないよう role を明示し、thead は視覚だけ隠す（VoiceOver は列名を読む）。各 td の data-label＝列名（窄屏の「注意：」はここから）
  const cell=function(k,cls,text){ return el('td',{class:cls+' jp',role:'cell','data-label':cols[k]||'',text:text}); };
  const table=el('table',{class:'rx-gloss-t',role:'table'},[
    el('thead',{class:'rx-gloss-th',role:'rowgroup'},[ el('tr',{role:'row'},cols.map(function(c){ return el('th',{scope:'col',role:'columnheader',text:c}); })) ]),
    el('tbody',{role:'rowgroup'},rows.map(function(g){ return el('tr',{role:'row','data-gloss-term':g.term},[ // data-gloss-term＝検索の落点用（回内で一意）
      cell(0,'rx-gl-term',g.term), cell(1,'rx-gl-yomi',g.yomi), cell(2,'rx-gl-gloss',g.gloss), cell(3,'rx-gl-note',g.note) ]); })) ]);
  const sm=el('summary',{class:'jp','data-close':t('close'),text:tf('rxGlossTitle',{n:rows.length})}); // data-close：開いているあいだ右端に出す「閉じる」（CSS）
  const d=el('details',{class:'rx-gloss',id:'rx-gloss'},[ sm, (RXR&&RXR.view==='read')?el('p',{class:'rx-hint rx-gw-hint jp',text:t('rxGwHint')}):null, el('div',{class:'rx-tbl-w'},[table]) ].filter(Boolean));
  sm.addEventListener('click',function(e){ if(!d.open) return; e.preventDefault(); rxBlockHead(d,function(){ d.open=false; }); }); // 開いているあいだ見出しは顶栏の下に貼り付く。閉じたら表の頭へ戻す（長い表の途中で閉じても、離れた所へ飛ばない：長回 2）
 // 内容は日本語：lang は付けずページに従う（Q-027）
  if(App.rxGlossOpen===Lc.id) d.open=true; // 開いていた用語表は描き直し（書き手の交代・言語の切替）でも開いたまま（記憶だけ：CR433-5）
  d.addEventListener('toggle',function(){ App.rxGlossOpen=d.open?Lc.id:(App.rxGlossOpen===Lc.id?null:App.rxGlossOpen); });
  return d;
}

/* 一枚要点：问句在前，点开才显示命题（先答后看）。没有 recall 的项不进（降级）。 */
function rxStarKey(Lc){ // 回頁の頭：一段（学習項目とは何か・★の多さ・「期末試験：」の行の使い方）は出したまま；試験の行と「•」の見方は畳み（既定で閉じる）。「•」の付く項目が無い回では「•」の句を出さない（S6 12-24）
  const o=Object.keys(rxHomes(App.rx.ix,Lc.id).out).length>0;
  return el('div',{class:'rx-star-note rx-star-key jp'},[ el('p',{class:'rx-k-lead',text:t(o?'rxStarLead':'rxStarLead0')}), // 一段（12-06 定：二句を一つに）。三段の程度語は出さない（快审第八十批 2B：行の順に頼らず ★★★ が ★★ より重いと読める）
    el('details',{class:'rx-k-more'},[ el('summary',{text:t(o?'rxStarMore':'rxStarMore0')}), el('p',{class:'rx-k-ex',text:t('rxStarExam')}), o?el('p',{class:'rx-k-ex',text:t('rxStarDev')}):null ].filter(Boolean)) ]); }
function rxSumItems(Lc){ const ix=App.rx.ix; return ((Lc.summary&&Lc.summary.items)||[]).map(function(it){ return ix.props[it.prop]&&ix.props[it.prop].prop; }).filter(function(p){ return p && p.recall; }); }
function rxSummaryBlock(Lc){
  const ix=App.rx.ix, items=rxSumItems(Lc), nLec=items.filter(function(p){ return !rxOutside(p.id); }).length; // 件数の上限は無い（内容量は預設しない：預設数値裁定 v1）。ここでは切らない（.slice(0,10) で 11 件目以降が出ていなかった：旧 S5 指摘）
  if(!items.length) return null;
  items.sort(function(a,b){ return rxOutside(a.id)-rxOutside(b.id); }); // 講義以外の資料から補った問いは後ろへまとめ、小見出しを一つ置く（清单 63）。それぞれの中の順は変えない
  const cnt=el('span',{class:'rx-bar-n'}), x=el('button',{class:'rx-bar-x jp',text:t('close')}), bar=el('div',{class:'rx-sum-bar'},[ el('h2',{class:'rx-bh jp',text:t('rxSummary')}) ]);
  const box=el('section',{class:'rx-sum'},[ bar ]), FIRST=3; // 最初は 3 件、残りは「残り n 件」で（U-56）
  const rows=items.map(function(p,i){
    const kk=rxExamK(p), ans=el('div',{class:'rx-sum-a jp hide'},[ rxPropLine(p,{noTriple:true}), kk?(kk.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):null ].filter(Boolean).concat(kk&&kk.differs?rxExamTog(p):[])), hint=el('span',{class:'rx-q-h',text:t('rxShow')}); // 期末照講義：答句と一緒に隠し・一緒に出す（考試行は答えを引いているので問いの横には出さない） // 期末框（期末と国試の答えが違う）の真下にだけ「講義と標準的な説明の違いを見る」（開くと二栏、既定は閉：S6 12-06 rs6 #1。同じ答えの一行には付けない）
    const btn=el('button',{class:'rx-sum-q jp','aria-expanded':'false',onclick:function(){
      const open=ans.classList.toggle('hide')===false; btn.setAttribute('aria-expanded',String(open)); hint.textContent=t(open?'rxHideAns':'rxShow'); }},[ // 開いたら「答えを隠す」
      el('span',{class:'rx-q-t',text:p.recall}), hint ]); // 「核心」の小標は外す（S6 11-22：一行に ★ 一組だけ）
    if(i===nLec) box.appendChild(el('h3',{class:'rx-sum-of jp'+(i>=FIRST?' rx-sum-x':''),text:t('rxDeep')}));
    const row=el('div',{class:'rx-sum-i'+(i>=FIRST?' rx-sum-x':'')},[btn,ans]); box.appendChild(row); return row;
  });
  if(rows.length>FIRST){
    const xs=[].slice.call(box.querySelectorAll('.rx-sum-x')); let from=0;
    const more=el('button',{class:'btn ghost sm jp rx-sum-more',onclick:function(){ const s=from; box.__open(true); // 前に途中まで見ていれば（from）、次の件を見出しのすぐ下に
      const r=rows[Math.max(s,FIRST)], q=r.querySelector('.rx-sum-q'); if(s) window.scrollBy(0,r.getBoundingClientRect().top-rxLine()-bar.offsetHeight); q.focus({preventScroll:!!s}); }});
    box.__open=function(on){ xs.forEach(function(r){ r.classList.toggle('rx-sum-x',!on); }); box.classList.toggle('is-open',on); App.rxSumOpen=on?Lc.id:null; // 開いているあいだ、見出しの行は「何件目まで見たか」と「閉じる」を出して顶栏の下に貼り付く（長回 2）
      if(on){ more.remove(); bar.appendChild(cnt); bar.appendChild(x); rxSumCount(box); } else { cnt.remove(); x.remove(); from=rxAtOf(Lc.id).s||0; more.textContent=from?tf('rxSumCont',{n:from+1}):tf('rxSumMore',{n:rows.length-FIRST}); box.appendChild(more); } };
    x.addEventListener('click',function(){ rxReadFlush(); rxBlockHead(box,function(){ box.__open(false); }); more.focus({preventScroll:true}); });
    box.__open(App.rxSumOpen===Lc.id);
  }
  return box;
}

let rxPrqSeq=0;
function rxPrereqRow(c,ids0,opt){ // 先に確認（卡片級の先修：Q-030、先修_合并与裁定 10-18）：このカードを読む前に押さえる核心命題への札（最多 3）。自分のカードが本拠の命題は出さない；核心でない・解決できない id は飛ばす（宽松校验は S1：ix.prereq ができたらそちらを読む）
  // 塊級（#13・S3 塊級規格 v1）：ids0＝explain[].prereq、opt.blk＝塊 id。濾し方は卡片級と同じ（本拠が自分のカード・後ろのカード・核心でない・解決できないは出さない、最多 3）；卡片級と塊級は各々出す（重複の警告は閘門 B16w）
  const ix=App.rx.ix, ce=ix.cards[c.id], lec=ce?ce.lec:null, blk=opt&&opt.blk;
  const pos=function(cid){ const e=ix.cards[cid]; if(!e) return null; const L=ix.lecById[e.lec]; return [ix.lectures.indexOf(L), RX.orderOf(L).indexOf(cid)]; }; // （回の順、回の中の順）
  const me=pos(c.id), before=function(cid){ const p=pos(cid); return !!(p && me) && p[1]>=0 && me[1]>=0 && (p[0]<me[0] || (p[0]===me[0] && p[1]<me[1])); }; // indexOf が -1（順序に無いカード）は「前」と見なさない（CR432c 顺手） // 厳密に前のカードだけ（先修_合并与裁定：先修所在的卡要排在本卡之前；CR432-2）
  const src=(ids0!==undefined?ids0:c.prereq); if(!Array.isArray(src)) return null; // 配列でなければ出さない（例外にしない：CR433-15）
  const mine=RX.cardProps(c), seen={};
  const ids=src.filter(function(pid){ if(typeof pid!=='string' || seen[pid]) return false; seen[pid]=1; const e=ix.props[pid]; if(!e || !e.prop.core) return false; if(mine.indexOf(pid)>=0) return false; // 本卡に挂かる命題（本塊の props も）は先修にしない（規格 §1）；同じ id は一枚だけ
    const home=rxHomeOf(pid); return !!home && home!==c.id && before(home); }).slice(0,3); // 本拠で判る（S6 12-04：落点と同じ一枚。練習・検索・↗ と揃える）
  if(!ids.length) return null;
  const chips=ids.map(function(pid){ const e=ix.props[pid], home=rxHomeOf(pid), other=(e.lec!==lec)?ix.lecById[e.lec]:null, id='rxprq-'+(++rxPrqSeq);
    const kai=other?el('span',{class:'rx-prq-k',id:id+'-k',text:t('rxKaiN').replace('{n}',other.kai)}):null, tx=el('span',{class:'rx-prq-t',id:id+'-t',lang:'ja',text:e.prop.text});
    // 読み上げ名＝動作（画面の言語）＋可視の「核心」・回次・命題（ja）：可視文字を含めないと WCAG 2.5.3（CR432-3）。rxPropRef と同じ組み方
    return el('button',{class:'rx-prq jp','data-prq':pid,title:e.prop.text,'aria-labelledby':id+'-a'+(kai?' '+id+'-k':'')+' '+id+'-t',onclick:function(){ rxGoCard(home,pid,{anchor:'prop',hold:true}); }},[ // 落点＝本拠の行（C-N01 の anchor/hold）。別の回は rxGoCard が描いてから落ちる
      kai, tx, el('span',{class:'rx-prq-a','aria-hidden':'true'}), el('span',{id:id+'-a',hidden:'',lang:App.lang==='zh'?'zh-Hans':'ja',text:t('rxPrereqGo')}) ].filter(Boolean)); });
  return el('div',blk?{class:'rx-prereq rx-prereq-blk','data-explain-prq':blk}:{class:'rx-prereq'},[ el('span',{class:'rx-prq-l jp',text:t('rxPrereq')}) ].concat(chips));
}
/* 命题一行：★（重点徽标）＋「重点」＋「核心」＋命题文；有 triple 时只在按 order 首次出现的卡片里展开三栏，其余处给一条跳转。 */
function rxPropLine(p,opt){
  opt=opt||{};
  const line=el('div',{class:'rx-prop','data-prop':p.id},[
    rxMark(p),
    null, // 「重点」札は外す（S6 11-21：imp>=3＝★★★ と完全に重複。原型で先に）
    null, // 「核心」札も外す（S6 11-22：内部の分類を学生に見せない。一行に ★ 一組だけ）
    el('span',{class:'rx-pt jp',text:p.text})
  ].filter(Boolean));
  if(!p.triple || opt.noTriple) return line;
  if(opt.again) return rxExamK(p)?el('div',{class:'rx-prop-w'},[ line, rxTriExamLine(p) ]):line; // 覚える の二度目以降：文と考試行だけ（rxPL）
  if(RXR){ const tag=String(p.triple.tag||'').toLowerCase(), kids=[line];
    if(opt.examShown && RXR.view!=='mem'){ const k0=opt.noExamLine?null:rxExamK(p); if(k0) kids.push(rxTriExamLine(p)); return el('div',{class:'rx-prop-w rx-pw-list'},kids); } // 読む・学習項目の一覧（#24、S6 12-18）：考試行はカード本文（讲解块の下・框）にも出ているが、一覧にも命題文の真下に一行だけ重ねる（一覧だけ読むと講義の答えが分からない）。框と比較の钮は本文の一つだけ
    const k=opt.noExamLine?null:rxExamK(p), home=!opt.cardId || !RXR.home || RXR.home[p.id]===opt.cardId; // 考試の字がある三栏の命題は、全文の行があれば読む・覚えるとも考試行を露す（S6 12-06 a：exam_lec は框か一行かだけ）。框は本拠のカードだけ // memo（講義の備忘）は二行を出さず比較の入口だけ（方案 4-4：rxExamK が null）
    if(k) kids.push(k.differs && home ? rxKimBox(p,false,{}) : rxTriExamLine(p)); // 覚える の本拠の行でも期末框（読むと同じ形：S6 11-23）
    return el('div',{class:'rx-prop-w'},kids.concat(rxTriTog(p.triple,{pid:p.id,noExam:!!k}))); } // 三栏の命題は一処に一つ「比較」：考試行を露した真下にも（S6 12-04、11-22 の「考試行には出さない」を取り消し）
  const first=rxTriHome(p.id);
  if(first && opt.cardId===first) return el('div',{class:'rx-prop-w'},[ line, rxTriple(p.triple) ]);
  if(first) return el('div',{class:'rx-prop-w'},[ line,
    el('button',{class:'rx-tri-go jp',onclick:function(){ rxGoCard(first,p.id); },text:t('rxTriSee')}) ]);
  return line;
}

function rxTriple(tr,o){
  const ix=App.rx.ix, noEx=!!(o&&o.noExam);
  const refs=(tr.standard_refs||[]).map(function(r){ return ix.refs[r]&&ix.refs[r].short; }).filter(Boolean);
  return el('div',{class:'rx-tri'},[
    el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriLec')}), el('p',{class:'jp',text:tr.lecture||''}) ]),
    el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriStd')}), el('p',{class:'jp',text:tr.standard||''}),
      refs.length?el('div',{class:'rx-refs jp',text:refs.join('・')}):null ].filter(Boolean)),
    noEx?null:el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriExam')}), el('p',{class:'jp'},rxExamKids(tr.exam)) ])
  ].filter(Boolean));
}

function rxGoCard(cardId,propId,opts){ // opts.reveal：遮っていれば解く（検索の落点だけ）。opts.anchor==='prop'：その命題の行を顶栏下約 1/3 に。opts.hold：高亮を利用者が動かすまで（最長約 3 秒）。検索の「本文」落点用（复查 C-N01）。他の呼び手は従来どおりカード頭
  opts=opts||{};
  const ce=App.rx.ix.cards[cardId]; if(!ce) return; if(rxReadTimer) rxReadFlush(); // 跳ぶ前に、読んでいた所を記す
  const here=document.getElementById('rxc-'+cardId);
  if(!here){ renderRxLecture(ce.lec,cardId); }
  if(propId){ const c0=document.getElementById('rxc-'+cardId), H=App.rxHome; // 覚える：このカードでは短い参照なら、本拠のカードの本拠の行へ（方案 2-3）
    if(c0 && !c0.querySelector('[data-prop="'+propId+'"]') && H && H.lec===ce.lec){ const h=H.map[propId];
      if(h && App.rx.ix.cards[h]) cardId=h; } }
  let n=document.getElementById('rxc-'+cardId); if(!n && App.rx.ix.cards[cardId]){ renderRxLecture(App.rx.ix.cards[cardId].lec,cardId); n=document.getElementById('rxc-'+cardId); } // 本拠のカードが別の頁（窄幅の翻頁）：その頁を描いてから（PS18：検索の落点）
  if(!n) return;
  const dt=n.closest('details'); if(dt) dt.open=true; // 発展のカードは畳まれている
  if(propId){ const r0=n.querySelector('[data-prop="'+propId+'"]'), bs=r0&&r0.closest('details.rx-basis'); if(bs) bs.open=true; } // 読む：「根拠を見る」に畳まれていれば開いてから
  if(opts.reveal && n.classList.contains('rx-hidden') && n.__rxHide){ n.__rxHide(false); rxHideSync(); } // 検索の落点（opts.reveal）だけ目標のカードの遮りを解く（覚えた遮りからも外す）。目次・根拠・三栏の跳び先は遮ったまま（复验 N-B：総指揮裁定）
  const rowSel=opts.row || ((opts.anchor==='prop' && propId)?'[data-prop="'+propId+'"]':null), row=rowSel&&n.querySelector(rowSel); // opts.row：カードの中の任意の行（検索の落点：讲解块 [data-explain]。4.3.3 #1）
  if(row) window.scrollBy(0,row.getBoundingClientRect().top-rxRowTarget()); else n.scrollIntoView({block:'start'}); // 行が見つからなければカード頭
  App.rxLand={card:cardId,prop:propId,row:opts.row||null,until:Date.now()+(opts.hold?3000:1600),hold:!!opts.hold}; rxHoldAt(App.rx.ix.cards[cardId].lec,cardId);
  rxMarkLanding(); rxAlignLanding(cardId,row?rowSel:null);
  rxFocusLanding(row||n); // #31：着いた行（無ければカード）へ焦点——鍵盤・読み上げが「どこに来たか」を得る。別の回なら renderRxLecture が h1 に置いた焦点をここで行へ移す
}
function rxFocusLanding(n){ // preventScroll：対位（rxAlignLanding）の位置を動かさない
  if(!n) return;
  const card=n.closest&&n.closest('.rx-card.rx-hidden'); // 「覚える」で遮っているカード（CR433-38 必修 1）：遮った中身（aria-hidden）には焦点を入れず、その場の「答えを見る」鈕（遮った単位 role=button）か、無ければカード頭の「表示する」鈕へ
  let toHead=false;
  if(card && n!==card){ const u=n.closest(RX_UNIT); if(u && u.getAttribute('role')==='button') n=u; else if(!n.closest('[aria-hidden="true"],[inert]')){ /* 行そのものは読み上げ木に残っている（遮りの外）：そのまま行へ */ } else { n=card.querySelector('.rx-card-hd .rx-hide-t')||card; toHead=true; } }
  if(n.closest && n.closest('[aria-hidden="true"],[inert]')) { const c2=n.closest('.rx-card'); n=(c2&&c2.querySelector('.rx-card-hd .rx-hide-t'))||c2||n; toHead=true; } // 念のため：読み上げ木から外れた所へは入れない
  if(!n.hasAttribute('tabindex')){ n.setAttribute('tabindex','-1'); n.setAttribute('data-rxfocus','1'); n.addEventListener('blur',function off(){ n.removeEventListener('blur',off); if(n.getAttribute('data-rxfocus')==='1'){ n.removeAttribute('tabindex'); n.removeAttribute('data-rxfocus'); } }); } // 自分が付けた tabindex は焦点が離れたら外す（Tab 順に残さない）
  if(toHead){ const c=n.closest('.rx-card'); if(rxAlignOff) rxAlignOff(); // 頭へ回退：行への錨（rxAlignLanding）を止めないと 400ms 後の対位が行を 1/3 に引き戻し、焦点の頭が視口の外へ出る（CR433-38c Codex 1）
    if(c && c.id.indexOf('rxc-')===0) rxAlignLanding(c.id.slice(4),null); // 錨を頭に付け替える（カード頭を顶栏の下に、利用者が動くまで保つ）
    const r=n.getBoundingClientRect(), tb=document.querySelector('.topbar'), top=tb?tb.getBoundingClientRect().bottom:0; if(r.top<top || r.bottom>window.innerHeight) n.scrollIntoView({block:'start'}); } // 最初の一回はすぐ合わせる（錨の最初の刻みは 400ms 後）
  try{ n.focus({preventScroll:true}); }catch(e){} }
function rxRowTarget(){ const tb=document.querySelector('.topbar'), b=tb?tb.getBoundingClientRect().bottom:52; return b+(window.innerHeight-b)/3; } // 行の落ち着き先：顶栏の下、残りの高さの 1/3
let rxAlignOff=null, rxAlignPlace=null; // rxAlignPlace：いま合わせ続けている合わせ方（fn のときだけ）
function rxAlignLanding(cardId,rowSel,rootId,lecId,fn){ // fn：合わせ方そのもの（rxAnchorTo・rxContLand：何が動いても同じ行へ） // rootId・lecId：カード以外の根（用語表：rx-gloss） // rowSel：命題の行に合わせる（C-N01）。無ければカード頭 // 着地したカードを「要素」で錨止め：図の非同期読み込み・書き手確定後の描き直し・入場の変形で版面が動くあいだ、顶栏の下へ合わせ直す。
  // 利用者がスクロール・タップ・キーを使うまで（最長 10 秒）錨を保つ：その間に版面が伸び縮みしたら合わせ直す（收尾清单 U-10：数字の y で戻すと押し流されていた）
  if(rxAlignOff) rxAlignOff();
  const view=document.getElementById('view'), t0=Date.now(), evs=['wheel','touchstart','keydown','pointerdown']; // popstate では止めない：切課のときアプリ自身の履歴整理（見張りを外す history.back）が後から届き、新しい落点の対齐まで止めていた（U-10b）
  const ce=cardId?App.rx.ix.cards[cardId]:null, lk=ce?ce.lec:lecId, fk=lk?'rx-lec:'+lk:null, rid=rootId||('rxc-'+cardId); // 合わせ直すのは、この回が最前面の画面のあいだだけ
  let done=false;
  const align=function(){ if(done) return; if(Date.now()-t0>10000){ finish(); return; } // 合わせ続けるのは利用者が動くまで（evs で finish）か落点から 10 秒まで（ここで判る：tick・ResizeObserver・画像の load のどの経路から来ても。CR433-33）。強調の窓（rxLand.until）とは切り離す：利用者が動いていないあいだに遅れて届いた図などで版面が伸びたら、落点を元の位置へ補償する（ブラウザの滚动锚定と同じ。総指揮 10-19 の CR433-11 更正・U10b）。動いたあとに引き戻す「回跳」は evs で止まる
    const fr=viewStack[viewStack.length-1]; if(!fr || fr.key!==fk){ finish(); return; } // 別の画面へ移った：止める（離場層のカードを見つけて新しい画面を動かしていた：N-A）
    if(fn){ if(fn()===false) finish(); return; }
    const n=document.getElementById(rid); if(!n || n.closest('.nav-leave-fwd,.nav-leave-back')) return;
    const r=rowSel&&n.querySelector(rowSel); if(r){ const d=r.getBoundingClientRect().top-rxRowTarget(); if(Math.abs(d)>24) window.scrollBy(0,d); return; }
    const tb=document.querySelector('.topbar'), b=tb?tb.getBoundingClientRect().bottom:52, top=n.getBoundingClientRect().top;
    if(top<b-1 || top>b+48) n.scrollIntoView({block:'start'}); };
  const ro=(typeof ResizeObserver==='function')?new ResizeObserver(function(){ requestAnimationFrame(align); }):null;
  if(ro && view) ro.observe(view);
  const onLoad=function(e){ if(e.target && e.target.tagName==='IMG') requestAnimationFrame(align); };
  document.addEventListener('load',onLoad,true);
  const tick=setInterval(function(){ align(); if(Date.now()-t0>10000) finish(); },400);
  const root=document.documentElement; root.classList.add('rx-aligning'); // 合わせているあいだは、ブラウザ自身の滚动锚定（overflow-anchor）を止める：WebKit が合わせたあとにもう一度押し下げ、rxPlacer が「利用者が動かした」と数えて手を離していた（S6 12-24、12 回に 4 回）
  function finish(){ if(done) return; done=true; root.classList.remove('rx-aligning'); clearInterval(tick); if(ro) ro.disconnect(); document.removeEventListener('load',onLoad,true); evs.forEach(function(ev){ window.removeEventListener(ev,finish,{capture:true}); }); if(rxAlignOff===finish){ rxAlignOff=null; rxAlignPlace=null; } }
  evs.forEach(function(ev){ window.addEventListener(ev,finish,{passive:true,capture:true}); });
  rxAlignOff=finish; rxAlignPlace=fn||null;
}
function rxMarkLanding(){ // 着いたカード（命題）を一瞬示す。直後の描き直し（書き手の交代など）で DOM が替わっても残りの時間だけ付け直す
  const L=App.rxLand; if(!L || Date.now()>=L.until) return;
  const rid=L.gloss!=null?'rx-gloss':'rxc-'+L.card, n=document.getElementById(rid); if(!n) return; // L.gloss：用語表の行への着地（検索：CR433-5）
  if(L.gloss!=null && n.tagName==='DETAILS') n.open=true; // 用語表は畳んで描かれる：描き直しても開いたまま
  const pl=(L.prop&&n.querySelector('[data-prop="'+L.prop+'"]'))||(L.row&&n.querySelector(L.row)), tgt=pl||n, cls=pl?'rx-hl':'rc-flash'; // L.row：讲解块・用語表など命題以外の行（4.3.3 #1）
  tgt.classList.add(cls); setTimeout(function(){ tgt.classList.remove(cls); },Math.max(0,L.until-Date.now()));
  if(pl && L.terms && L.terms.length && typeof rxsMarkIn==='function' && !pl.querySelector('mark')) rxsMarkIn(pl,L.terms); // 検索語の色も描き直しのあとに付け直す
  if(L.hold && !L.holdOn){ L.holdOn=true; const evs=['wheel','touchstart','keydown','pointerdown']; // 保持：利用者が動かした時点で消す（最長は until まで）
    const stop=function(){ evs.forEach(function(ev){ window.removeEventListener(ev,stop,{capture:true}); }); if(App.rxLand!==L) return; L.until=Date.now();
      document.querySelectorAll('#'+rid+' .rx-hl, #'+rid+'.rc-flash').forEach(function(x){ x.classList.remove('rx-hl','rc-flash'); }); };
    evs.forEach(function(ev){ window.addEventListener(ev,stop,{passive:true,capture:true}); }); }
}

/* 目次（U-39 前半・長回 3）：上に固定の四つ（要点・演習・用語・講義以外の資料から）、下にカード名。図・写真は直前のカードの続きなので行を立てない */
function rxIsFig(c){ return !!c && (c.kind==='figure'||c.kind==='photo'); }
function rxCardNo(Lc,cardId){ const ix=App.rx.ix; let n=-1, at=-1; RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card; if(!c) return false; if(!rxIsFig(c)||n<0) n++; if(id!==cardId) return false; at=n; return true; }); return at; } // 回の何枚目か（図・写真は直前のカードと同じ番）。無ければ -1
function rxTocCard(Lc,cardId){ const ix=App.rx.ix; let last=null; RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card; if(!c) return false; if(!rxIsFig(c)||!last) last=id; return id===cardId; }); return last; } // そのカード（図・写真なら直前のカード）
function rxTocTop(Lc){ const ix=App.rx.ix, out=[], sec=function(on,id,label){ if(on) out.push({id:id,label:label}); };
  sec(rxSumItems(Lc).length,'rx-sum',t('rxTocSum')); sec(rxModesFor(Lc).length||RX.qnone(Lc),'rx-prac',t('rxPractice')); sec(RX_FLAGS.glossary!==false&&rxGlossRows(Lc).length,'rx-gloss',t('rxTocGloss'));
  sec(RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card; return !!c && c.kind==='deep'; }),'rx-deep',t('rxDeep')); return out; }
function rxTocRows(Lc){ // どの頁を開いていても、回にあるカードを全部並べる（清单 97）。窄幅（頁送り）：各頁の最初のカードの行の右端に「n/m」
  const ix=App.rx.ix, rows=[], cs=RX.orderOf(Lc).map(function(id){ return ix.cards[id]&&ix.cards[id].card; }).filter(function(c){ return c && c.kind!=='deep'; }), head={}; let of=false;
  if(!readWide()){ const pages=rxPages(Lc,cs); if(pages.length>1) pages.forEach(function(pg,k){ const f=pg.filter(function(id){ return !rxIsFig(ix.cards[id].card); })[0]; if(f) head[f]=(k+1)+'/'+pages.length; }); }
  cs.forEach(function(c,i){ if(rxIsFig(c) && i>0) return;
    if(c.outside_final===true && !of){ of=true; rows.push({card:c.id,label:t('rxOutsideH'),sec:true}); } // 国試向けの補足の節行（009 D-8）：節見出しは別の頁にあり得るので、行き先は節の最初のカード
    rows.push({card:c.id,label:c.title||'',pg:head[c.id]||null}); });
  return rows;
}
function rxTocGo(r){
  const Lc=App.rxTocLec; if(r.card){ rxGoCard(r.card); if(Lc) rxTocHold(Lc,r.card); return; }
  if(!Lc) return;
  if(r.id==='rx-prac'){ rxModeSheet(Lc); return; } // 回の終わりの「この回の演習へ」と同じ：その場で演習の面板（長回 7）
  if(rxReadTimer) rxReadFlush();
  let n=document.getElementById(r.id); if(!n && !readWide()){ renderRxLecture(Lc.id,null,{page:r.id==='rx-deep'?'last':0}); n=document.getElementById(r.id); } // 要点・用語は 1 頁目、発展は末頁
  const dp=r.id==='rx-deep'?RX.orderOf(Lc).filter(function(id){ const c=App.rx.ix.cards[id]; return c && c.card.kind==='deep'; })[0]:null; rxTocHold(Lc,dp||null);
  if(n){ if(n.tagName==='DETAILS') n.open=true; n.scrollIntoView({block:'start'}); if(typeof rxFocusLanding==='function') rxFocusLanding(n); } // 節（要点・発展・用語）へも焦点（#31・CR433-38d で確定）
}
function rxTocHead(Lc,cls,pick){ // 目次の頭：読んでいた所へ戻る一行（跳んで来ているときだけ）と四つの钮。手机の面板（rx-toc）と宽屏の左（rx-stoc）で同じもの
  const back=el('button',{class:cls+'-back jp',onclick:function(){ pick(function(){ rxBackGo(Lc); }); }},[ el('span',{class:'rx-tb-l',text:t('rxTocBack')}), el('span',{class:'rx-tb-t'}) ]);
  back.__sync=function(){ const a=rxBackInfo(Lc), c=a&&App.rx.ix.cards[rxTocCard(Lc,a.c)]; back.style.display=a?'':'none'; if(a){ const s=(c&&c.card.title)||'', n=back.querySelector('.rx-tb-t'); if(n.textContent!==s) n.textContent=s; } }; back.__sync();
  const qs=rxTocTop(Lc).map(function(r){ return el('button',{class:cls+'-q jp','data-target':r.id,text:r.label,onclick:function(){ pick(function(){ rxTocGo(r); },r); }}); });
  return el('div',{class:cls+'-top'},[ back, qs.length?el('div',{class:'rx-tq'+(qs.length===3?' rx-tq3':'')},qs):null ].filter(Boolean)); }
function rxOpenToc(Lc){
  if(rxReadTimer) rxReadFlush();
  const rows=rxTocRows(Lc), cur=rxCurUpdate(), curId=cur&&cur.card?rxTocCard(Lc,cur.card):null; // 今読んでいるカード：続き読みの錨と同じ取り方（009 D-2）。図・写真なら直前のカード
  let on=null;
  const kids=rows.map(function(r){
    const b=el('button',{class:'rx-toc-i jp'+(r.sec?' rx-toc-sec':''),'data-target':'rxc-'+r.card,onclick:function(){ closeModal(false,{noReturn:true}); rxTocGo(r); }},r.pg?[ el('span',{class:'rx-toc-t'},rxPhraseKids(r.label,true)), el('span',{class:'rx-toc-pg','aria-hidden':'true',text:r.pg}) ]:rxPhraseKids(r.label,true)); // noReturn：着地先（カード／節）に置いた焦点を #tocBtn へ戻さない（#31・S4 実測） // data-target：左目次（rxSideToc）と同じ印（契約が押した項の目標を直接読む）
    if(!r.sec && r.card===curId){ b.classList.add('on'); b.setAttribute('aria-current','location'); on=b; }
    return b; });
  const box=el('div',{class:'rx-toc'},kids);
  const head=rxTocHead(Lc,'rx-toc',function(go,r){ closeModal(false,{noReturn:true}); if(r && r.id==='rx-prac'){ const tb=document.getElementById('tocBtn'); if(tb) tb.focus({preventScroll:true}); } go(); }); // 演習の面板は、閉じたら顶栏の「目次」へ焦点を返す
  openModal(modalShell(t('rdrToc'),[ head, box ]));
  if(on) box.scrollTop=Math.max(0,on.offsetTop-(box.clientHeight-on.offsetHeight)/2); // 今のカードを面板の見える範囲の中ほどへ
}
/* 宽屏の左目次（≥1200 で表示・sticky）：読んでいる所を追って強調（scrollspy：U-39 後半の样张） */
function rxSideToc(Lc,mainCol){
  const rows=rxTocRows(Lc);
  const list=el('div',{class:'rx-stoc-l'},rows.map(function(r){ // 条目は最大 2 行で省略（総指挥 2026-10-12）。全名はマウスなら title、タッチなら長押しで一時的に全部出す
    const b=el('button',{class:'rx-stoc-i jp'+(r.sec?' rx-stoc-sec':''),'data-target':'rxc-'+r.card,title:r.label,onclick:function(e){ if(b._lp){ b._lp=false; e.preventDefault(); return; } rxTocGo(r); }},[
      el('span',{class:'rx-stoc-t'},rxPhraseKids(r.label,true)) ]); // 折り所はカード名と同じ（清单 137）。それで二行に入らない条目は rxSideTocFit が字のままに戻す
    let tm=null;
    b.addEventListener('pointerdown',function(e){ if(e.pointerType!=='touch') return; tm=setTimeout(function(){ tm=null; b._lp=true; b.classList.add('full'); setTimeout(function(){ b.classList.remove('full'); },2500); },500); });
    ['pointerup','pointerleave','pointercancel'].forEach(function(ev){ b.addEventListener(ev,function(){ if(tm){ clearTimeout(tm); tm=null; } }); });
    b.addEventListener('contextmenu',function(e){ if(b._lp) e.preventDefault(); });
    return b; }));
  return el('nav',{class:'rx-stoc','aria-label':t('rdrToc')},[ el('div',{class:'rx-stoc-in'},[ el('div',{class:'rx-stoc-h jp',text:t('rdrToc')}), rxTocHead(Lc,'rx-stoc',function(go){ go(); }), list ]) ]);
}
function rxSideTocFit(page){ const L=[].filter.call(page.querySelectorAll('.rx-stoc-t'),function(n){ return n.scrollHeight>n.clientHeight+2; }); L.forEach(function(n){ n.classList.add('rx-raw'); n.textContent=n.textContent; }); } // 語で折ると二行を超える条目だけ、字の間で折って入るだけ入れる
let rxSpyRaf=0;
function rxSpy(){
  if(rxSpyRaf) return;
  rxSpyRaf=requestAnimationFrame(function(){ rxSpyRaf=0;
    rxSumCount(document.querySelector('#view #rx-sum.is-open'));
    const nav=document.querySelector('#view .rx-stoc'); if(!nav || !nav.offsetParent) return;
    const bk=nav.querySelector('.rx-stoc-back'); if(bk) bk.__sync();
    const items=[].slice.call(nav.querySelectorAll('.rx-stoc-q:not([data-target="rx-prac"]),.rx-stoc-i')), line=(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h'))||52)+96; // 四つの钮のうち演習は場所ではないので除く
    let cur=null, ct=-Infinity;
    items.forEach(function(b){ const n=document.getElementById(b.dataset.target), y=(n && n.offsetParent)?n.getBoundingClientRect().top:Infinity; if(y<=line && y>=ct){ cur=b; ct=y; } }); // 钮の並びは頁の並びと違う：判定線より上でいちばん下にある物
    const L=App.rxLand; if(L && Date.now()<L.until){ const lb=items.filter(function(b){ return b.dataset.target===('rxc-'+L.card); })[0]; if(lb) cur=lb; } // 落点の強調中は落点のカードを今の項目に（命題行を 1/3 に置くと、卡頭が判定線より下に残って上のカードを指していた：复验 N-C）
    if(!cur) cur=items[0];
    items.forEach(function(b){ const on=(b===cur); b.classList.toggle('on',on); if(on) b.setAttribute('aria-current','location'); else b.removeAttribute('aria-current'); });
    const box=nav.querySelector('.rx-stoc-in'); if(cur && box && cur.classList.contains('rx-stoc-i')){ const br=box.getBoundingClientRect(), cr=cur.getBoundingClientRect(), hd=nav.querySelector('.rx-stoc-top'), up=40+(hd?hd.offsetHeight:0); // 頭の四つは目次の中で上に貼り付く：その下に
      if(cr.top<br.top+up) box.scrollTop-=(br.top+up-cr.top); else if(cr.bottom>br.bottom-40) box.scrollTop+=(cr.bottom-br.bottom+40); }
  });
}
window.addEventListener('scroll',rxSpy,{passive:true});
/* 宽屏の右辅助栏（≥1440 で表示・sticky）：この回の掌握度・演習・今日の復習。演習は本文側を隠してこちらだけにする（同じものを二度見せない） */
function rxRail(Lc){
  const m=RX.mastery(Lc,lsGet(nk('rx:sched'),null)), tot=Math.max(1,m.mastered+m.learning+m.new);
  const seg=function(cls,n){ return el('i',{class:cls,style:'flex-grow:'+n+';flex-basis:'+(n?'0':'0')}); };
  const kids=(m.mastered+m.learning+m.new)?[ el('div',{class:'rx-rail-card'},[ el('p',{class:'rx-rail-m jp'},rxMasteryKids(Lc)),
    el('div',{class:'rx-rail-bar','aria-hidden':'true'},[ seg('ma',m.mastered), seg('le',m.learning), seg('ne',m.new||(tot===1?1:0)) ]) ]) ]:[]; // 011 Q-4：数える命題が 0 の回は進度の卡を出さない
  const prac=rxPracticeBar(Lc); if(prac){ prac.classList.add('rx-prac-rail'); kids.push(prac); }
  const q=rxQueue();
  kids.push(rxReviewNode(q));
  return el('aside',{class:'rx-rail','aria-label':t('rxPractice')},[ el('div',{class:'rx-rail-in'},kids) ]);
}
/* 読んだ所（長回 1・3、清单 50）：回ごとに、読んでいるカードとその中の位置を覚える（書き手だけ・間引き）。どこから開いてもその回の続きから。
 * 鍵は rx:read のまま：{lec,card,off, at:{回:{c,off,s}}}。lec・card・off＝首页の「続きから読む」（旧版も読む）。at＝各回の分（s＝要点を何件目まで見たか）。読むときに一件ずつ確かめ、合わない分は無いものとする。 */
let rxReadTimer=null;
function rxLine(){ // 読む線：顶栏（「このコースは別のタブ…」の帯が出ていればその帯）の 8px 下
  const tb=document.querySelector('.topbar'), wb=document.body.classList.contains('writer-ro')?document.getElementById('writerBanner'):null;
  return Math.max(tb?tb.getBoundingClientRect().bottom:52, wb?wb.getBoundingClientRect().bottom:0)+8; }
function rxCurUpdate(){ // 今の錨（上端線に 24px 以上かかっているカード＋相対位置）を同期で記す：幅の境界をまたぐとき（rxRelayout）に使う。幅が変わる前の記録は rxCurPrev に残す（WebKit は視口が変わった時点で scrollY が戻り、その滚り事件で新しい幅の記録が入るため）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg) return null;
  const top=(parseFloat(getComputedStyle(document.body).paddingTop)||52)+8;
  const card=Array.prototype.find.call(pg.querySelectorAll('.rx-card'),function(c){ return c.getBoundingClientRect().bottom>top+24; });
  const cur={lec:pg.getAttribute('data-lec'),card:card?card.id.replace(/^rxc-/,''):null,off:card?Math.round(top-card.getBoundingClientRect().top):0,w:innerWidth,t:Date.now()};
  if(App.rxCur && App.rxCur.w!==innerWidth) App.rxCurPrev=App.rxCur; App.rxCur=cur; return cur;
}
function rxReadSave(){
  const cur=rxCurUpdate(); if(!cur) return; // 錨は毎回（CR432-6：速い滚りの直後に境界をまたいでも古い錨を使わない）
  if(rxReadTimer) return;
  rxReadTimer=setTimeout(rxReadFlush,600); // 持久化だけ節流
}
function rxLeave(){ if(document.querySelector('#view .rx-lecture[data-lec]')) rxReadFlush(); } // 画面を離れる・後ろへ回る：間引きを待たずに記す
function rxReadAll(){ const r=lsGet(nk('rx:read'),null); return (r && typeof r==='object' && !Array.isArray(r))?r:{}; }
function rxAtOf(id,all){ // all：読んである rx:read（まとめて確かめるとき）。 // その回の記録：{c?,off?,s?}。カードが今もこの回にあること・数が範囲にあることを確かめる（書き直しで番号が変わった回は初めから）
  const ix=App.rx.ix, Lc=ix.lecById[id], r=all||rxReadAll(), out={}; if(!Lc) return out;
  const at=(r.at && typeof r.at==='object')?r.at:null, e=at?at[id]:(r.lec===id?{c:r.card,off:r.off}:null); if(!e || typeof e!=='object') return out; // at の無い旧版の記録：最後に読んだ回の分だけ引き継ぐ
  if(typeof e.c==='string' && rxCardNo(Lc,e.c)>0){ out.c=e.c; out.off=(Number.isFinite(e.off) && Math.abs(e.off)<30000)?Math.round(e.off):0; }
  if(Number.isInteger(e.s) && e.s>3 && e.s<rxSumItems(Lc).length) out.s=e.s; return out; }
function rxHoldAt(lecId,cardId,n){ const Lc=App.rx.ix.lecById[lecId]; if(Lc) App.rxHold={lec:lecId,i:cardId?Math.max(0,rxCardNo(Lc,cardId)):0,n:n||2}; } // 検索・根拠・概念・目次・「最初から読む」で跳んだ：そこから下へ二枚読むか「次へ」を押すまで、読んだ所を書き換えない（一枚確かめに来ただけで、読んでいた所を失わない）
function rxTocHold(Lc,cardId){ if(rxAtOf(Lc.id).c) rxHoldAt(Lc.id,cardId,cardId?1:2); else App.rxHold=null; } // 目次で跳ぶのは、たいていそこを読みに行くとき：次のカードまで読み進めたら書き換える。この回にまだ記録が無ければ（初めて・前に読み終えた）、失うものが無いのでふだんどおり記す（清单 164）
function rxReadFlush(){
  clearTimeout(rxReadTimer); rxReadTimer=null;
  if(typeof replacingData!=='undefined' && replacingData) return; // 取り込み・全消去のあと：再読み込みの前に古い所を書き戻さない（読本の readerPersistNow と同じ約束）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || !isRxCourse() || !writerOk) return;
  const c=rxCurUpdate(), ix=App.rx.ix, Lc=c&&ix.lecById[c.lec]; if(!Lc) return;
  const old=rxReadAll(), at={}; ix.lectures.forEach(function(L){ const a=rxAtOf(L.id,old); if(a.c||a.s) at[L.id]=a; }); // 合わない分はここで落ちる
  const e=at[c.lec]||{}, out={lec:old.lec,card:old.card,off:old.off}, i=rxCardNo(Lc,c.card), s=rxSumSeen(pg.querySelector('#rx-sum.is-open'));
  if(s!=null){ if(s>3 && s<rxSumItems(Lc).length) e.s=s; else delete e.s; } // 終わりまで見たら、次は初めから
  let H=App.rxHold&&App.rxHold.lec===c.lec?App.rxHold:null;
  if(H){ if(i>=0 && i<=H.i-2) H.i=i; else if(i>=H.i+(H.n||2)) H=App.rxHold=null; } // 二枚より上へ戻って読みはじめたら、そこから数え直す
  if(!H){ const head=!c.card || (i<=0 && c.off<=0 && !((App.rxPage||{})[c.lec]>0)), end=pg.querySelector('.rx-next .btn');
    out.lec=c.lec; out.card=head?null:c.card; out.off=c.off;
    if(end && end.getBoundingClientRect().bottom<=innerHeight+1){ delete e.c; delete e.off; App.rxHold={lec:c.lec,i:Math.max(0,i),n:2}; } // 回の終わりの钮が見えた＝読み終えた：次に開くときは初めから。首页の「続きから読む」はこの所のまま
    else if(i<=0){ delete e.c; delete e.off; } else { e.c=c.card; e.off=c.off; } }
  if(e.c||e.s) at[c.lec]=e; else delete at[c.lec];
  if(out.lec) lsSet(nk('rx:read'),Object.assign(out,{at:at})); else if(Object.keys(at).length) lsSet(nk('rx:read'),{lec:null,card:null,off:0,at:at});
}
window.addEventListener('scroll',rxReadSave,{passive:true});
function rxOpenLec(id){ // 回を開く（回一覧・「次の回へ」・演習の面板・検索の回名・しおり）：前に読んだカードの頭から、無ければ頁の頭から
  const a=rxAtOf(id); if(a.c) renderRxLecture(id,a.c,{cont:true}); else renderRxLecture(id,null,{fast:true,page:0}); App.rxHold=null; }
function rxResume(rd){ // 首页の「続きから読む」
  const Lc=App.rx.ix.lecById[rd.lec], ok=!!rd.card && rxCardNo(Lc,rd.card)>=0; if(ok) renderRxLecture(rd.lec,rd.card,{cont:true}); else renderRxLecture(rd.lec,null,{fast:true,page:0}); App.rxHold=null; }
function rxContRow(Lc){ // 前に読んだカードのすぐ上の一行。本文と一緒に流れる（浮かせない・時間で消さない）
  return el('div',{class:'rx-cont jp',role:'group','aria-label':t('rxContLb')},[ el('span',{class:'rx-cont-l',text:t('rxContLb')}),
    el('button',{class:'rx-cont-b',text:t('rxContTop'),onclick:function(){ rxFromTop(Lc); }}), el('button',{class:'rx-cont-b',text:t('rxThisPrac'),onclick:function(){ rxModeSheet(Lc); }}) ]); }
function rxPlacer(gap){ // gap()＝目標との差（px、無ければ null）。呼ぶたびに合わせる。版面が変わっていないのに位置だけ動いていれば誰かが動かした：false（合わせ続けるのをやめる）。頁が一時短くなって下端まで戻されたのは、動かしたうちに入れない。はじめて合わせてから一秒のあいだの動きも数えない：Safari は表が縦に組まれる前の古い頁の高さで位置を挟み直すことがある（清单 140）。指・ホイール・鍵盤は rxAlignLanding が別に見ているので、すぐやめられる
  let ly=null, ld=null, t0=0; const f=function(){ const g=gap(); if(g==null) return; const y=window.scrollY, d=g+y; if(ly==null) t0=performance.now(); if(ly!=null && performance.now()-t0>1000 && Math.abs(d-ld)<1 && Math.abs(y-ly)>=2 && !(y<ly && y>=document.documentElement.scrollHeight-window.innerHeight-2)) return false; if(Math.abs(g)>=1) window.scrollBy(0,g); ly=window.scrollY; ld=d; };
  f.again=function(){ if(gap()==null) return false; ly=ld=null; f(); return true; }; return f; } // again：頁を描き直した直後に同じ所へ（描き直しで動いた分を「誰かが動かした」と数えない）。目標がもう無ければ false
function rxContLand(lecId){ // 描いたのと同じ一続きの処理の中で、その行を顶栏のすぐ下へ（頁の頭が先に見えない）。遅れて届く図で版面が動いても、利用者が動かすまで保つ
  const q=function(){ return document.querySelector('#view .rx-cont'); }, n=q(); if(!n) return; const dt=n.closest('details'); if(dt) dt.open=true;
  const place=rxPlacer(function(){ const m=q(); return m?m.getBoundingClientRect().top-rxLine():null; });
  place(); rxAlignLanding(null,null,null,lecId,place); rxFocusLanding(n); }
function rxFromTop(Lc){ if(rxReadTimer) rxReadFlush(); renderRxLecture(Lc.id,null,{fast:true,page:0}); rxHoldAt(Lc.id,null); window.scrollTo(0,0); const h=document.querySelector('#view .rx-lecture h1'); if(h) rxFocusLanding(h); } // 押し間違えても、読んでいた所は目次の一行から戻れる
function rxBackInfo(Lc){ const H=App.rxHold; if(!writerOk || !H || H.lec!==Lc.id) return null; const a=rxAtOf(Lc.id), c=App.rxCur; return (a.c && !(c && c.lec===Lc.id && c.card===a.c))?a:null; } // 跳んで来ていて、覚えている所と今の所が違うときだけ
function rxBackGo(Lc){ // 目次の「読んでいたところに戻る」：同じ行へ
  const a=rxAtOf(Lc.id); if(!a.c) return; if(!document.getElementById('rxc-'+a.c)) renderRxLecture(Lc.id,null,{page:rxPageOf(Lc,a.c)}); App.rxHold=null;
  const n=document.getElementById('rxc-'+a.c); if(!n) return; App.rxLand={card:a.c,prop:null,row:null,until:Date.now()+1600,hold:false}; rxMarkLanding();
  rxAnchorTo({r:'rxc-'+a.c,e:-1,d:-Math.min(a.off,Math.max(0,n.getBoundingClientRect().height-40))},true); rxFocusLanding(n); }
/* 画面の行：線にかかっている一番上の部品（根＝カード・要点・用語表・終わりの钮、その中の何番目か）と線からの距り。画素の位置と違い、上の高さが変わっても（図・「前に読んでいたところ」の行・開いた要点）同じ行に戻せる */
const RX_AN_ROOT='.rx-card,#rx-gloss,#rx-sum,.rx-next', RX_AN_IN='h2,h3,p,li,tr,figure,.rx-explain,.rx-f-l,.rx-sum-i,.rx-prop,.rx-tri1,.rx-kim-l,.rx-basis>summary';
function rxInSum(d,x){ const s=d.querySelector(':scope>summary'); return !!s && s.contains(x); } // 畳みの見出しの行（閉じていても見えている）
function rxAnchor(){ const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg) return null; const ln=rxLine(), on=function(x){ if(!x.getClientRects().length) return false; for(let p=x.parentElement;p && p!==pg;p=p.parentElement) if(p.tagName==='DETAILS' && !p.open && !rxInSum(p,x)) return false; return true; }; // 閉じた畳みの中の行は、見えなくても矩形を持つことがある
  const root=[].filter.call(pg.querySelectorAll(RX_AN_ROOT),function(x){ return on(x) && x.getBoundingClientRect().bottom>ln; })[0]; if(!root) return null;
  const id=root.id||'rx-next', d0=Math.round(root.getBoundingClientRect().top-ln); if(d0>=0) return {r:id,e:-1,d:d0};
  const ks=root.querySelectorAll(RX_AN_IN); for(let i=0;i<ks.length;i++){ if(ks[i].closest('.rx-sum-bar') || !on(ks[i])) continue; const b=ks[i].getBoundingClientRect(); if(b.bottom>ln) return {r:id,e:i,d:Math.round(b.top-ln)}; } // 貼り付いた見出し（.rx-sum-bar）は常に線の所にあるので除く
  return {r:id,e:-1,d:d0}; }
function rxAnchorTo(a,keep){ // その行を元の所へ。keep：利用者が動かすまで合わせ続ける。無ければ false
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || !a || typeof a.r!=='string' || !Number.isFinite(a.d)) return false;
  const find=function(){ const m=document.querySelector('#view .rx-lec-main'), root=!m?null:a.r==='rx-next'?m.querySelector('.rx-next'):document.getElementById(a.r); if(!root || !m.contains(root)) return null; return (a.e>=0 && root.querySelectorAll(RX_AN_IN)[a.e]) || root; };
  const n=find(); if(!n) return false; if(n.classList.contains('rx-sum-x')){ const sb=n.closest('.rx-sum'); if(sb && sb.__open) sb.__open(true); }
  for(let p=n.parentElement;p && p!==pg;p=p.parentElement) if(p.tagName==='DETAILS' && !rxInSum(p,n)) p.open=true; // 畳みの中を読んでいた：開いて戻す（見出しの行を読んでいたなら閉じたまま）
  const place=rxPlacer(function(){ const x=find(); return x && x.getClientRects().length?x.getBoundingClientRect().top-rxLine()-a.d:null; });
  place(); if(keep) rxAlignLanding(null,null,null,pg.getAttribute('data-lec'),place); return true; }
function rxAnchorKeep(a){ // その場で描き直したあと（書き手になった・過去問が開いた・言語）。描いた時点では図がまだ入っていない＝一度合わせただけでは上の図の高さの分だけずれるので、利用者が動かすまで合わせ続ける
  if(rxAlignPlace && rxAlignPlace.again && rxAlignPlace.again()) return true; // 前の合わせがまだ続いている：いま量った行は途中の位置のことがあるので、元の行へ合わせ直す
  return rxAnchorTo(a,!rxAlignOff || !!rxAlignPlace); } // カード・命題への着地の途中：その合わせが自分で続く
function rxFrameState(id){ // この画面の一組：頁・行・跳んで来た印・開いている要点と用語表・読む／覚える（戻る・再読み込みで使う）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || pg.getAttribute('data-lec')!==id) return null; const H=App.rxHold;
  return {lec:id,p:(App.rxPage||{})[id]||0,a:rxAnchor(),h:H&&H.lec===id?H.i:null,hn:H&&H.lec===id?H.n:null,s:App.rxSumOpen===id,g:App.rxGlossOpen===id,v:pg.classList.contains('rx-v-mem')?'mem':'read'}; }
function rxFrameSet(x){ App.rxCont=null; App.rxHold=Number.isInteger(x.h)?{lec:x.lec,i:x.h,n:x.hn===1?1:2}:null; App.rxSumOpen=x.s?x.lec:null; if(x.g) App.rxGlossOpen=x.lec; }
function rxReopen(id,x){ // 再読み込み・「進む」：同じ頁の同じ行へ。「前に読んでいたところ」の行は出さない（学生は離れていない）
  const ix=App.rx.ix, Lc=ix.lecById[id], cid=x.a && typeof x.a.r==='string' && x.a.r.indexOf('rxc-')===0?x.a.r.slice(4):null; rxFrameSet(Object.assign({},x,{lec:id}));
  if((x.v==='read'||x.v==='mem') && x.v!==rxViewOf(Lc)) App.rxViewTmp={lec:id,view:x.v}; // 検索で一時だけ「読む」を開いていた
  renderRxLecture(id,null,{page:cid && rxCardNo(Lc,cid)>=0?rxPageOf(Lc,cid):(Number.isInteger(x.p)?x.p:0),keep:true}); if(x.a) rxAnchorTo(x.a,true); }
/* 要点・用語表（長回 2）：開いているあいだ見出しの行が顶栏の下に貼り付く（CSS） */
function rxBlockHead(n,shut){ const up=function(){ const d=n.getBoundingClientRect().top-rxLine(); if(d<0) window.scrollTo(window.scrollX,window.scrollY+d); }; up(); shut(); up(); } // 閉じて、頭が線より上に隠れていれば頭まで戻す。先に送ってから閉じる：閉じると頁が短くなり、頁の下端より下にいるとブラウザが後から位置を挟み直して、頁の頭まで飛ぶことがある
function rxSumSeen(box){ // 開いている要点の、何件目まで画面に出たか。閉じている・まだ下にある：null
  if(!box) return null; const rs=box.querySelectorAll('.rx-sum-i'); if(!rs.length || box.getBoundingClientRect().top>=innerHeight) return null; let n=0; for(;n<rs.length && rs[n].getBoundingClientRect().bottom<=innerHeight+1;) n++; return Math.max(1,n); }
function rxSumCount(box){ const n=rxSumSeen(box), c=n==null?null:box.querySelector('.rx-bar-n'); if(!c) return; const s=n+'／'+box.querySelectorAll('.rx-sum-i').length; if(c.textContent!==s) c.textContent=s; }
/* 本文の用語（長回 4）：用語表にある語に、カードごとに初めて出た所だけ細い点線。押すとその行のすぐ下（入らなければ上）に意味。直接読む字（解説・欄の字・「講義以外の資料から」の文）だけで、畳んだ学習項目・表・図・「覚える」・演習には付けない */
const RX_GW_IN='.rx-explain,.rx-f-tx,.rx-blk>p,.rx-basis-dev .rx-pt';
function rxGwKind(ch){ return !ch?'':/[\u3400-\u9FFF々〆]/.test(ch)?'k':/[ァ-ヺー]/.test(ch)?'a':/[A-Za-z0-9\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/.test(ch)?'l':''; } // 字の種類。隣が同じ種類なら長い語の一部とみて付けない（「誤嚥性肺炎」の「誤嚥」）。平仮名は助詞が続くので見ない
function rxGwMatcher(Lc){ if(RX_FLAGS.glossary===false) return null; const map={}, ts=[]; rxGlossRows(Lc).forEach(function(g){ if(!Object.prototype.hasOwnProperty.call(map,g.term)){ map[g.term]=g; ts.push(g.term); } }); if(!ts.length) return null;
  ts.sort(function(a,b){ return b.length-a.length; }); return {map:map,re:new RegExp(ts.map(function(x){ return x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }).join('|'),'g')}; } // 長い語から
function rxGwMark(card,G){ const seen={};
  [].forEach.call(card.querySelectorAll(RX_GW_IN),function(p){ if(p.closest('details,table')) return; // このカードはまだ頁に入っていない：ここで見つかる details はカードの中の畳みだけ
    const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT), list=[]; while(w.nextNode()) list.push(w.currentNode);
    list.forEach(function(n){ const s=n.nodeValue, re=G.re, f=document.createDocumentFragment(); let c=0, m; re.lastIndex=0;
      while((m=re.exec(s))){ const x=m[0], i=m.index, j=i+x.length, a=rxGwKind(x.charAt(0)), z=rxGwKind(x.charAt(x.length-1));
        if((a && rxGwKind(s.charAt(i-1))===a) || (z && rxGwKind(s.charAt(j))===z)){ re.lastIndex=i+1; continue; }
        if(Object.prototype.hasOwnProperty.call(seen,x)) continue; seen[x]=1;
        if(i>c) f.appendChild(document.createTextNode(s.slice(c,i))); f.appendChild(el('span',{class:'rx-gw',role:'button',tabindex:'0','aria-expanded':'false',text:x})); c=j; } // button 要素は行の途中で折れない（長い語が丸ごと次の行へ落ちる）ので span
      if(!c) return; if(c<s.length) f.appendChild(document.createTextNode(s.slice(c))); n.parentNode.replaceChild(f,n); }); }); }
let rxGpOff=null; // 開いている意味を閉じる関数（同時に一つだけ）
function rxGpClose(){ if(rxGpOff) rxGpOff(); }
function rxGpOpen(main,w,g,pt){ rxGpClose(); const host=main.querySelector('.rx-gp-live'), card=w.closest('.rx-card'); if(!host || !card || !g) return;
  const box=el('div',{class:'rx-gp jp'},[ el('p',{class:'rx-gp-h'},[ el('b',{text:g.term}), g.yomi?el('span',{class:'rx-gp-y',text:g.yomi}):null ].filter(Boolean)), el('p',{class:'rx-gp-g',text:g.gloss}), g.note?el('p',{class:'rx-gp-n',text:g.note}):null ].filter(Boolean)); host.appendChild(box);
  const rs=[].slice.call(w.getClientRects()), r=(pt && rs.filter(function(q){ return pt.y>=q.top-8 && pt.y<=q.bottom+8 && pt.x>=q.left-10 && pt.x<=q.right+10; })[0]) || rs[0], m=main.getBoundingClientRect(), k=card.getBoundingClientRect(), bw=box.offsetWidth, bh=box.offsetHeight; // 二行にまたがる語は押した側の行
  const lo=r.bottom+6, hi=r.top-6-bh, y=(lo+bh>innerHeight-8 && hi>=rxLine()-4)?hi:lo; box.style.left=Math.round(Math.max(k.left,Math.min(r.left-14,k.right-bw))-m.left)+'px'; box.style.top=Math.round(y-m.top)+'px';
  w.setAttribute('aria-expanded','true'); w.classList.add('on'); const W=innerWidth;
  const key=function(e){ if(!w.isConnected){ off(); return; } if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); off(); w.focus({preventScroll:true}); } }, out=function(e){ if(!main.contains(e.target)) off(); }, rs2=function(){ if(innerWidth!==W) off(); }; // 高さだけの変化（iPhone の網址欄）では閉じない
  const off=function(){ if(rxGpOff!==off) return; rxGpOff=null; box.remove(); w.setAttribute('aria-expanded','false'); w.classList.remove('on'); document.removeEventListener('keydown',key,true); document.removeEventListener('click',out,true); window.removeEventListener('resize',rs2); };
  rxGpOff=off; document.addEventListener('keydown',key,true); document.addEventListener('click',out,true); window.addEventListener('resize',rs2); }
function rxGwBind(main,G){ let cur=null; // 押せる高さは行いっぱい（字の上下 6px・左右 8px まで）。段の一行目では字のすぐ上が段の外になるので、カードの中で探す
  const near=function(e){ const p=e.target.closest('.rx-card'); return !p?null:[].filter.call(p.querySelectorAll('.rx-gw'),function(w){ return [].some.call(w.getClientRects(),function(q){ return e.clientY>=q.top-6 && e.clientY<=q.bottom+6 && e.clientX>=q.left-8 && e.clientX<=q.right+8; }); })[0]||null; };
  const go=function(w,pt){ const again=rxGpOff && cur===w; rxGpClose(); cur=null; if(w && !again){ rxGpOpen(main,w,G.map[w.textContent],pt); cur=w; } };
  main.addEventListener('click',function(e){ if(e.target.closest('.rx-gp')) return; const w=e.target.closest('.rx-gw')||(e.target.closest('button,a,summary,input,[role="button"]')?null:near(e)), sel=window.getSelection&&window.getSelection(); go(w && sel && !sel.isCollapsed?null:w,{x:e.clientX,y:e.clientY}); }); // 字を選んでいる最中は開かない
  main.addEventListener('keydown',function(e){ const w=e.target.classList&&e.target.classList.contains('rx-gw')?e.target:null; if(w && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); go(w,null); } }); }

/* ---------- カード ---------- */
function rxFLabel(l){ l=l||''; const m=/^発展(?:\s*[：:]\s*([\s\S]*))?$/.exec(l); if(!m) return l; return m[1]?t('rxDeep')+'：'+m[1]:t('rxDeep'); } // 栏名の「発展：」前缀は界面の字（rxDeep「講義以外の資料から」）に替えて画く：字を変えるのは界面だけ、データは触らない（快审第七十六批第 5 条・S6 12-04）
function rxCardH3(c){ return el('h3',{class:'jp'},rxPhraseKids(c.title||'',true).concat([ c.outside_final===true?el('span',{class:'rx-of-tag',text:t('rxDeep')}):null ])); } // 折り所は回名と同じ（rxPhraseKids：語の中で割らない・行を均す。小改清单 117）。期末範囲外のカード（009 D-8）：標題の文字の後ろに小標。小標自体は折り返さず、入りきらなければ小標ごと次の行頭へ（標題の末尾と絡めない：S6 11-17）
function rxSymRow(c){ return (c.symptoms && c.symptoms.length)?el('div',{class:'rx-f rx-sym'},[ el('div',{class:'rx-f-l jp'+(c.symptom_name?' rx-sym-l':''),'data-s':c.symptom_name?t('rxSymLabel'):null},[ el('span',{},[ c.symptom_name?tf('rxSymOf',{x:c.symptom_name}).slice(0,-t('rxSymLabel').length):null, el('span',{class:'rx-nb',text:t('rxSymLabel')}) ].filter(Boolean)) ]), el('div',{class:'rx-f-b'},[ el('p',{class:'rx-f-tx jp',text:c.symptoms.join('・')}) ]) ]):null; } // 病名のカードの最後の行：欄と同じ形で名目をつける（名目が無いと、前の段落の切れ端に見えた）。「答えを隠す」でも欄と同じく名目だけ残る（清单 138）。データに病名（symptom_name）があれば名目に入れる：前の段落がほかの病気の話で終わると、その病気の症状に読めた（清单 142）。「主な症状」は途中で折らない：Mac で名目が左の列に来ると「主な症｜状」と折れた（清单 148）。隠しているあいだは病名を外して「主な症状」だけ（.rx-sym-l、清单 153：思い出す語が病名そのものだった）
function rxCard(c){
  if(RXR && RXR.view==='read') return rxCardRead(c);
  const ix=App.rx.ix, opt={cardId:c.id};
  const head=el('div',{class:'rx-card-hd'},[ rxCardH3(c) ]);
  const body=el('div',{class:'rx-card-bd'});
  const card=el('article',{class:'rx-card rx-k-'+c.kind,id:'rxc-'+c.id},[head,body]);
  const P=function(pid){ return rxPL(pid,c.id,opt); }, G=rxGroups(c);
  const pr=rxPrereqRow(c); if(pr) body.appendChild(pr); // 先に確認（卡片級の先修）はカード本文の頭
  if(c.names) body.appendChild(el('p',{class:'rx-names jp',text:c.names}));
  let sy=rxSymRow(c); // 症状の行は「講義以外の資料から」の栏の前（清单 142）。その栏が無ければ栏の最後
  G.forEach(function(g){ if(g.tail) return; if(sy && g.dev){ body.appendChild(sy); sy=null; } const f=g.f, lines=g.props.map(P).filter(Boolean);
    if(f){ (f.variants||[]).forEach(function(vid){ const ve=ix.variants[vid]; if(ve && !ve.quiz) lines.push(rxVariantLine(ve.variant)); }); // 真題由来の変体は出さない（データ側の誤参照の保険）
      if(f.text) lines.push(el('p',{class:'rx-f-tx jp',text:f.text})); } // 栏的补足文字（命题と併存しうる）
    if(!lines.length) return;
    body.appendChild(g.label?el('div',{class:'rx-f'},[ el('div',{class:'rx-f-l jp',text:g.label}), el('div',{class:'rx-f-b'},lines) ]):el('div',{class:'rx-f rx-f-nolb'},[ el('div',{class:'rx-f-b'},lines) ])); // label が空の栏（最初の見出しより前の行）：標籤の列を作らず全幅（S6 12-04）
  });
  if(sy) body.appendChild(sy);
  if(c.rows && c.cols){ body.appendChild(rxTable(c)); rxNoteLines(c.note).forEach(function(s){ body.appendChild(rxNoteP(s)); }); }
  if(c.kind==='figure') body.appendChild(rxFigure(c));
  if(c.kind==='photo') body.appendChild(rxPhoto(c));
  (c.blocks||[]).forEach(function(b){
    const refs=(b.refs||[]).map(function(r){ return ix.refs[r]&&ix.refs[r].short; }).filter(Boolean);
    body.appendChild(rxBlkNode(b,refs));
  });
  G.forEach(function(g){ if(!g.tail) return; const lines=g.props.map(P).filter(Boolean); if(lines.length) body.appendChild(el('div',{class:'rx-tprops'},lines)); }); // カード下の命題一覧
  if(rxCanHide(c)) head.appendChild(rxHideToggle(card));
  const links=rxCardLinks(c); if(links) body.appendChild(links);
  return card;
}

function rxExamSegs(ex){ return RX.examSegs(ex); } // 期末段・国試段に分ける：本体は rx-core（○× の出題も同じ分け方で両試験の違いを見る）
function rxNlKids(x){ if(typeof x!=='string' || x.indexOf('\n')<0) return [x]; const o=[]; x.split('\n').forEach(function(t,i){ if(i) o.push(el('br')); if(t) o.push(t); }); return o; } // 段の中の改行は br（「／」は付けない） // 期末段・国試段に分ける。閘門 27273e4a 起の配布は段の間が改行（gate EXAM_SEP）、それより前は「／」。改行があれば改行だけで分ける（段の中の「／」を割らない）。表示はどちらでも同じ（CR4333-9 一）
function rxExamLec(p){ // 期末は講義側か：配布の印 triple.exam_lec だけを見る（S6 11-22：短句の分類と後備は外した）。考試行の字が無ければ露さない
  return !!(p && p.triple && p.triple.exam_lec===true && rxExamSegs(p.triple.exam).length); }
function rxExamK(p){ if(!(p && p.triple && String(p.triple.tag||'').toLowerCase()!=='memo' && rxExamSegs(p.triple.exam).length)) return null; return {differs:p.triple.exam_lec===true && p.triple.exam_differs===true}; } // 考試行を露すか：考試の字がある三栏の命題はどれも（S6 12-06 a：以前は exam_lec の命題だけ）。exam_lec（＋exam_differs）は框か一行かだけを決める。カードの読む流れへ出すか（kimRest）は今までどおり rxKimLec
function rxKimLec(p){ if(!rxExamLec(p)) return null; return {differs:p.triple.exam_differs===true}; } // differs：読んだ説法と期末の答えが違う（triple.exam_differs）→ 期末框。それ以外は普通の考試行で露すだけ（S6 二層）
function rxKimShow(p,k,opt,withProp){ const ex=k.differs?rxKimBox(p,false,opt):rxTriExamLine(p); return withProp?el('div',{class:'rx-kim-unit'},[ rxPropLine(p,Object.assign({},opt,{noTriple:true})), ex ].concat(rxExamTog(p))):el('div',{class:'rx-kim-x'},[ex].concat(rxExamTog(p))); }
function rxExamTog(p){ return rxTriTog(p.triple,{pid:p.id,noExam:true}); } // 考試行・期末框の真下の「講義と標準的な説明の違いを見る」（S6 12-04：一行でも框でも） // 考試行は必ず自分の命題文のすぐ下（S6 11-21 必改：t09 で上下どちらの命題のものか分からない行が浮いていた）
function rxKimBox(p,withProp,opt){ // 期末框：「試験では」の整組を一試験一行で。原文は変えない
  const lines=rxExamRows(p.triple.exam).map(function(r){ return el('div',{class:'rx-kim-l jp'},(r.label?[ el('b',{text:r.label+'：'}) ]:[]).concat(rxNlKids(r.text))); });
  return el('div',{class:'rx-kim','data-tri-for':p.id},[ withProp?rxPropLine(p,Object.assign({},opt,{noTriple:true})):null, null ].concat(lines).filter(Boolean)); }
function rxCardRead(c){ // 「読む」：讲解块・図・表・症例・症状を前に、命題は「根拠を見る（n）」に畳む。讲解块の無いカードは ★★★ だけ全文（降級）
  const ix=App.rx.ix, head=el('div',{class:'rx-card-hd'},[ rxCardH3(c) ]), body=el('div',{class:'rx-card-bd'});
  const card=el('article',{class:'rx-card rx-read rx-k-'+c.kind,id:'rxc-'+c.id},[head,body]);
  const ex=(ix.explain&&ix.explain[c.id])||[], seenTri={}, first=[], kimDone={}, kimWithProp={}, optK={cardId:c.id};
  const isDeep=c.kind==='deep', G=rxGroups(c); // 回末の発展卡：考試行・框は出さない（S6・S2 11-21）。本拠が正規のカードの命題は並べない（rxGroups：清单 64）
  const isHome=function(pid){ return !RXR || !RXR.home || RXR.home[pid]===c.id; }, kH=function(pid,k){ return k?Object.assign({},k,{differs:k.differs&&isHome(pid)}):k; }; // 框は本拠のカードだけ（S6 11-21）：他の正規カードでは淡灰行
  const figA=(c.kind==='figure'||c.kind==='photo')?(c.answers||[]):[]; // 図・写真の answers は図の直下（rxFigAns）に考試行ごと出すので、ここ（期末照講義の引き出し・降級・畳み）では扱わない
  const order=[].concat.apply([],G.map(function(g){ return g.props; })).filter(function(pid,i,a){ return a.indexOf(pid)===i && figA.indexOf(pid)<0; }), devP={}; G.forEach(function(g){ if(g.dev) g.props.forEach(function(pid){ devP[pid]=1; }); }); // order＝「覚える」と同じ順（清单 56）。devP＝「講義以外の資料から」の栏の命題
  const kimRest=function(shown){ const out=[]; if(isDeep) return null; order.forEach(function(pid){ const e=ix.props[pid]; if(!e || kimDone[pid] || seenTri[pid] || figA.indexOf(pid)>=0) return; const k=rxKimLec(e.prop); if(!k) return; kimDone[pid]=1; seenTri[pid]=1; kimWithProp[pid]=1; out.push(rxKimShow(e.prop,kH(pid,k),optK,true)); }); return out.length?el('div',{class:'rx-tprops rx-xtri rx-kim-rest'},out):null; }; // 期末照講義（設計単 v1）：讲解块に挂かっていない分はカードの読む流れの中に（讲解の後／表・要点の後）
  const devF=(c.fields||[]).filter(function(f){ return (f.props||[]).length && /^発展/.test(f.label||''); }); // 「発展」栏（講義の外・標準側の補足）：命題は一覧の後ろに栏名つきで分けて出す（S6 12-04 乙）
  const pr=rxPrereqRow(c); if(pr) body.appendChild(pr); // 「読む」でも先修行はカード本文の頭（塊級の先修は 4.3.3）
  (c.fields||[]).forEach(function(f){ if(devF.indexOf(f)>=0) return; // 発展栏の文字は末尾の発展組で出す（栏名を卡首と根拠で二度画かない：S6 12-04）
    // 欄の文字（S6 G-1）：「覚える」と同じ部品（欄名＋.rx-f-tx）で、先修行のあと・讲解块の前に。欄の命題は従来どおり「根拠を見る」に畳む（ここでは重ねない）。遮りは .rx-f-b 単位で「覚える」と同じ
    if(f.text) body.appendChild(el('div',{class:'rx-f'+(f.label?'':' rx-f-nolb')},[ f.label?el('div',{class:'rx-f-l jp',text:rxFLabel(f.label)}):null, el('div',{class:'rx-f-b'},[ el('p',{class:'rx-f-tx jp',text:f.text}) ]) ].filter(Boolean)));
  });
  ex.forEach(function(b){ // 讲解块：一段ずつ。直下に、挂かる命題のうち三栏のあるものの「試験では」を一行ずつ（カード内で重ねない：M8）
    const bp=b.prereq?rxPrereqRow(c,b.prereq,{blk:b.id}):null; if(bp) body.appendChild(bp); // 塊級の先修（#13）：その塊の本文の直前に「先に確認」
    body.appendChild(el('div',{class:'rx-explain jp','data-explain':b.id,text:b.text||''}));
    const tl=[]; (b.props||[]).forEach(function(pid){ const e=ix.props[pid]; if(first.indexOf(pid)<0) first.push(pid); if(!e || !e.prop.triple || seenTri[pid]) return; const k=rxExamK(e.prop); if(!k) return; seenTri[pid]=1; if(rxKimLec(e.prop)) kimDone[pid]=1; tl.push(rxKimShow(e.prop,kH(pid,k),optK,false)); }); // 考試の字が無い三栏は「このカードの学習項目を見る」の行の「比較」だけ（空の考試行を出さない）
    if(tl.length) body.appendChild(el('div',{class:'rx-tprops rx-xtri'},tl)); });
  const hasTbl=!!(c.rows && c.cols), krEx=function(){ const kr=kimRest(null); if(kr) body.appendChild(kr); }; // 段に挂かっていない期末框：表のあるカードは表と表注の後ろ（「次の表は…」と表のあいだに挟まると、表が下に落ちて読み返しになる。S2・S1 12-23、医学12 t02）。表の無いカードは段の直後のまま
  if(ex.length && !hasTbl) krEx();
  if(c.names) body.appendChild(el('p',{class:'rx-names jp',text:c.names}));
  if(c.kind==='figure') body.appendChild(rxFigure(c)); // 図・写真の answers は図の直下に小標題つきで全文（読整屏 #16：S6 12-18 設計単 C）。畳み・降級には入れない
  if(c.kind==='photo') body.appendChild(rxPhoto(c));
  if(hasTbl){ body.appendChild(rxTable(c)); rxNoteLines(c.note).forEach(function(s){ body.appendChild(rxNoteP(s)); }); }
  (c.blocks||[]).forEach(function(b){ body.appendChild(rxBlkNode(b)); });
  if(hasTbl && ex.length) krEx(); // 表の注が全部終わってから
  const sy=rxSymRow(c); if(sy) body.appendChild(sy);
  const all=order, opt={cardId:c.id};
  let folded=all;
  if(!ex.length){ const bare=![].some.call(body.children,function(x){ return !x.classList.contains('rx-prereq'); }), lv=bare?all.filter(function(pid){ return !devP[pid]; }).reduce(function(m,pid){ return Math.max(m,ix.props[pid].prop.imp|0); },0):3, top=all.filter(function(pid){ return lv>0 && (ix.props[pid].prop.imp|0)>=Math.min(3,lv) && !devP[pid]; }); // 降級：このカードでいちばん要る数句（★★★）。ほかに何も見えないカード（欄の字・表・図・段落なし）で ★★★ が無ければ、このカードの最高の級（S6 12-06 rs6 #2：題名だけのカードを作らない）。発展は末尾の組だけ
    if(top.length) body.appendChild(el('div',{class:'rx-tprops rx-top3'},top.map(function(pid){ const pp=ix.props[pid].prop, k=rxExamK(pp); if(!k) return rxPropLine(pp,opt); kimDone[pid]=1; seenTri[pid]=1; return rxKimShow(pp,kH(pid,k),optK,true); }))); // 期末照講義：要点の行のすぐ下に考試行
    folded=all.filter(function(pid){ return top.indexOf(pid)<0; });
    const kr=kimRest(top); if(kr) body.appendChild(kr); }
  else folded=all.concat(first.filter(function(pid){ return ix.props[pid] && all.indexOf(pid)<0; })); // 稿の順（清单 56：以前は讲解块に挂かる順で、271 枚で「覚える」と前後が違った）。讲解块にだけ挂かる命題は最後
  folded=folded.filter(function(pid){ return !kimWithProp[pid]; }); // 期末框に命題本文を出した分は「根拠を見る」で重ねない
  const inF=function(pid){ return folded.indexOf(pid)>=0; };
  const line=function(pid){ return rxPropLine(ix.props[pid].prop,Object.assign({},opt,{examShown:!!(kimDone[pid]||seenTri[pid]),noExamLine:isDeep})); }; // 発展卡（読む）は考試行を出さない（S6・S2 11-21、KIM1）：比較を開けば試験欄がある
  const lec=folded.filter(function(pid){ return !devP[pid]; }); // 畳むのは「講義以外の資料から」の栏でない命題（n もそれだけ数える）
  if(lec.length){ const out=!!body.querySelector('.rx-top3 .rx-prop, .rx-kim-rest .rx-prop'); const d=el('details',{class:'rx-basis'},[ el('summary',{class:'jp',text:tf(out?'rxBasisNRest':'rxBasisN',{n:lec.length})}) ]); // 学習項目の一部をカードの流れに露していれば「ほかの学習項目」（S6 12-06 rs6 #3：数は畳みの中だけ）
    const left=lec.slice(), add=function(lb,ps){ if(!ps.length) return; d.appendChild(el('div',{class:'rx-basis-s'+(lb?'':' rx-basis-nl')},[ lb?el('div',{class:'rx-f-l jp',text:lb}):null ].concat(ps.map(function(pid){ left.splice(left.indexOf(pid),1); return line(pid); })).filter(Boolean))); };
    G.forEach(function(g){ if(!g.dev) add(g.label,g.props.filter(function(pid){ return left.indexOf(pid)>=0; })); }); add('',left.slice()); body.appendChild(d); } // 「覚える」と同じ栏名・同じ順（清单 56・64）
  G.forEach(function(g){ if(!g.dev) return; const ps=g.props.filter(inF); if(!ps.length && !(g.f.text && devF.indexOf(g.f)>=0)) return; // 「講義以外の資料から」の組は畳まない（本文に無い新しい内容：畳むと読まれない。S6 12-04 改）。講義とは分けて標す：栏名・細線・「•」
    const bd=el('div',{class:'rx-f-b'}); if(g.f.text) bd.appendChild(el('p',{class:'rx-f-tx jp',text:g.f.text}));
    ps.forEach(function(pid){ bd.appendChild(line(pid)); });
    body.appendChild(el('div',{class:'rx-basis-dev'},[ g.label?el('div',{class:'rx-f-l jp',text:g.label}):null, bd ].filter(Boolean))); });
  const links=rxCardLinks(c); if(links) body.appendChild(links);
  return card;
}

function rxVariantLine(v){
  return el('div',{class:'rx-var'},[
    el('span',{class:'rx-var-x','aria-hidden':'true',text:'✕'}), el('span',{class:'rx-var-t jp',text:v.text||''}),
    v.correct?el('div',{class:'rx-var-c jp'},[ el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), document.createTextNode(v.correct) ]):null
  ].filter(Boolean));
}

function rxPhrases(tx,head){ // 表頭の字を語の塊に（「（」の前、「・」「、」「）」の後で切る）。≥600 では塊の中で折らない（CSS .rx-ph）。字は一字も変えない（S6 12-04 宽表 (3)）
  const parts=[]; let cur=''; String(tx).split('').forEach(function(ch){ if(ch==='（' && cur){ parts.push(cur); cur=''; } cur+=ch; if('・、）'.indexOf(ch)>=0){ parts.push(cur); cur=''; } }); if(cur) parts.push(cur); // 後読み正規表現は旧い iOS Safari（16.4 未満）で構文エラーになるので使わない
  if(parts.length<2) return head?[ el('span',{class:'rx-ph',text:String(tx)}) ]:[String(tx)]; // 表頭（thead）は区切りの無い栏名も一つの塊に：≥600 で「固有の名／称」と語の中で折れていた（S6 12-06 rs6 #6、医学10 t02・t06・t07）。溢れる表は従来どおり rx-ph-free で戻す
  const out=[]; parts.forEach(function(z,i){ if(i) out.push(el('wbr')); out.push(el('span',{class:'rx-ph',text:z})); }); return out; }
function rxListItems(tx){ // 「／」で並べた項目（各段 8 字以上・「かつ／または」でない）：縦に積んだ表で一項目一行（S6 12-04 宽表 (1)）。「／」は前の項目の末に残し、最後の字とくっつけて単独で次の行に落ちないように
  if(tx.indexOf('／')<0 || /(かつ|または)／|／(かつ|または)/.test(tx)) return null;
  const a=tx.split('／'); if(a.length<2 || !a.every(function(z){ return z.length>=8; })) return null;
  return el('span',{class:'rx-lis'},a.map(function(z,i){ return i<a.length-1?el('span',{class:'rx-li'},[ z.slice(0,-1), el('span',{class:'rx-li-end',text:z.slice(-1)+'／'}) ]):el('span',{class:'rx-li',text:z}); })); }
function rxIsDash(tx){ return /^[\u2010-\u2015\u2212\uFF0D\-]$/.test(tx.trim()); } // 「—」だけのセル
function rxTable(c){
  const thead=el('thead',null,[ el('tr',null,c.cols.map(function(h){ return el('th',{class:'jp'},rxPhrases(h||'',true)); })) ]);
  const tbody=el('tbody',null,c.rows.map(function(r){
    const cells=r.cells||[r.label].concat(r.cells||[]);
    return el('tr',null,cells.map(function(x,i){ const tx=x==null?'':String(x), li=i>0?rxListItems(tx):null;
      return el(i===0?'th':'td',{class:'jp'+(tx.length<=8?' rx-nw':tx.length>=16?' rx-long':'')+(i>0&&rxIsDash(tx)?' rx-dash':''),'data-label':i>0?(c.cols[i]||''):(c.cols[0] && c.cols[0]!=='項目' ? c.cols[0] : null)},li?[li]:(i===0?rxPhrases(tx):[tx])); })); // 首列の th にも栏名（縦に積むと行頭の太字が何の名前か分からなくなる：ICD-10 の型名を ICD-11 の型名と読んだ、S6 12-23・読整屏 X136 r11 #25）。空と「項目」（何も言っていない栏名。縦に積む表の半分）は出さない。縦に積んだとき標籤を値の上に出すかは表ごとに測って決める（rxFitTables → rxLabelsWrap：S6 12-06 宽表丁。以前は栏名 10 字以上のセルごと）
  }));
  return el('div',{class:'rx-tbl-w'},[ el('table',{class:'rx-tbl'},[thead,tbody]) ]); // 縦に積むかは描いた後に幅を測って決める（rxFitTables）
}
function rxNoteLines(note){ return (typeof note==='string'?note:'').split('\n').map(function(s){ return s.trim().replace(/^※\s*/,''); }).filter(Boolean); } // 表・年表・薬のカードの注（「―」の意味・出典・数値の読み方）：表のすぐ下に小さく、※を前に出して本文とも学習項目とも違う見た目に。「答えを隠す」でも隠さない（答えではない）。S6 12-04 U14：どの面でも画いていなかった。続けて書いた注は改行で一つの字になって来る（データ側 12-24）：一条ずつ別の段にし、試験の答え方を言う注かどうかも一条ごとに見る（まとめて一段にすると、二条めから字下げがずれ、答え方の注が目立たなくなった）
function rxNoteP(s,refs){ const p=el('p',{class:'rx-tbl-note jp'+(rxNoteExam(s)?' rx-note-ex':''),role:'note'},[ el('span',{class:'rx-tbl-note-m','aria-hidden':'true',text:'※'}) ].concat(rxNlKids(s),refs||[])); p.__note=s; return p; } // __note：注の元の字（rxTblLegend が「―」の凡例を切り出す）
function rxNoteExam(s){ return /期末|国試|公認心理師試験|問われ|出題|選択肢/.test(s) && /答え|選べば|選ぶ/.test(s); } // 試験でどう答えるかを言う注：本文の字の大きさと色で（小改清单 115：全カードでここにしか書いていないことがあるのに、いちばん小さく淡い字だった；「選択肢にあるほうを選べばよい」のような注も：141）
function rxBlkNode(b,refs){ const s=String(b.text||'').trim(), r=refs&&refs.length?el('div',{class:'rx-refs jp',text:refs.join('・')}):null; // 段落。「※」で始まるものは表の注の続き：表の注と同じ形に（一枚の表に二つ以上あると、一つめだけ小さい灰色の字、二つめから本文の大きさだった：小改清单 115）
  return /^※/.test(s)?rxNoteP(s.replace(/^※\s*/,''),r?[r]:null):el('div',{class:'rx-blk'},[ el('p',{class:'jp',text:b.text||''}), r ].filter(Boolean)); }
function rxFitTables(root){ // 読整屏第 2 条（S6 11-18 必改）：いまの幅で横に溢れる表だけ一行ずつ縦に積む（窄屏 ≤599 の CSS）。収まる表は横のまま（同じ表でも 320 は縦・393 は横があり得る）
  if(!root) return;
  [].forEach.call(root.querySelectorAll('.rx-tbl-w'),function(w){ const tb=w.querySelector('table'); if(!tb) return;
    w.classList.remove('rx-stk-w'); tb.classList.remove('rx-stk'); tb.classList.remove('rx-ph-free'); tb.classList.remove('rx-lb-up'); tb.classList.remove('rx-lb-last'); tb.classList.remove('rx-l8');
    const over=w.scrollWidth>w.clientWidth+1; // 外框で量る（表の scrollWidth は border-collapse の外側半分の罫線を数えず、1〜2px だけはみ出す表を見逃していた：mi-L09-t05 の 320、S6 12-07）
    if(window.innerWidth<600 && over){ w.classList.add('rx-stk-w'); tb.classList.add('rx-stk'); const lm=rxLabelsWrap(tb); if(lm==='all') tb.classList.add('rx-lb-up'); else if(lm==='last') tb.classList.add('rx-lb-last'); }
    else if(window.innerWidth>=600 && over){ const still=function(){ return w.scrollWidth>w.clientWidth+1; }, ph=!!tb.querySelector('.rx-ph'); if(ph) tb.classList.add('rx-ph-free');
      if(still()){ tb.classList.remove('rx-ph-free'); tb.classList.add('rx-l8'); if(ph && still()) tb.classList.add('rx-ph-free'); } } rxTblLegend(w,tb.classList.contains('rx-stk')); }); // ≥600：表頭を塊で折らないせいで溢れる表は、塊の中でも折れる元の折り方に戻す（横スクロールを出さない：S6 12-04 宽表 (3) の退路）。それでも溢れる欄の多い表は、長い欄の下限を 11 字から 8 字に（.rx-l8：右の欄が隠れていた、清单 135）
}
const RX_FIT_RO=(typeof ResizeObserver==='function')?new ResizeObserver(function(es){ es.forEach(function(e){ const n=e.target, x=Math.round(e.contentRect.width); if(!x || n.__fw===x) return; const first=n.__fw==null; n.__fw=x; if(!first) requestAnimationFrame(function(){ if(n.isConnected) rxFitTables(n); }); }); }):null; // 本文の幅が変わったら測り直す（画いた直後の幅で決めて、版面が落ち着いた幅では入るのに語の中で折った栏名が残った：清单 131）
function rxTblLegendText(note){ // 表の注から「―」の凡例だけを切り出す：「「―」は…。」の一文と、それに続く「…という意味ではない。」の文（S6 12-06 c 乙：精神9 t03 の二文目）。ほかの注（出典など）は持ってこない
  const s=String(note||''), m=/「[‐-―−－-]」は[^。]*。/.exec(s); if(!m) return null; let out=m[0], rest=s.slice(m.index+m[0].length), k;
  while((k=/^[^。]*という意味ではない。/.exec(rest))){ out+=k[0]; rest=rest.slice(k[0].length); }
  return out; }
function rxTblLegend(w,on){ // 縦に積んだ長い表：「―」の格があり、表の下の注に「―」の凡例があれば、その文を表の上にも（S6 12-06 c 乙。注そのものは表の下に残す：S2）。横の表には出さない（注がすぐ下にある）
  const old=w.previousElementSibling; if(old && old.classList.contains('rx-tbl-legend')) old.remove();
  if(!on || !w.querySelector('td.rx-dash')) return; const nt=w.nextElementSibling; if(!nt || !nt.classList.contains('rx-tbl-note')) return;
  const tx=rxTblLegendText(nt.__note!=null?nt.__note:nt.textContent); if(!tx) return;
  w.parentNode.insertBefore(el('p',{class:'rx-tbl-legend jp'},[ el('span',{class:'rx-tbl-note-m','aria-hidden':'true',text:'※'}), document.createTextNode(tx) ]),w); }
function rxLabelsWrap(tb){ // 縦に積んだ表：左の標籤の列（td の第一列）に一行で入らない栏名があるか。'all'＝表ごと全部の標籤を値の上に（S6 12-06 宽表丁：置き方は一つの表の中で揃える・左の列で栏名を折らない）。'last'＝入らないのが最後の栏だけで、その前の栏名が二つ以上入る：最後の栏だけ上（S6 12-06 例外：医学6 t01 の順位表）。''＝全部入る
  const tds=[].slice.call(tb.querySelectorAll('td[data-label]')).filter(function(td){ return td.getAttribute('data-label'); }); if(!tds.length) return '';
  const lastLb=(function(){ const r=tb.querySelector('tbody tr'), c=r&&r.lastElementChild; return (c && c.tagName==='TD')?c.getAttribute('data-label'):null; })();
  const pr=el('span',{class:'rx-lb-probe jp','aria-hidden':'true'}), seen={}, wraps={}, fits={}; tb.parentNode.appendChild(pr);
  for(let i=0;i<tds.length;i++){ const td=tds[i], m=/^([\d.]+)px/.exec(getComputedStyle(td).gridTemplateColumns||''); if(!m) continue; // 布局前（rx-cv の画面外）は測れない：布局後の rxFitTables で測り直す
    const lb=td.getAttribute('data-label'), fs=getComputedStyle(td,'::before').fontSize, k=lb+'|'+fs+'|'+m[1]; if(seen[k]) continue; seen[k]=1;
    pr.style.fontSize=fs; pr.textContent=lb; if(pr.getBoundingClientRect().width>parseFloat(m[1])+0.5) wraps[lb]=1; else fits[lb]=1; }
  pr.remove(); const w=Object.keys(wraps); if(!w.length) return '';
  if(w.length===1 && w[0]===lastLb && Object.keys(fits).filter(function(l){ return l!==lastLb; }).length>=2) return 'last';
  return 'all'; }
window.addEventListener('resize',function(){ clearTimeout(rxFitTables.t); rxFitTables.t=setTimeout(function(){ rxFitTables(document.getElementById('view')); },120); });

/* 答えを隠す（「覚える」だけ：清单 64、S6 12-24）：各栏・表の各セル・図や写真の下の文を隠し（標題と栏名と図は残す）、一か所ずつ押して開ける。表の「—」だけのセルと空のセルは隠さない（思い出すものが無い：清单 106）。
 * 隠しているカードはこの回を開いているあいだだけ覚える（保存しない。別の回・ホームへ移れば元に戻る）：RX_HID＝{カード要素 id: 開けた箇所の番号[]}。rxHidAll＝「答えをすべて隠す」を押したあと */
const RX_HID={}, RX_UNIT='.rx-f-b,.rx-tprops,.rx-fig-b,.rx-tbl td:not(.rx-dash):not(:empty)'; let rxHidAll=false, rxHidLec=null;
function rxHideFor(lid){ if(rxHidLec===lid) return; rxHidLec=lid; rxHidAll=false; Object.keys(RX_HID).forEach(function(k){ delete RX_HID[k]; }); }
function rxCanHide(c){ // このカードに隠す箇所があるか（rxCard が画く RX_UNIT と同じ条件。別の頁のカードも DOM なしで判る）
  const ix=App.rx.ix; return rxGroups(c).some(function(g){ return g.props.length || (g.f && (g.f.text || (g.f.variants||[]).some(function(v){ const e=ix.variants[v]; return e && !e.quiz; }))); })
    || !!(c.rows && c.cols && c.rows.some(function(r){ return (r.cells||[]).slice(1).some(function(x){ x=x==null?'':String(x); return x!=='' && !rxIsDash(x); }); }))
    || !!(c.symptoms && c.symptoms.length)
    || ((c.kind==='figure'||c.kind==='photo') && (c.answers||[]).some(function(pid){ return ix.props[pid]; })); }
function rxHideBtn(cls,on,off,go){ // 隠す⇄見る の钮：幅は長いほうの字で決めておく（data-w：押しても幅が変わらない）
  const a=t(on), z=t(off), b=el('button',{class:cls+' rx-hw jp','data-w':a.length>=z.length?a:z,text:a,onclick:go}); b.__sync=function(h){ b.textContent=h?z:a; }; return b; }
function rxHideToggle(card){ // 隠しているあいだ、各箇所は「ここを見る」ボタン（読み上げに答えを出さない・キーボードで一つずつ開ける：S6 U-08）
  const units=function(){ return [].slice.call(card.querySelectorAll(RX_UNIT)); };
  const mute=function(u,on){ // 隠している間は中身を読み上げ木から外す（ボタン名の下に答えが見えていた：Codex 复查 U-08）。文字だけの子は span に包んでから外す。inert：中の钮に Tab で入らない・押しても中の钮は動かず開くだけ
    if(on){ [].slice.call(u.childNodes).forEach(function(n){
      if(n.nodeType===3){ if(!n.nodeValue.trim()) return; const w=el('span',{'data-rxmute':'1'}); u.insertBefore(w,n); w.appendChild(n); n=w; }
      if(n.nodeType===1 && !n.hasAttribute('aria-hidden')){ n.setAttribute('aria-hidden','true'); n.setAttribute('inert',''); n.setAttribute('data-rxmute','1'); } }); }
    else u.querySelectorAll('[data-rxmute]').forEach(function(n){ if(n.parentNode===u){ n.removeAttribute('aria-hidden'); n.removeAttribute('inert'); n.removeAttribute('data-rxmute'); } });
  };
  const open=function(u){ // 中身を戻す。焦点がここにあれば tabindex は -1 で残し、離れたら外す（外すと焦点が落ちる：Chromium）
    u.removeAttribute('role'); u.removeAttribute('aria-label'); mute(u,false);
    if(document.activeElement!==u){ u.removeAttribute('tabindex'); return; }
    u.setAttribute('tabindex','-1'); u.addEventListener('blur',function off(){ u.removeEventListener('blur',off); if(u.getAttribute('role')!=='button') u.removeAttribute('tabindex'); }); };
  const set=function(on){ card.classList.toggle('rx-hidden',on); b.__sync(on); if(on) RX_HID[card.id]=[]; else delete RX_HID[card.id];
    units().forEach(function(u){ u.classList.remove('rx-shown'); open(u); if(on){ u.setAttribute('role','button'); u.setAttribute('tabindex','0'); u.setAttribute('aria-label',(u.tagName==='TD'&&u.getAttribute('data-label')?u.getAttribute('data-label')+'：':'')+t('rxHideCell')); mute(u,true); } }); };
  const reveal=function(u){ if(u.classList.contains('rx-shown')) return; u.classList.add('rx-shown'); open(u);
    const m=RX_HID[card.id], us=units(), i=us.indexOf(u); if(m && i>=0 && m.indexOf(i)<0) m.push(i);
    if(us.every(function(x){ return x.classList.contains('rx-shown'); })) set(false); }; // 最後の一か所を開けたら、カードは隠していない状態に（钮も「答えを隠す」に戻る：S6 12-24）
  const b=rxHideBtn('rx-hide-t','rxHideMode','rxHideOff',function(){ set(!card.classList.contains('rx-hidden')); rxHideSync(); });
  card.__rxHide=set; // 落点（rxGoCard）と「答えをすべて隠す」の口
  const kept=RX_HID[card.id]; // 描き直し（翻頁・検索から戻る・書き手の交代など）で、隠した状態と開けた箇所を戻す（CR-04・N-01）
  if(kept){ const us=units(); set(true); kept.forEach(function(i){ if(us[i]) reveal(us[i]); }); }
  card.addEventListener('click',function(e){ if(!card.classList.contains('rx-hidden')) return; const u=e.target.closest(RX_UNIT); if(u){ reveal(u); rxHideSync(); } });
  card.addEventListener('keydown',function(e){ if(!card.classList.contains('rx-hidden') || (e.key!=='Enter'&&e.key!==' ')) return;
    const u=e.target.closest&&e.target.closest(RX_UNIT); if(u && u.getAttribute('role')==='button'){ e.preventDefault(); if(e.repeat) return; reveal(u); rxHideSync(); } }); // repeat：札の Enter を押し続けたまま着地すると、同じ鍵の繰り返しが答えを開けてしまう（CR433-38b 必修 6）
  return b;
}
function rxHideAllBar(Lc,here){ // here＝この頁に画くカード（描き替えの途中は前の頁の DOM が残っているので、画面からは数えない）。「答えをすべて隠す」：この回のカード全部（別の頁も、図・写真・回末のカードも）。钮の字は実際の状態に従う。一句は二つを重ねて置き、入れ替わっても高さが変わらない（钮もカードも動かない）
  const ix=App.rx.ix, ids=RX.orderOf(Lc).filter(function(id){ return ix.cards[id] && rxCanHide(ix.cards[id].card); }).map(function(id){ return 'rxc-'+id; }); if(!ids.length) return null;
  const how=[ el('span',{text:t('rxMemHow')}), el('span',{text:t('rxMemHowOn')}) ];
  const b=rxHideBtn('btn sm rx-hide-all','rxHideAll','rxShowAll',function(){ const on=!hidden(); ids.forEach(function(k){ if(on) RX_HID[k]=[]; else delete RX_HID[k]; }); rxHidAll=on;
    document.querySelectorAll('#view .rx-lec-main .rx-card').forEach(function(c){ if(c.__rxHide) c.__rxHide(on); }); rxHideSync(); });
  const hidden=function(){ const left=ids.filter(function(k){ return RX_HID[k]; }); if(!left.length) rxHidAll=false; else if(left.length===ids.length) rxHidAll=true; // 一枚ずつ全部隠した・全部開けた
    if(!rxHidAll) return false; const mine=ids.filter(function(k){ return here.indexOf(k)>=0; }); return !mine.length || mine.some(function(k){ return RX_HID[k]; }); }; // この頁の分を全部開けたら「答えをすべて隠す」に戻る（別の頁はまだ隠れている）
  const bar=el('div',{class:'rx-mem-hd'},[ el('p',{class:'rx-hint rx-mem-how jp'},how), b ]);
  bar.__sync=function(){ const h=hidden(); b.__sync(h); how[0].classList.toggle('off',h); how[1].classList.toggle('off',!h); }; bar.__sync();
  return bar; }
function rxHideSync(){ document.querySelectorAll('#view .rx-mem-hd').forEach(function(n){ if(n.__sync) n.__sync(); }); }

/* ---------- 図（原創 SVG を内联：脚本・事件属性を除き、id を卡片前缀で一意化し、<style> を本図に閉じ込める） ---------- */
/* 図（SVG）の会話内キャッシュ（S6 009 第5条 C）：URL→取った文字列の Promise、（URL＋id 前置）→消毒済みの節点。重画（覚える⇄読む・翻頁・回の出入り）で取り直さず、解析し直さず複製で使う。
 * 失敗した取得は残さない（次の描画で取り直す：オフラインから戻った時など）。頁を読み直せば消える（版の更新は読み直しを伴う）。進視口で取る方式は採らない（取る前に高さが分からず版面が跳ぶ）。 */
const RX_SVG_TXT=new Map(), RX_SVG_NODE=new Map();
function rxSvgText(url){
  let p=RX_SVG_TXT.get(url);
  if(!p){ p=fetch(url,{cache:'no-store'}).then(function(r){ if(!r.ok) throw new Error(r.status); return r.text(); }); RX_SVG_TXT.set(url,p);
    p.catch(function(){ if(RX_SVG_TXT.get(url)===p) RX_SVG_TXT.delete(url); }); }
  return p;
}
function rxSvgNode(url,txt,pre){ const k=url+'\n'+pre; if(!RX_SVG_NODE.has(k)) RX_SVG_NODE.set(k,rxSafeSvg(txt,pre)); const n=RX_SVG_NODE.get(k); return n?n.cloneNode(true):null; } // 解析に失敗した図は null を覚える（同じ文字列なら何度やっても同じ）
function rxFigure(c,fo){ fo=fo||{};
  const im=(typeof c.image==='string' && c.image)?((App.rx.content.images||[]).filter(function(x){ return x && x.id===c.image; })[0]||null):null; // 外部の底図を改めた図（S6・S1 12-04）：写真と同じ登記（content.images）を指していれば、図の下に署名。自絵の図は image を持たない＝署名なし
  const credit=(im && typeof im.credit==='string')?im.credit.trim():'', fcap=(typeof c.caption==='string')?c.caption.trim():''; // 図注（稿の（図注）→ card.caption）：写真と同じ部品で図の直下に（S6 12-18 甲）
  const holder=el('div',{class:'rx-fig',role:'group','aria-label':c.alt||c.title||''});
  const url=App.course.dir+'/figures/'+c.svg;
  rxSvgText(url)
    .then(function(txt){ const svg=rxSvgNode(url,txt,'rxf-'+c.id); if(!svg){ holder.appendChild(el('p',{class:'rx-alt jp',text:c.alt||''})); return; }
      const vb=svg.viewBox&&svg.viewBox.baseVal; if(vb && vb.width && vb.height>=vb.width*1.5) holder.classList.add('rx-fig-tall'); // 縦長の図は高さの上限を緩める（清单 105）
      holder.appendChild(svg);
      holder.appendChild(el('button',{class:'rc-zoom','aria-label':t('figZoom'),title:t('figZoom'),onclick:function(){ openViewer({svg:svg.cloneNode(true),title:c.title||c.alt||t('figTitle'),alt:c.alt||'',cap:[fcap,credit].filter(Boolean).join('\n')||undefined}); }},[ el('span',{html:NEW_ICONS.expand}) ])); }) // 署名は全画面ビューアの底栏にも（写真と同じ）
    .catch(function(){ holder.appendChild(figIsOffline()?figOfflineNode():el('p',{class:'rx-alt jp',text:c.alt||''})); }); // オフラインで取れない図は占位（K2-13）
  const cap=fo.noAns?null:rxFigAns(c);
  const capP=rxCapKids(fcap);
  return el('div',null,[holder].concat(capP,[credit?el('p',{class:'rx-credit',text:credit}):null, cap]).filter(Boolean)); // 図注・署名は写真と同じ部品・同じ順（図の直下に図注、その下に署名、答えの行の上）
}
function rxFigAns(c){ // 図・写真の直下：小標題（稿の「この図から読み取れること：」）＋ answers を全文で、データの順に。読む・覚える とも同じ（読整屏 #16・#46、S6 12-18 設計単 C）。
  // 本拠が別のカードでも全文（図で確かめ直す句：稿の書き方）。11-23 に外した旧欄名「この図で答えられる問い」とは別物
  const ix=App.rx.ix, ps=(c.answers||[]).filter(function(pid){ return ix.props[pid]; }); if(!ps.length) return null;
  return el('div',{class:'rx-fig-ans'},[ el('div',{class:'rx-fig-ah jp',text:t(c.kind==='photo'?'rxPhotoAnsH':'rxFigAnsH')}), el('div',{class:'rx-fig-b'},ps.map(function(pid){ // .rx-fig-b：隠すときの一か所
    const p=ix.props[pid].prop; return RXR?rxPL(pid,c.id,{cardId:c.id}):rxPropLine(p,{noTriple:true}); })) ]); }
function rxCapKids(s){ return s?String(s).split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean).map(function(x){ return el('p',{class:'rx-ph-cap jp',text:x}); }):[]; } // （図注）が何行かあれば一行ずつ段落に（医学11 f05 は四つ：S6 12-18）。写真も同じ（小改清单 113）
function rxSafeSvg(txt,pre){
  let doc; try{ doc=new DOMParser().parseFromString(txt,'image/svg+xml'); }catch(e){ return null; }
  const svg=doc.documentElement; if(!svg || svg.nodeName.toLowerCase()!=='svg' || doc.querySelector('parsererror')) return null;
  svg.querySelectorAll('script,foreignObject').forEach(function(n){ n.remove(); });
  const ids={};
  svg.querySelectorAll('*').forEach(function(n){
    Array.prototype.slice.call(n.attributes).forEach(function(a){ if(/^on/i.test(a.name)) n.removeAttribute(a.name); });
    if(n.id){ ids[n.id]=pre+'-'+n.id; n.id=ids[n.id]; }
  });
  const fix=function(v){ return v.replace(/url\(#([^)]+)\)/g,function(m,id){ return ids[id]?'url(#'+ids[id]+')':m; })
                          .replace(/^#(.+)$/,function(m,id){ return ids[id]?'#'+ids[id]:m; }); };
  svg.querySelectorAll('*').forEach(function(n){
    ['fill','stroke','clip-path','mask','filter','marker-start','marker-mid','marker-end','href','xlink:href'].forEach(function(k){ const v=n.getAttribute(k); if(v) n.setAttribute(k,fix(v)); });
    ['aria-labelledby','aria-describedby'].forEach(function(k){ const v=n.getAttribute(k); if(v) n.setAttribute(k,v.split(/\s+/).map(function(id){ return ids[id]||id; }).join(' ')); });
  });
  ['aria-labelledby','aria-describedby'].forEach(function(k){ const v=svg.getAttribute(k); if(v) svg.setAttribute(k,v.split(/\s+/).map(function(id){ return ids[id]||id; }).join(' ')); });
  svg.id=pre;
  svg.querySelectorAll('style').forEach(function(st){ // セレクタを #pre で閉じ込める（内联 SVG の <style> は文書全体に効くため）
    st.textContent=st.textContent.replace(/(^|\})\s*([^{}@]+)\{/g,function(m,end,sel){
      return end+' '+sel.split(',').map(function(x){ return '#'+pre+' '+x.trim(); }).join(',')+'{'; });
  });
  svg.removeAttribute('width'); svg.removeAttribute('height');
  return document.importNode(svg,true);
}

/* 外部実図：図の傍に署名（credit）を必ず表示。画像が無いときは alt、署名は残す。
 * T17（積压 二-21）：図注 caption（カードの任意欄・日本語一句）は図の下・署名の上に見える字で（alt は読屏だけのまま）；拡大ボタンと図を押すと全画面ビューア（openViewer の位図路）；
 * 画素寸法（images の width／height）があれば img に width／height と縦横比を与え、読み込み前から枠を確保（版面が跳ばない）。
 * 無ければ T17 前の排法に戻す（図注・署名だけ新しい形）：拡大ボタン・60vh の上限は出ない。寸法の無いデータを新しい引擎で読む窓で、続きから読むの落点がずれたため（U39n・総指挥 11-17）。
 * 縦長の図は高さ 60vh まで（幅を縮めて縦横比を保つ）、横長は従来どおり幅いっぱい。 */
function rxPhotoDims(im){ const w=+(im&&im.width), h=+(im&&im.height); return (w>0 && h>0 && isFinite(w) && isFinite(h))?{w:Math.round(w),h:Math.round(h)}:null; }
function rxPhoto(c,fo){ fo=fo||{};
  const im=((App.rx.content.images||[]).filter(function(x){ return x.id===c.image; })[0])||null;
  const kids=[], cap=(typeof c.caption==='string')?c.caption.trim():'';
  const d=im&&im.file?rxPhotoDims(im):null;
  if(im && im.file && !d){ // 寸法（width／height）の無い図は T17 前の排法そのまま（拡大ボタンも 60vh の上限も出さない）：古い缓存のデータ（寸法の再配布より前）を新しい引擎が読む窓で、
    // 続きから読むの落点が図の高さぶんずれた（chromium 153px：U39）。T17 前の版面はこの窓でずれないことが確かめてある。見た目の改善は寸法のある図だけ
    const ph=el('img',{class:'rx-photo',src:App.course.dir+'/images/'+im.file,alt:c.alt||'',loading:'lazy'}), pw=el('div',{class:'rx-photo-w'},[ ph ]); figImgFallback(ph,pw); kids.push(pw); }
  else if(im && im.file){ const tall=d.h>d.w, src=App.course.dir+'/images/'+im.file;
    const ph=el('img',{class:'rx-photo'+(tall?' rx-photo-tall':''),src:src,alt:c.alt||'',loading:'lazy',decoding:'async',width:d.w,height:d.h,
      style:'aspect-ratio:'+d.w+'/'+d.h});
    const open=function(){ if(ph.complete && !ph.naturalWidth) return; openViewer({src:src,w:d.w,h:d.h,alt:c.alt||'',title:c.title||c.alt||t('figTitle'),cap:[cap,(im.credit||'')].filter(Boolean).join('\n')}); };
    const zb=el('button',{class:'rc-zoom','aria-label':t('figZoom'),title:t('figZoom'),onclick:open},[ el('span',{html:NEW_ICONS.expand}) ]);
    ph.addEventListener('click',function(){ zb.focus({preventScroll:true}); open(); }); // 図そのものを押しても開く（焦点はボタンに置いてから：閉じたら戻る先）
    const pw=el('div',{class:'rx-photo-w rx-ph-box',style:'width:min(100%,'+d.w+'px'+(tall?',calc(60vh * '+d.w+' / '+d.h+')':'')+')'},[ ph, zb ]); figImgFallback(ph,pw); // 枠の幅＝図の幅（拡大ボタンが図の右下に来る）。縦長は高さ 60vh になる幅まで
    ph.addEventListener('error',function(){ pw.classList.add('ph-err'); }); // 取れない図（在線の 404 も）は拡大ボタンを出さない
    const shown=function(){ if(ph.naturalWidth) pw.classList.add('ph-ok'); }; ph.addEventListener('load',shown); if(ph.complete) shown(); // 011 P-2：図が届くまでは淡い占位だけ（「可放大」の記号は届いてから）
    kids.push(pw); }
  else kids.push(el('p',{class:'rx-alt jp',text:c.alt||''}));
  rxCapKids(cap).forEach(function(x){ kids.push(x); });
  if(im && im.credit) kids.push(el('p',{class:'rx-credit',text:im.credit}));
  const fa=fo.noAns?null:rxFigAns(c); if(fa) kids.push(fa);
  return el('div',{class:'rx-photo-w'},kids);
}

/* 講義と標準のずれ：triple を持つ命題の一覧。三栏本体はカード側（首次出現）にだけ置き、ここは跳转のみ（同一命題の三栏は回内に 1 つ）。 */
function rxTriHome(pid){ // 三栏を印すカード：欄か表の一覧にこの命題の行があるカード。図・写真の答え（三栏なし）とカード級 props（画かない）の首卡は数えない（D1-F02：首卡索引のままだと三栏が頁のどこにも出なかった）
  const ix=App.rx.ix, l=ix.propCards[pid]||[];
  for(let i=0;i<l.length;i++){ const ce=ix.cards[l[i]], c=ce&&ce.card; if(!c) continue;
    const inF=(c.fields||[]).some(function(f){ return (f.props||[]).indexOf(pid)>=0; }), inR=!!(c.rows && c.cols) && c.rows.some(function(r){ return (r.props||[]).indexOf(pid)>=0; });
    if(inF || inR) return l[i]; }
  return null; }
/* ---------- 学习状态（本课命名空间 quiz:<id>:rx:*）。写入一律经 lsSet（单写者守卫）；
 * 每次都从存储重读再写，不持有内存副本（避免旧内存覆盖他处的新写入）。 ---------- */
const RX_KEYS=['rx:sched','rx:stats','rx:log'];
/* 版の守り（4.3.3 #14・CR433-2）：rx:sched・rx:stats は {v:1,…}。v の無いもの（4.3.2 までの取り込みが受け入れてきた sched）と 1 は読める。
 * それ以外の v は知らない版＝先の版が書いた記録（回滚後の旧版が読む等）：読み書きする道はどれもこの判定を使い、書かない。
 * 写す道の一覧（unit_rx_writers_explicit が守る）：rxSchedRecord（作答の記録：読んで書く唯一の道）・rxApplyImport（取り込み：丸ごと置き換え。端末に知らない版があれば拒む）・
 * 戻し（rxSchedRecord の失敗時・取り込みの取り消し：前の生の値をそのまま書き戻す）・リセットと課の全消去（利用者が確かめて消す） */
function rxVerOk(o){ return o.v===undefined || o.v===1; }
function rxNewer(o){ return !!o && typeof o==='object' && !Array.isArray(o) && Number.isInteger(o.v) && o.v>1; } // 先の版＝v が 1 より大きい整数だけ（null・0・'1'・負数などは壊れた記録：dataBad へ。「新しい版で開いて」と言っても開ける版が無い：CR433-10）
function rxDataNewer(){ // 端末の rx:sched・rx:stats が先の版か（記録が書けなかった理由を呼び手が見分ける：もう一度保存しても必ず失敗する＝押し直しを出さない）
  return ['rx:sched','rx:stats'].some(function(k){ let v=null; try{ const s=localStorage.getItem(nk(k)); v=s==null?null:JSON.parse(s); }catch(e){ return false; } return rxNewer(v); }); }
let dataNewerAt=0;
function dataNewer(){ // 知らない版の記録に書こうとした：書かない。「保存できません（ブラウザの設定を確認）」の帯は出さない（サイトデータを消すと新しい版の記録が消える）
  if(Date.now()-dataNewerAt>8000){ dataNewerAt=Date.now(); try{ toast(t('dataNewer')); }catch(e){} }
  return false;
}
function rxToday(){ return RX.dayIndex(new Date()); }
function rxExamDay(){
  const s=getExamDate()||App.course.examDate||null;
  const m=s&&/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  return m?RX.dayIndex(new Date(+m[1],+m[2]-1,+m[3])):null;
}
function rxSchedRecord(evs){ // 一笔作答の事件（一つ・または配列）＝一つの写入単元（合成稿 v3.3）：rx:log → rx:stats → rx:sched の順に同じ処理の中で書く（増える書きが先）。
  // 戻り値：true＝全部書けた／false＝何も残っていない（待答のまま・帯）／'partial'＝戻しも書けず一部が残った（契約外：判題は出し「未完整保存」を示す。重答は求めない）
  evs=(Array.isArray(evs)?evs:[evs]).filter(function(ev){ return ev && ev.props && ev.props.length; });
  if(!isRxCourse() || !evs.length) return false;
  if(quotaStopped()) return false; // 容量の 90% 以上：新しい作答は記録しない（待答のまま・帯と案内。WLR1 WL-08）
  if(!quotaAdmit) return quotaAdmitted(rxSchedRecord,this,[evs]); // 準入した一笔は鍵ごとの閘で止めない（WLR2 必修 2）。平台の失敗は従来どおり逆順に戻す
  const kS=nk('rx:sched'), kT=nk('rx:stats'), kL=nk('rx:log'), today=rxToday();
  const po=function(v){ return !!v && typeof v==='object' && !Array.isArray(v); };
  const r0={}; r0[kS]=lsRead5(kS,function(v){ return po(v) && rxVerOk(v) && po(v.props); }); r0[kT]=lsRead5(kT,function(v){ return po(v) && rxVerOk(v) && (v.byTamper==null || po(v.byTamper)) && (v.byConceptTamper==null || po(v.byConceptTamper)); }); r0[kL]=lsRead5(kL,Array.isArray); // 知らない版（rxVerOk でない）は形が分からないもの＝書かない。書くときに v:1 を補う
  for(const k of [kS,kT]) if(r0[k].st==='unknown'){ let v=null; try{ v=JSON.parse(r0[k].raw); }catch(e){} if(rxNewer(v)) return dataNewer(); } // 先の版の記録：専用の知らせ（消す道へ誘わない：CR433-2）
  for(const k of [kS,kT,kL]) if(r0[k].st!=='none' && r0[k].st!=='ok') return dataBad(k); // 読めない・壊れている・形が分からない：上書きで記録を消しうるので書かない（五態の厳格な読み。無いときだけ初期値から）
  let sched=r0[kS].v||{v:1,props:{}}; sched.v=1;
  let st=null, log=r0[kL].v||[];
  evs.forEach(function(ev){
    ev.props.forEach(function(pid){ sched.props[pid]=RX.schedUpdate(sched.props[pid],!!ev.ok,!!ev.unsure,today); });
    if(!ev.ok && ev.tamper){
      if(!st){ st=r0[kT].v||{v:1}; st.v=1; if(!st.byTamper) st.byTamper={}; if(!st.byConceptTamper) st.byConceptTamper={}; }
      st.byTamper[ev.tamper]=(st.byTamper[ev.tamper]||0)+1;
      (ev.concepts||[]).forEach(function(c){ const k=c+'|'+ev.tamper; st.byConceptTamper[k]=(st.byConceptTamper[k]||0)+1; });
    }
    log.push({at:Date.now(),p:ev.props,ok:!!ev.ok,u:!!ev.unsure,m:ev.mode||''});
  });
  const wrote=[];
  const put=function(k,val){ if(!lsSet(k,val)) return false; wrote.push(k); return true; };
  const schedBack=function(){ let b; try{ b=JSON.parse(localStorage.getItem(kS)); }catch(e){ return false; } // 「投げなかった」ではなく「保存できた」を確かめる
    return po(b) && po(b.props) && evs.every(function(ev){ return ev.props.every(function(pid){ return po(b.props[pid]); }); }); };
  let fail=null;
  if(!put(kL,log.slice(-500))) fail=kL;
  else if(st && !put(kT,st)) fail=kT;
  else if(!put(kS,sched) || !schedBack()) fail=kS;
  if(!fail){ [kS,kT,kL].forEach(function(k){ noteSave(k,true); }); return true; }
  // 同じ処理の中で逆順に戻す（前に無かった鍵は消す）。待ちは残さない（跨処理・跨タブ・跨重載の待ち状態を持たない：合成稿 v3.3 原則 3）
  let back=true;
  wrote.slice().reverse().forEach(function(k){ if(!(r0[k].raw==null?lsDel(k):lsSetRaw(k,r0[k].raw))) back=false; });
  noteSave(fail,false); // 保存の故障は帯で知らせる（CR-11）
  return back?false:'partial';
}
/* 個人の重点＝この端末の練習で、誤答または自信なしのまま、まだ習得に至っていない命題。
 * 真題層には作答記録を配布しない（章程第 19 条）ので、解錠の有無に関係なく練習記録だけから決まる。 */
function rxPersonal(sched){
  const out={}, ps=(sched&&sched.props)||{};
  Object.keys(ps).forEach(function(pid){ const x=ps[pid]; if(x && !x.mastered && ((x.wrong|0)>0 || (x.unsure|0)>0)) out[pid]=true; });
  return out;
}
function rxQueue(){ // 个人重点即使没练过也当天进队列（E-44）
  const today=rxToday(), sched=lsGet(nk('rx:sched'),null)||{v:1,props:{}}, personal=rxPersonal(sched);
  const view={props:Object.assign({},sched.props||{})};
  return RX.dueQueue(App.rx.ix,view,today,{examDay:rxExamDay(),quizStmts:App.rx.quizStmts||{},personal:personal});
}
const RX_REVIEW_BATCH=20; // 今日の復習の一轮（ホームの「{k} 件ずつ」と同じ値）
/* 今日の復習の入口（U-52）：あれば全幅の主ボタン、なければ押せない「完了」の一行（灰色の禁用ボタンは押せそうに見える） */
function reviewDoneNode(key){ return el('div',{class:'rx-done jp'},[ el('span',{class:'rx-done-i','aria-hidden':'true',html:NEW_ICONS.check}), el('span',{text:t(key||'rxReviewNone')}) ]); } // key：新課は rxDailyNone（V-7）、旧課は引数なし // 旧課の首页も同じ行（総指揮 2026-10-13）
function rxReviewNode(q){
  if(!q.list.length) return reviewDoneNode('rxDailyNone');
  return el('button',{class:'btn rx-review',onclick:rxReviewRun,text:t('rxDailyTitle')+'　'+tf('rxDailyN',{n:q.list.length})});
}
function rxDailyItems(ps){ // 今日のおさらいの一轮：項目と順番は予定（dueQueue）のまま、どれを誤句で出すかだけを決める（清单 80）。誤句の数は ○× と同じ引き方（一条ごとに硬貨一枚）、ただし誤文のある項目の四分の三まで
  // 以前は誤文のある項目だけが半分の確率で誤句になり、誤文の無い項目が半分以上あるので ○ だけで八割近く取れた。上限は、同じ項目がいつも同じ誤句で出るのを避けるため（S6 12-24）
  const w=[], sp=[]; ps.forEach(function(p,i){ if(RX.wrongOnes(p).length) (RX.examSplit(p)?sp:w).push(i); }); // 期末と国試で答えの違う命題は誤文だけ（誤文も無いものは dueQueue が出さない）
  let K=0; ps.forEach(function(){ if(App.rng()<0.5) K++; }); K=Math.min(K,Math.round((w.length+sp.length)*0.75));
  const wr={}; sp.concat(rxShuffle(w).slice(0,Math.max(0,K-sp.length))).forEach(function(i){ wr[i]=1; });
  return ps.map(function(p,i){ const vs=RX.wrongOnes(p); return rxTFItem(p,wr[i]?vs[Math.floor(App.rng()*vs.length)]:null); });
}
function rxReviewRun(){
  const q=rxQueue(), ix=App.rx.ix;
  const items=rxDailyItems(q.list.slice(0,RX_REVIEW_BATCH).map(function(pid){ return ix.props[pid].prop; }));
  rxRun('rxDailyTitle',items,null,{kind:'daily'}); // kind：この一轮が今日のおさらいか（結果ページの分岐。題名の鍵では判断しない：V-7）
}

/* ---------- ホームの付加部（今日の復習・週の流れ・回ごとの掌握度・よく引っかかる型） ---------- */
function rxMasteryBar(Lc){
  const m=RX.mastery(Lc,lsGet(nk('rx:sched'),null));
  const seg=function(cls,n){ return el('i',{class:cls,style:'flex-grow:'+n}); };
  return el('span',{class:'rx-rail-bar rx-lec-bar','aria-hidden':'true'},[ seg('ma',m.mastered), seg('le',m.learning), seg('ne',m.new) ]);
}
function rxMasteryTot(Lc){ const m=RX.mastery(Lc,lsGet(nk('rx:sched'),null)); return m.mastered+m.learning+m.new; } // 数える命題の総数（questions_none の回は 0：011 Q-4）
function rxMasteryKids(Lc){ const out=[]; (rxMasteryLine(Lc).match(/[^：・\/]+[：・\/]?\s*/g)||[]).forEach(function(s,i){ if(i) out.push(el('wbr')); out.push(el('span',{class:'rx-nb',text:s})); }); return out; } // 区切りの後ろでだけ折る：狭い欄で「未着手」と数が別の行に分かれていた（清单 87）
function rxMasteryLine(Lc){
  const m=RX.mastery(Lc,lsGet(nk('rx:sched'),null));
  return t('rxMastery').replace('{n}',m.mastered+m.learning+m.new).replace('{a}',m.mastered).replace('{b}',m.learning).replace('{c}',m.new); // {n}＝その回の学習項目の総数（012 第15批 K-25）
}

/* ---------- 書き出し・取り込み（本課の rx:* と試験日だけ。X7-05 の教訓：取り消し用バックアップを先に書いて確認、
 * 各書き込みの戻り値を確認、失敗したら全部元に戻す。他課・旧課の鍵には触れない） ---------- */
function rxExportState(){
  return { v:1, sched:lsGet(nk('rx:sched'),null), stats:lsGet(nk('rx:stats'),null), log:lsGet(nk('rx:log'),null), examDate:getExamDate() };
}
function rxValidState(r){ // 取り込む新課の状態：入れ子の構造と型まで確かめる（壊れたものは丸ごと拒む。取り込み後に作答で落ちない）
  const plain=function(v){ return !!v && typeof v==='object' && !Array.isArray(v); };
  const cnt=function(v){ return Number.isInteger(v) && v>=0 && v<1e9; };
  const day=function(v){ return Number.isInteger(v) && v>=0 && v<1e6; };
  if(!plain(r) || r.v!==1) return false;
  if(r.sched!==null){
    if(!plain(r.sched) || !rxVerOk(r.sched) || !plain(r.sched.props)) return false; // 版は記録と同じ判定（rxVerOk）：知らない版の備份は取り込まない
    const ks=Object.keys(r.sched.props); if(ks.length>50000) return false;
    for(const k of ks){ const x=r.sched.props[k];
      if(!plain(x) || !(Number.isInteger(x.box) && x.box>=0 && x.box<RX.INTERVALS.length) || !day(x.due)
        || !cnt(x.streak) || !cnt(x.wrong) || !cnt(x.seen) || (x.unsure!==undefined && !cnt(x.unsure))
        || !(x.lastOkDay===null || day(x.lastOkDay)) || typeof x.mastered!=='boolean') return false; }
  }
  if(r.stats!==null){
    if(!plain(r.stats) || r.stats.v!==1 || !plain(r.stats.byTamper) || !plain(r.stats.byConceptTamper)) return false;
    for(const k in r.stats.byTamper) if(!cnt(r.stats.byTamper[k])) return false;
    for(const k in r.stats.byConceptTamper) if(!cnt(r.stats.byConceptTamper[k])) return false;
  }
  if(r.log!==null){
    if(!Array.isArray(r.log) || r.log.length>500) return false;
    for(const e of r.log) if(!plain(e) || !Number.isFinite(e.at) || !Array.isArray(e.p) || !e.p.every(function(x){ return typeof x==='string'; })
      || typeof e.ok!=='boolean' || typeof e.u!=='boolean' || typeof e.m!=='string') return false;
  }
  return r.examDate===null || r.examDate===undefined || (typeof r.examDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(r.examDate));
}
/* 新課の取り込み・取り消し：旧課と同じ仕組み（importBackup に「途中」の印つきで退避→書き込み→完了で印を外す）。
 * 守卫（importBlocked・holdsWriter）は applyImportPayload／undoImport の冒頭と、ここ自身の冒頭の両方で確かめる。
 * 失敗時：書き手を外れていたら巻き戻さない（新しい書き手のデータを上書きしない）；戻しきれたときだけ「元のまま」と言う。 */
function rxImportKeys(){ return RX_KEYS.concat(['examDate']); }
function rxApplyImport(obj){
  if(!quotaAdmit) return quotaAdmitted(rxApplyImport,this,arguments); // 直接呼ばれても：取り込みは軟い閘で止めない（applyImportPayload と同じ。WLR3 必改 1）
  if(importBlocked()) throw Object.assign(new Error('import blocked'),{restoreFailed:true}); // 直接呼ばれても同じ守卫（前回が途中で止まっていれば拒む）
  if(!holdsWriter()) throw writerOk ? Object.assign(new Error(t('storageBlocked')),{plain:true}) : Object.assign(new Error('not writer'),{ownershipLost:true}); // 書き手のまま札が読めない＝保存の故障：そう知らせる（失権なら黙って帯に任せる）
  if(!obj || obj._kind!=='quiz-progress-export') throw new Error(t('impBadFile'));
  if(!importForThisCourse(obj)) throw Object.assign(new Error(t('impWrongCourse')),{plain:true}); // 別の課のファイル・課程 ID が無効なファイル：そのまま見せる文で拒む（「形式が不正です」とは言わない：B-057・X15-01）
  if(!rxValidState(obj.rx)) throw new Error(t('impBadFile'));
  const keys=rxImportKeys(), raw={};
  try{ keys.forEach(function(k){ raw[k]=localStorage.getItem(nk(k)); }); }catch(e){ throw Object.assign(new Error(t('storageBlocked')),{plain:true}); } // 端末の値は一度だけ読む：読めなければ一つも書かずに拒む（CR433-10）
  if(['rx:sched','rx:stats'].some(function(k){ let v=null; try{ v=raw[k]==null?null:JSON.parse(raw[k]); }catch(e){} return rxNewer(v); })) throw Object.assign(new Error(t('dataNewer')),{plain:true}); // 版はいま読んだ同じ値で判じ、同じ値を退避に使う。先の版の記録は置き換えない（回滚後に古い備份で新しい記録を消さない：CR433-2・CR433-10）
  const backup={at:new Date().toISOString(),data:raw,keys:keys};
  const r=obj.rx, vals={'rx:sched':r.sched,'rx:stats':r.stats,'rx:log':r.log,'examDate':r.examDate==null?null:r.examDate};
  const sig={}; keys.forEach(function(k){ const v=vals[k]; sig[k]=(v===null||v===undefined)?null:importSig(JSON.stringify(v)); }); // 取り込む値の要約を書く前に退避へ（WLR2 必修 1・WLR-B2 WLB2-01）
  const hadBackupMark=hasUnsaved(nk('importBackup')); // 前から書けずにいた退避印（印が「途中」のまま残っている真の未決）は、今回の中止で消さない（X15f-01）
  if(!importBackupStart(backup,sig)){ if(!hadBackupMark) forgetUnsaved(nk('importBackup')); throw writerOk ? Object.assign(new Error(t('storageBlocked')),{plain:true}) : Object.assign(new Error('backup not saved'),{ownershipLost:true}); } // 退避を確かめてから書く（できなければ学習データに触れる前に中止：退避印の「書けずにいた」は外す：X15e-01）
  try{
    keys.forEach(function(k){ const v=vals[k];
      if(v===null||v===undefined){ if(localStorage.getItem(nk(k))!==null && !lsDel(nk(k))) throw new Error(k+' not removed'); }
      else if(!importPut(backup,function(){ return lsSet(nk(k),v); })) throw new Error(k+' not saved'); // 書けなければ要約を外して一度だけやり直す（WLR-B3）
    });
  }catch(err){
    if(!writerOk || fenceState()==='lost'){ if(writerOk) setWriter(false); loadProgress(); err.ownershipLost=true; throw err; } // 本当に書き手を外れたときだけ巻き戻さない。札が読めないだけ（保存の故障）なら巻き戻しを試す
    const restored=restoreRaw(raw,keys);
    loadProgress();
    if(restored){ importBackupDrop(backup); throw Object.assign(new Error(t('rxImpFail')),{plain:true}); } // 戻せた：取り消すものは無い
    if(writerOk){ importSigBack(backup,sig); err.restoreFailed=true; err.noUndo=!importBackupHasSig(); } else err.ownershipLost=true; // 戻しきれない：印つきのバックアップが残る。要約つきなら次の取り込みは止まり取り消しで戻せる、要約なし（降級）ならどちらも言わない（WLR-B4）
    throw err;
  }
  const noUndo=!importBackupDone(backup); // 完了：印を外す。降級した取り込みは退避を消して知らせる（WLR-B3）
  return { applied:keys.filter(function(k){ return vals[k]!==null && vals[k]!==undefined; }), skipped:[], noUndo:noUndo };
}
function rxUndoImport(){
  if(!holdsWriter()) return; // 直接呼ばれても書き手であることを札まで確かめる
  const b=lsGet(nk('importBackup'),null);
  if(!b||!b.data){ alert(t('impNoBackup')); return; }
  const keys=b.keys||rxImportKeys();
  if(!b.sig){ alert(t('impUndoUnverified')); return; } // 照合できない（古い版の退避）：戻さない（WLR2 必修 1）
  if(!importUnchanged(b,keys)){ alert(t('impUndoChanged')); return; } // 取り込みのあとに記録が変わった：戻さない（WLR1 WL-02）
  if(!markBackup(b,'pending',true)){ if(writerOk) alert(t('impRestoreFailed')); return; } // 書き戻す前に「途中」の印
  if(!restoreRaw(b.data,keys)){ loadProgress(); if(writerOk) alert(t('impRestoreFailed')); return; } // 途中で止まった：印つきのバックアップは消さない
  lsDel(nk('importBackup'));
  dataReplaced(); location.reload();
}

/* ---------- 跨课链接（全局概念 g:<slug>） ----------
 * 新课之间按命题的 concepts 互链；旧两课没有全局概念 id，只用映射表（content.legacy：g:→{旧课 ID: 旧课概念名}）单向链到旧课概念页，旧课数据不改。
 * 概念显示名取 content.concepts[g:].ja；没有显示名的概念不出 chip（不把内部键给人看）。 */
function rxOtherCourses(){ return courseList().filter(function(c){ return c.contract===RX.CONTRACT && (!App.course || c.id!==App.course.id); }); }
function rxPrefetchOthers(){ // 背景で他の新課の content を取り、関連リンクと切替の浮きの件数に使う（失敗しても何も起きない）
  const me=App.rx; App.rxOther=App.rxOther||{};
  rxOtherCourses().forEach(function(c){
    if(App.rxOther[c.id]) return;
    fetchJSONv(c.dir+'/content.json').then(function(v){
      if(!v || !v.data || v.data.schema!==RX.CONTRACT) return;
      App.rxOther[c.id]={meta:c,content:v.data,ix:RX.buildIndex(v.data)};
      if(me && App.rx===me) rxRefreshLinks(); // 表示中のカードにだけ差し込む（再描画しない＝読む位置・開閉を崩さない）
      rxCourseRowRefresh(c.id);
    }).catch(function(){});
  });
}
function rxIndexOf(cid){ // その課のいまの索引（表示中の課＝App.rx、ほかの新課＝背景取得したもの）。まだ無ければ null
  if(App.course && App.course.id===cid && App.rx && App.rx.ix) return App.rx.ix;
  const o=App.rxOther && App.rxOther[cid];
  return o?o.ix:null;
}
/* 预取缓存跨课保留；用时排除当前课（切课后当前课也在缓存里） */
function rxOthers(){ const me=App.course&&App.course.id; return Object.keys(App.rxOther||{}).filter(function(k){ return k!==me; }).map(function(k){ return App.rxOther[k]; }); }
function rxConceptLabel(slug){
  const all=[App.rx&&App.rx.content].concat(rxOthers().map(function(o){ return o.content; }));
  for(const ct of all){ const m=ct&&ct.concepts&&ct.concepts[slug]; if(m && typeof m.ja==='string' && m.ja) return m.ja; }
  return null;
}
function rxConceptN(slug){ // 概念頁（renderRxConcept）に並ぶ学習項目の数
  return [App.rx.ix].concat(rxOthers().map(function(o){ return o.ix; })).reduce(function(n,ix){ return n+ix.lectures.reduce(function(m,Lc){ return m+(Lc.props||[]).filter(function(p){ return (p.concepts||[]).indexOf(slug)>=0; }).length; },0); },0);
}
function rxConceptsOfCard(c){
  const ix=App.rx.ix, out=[];
  RX.cardProps(c).forEach(function(pid){ const e=ix.props[pid]; ((e&&e.prop.concepts)||[]).forEach(function(g){ if(out.indexOf(g)<0) out.push(g); }); });
  return out;
}
function rxRefreshLinks(){
  document.querySelectorAll('#view .rx-card').forEach(function(a){
    const e=App.rx.ix.cards[a.id.replace(/^rxc-/,'')], bd=a.querySelector('.rx-card-bd'); if(!e || !bd) return;
    const old=bd.querySelector('.rx-links'), nu=rxCardLinks(e.card);
    if(old) old.remove(); if(nu) bd.appendChild(nu);
  });
}
function rxGoOther(meta,lecId,cardId,propId,srcLec){ // 別の課の回へ：関連カードに着地し、戻るで元の課・元の位置へ（U-10）
  const src={meta:App.course,lec:srcLec,y:window.scrollY};
  enterCourse(meta,function(){
    if(srcLec) viewStack=[{key:'xback',noRestore:true,xname:(src.meta.title&&src.meta.title.ja)||L(src.meta.title),render:function(){ rxReturnTo(src); }}];
    renderRxLecture(lecId);
    if(cardId) rxGoCard(cardId,propId);
  });
}
function rxReturnTo(src){ enterCourse(src.meta,function(){ baseHome(); renderRxLecture(src.lec); requestAnimationFrame(function(){ window.scrollTo(0,src.y); }); }); }
function rxCardLinks(c){
  const gs=rxConceptsOfCard(c); if(!gs.length) return null;
  const kids=[];
  // 「関連」（他の課の回）は外す（S6 11-22：概念の重なりで自動に出ていた一列、選んだものではない）
  const named=gs.filter(rxConceptLabel);
  const chip=function(g){ return el('button',{class:'rx-chip jp',text:rxConceptLabel(g),onclick:function(){ renderRxConcept(g); }}); };
  if(named.length){ const row=el('div',{class:'rx-rel'},[ el('span',{class:'rx-rel-lb jp',text:t('rxConceptsLb')}) ].concat(named.slice(0,6).map(chip))); // 小標は押した先を言う（S6 12-06 概念签 1：「概念」だけでは押せる札か目印か分からなかった）
    if(named.length>6){ const rest=named.slice(6), more=el('button',{class:'rx-chip-more jp','aria-expanded':'false',text:tf('rxConceptMore',{n:rest.length}),onclick:function(){ // 7 個目の位置に「ほか n 件」：押すとその場で残りを全部出し、この札は消える（畳み直しはしない：前端计划 009 追加 7）
        const ns=rest.map(chip); ns.forEach(function(n){ row.insertBefore(n,more); }); more.remove(); ns[0].focus(); }});
      row.appendChild(more); }
    kids.push(row); }
  return kids.length?el('div',{class:'rx-links'},kids):null;
}
/* 概念页：本课与其他新课里挂这个概念的命题与卡片；旧课映射（单向） */
function renderRxConcept(slug){
  registerFrame(function(){ renderRxConcept(slug); },'rx-concept:'+slug);
  const kids=[ sectionHead(t('rxConcepts'),goBack), el('h1',{class:'rx-h jp',text:rxConceptLabel(slug)||''}), el('p',{class:'rx-syl rx-concept-lead jp',text:t('rxConceptLead')}) ]; // 頭の一行：この頁が何か・回の名前を押すとどこへ行くか（S6 12-06 概念签 4） // 見出し＝この画面の種類（「戻る 戻る」にしない：U-31）
  const sources=[{meta:App.course,ix:App.rx.ix,content:App.rx.content,here:true}].concat(rxOthers().map(function(o){ return {meta:o.meta,ix:o.ix,content:o.content,here:false}; }));
  sources.forEach(function(src){
    const rows=[];
    src.ix.lectures.forEach(function(Lc){
      (Lc.props||[]).forEach(function(p){
        if((p.concepts||[]).indexOf(slug)<0) return;
        const card=RX.firstCardOf(src.ix,p.id);
        rows.push(el('div',{class:'rx-gap'},[
          el('div',{class:'rx-prop'},[ rxMark(p,src.ix), el('span',{class:'rx-pt jp',text:p.text}) ]),
          el('button',{class:'rx-tri-go jp',text:t('rxKaiN').replace('{n}',Lc.kai)+'　'+(Lc.title||''),onclick:function(){
            if(!src.here) rxGoOther(src.meta,Lc.id,card); else if(card) rxGoCard(card,p.id); else renderRxLecture(Lc.id); }}) ]));
      });
    });
    if(rows.length){ kids.push(el('h2',{class:'rx-bh jp',text:L(src.meta.title)})); rows.forEach(function(r){ kids.push(r); }); }
  });
  const lm=App.rx.content.legacy, legacy=(lm && typeof lm==='object' && lm[slug] && typeof lm[slug]==='object')?lm[slug]:{};
  Object.keys(legacy).forEach(function(oid){
    const meta=courseList().filter(function(c){ return c.id===oid && c.contract!==RX.CONTRACT; })[0]; if(!meta || typeof legacy[oid]!=='string') return;
    kids.push(el('h2',{class:'rx-bh jp',text:L(meta.title)}));
    kids.push(el('button',{class:'rx-tri-go jp',text:legacy[oid],onclick:function(){ enterCourse(meta,function(){ renderConcept(legacy[oid]); }); }}));
  });
  setView(el('div',{class:'rx-lecture'},kids));
}

