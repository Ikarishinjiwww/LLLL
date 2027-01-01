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
    if(hadCourse){ toast(navigator.onLine===false?t('swCourseOff'):t('courseLoadFailToast').replace('{course}',L(meta.title))); return false; } // 旧課と同じ言い方：開けなかった課の名前と、通信を確かめること（清单 206）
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
  App.rx={ course:cv.data, content:tv.data, ix:ix, diag:v.diag.concat(ix.diag), vaultWait:true }; // vaultWait：過去問の錠を確かめ終わるまで（rxVaultInit が下ろす）
  loadProgress();
  bootHome(); // 回の途中の網址で開いたときは、首页を先に描かない（清单 243）
  requestWriter(false); // 旧課と同じ：書き手の待ち行列へ（空いていればすぐ書き手になり、becomeWriter が読み直す）
  showImportSkipped(); // 旧課と同じ：取り込み直後の再読み込みで一度だけ結果を知らせる（新課では呼ばれていなかった）
  rxVaultInit(); // 真题层：取封套、本机有钥匙则免口令解开（不阻塞首页）
  rxPrefetchOthers(); // 跨课链接用：背景取其他新课的公开内容
  if(typeof swPackNudge==='function') swPackNudge(meta); // 离线包：保存过的课缺了新内容就提示一次重存（offline.js）
  return true;
}

/* ---------- ホーム（回の一覧） ---------- */
function renderRxHome(still){ // still：同じ画面のまま確かめ直すとき（rxStill）。前と同じなら描かない // 新課ホーム＝臨床ホームと同じ骨格・同じ部品（検索条→問候・試験日・演習｜復習の切替・進捗卡→両側の中身→一言）。中身だけ新課の機能に差し替える（総指揮 10-18：既存の設計を搬す、新しい視覚言語を作らない）
  if(App.rxHomeOf!==App.course.id){ App.rxHomeOf=App.course.id; const v=lsGet(nk('rx:home'),null); if(v==='review'||v==='exam') App.homeTab=v; } // 前に開いていた側（演習｜復習）から：読み込み直しても・閉じて開き直しても（清单 183）。別の課へ行って戻ったときも、その課の側（旧課の首页は session.js で rxHomeOf を消す）
  registerFrame(renderHome,'home'); App.rxViewTmp=null; rxHideFor(null); // 隠した答えは回を離れたら元に戻す（保存しない）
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
  const node=el('div',{class:'home2 rx-home'},[ pad ]), was=still===true&&document.querySelector('#view .rx-home'); if(was){ rxSwapDiff(was,node); return; } setView(node,true); // rx-home＝新課ホームの印（回帰契約・smoke が見る）
}
function rxSwapDiff(a,b){ // 二つの木の違う所だけを新しい方に替える（清单 243：頁ごと替えると、入って来る途中の画面がもう一度薄くなった）。小卡の列・ボタン・枠は丸ごと：中の字だけ替えると、押したときの動きが古いまま残る
  if(a.outerHTML===b.outerHTML) return; const own=function(n){ return [].map.call(n.childNodes,function(x){ return x.nodeType===3?x.nodeValue:'\u0001'; }).join(''); };
  if(!a.matches('.subrow,.spanel,.flag,.stc,button') && a.children.length && a.children.length===b.children.length && a.tagName===b.tagName && a.className===b.className && own(a)===own(b)){ const B=[].slice.call(b.children); [].slice.call(a.children).forEach(function(x,i){ rxSwapDiff(x,B[i]); }); return; }
  const q='button,a[href],input,summary', i=[].indexOf.call(a.querySelectorAll(q),document.activeElement), me=a===document.activeElement; a.replaceWith(b); const n=me?b:i>=0?b.querySelectorAll(q)[i]:null; if(n) n.focus({preventScroll:true}); }
/* 書き手になった・過去問の錠が確かまった：頁ごと描き直さず、変わり得る所だけを替える（清单 243：回の途中で開き直すと、二度の描き直しのたびに別の行が一瞬見えた。押しかけたボタンも差し替わっていた）。
 * 変わり得る所＝回の頁では「演習」の欄（過去問の行）と右の補助欄（覚えた数・今日のおさらい）。同じなら何もしない。ここで済まない画面なら false（呼んだ側が描き直す） */
function rxStill(){ if(!isRxCourse() || !App.rx) return false; const top=viewStack[viewStack.length-1], k=top&&top.key;
  if(k==='home' && document.querySelector('#view .rx-home')){ renderRxHome(true); return true; }
  const pg=document.querySelector('#view .rx-lecture[data-lec]'), Lc=pg&&App.rx.ix.lecById[pg.getAttribute('data-lec')]; if(!Lc || k!=='rx-lec:'+Lc.id || document.querySelector('.nav-leave-fwd,.nav-leave-back')) return false;
  if(pg.classList.contains('rx-v-mem')!==(rxViewOf(Lc)==='mem')) return false; // ほかのタブで見せ方が替わっていた：頁ごと
  const old=document.getElementById('rx-prac'), swap=function(a,b){ if(!a || !b || a.outerHTML===b.outerHTML) return; const f=a.contains(document.activeElement)&&document.activeElement.getAttribute('data-mode'); a.replaceWith(b); const n=f&&b.querySelector('[data-mode="'+f+'"]'); if(n) n.focus({preventScroll:true}); };
  if(old){ const p=rxPracticeBar(Lc); if(!p) return false; p.id='rx-prac'; swap(old,p); }
  swap(pg.querySelector('.rx-rail'),rxRail(Lc)); return true; }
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
function rxPct(a,b){ const p=b?Math.round(a/b*100):0; return a>0&&a<b?Math.min(99,Math.max(1,p)):p; } // 一つでも覚えていれば 1% から、全部そろうまでは 99% まで（清单 172）
function rxStatCapNode(){ // 臨床 statCapNode と同じ作り：題数の代わりに命題の覚えた数
  const m=rxMasteryAll(), pct=rxPct(m.mastered,m.total), bar=function(cls,n){ return n?el('i',{class:cls,style:'flex:'+n+' 1 0;min-width:10px'}):null; };
  return el('div',{class:'stc'},[ el('div',{class:'stc-pr'},[
    el('div',{class:'prh'},[ el('span',{class:'prl',text:t('rxProgTitle')}), el('span',{class:'prn',text:m.mastered+' / '+m.total}) ]),
    el('div',{class:'prbar rx-prbar'},[ bar('ma',m.mastered), bar('le',m.learning), el('i',{class:'ne',style:'flex:'+m.new+' 1 0'}) ].filter(Boolean)), // 回格の棒と同じ三色（清单 172）：解いた分がすぐ見える
    el('div',{class:'prf'},[ el('span',{class:'prp',text:pct+'% '+t('progDone')}), el('span',{class:'prr',text:m.learning?tf('rxProgNow',{b:m.learning,c:m.new}):tf('rxProgLeft',{n:m.total-m.mastered})}) ])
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
  const wait=!!App.rx.vaultWait, mock=rxSubcard('exam',t('rxModeMock'),wait?'\u00a0':t(mockD),wait?null:act('mock'));
  const past=rxSubcard('lock',t('rxModePast'),wait?'\u00a0':t(pastD),wait?null:act('past')); // wait：錠があるかを確かめ終わるまで、説明の一行は空けて待つ（清单 217 ②）
  mock.classList.add('is-mock','is-'+vs); past.classList.add('is-past','is-'+vs); // 状態の印：契約・検索の目印
  if(wait){ mock.classList.remove('is-none'); past.classList.remove('is-none'); mock.setAttribute('aria-busy','true'); past.setAttribute('aria-busy','true'); }
  else if(vs==='none'){ mock.setAttribute('aria-disabled','true'); past.setAttribute('aria-disabled','true'); } // invalid は押すと設定が開くので無効扱いにしない（CR433-31）
  const any=App.rx.ix.lectures.some(function(L){ return rxModesFor(L).some(function(m){ return m.key!=='quiz' && !m.locked; }); }); // 全範囲の演習（清单 79）：過去問のパスワードが無くても使えるので二つの小卡の上に一段。過去問のほかに演習の無い課では出さない
  const all=any?rxSubcard('grid',t('rxAllPrac'),t('rxAllPracD'),function(){ rxModeSheet(App.rx.ix.lectures); }):null; if(all) all.classList.add('is-all');
  const w=homeTabWrap([ flag, el('div',{class:'subrow'},[ all, mock, past ].filter(Boolean)) ],[ rxRangePanelNode() ]); w.classList.add('rx-examtab'); return w; // rx-examtab：012 H-1 の間隔を演習側だけに
}
function rxModeSheet(Lc,of){ // of＝結果の「ほかの種類の演習を選ぶ」から開いたとき、元の一轮の「来た所」を引き継ぐ。回格→練法面板（Q-074）。回の配列なら全範囲の演習（清单 79）：行は回ページの演習欄と同じ源（rxModesFor）。一つだけなら直開、無ければ知らせる。面板は modal（viewStack に積まない）
  const all=Array.isArray(Lc), cid=App.course&&App.course.id;
  const cur=function(){ return !App.rx||!App.course||App.course.id!==cid?null:all?App.rx.ix.lectures:App.rx.ix.lecById[Lc.id]; }; // いまの索引から引き直す（面板を開いている間に切課・撤销があり得る）
  const L=cur(); if(!L) return;
  const modes=rxModesFor(L), fr=viewStack[viewStack.length-1], from=of?of.from:(!all && fr && fr.key==='rx-lec:'+Lc.id)?null:'home'; // 回のページで開いた面板（目次・「前に読んでいたところ」・回の終わり）から始めた練習は、回のページへ戻る：結果の戻る鈕もそう書く（S4 12-26）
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
  openModal(rxTtlShell(all?t('rxAllPrac'):t('rxKaiN').replace('{n}',L.kai)+'　',all?'':L.title,[ rows.length?el('p',{class:'sethelp jp rx-pick-sub',text:t('rxPickModeSub')}):null, rows.length?el('div',{class:'rx-pick','data-pick':'modes','data-lec':all?'all':L.id},rows):null,
    pend?el('p',{class:'rx-hint rx-qpend jp',text:t('rxQPendingNote')}):null, none?el('p',{class:'rx-hint rx-qpend rx-qnone jp',text:t('rxQNoneNote')}):null, foot ].filter(Boolean))); // 入口が一つも無い（解錠済みで本回に過去問が無い等）ときは「演習の種類をえらぶ」と空の一覧を出さず、説明と「この回のノートを読む ›」だけ
}
function rxTtlShell(a,name,body){ const n=modalShell(a+(name||''),body), h=n.querySelector('.modal-hd h3'); if(name){ h.classList.add('rx-bwd'); h.replaceChildren.apply(h,[a,el('wbr')].concat(rxPhraseKids(name,true))); } return n; } // 回名は語の中で折らない（清单 244）
function rxPastSheet(){ // 過去問→選回面板（Q-074）：題のある回だけ（題数つき）、単回なら直開。範囲は読書の続きの回に引きずられない
  const ix=App.rx&&App.rx.ix; if(!ix || rxVaultState()!=='unlocked') return;
  const lecs=ix.lectures.filter(function(L){ return rxQuizOf(L.id).length; });
  const start=function(L){ const L2=App.rx&&App.rx.ix.lecById[L.id]; if(!L2 || rxVaultState()!=='unlocked') return; const m=rxModesFor(L2).find(function(x){ return x.key==='quiz'; }); if(m) rxModeStart(m,L2,{from:'home'}); };
  if(!lecs.length){ toast(t('rxVaultNoneD')); return; }
  if(lecs.length===1){ start(lecs[0]); return; }
  const rows=lecs.map(function(L){ return el('button',{class:'rx-pkrow jp','data-lec':L.id,onclick:function(){ closeModal(); start(L); }},[
    el('span',{class:'pk-t rx-bwd'},[ t('rxKaiN').replace('{n}',L.kai)+'　' ].concat(rxPhraseKids(L.title||'',true))), el('span',{class:'pk-n',text:tf('rxQCount',{n:rxQuizOf(L.id).length})}), el('span',{class:'pk-a','aria-hidden':'true',text:'›'}) ]); });
  openModal(modalShell(t('rxPastPickTitle'),[ el('p',{class:'sethelp jp rx-pick-sub',text:t('rxPastPickSub')}), el('div',{class:'rx-pick','data-pick':'past'},rows) ]));
}
function rxKaiLine(m,tot){ // 回格の一行：「覚えた項目 0 / 184・学習中 3」。二列の狭い格では「・」から後ろを出さない（数は徽標のほうに出る：清单 172）
  const s=(m.learning?tf('rxKaiNow',{a:m.mastered,b:tot,c:m.learning}):tf('rxKaiSolved',{a:m.mastered,b:tot})).replace(/(\d) \/ (\d)/,'$1\u00a0/\u00a0$2'), k=m.learning?s.search(/[・，]/):-1;
  return [ el('span',{class:'kst',text:k<0?s:s.slice(0,k)}), k<0?null:el('span',{class:'kle',text:s.slice(k)}) ].filter(Boolean); }
function rxKaiMark(m,p){ // 徽標：「学習中」（狭い格では「学習中 3」）・「覚えた 24%」（ごく狭い格では「24%」：下の行に「覚えた項目 30 / 123」がある）
  if(!m.mastered) return m.learning?[ t('rxLearning'), el('span',{class:'kbc',text:'\u00a0'+m.learning}) ]:[ t('rxUntouched') ];
  const s=tf('rxKaiDone',{p:p}), k=s.lastIndexOf(' ')+1; return [ el('span',{class:'kbw',text:s.slice(0,k)}), s.slice(k) ]; }
function rxRangePanelNode(){ // 臨床 rangePanelNode の回格だけ（随机・苦手は新課に無い）：回ごとの覚えた割合、押すと回ページの演習の入口へ
  const ix=App.rx.ix, sched=lsGet(nk('rx:sched'),null), sub=el('div',{class:'rmap'}), all=rxMasteryAll();
  ix.lectures.forEach(function(L){ const m=RX.mastery(L,sched), tot=m.mastered+m.learning+m.new, p=rxPct(m.mastered,tot);
    sub.appendChild(el('button',{class:'kt',onclick:function(){ rxModeSheet(L); }},[ // 回格→練法面板（Q-074）：回ページを経由せず、選んだ練法をそのまま始める
      el('div',{class:'kh'},[ el('span',{class:'kn',text:tf('kaiN',{n:L.kai})}), tot?el('span',{class:'kb '+(m.mastered?(p>=80?'hi':'mid'):m.learning?'mid':'todo')},rxKaiMark(m,p)):el('span',{class:'kb-sp','aria-hidden':'true',text:t('rxUntouched')}) ]), // kb-sp：徽標と同じ寸法の見えない詰め物（標題行の高さを隣の回格と揃える：S6 011 十七 Q 乙） // 011 Q-4：数える命題が 0 の回（questions_none）は徽標・棒・「a / b 命題」を出さない（永遠の「未着手」にしない） // 未着手は新課の鍵 rxUntouched（zh「未开始」：S6 11-18）。kb-sp の詰め物も同じ字で寸法をそろえる
      el('div',{class:'ktt jp',text:L.title||'',title:L.title||''}),
      tot?rxMasteryBar(L):null, // 覚えた・学習中・未着手の三色（回一覧と同じ棒：新課の良い所を回格にも）
      tot?el('div',{class:'ksv mono'},rxKaiLine(m,tot)):null, // 数字の間は折らない空白（012 第15批 K-22：狭い格では「120 / 184」ごと二行目へ）
      L.questions_pending===true?el('div',{class:'kpend jp',text:t('rxQPendingKai')}):null, // 題が未そろいの回：「a / b 命題」の下に小字一行（009 D-7）
      RX.qnone(L)?el('div',{class:'kpend jp',text:t('rxQNoneKai')}):null // 011 Q-3：過去問のほかに演習の無い回も同じ位置に小字一行
    ].filter(Boolean))); });
  return el('div',{class:'spanel rx-range',id:'reviewHub'},[ // 012 H-1：見出しは「▦ 回ごとの進みぐあい」一層（新課は面板が回格一つで、上の「回をえらぶ」は同じことの言い直しだった）。rxRangeTitle・rxRangeSub は旧課だけ
    el('div',{class:'rmaphd'},[ el('span',{class:'mhic',html:NEW_ICONS.grid}), el('div',{class:'rmaphd-t'},[ el('b',{class:'jp',text:t('kaiReachLabel')}), el('small',{class:'jp',text:t('rxKaiReachSub')}) ]) ]),
    all.learning&&!all.mastered?el('p',{class:'rx-kaihow jp'},t('rxKaiHow').split(/(「[^」]*」)/).map(function(x,i){ return i%2?el('span',{class:'rx-nb',text:x}):x; })):null, // 「覚えた」がまだ一つも無いあいだだけ、なり方を一行（清单 172）
    el('div',{class:'rmapgroups'},[ el('div',{class:'rchap'},[ sub ]) ])
  ].filter(Boolean));
}
function rxReviewTabNode(){ // 復習側：読む（旗卡＋続きから）→ 覚える・答え方の原則（小卡）→ 回一覧 → 学習の振り返り
  const ix=App.rx.ix, rd=lsGet(nk('rx:read'),null), rl=rd&&ix.lecById[rd.lec], rc=rl&&rd.card&&ix.cards[rd.card]&&ix.cards[rd.card].card;
  const here=rl?t('rxKaiN').replace('{n}',rl.kai)+'　'+(rc?(rc.title||''):(rl.title||'')):null; // 読んだ所があれば、大きい钮がそのまま「続きから読む」（下に第何回・どのカード）。一度も読んでいないときだけ「読みはじめる」（清单 183）
  const flag=flagNode({icon:'book',pill:t('flagManualPill'),title:t('rxFlagReadTitle'),desc:t('rxFlagReadD'),cta:t(rl?'flagManualCont':'flagManualCta'),prog:here,progCls:'jp',onCta:rl?function(){ rxResume(rd); }:function(){ const L=ix.lectures[0]; App.rxViewTmp={lec:L.id,view:'read'}; renderRxLecture(L.id,null,{fast:true,page:0}); if(rxAtOf(L.id).c) rxHoldAt(L.id,null); else App.rxHold=null; }});
  const list=el('div',{class:'rx-lecs'}), ra=rxReadAll();
  ix.lectures.forEach(function(Lc){ const at=rxAtOf(Lc.id,ra), rm=at.f?'rxReadEnd':at.c||(rd&&rd.lec===Lc.id&&rc)?'rxReadMid':null; // どこまで読んだか（清单 183 ③）：解いた数だけだと、四頁読んでも「未着手」のままに見えた
    list.appendChild(el('button',{class:'rx-lec jp','data-lec':Lc.id,onclick:function(){ rxOpenLec(Lc.id); }},[
      el('span',{class:'rx-lec-n',text:t('rxKaiN').replace('{n}',Lc.kai)}), el('span',{class:'rx-lec-t'},rxPhraseKids(Lc.title)), rm?el('span',{class:'rx-lec-rd jp'+(at.f?' end':''),text:t(rm)}):null, el('span',{class:'rx-lec-go','aria-hidden':'true',text:'›'}),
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
  const put=function(tt,n){ for(let i=0;i<7;i++){ if(tt>=days[i].start && tt<days[i].start+86400000){ days[i].n+=n; break; } } };
  let g=[], last=0; const flush=function(){ if(!g.length) return; const m=g.filter(function(e){ return e.m==='mock'; }).length, ok=g.filter(function(e){ return e.m!=='mock' && e.ok; }).length; put(last,g[0].q||g.length<=5?1:m+ok+Math.ceil((g.length-m-ok)/2)); g=[]; };
  (Array.isArray(log)?log:[]).forEach(function(e){ const tt=(e&&(e.t||e.at))||0; if(!tt) return; any=true; if(g.length && Math.abs(tt-last)>2) flush(); g.push(e); last=tt; }); flush(); // 一回答えると、正しい項目と選んだ誤りの項目がそれぞれ一条ずつ残る（時刻は同じ）：まとめて一問（清单 214）。五条を超えるまとまりは、まとめて採点した以前の模擬試験（いまの模擬試験は一問ずつで、q の印がある）：当たった分は一条ずつ、外れた分は二条で一問とみる（今は一問ずつ時刻を変えて残す：rxSchedRecord の seq）
  return {days:days,total:days.reduce(function(s,d){return s+d.n;},0),any:any};
}
const RX_PH_LONG=12, RX_PH_END=/([はがのをにへとでもなるたや])(?!他|忘れ)(?=[\u3400-\u9FFF々ァ-ヴ])/g; // 句読点の無い長い段だけで使う折り目：助詞・連体形の終わりの字のあとに漢字・片仮名が来る所。送り仮名（取り｜扱い・受け｜入れ）の「り・け」は入れない。「その他」「もの忘れ」は割らない
/* カード名・問い用：数字・英字の前でも折れる（「…生存率と｜10年生存率」「…薬の｜3つの作用」）。「どの・この・その・何の」「やむを」「くも（膜）」の後ろでは折らず、「どの・どう・なぜ…」の前と「…て」「…から」の後ろ、「…が｜できる」で折る（清单 256） */
const RX_PH_CUT=/((?:など|ほど|くらい|のど|およそ)の)(?=[\u3400-\u9FFF々ァ-ヴA-Za-z0-9])|([どこそあ何]の|やむを|くも(?=膜))(?=[\u3400-\u9FFF々ァ-ヴA-Za-z0-9])|(?:[ぁ-ん]て|から|[はがのをにへとでもなるたやだ])(?!他|忘れ)(?=[\u3400-\u9FFF々ァ-ヴA-Za-z0-9])|が(?=でき[^方])|[はがをにでともへ](?=どの|どう|どこ|どれ|どちら|どんな|なぜ|いつ|だれ|それぞれ)|の(?=どこ|どれ|どちら)/g;
function rxPhCut(s){ return s.replace(RX_PH_CUT,function(m,a,b){ return b?m:m+'\n'; }).replace(/([ァ-ヴー]{9,})(?=とは$)/,'$1\n'); } // 320 の一行をほぼ埋める片仮名の名＋「とは」：「サイコオンコロジーと｜は」と割れるより「とは」を下へ
function rxPhraseKids(s,card){ // card＝カード名（右に「答えを隠す」が並び一行が短い：320 で 9〜10 字）：短い段でも文節で折れる・長い「（…）」は中でも折れる・終わりの「とは」だけを次の行に出さない（小改清单 117）
  // #12：回名は「・」「、」「）」の後ろでだけ折る（その後ろに <wbr>、CSS は .rx-lec-t の keep-all）。文字は純テキストのまま（標記は解釈しない）
  const out=[]; let cur='', nb=null; // nb：「（…）」は一つの塊（折らない）。WebKit は keep-all でも「（」の直後で折った（「障害（｜1）」：11-18 R12）
  const flush=function(){ if(!cur) return; // 句読点の無い段が RX_PH_LONG 字を超えたら文節の切れ目でも折れる：320 の一行（15 字）に入らない段は、折り目が無いと anywhere で語の中から折れた（「主な疾｜病」：医学 第11〜13回、12-24）
    (cur.length>(card?5:RX_PH_LONG)?(card?rxPhCut(cur):cur.replace(RX_PH_END,'$1\n')).split('\n'):[cur]).forEach(function(p,i){ if(i) out.push(el('wbr')); out.push(p); }); cur=''; };
  const S=String(s||''); let at=-1, skip=0;
  for(const ch of S){ at+=ch.length; if(skip>0){ skip-=ch.length; continue; } // skip：前の塊に入れた字
    if(ch==='（' && !nb){ flush(); if(card && at) out.push(el('wbr')); if(card && !(S.indexOf('）',at)-at<8)){ cur+=ch; continue; } nb='（'; continue; }
    if(nb!==null){ nb+=ch; if(ch==='）'){ const k=card?/^[ぁ-ん]{1,3}[」』]?$/.exec(S.slice(at+1)):null; if(k) nb+=k[0]; const kn=card&&!k?/^[、。・：」』]+/.exec(S.slice(at+1)):null; if(kn){ nb+=kn[0]; skip=kn[0].length; } out.push(el('span',{class:'rx-nb',text:nb})); out.push(el('wbr')); nb=null; if(k) break; } continue; }
    cur+=ch; if((card?'・、：＼':'・、').indexOf(ch)>=0){ flush(); out.push(el('wbr')); }
  }
  if(nb) cur+=nb; flush();
  if(!card) return out; const r=[].concat.apply([],out.map(rxKinsoku)); if(r[0] && r[0].nodeName==='WBR') r.shift(); return r; // 一番初めに折り所は要らない：入らない名は一字目の前で折れて空の一行ができる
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
  ix.lectures.forEach(function(L){ const m=RX.mastery(L,sched), tot=m.mastered+m.learning+m.new, has=(m.mastered+m.learning)>0, p=rxPct(m.mastered,tot); if(has) anyM=true;
    grid.appendChild(el('div',{class:'chrow2'},[ el('div',{class:'chn jp'},[ tf('kaiN',{n:L.kai})+'　' ].concat(rxPhraseKids(L.title||''))) ].concat(RX.qnone(L)?[ el('div',{class:'chq jp',text:t('rxQNoneKai')}) ]:tot?[ el('div',{class:'chb'},[ el('i',{style:'width:'+(has?p:0)+'%'}) ]), el('div',{class:'chv',text:m.mastered?p+'%':t(has?'rxLearning':'rxUntouched')}) ]:[ el('div',{class:'chsp','aria-hidden':'true',text:t('rxUntouched')}) ]))); }); // 011 Q-4（S6 十七）：過去問のほかに演習の無い回は棒と割合の代わりに rxQNoneKai（永遠の「未着手」にしない）；誤文が一つも無い回（数える命題 0：S6 12-06）は回名だけ（棒・「未着手」・rxQNoneKai を出さず、棒と割合の場所は見えない詰め物 .chsp：網格の列と行の高さを保つ） // 012 第15批 K-34：一字の「未」を新課の鍵 rxUntouched に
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

/* 割らない語（清单 127・67、S6 12-24）：「DSM-5」「WAIS-IV」のように英数字とハイフンで続く語（16 字まで。それより長いのは論文名・URL なので割れてよい）と、「第III」「第12」のような番号（清单 149）と、「●」とその後ろの名前は、行の終わりで分けない。
 * 字は変えない（割らないハイフンに置き換えると、写したとき・探したときに別の字になる）。中身は <rx-t> 一つに包む：格子や横並びの箱の中でも、もとの一つの字のまとまりとして並ぶ */
const RX_W=/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+|第(?:[IVX]+|[0-9]{1,3})(?![A-Za-z0-9])|●(?:[\u3400-\u9FFF々ァ-ヴー]{1,5}(?![\u3400-\u9FFF々ァ-ヴー])|[\u3400-\u9FFF々ァ-ヴー]{3}|[^\s])/g;
EL_TEXT=function(s,tag){ if(typeof s!=='string' || !/[-●第]/.test(s) || !isRxCourse() || /^(?:option|title|textarea|style|script)$/.test(tag)) return null;
  RX_W.lastIndex=0; let m, at=0, box=null; while((m=RX_W.exec(s))){ if(m[0].length>16) continue; box=box||document.createElement('rx-t'); if(m.index>at) box.appendChild(document.createTextNode(s.slice(at,m.index))); const w=document.createElement('rx-w'); w.textContent=m[0]; box.appendChild(w); at=m.index+m[0].length; }
  if(box && at<s.length) box.appendChild(document.createTextNode(s.slice(at))); return box; };
function rxTxt(s){ return EL_TEXT(s,'')||document.createTextNode(s); }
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
function rxViewOf(Lc){ const tv=App.rxViewTmp; if(tv && tv.lec===Lc.id) return tv.view; return rxViewPref()||(rxHasExplain(Lc)?'read':'mem'); } // rxViewTmp：落点のための臨時の表示（偏好には書かない。別の回を開く・首页に出る・利用者が切り替える、のどれかで消える。戻って開き直す画面は、そのときの見せ方を自分で覚えている：rxFrameSet）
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
function rxMemHas(c){ // 「覚える」で、題のほかに何か画くものがあるか（rxCard が画くものと同じ条件）。大意だけの段落で学習項目を立てないカードは、「覚える」では題と空の箱だけになる（清单 130、S6 12-26）
  const ix=App.rx.ix; return !!(c.names || (c.symptoms||[]).length || (c.rows && c.cols) || c.kind==='figure' || c.kind==='photo' || (c.blocks||[]).some(function(b){ return b && b.text; })
    || rxGroups(c).some(function(g){ return g.props.length || (g.f && (g.f.text || (g.f.variants||[]).some(function(v){ const e=ix.variants[v]; return e && !e.quiz; }))); })); }
function rxLecCards(Lc){ // この回で、いまの見せ方に出るカード（回の順、回末のカードも）。頁の切り方・「n/m」・目次・電脳の左の目次は必ずここから数える（一か所でも別に数えると、頁と目次がずれる）。「覚える」には画くものの無いカードを出さない（清单 130）。一枚も残らない回はそのまま全部
  const ix=App.rx.ix, all=RX.orderOf(Lc).map(function(id){ return ix.cards[id]&&ix.cards[id].card; }).filter(Boolean); if(rxViewOf(Lc)!=='mem') return all;
  const on=all.filter(rxMemHas); return on.length?on:all; }
function rxShownCard(Lc,id){ // いまの見せ方に出ているカードなら自分。出ていなければ、後ろで最初に出るカード、無ければ前のカード（回末のカードは回末どうしで、無ければ本文の最後のカード）
  const on=rxLecCards(Lc), has=function(x){ return on.some(function(c){ return c.id===x; }); }; if(has(id)) return id; const ix=App.rx.ix, ce=ix.cards[id]; if(!ce) return null;
  const deep=function(x){ return ix.cards[x].card.kind==='deep'; }, d=deep(id), ids=RX.orderOf(Lc).filter(function(x){ return ix.cards[x]; }), i=ids.indexOf(id), ok=function(x){ return has(x) && deep(x)===d; };
  return ids.slice(i+1).filter(ok)[0]||ids.slice(0,Math.max(0,i)).filter(ok).pop()||on.filter(function(c){ return c.kind!=='deep'; }).map(function(c){ return c.id; }).pop()||null; }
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
  const ix=App.rx.ix, card=rxHomeOf(p.id), id='rxref-'+(++rxRefSeq), k=x===undefined?rxExamK(p):null, ex=k?(k.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):(x||null); // data-prop は付けない（検索の選び先にしない：S1 と合意）。読み上げ名＝見える字＋学習項目の文（同じ名のリンクが並ぶため：WCAG 2.4.4・2.5.3）
  return rxTieIn(el('div',{class:'rx-pref','data-prop-ref':p.id},[
    el('div',{class:'rx-prop'},[ rxMark(p), el('span',{class:'rx-pt jp',id:id+'-t',text:p.text}) ]), ex,
    (card && ix.cards[card])?el('button',{class:'rx-tri-go jp',id:id+'-a','aria-labelledby':id+'-a '+id+'-t',text:t('rxRefGo'),onclick:function(){ rxGoWhy(card,p.id); }}):null ].filter(Boolean))); }
let rxRefSeq=0;
function rxExamRows(ex){ // 考試行の行：配布の串は「期末：〈text〉」「国試：〈text〉」（改行区切り；旧い配布は「／」）。標記を表示の字に換え、二行の text が同じなら一行に（S6 11-22：規則の短句・リンクは無し）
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
function rxTriSet(b,box,tr,open){ box.textContent=''; if(open) box.appendChild(rxTieIn(rxTriple(tr,b.__o))); b.setAttribute('aria-expanded',String(open)); b.textContent=t(open?'rxTriClose':'rxTriSee'); }
function rxViewSeg(Lc){ // 「読む」｜「覚える」：切り替えても、押したボタンは指の下から動かない（「覚える」だけの一行はカードの上に入る：カードの位置を守ると、頁の頭で押したとき画面ごと 95px 上がっていた）
  const v=RXR.view, seg=el('div',{class:'setseg rx-viewseg',role:'group','aria-label':t('rxViewLabel')});
  [['read','rxViewRead'],['mem','rxViewMem']].forEach(function(x){
    seg.appendChild(el('button',{class:'segbtn'+(v===x[0]?' on':''),'data-view':x[0],'aria-pressed':String(v===x[0]),text:t(x[1]),onclick:function(){
      if(rxViewOf(Lc)===x[0]) return; const y=seg.getBoundingClientRect().top, was=rxTopCard(), foc=seg.contains(document.activeElement), stuck=!!seg.closest('.rx-hs.on'); App.rxCont=null; rxSetView(x[0]);
      const id=was&&rxShownCard(Lc,was); // 「覚える」に出ないカードを読んでいた：後ろで最初に出るカードの頁へ（清单 130）。頁の切れ目は見せ方で変わり得るので、頁はカードから引く
      renderRxLecture(Lc.id,null,id?{page:rxPageOf(Lc,id)}:undefined); const n=id&&document.getElementById('rxc-'+id), dt=n&&n.closest('details'); if(dt) dt.open=true; if(stuck && id){ rxGoCard(id); return; } rxKeepSeg(y); // 貼り付いた行で押した：読んでいたカードの頭へ（行を指の下に留めると、頁の頭まで戻ってしまう）
      const nb=foc&&document.querySelector('#view .rx-lec-main .rx-viewseg [data-view="'+x[0]+'"]'); if(nb) nb.focus({preventScroll:true}); }})); }); // 焦点がこのボタンにあったなら、描き直したあとも同じボタンに（鍵盤で押すと頁の頭へ落ち、Tab が初めからになっていた：清单 156）
  return seg; }
function rxTopCard(){ const tb=rxTopEl(), b=tb?tb.getBoundingClientRect().bottom:0; // いま読んでいる（顶栏の下に最初に見える）カードの番号
  const n=[].slice.call(document.querySelectorAll('#view .rx-lec-main .rx-card')).filter(function(c){ return c.getClientRects().length && c.getBoundingClientRect().bottom>b+8; })[0]; return n?n.id.slice(4):null; }
function rxKeepSeg(y){ // 押した切り替えの行を、押したときの高さに留める（描き直しの直後・次の一枚・表の組み直しのあと）
  const go=function(){ const n=document.querySelector('#view .rx-lec-main .rx-viewseg'); if(n && n.getClientRects().length) window.scrollBy(0,n.getBoundingClientRect().top-y); };
  go(); requestAnimationFrame(go); setTimeout(go,120); }

function renderRxLecture(lecId,focusCard,opts){ // opts.fast：利用者が回を「開く」一回目だけ、首屏の外を布局せずに画く（V-06）。着地・戻る・描き直しは常に全布局。opts.cont：前に読んだカードから開く（rxOpenLec）。opts.keep：同じ画面の描き直し（幅の変化・再読み込み）
  const fs=App.rxFolds, op=document.querySelector('#view .rx-lecture[data-lec]'), folds=fs&&fs.lec===lecId?fs:!focusCard&&(!opts||opts.keep)&&op&&op.getAttribute('data-lec')===lecId?{v:op.classList.contains('rx-v-mem')?'mem':'read',d:rxFolds(op)}:null; App.rxFolds=null; // 開いていた畳み：戻ってきたとき・その場の描き直しで、開いたままに（清单 262）
  rxGpClose(); if(opts&&opts.cont&&focusCard) App.rxCont={lec:lecId,card:focusCard}; else if(focusCard||opts) App.rxCont=null; // 「前に読んでいたところ」の行と、開いている要点（二行下）：その場の描き直し（引数なし）では保ち、別の所へ移れば消す
  const tp0=viewStack[viewStack.length-1], fresh=!(opts&&opts.keep) && !(tp0 && tp0.key==='rx-lec:'+lecId);
  registerFrame(function(){ renderRxLecture(lecId); },'rx-lec:'+lecId);
  if(fresh){ App.rxJump=null; App.rxRet=null; } // 別の回・別の画面から新しく開いた：前の画面の「跳ぶ前の所」は持ち込まない。registerFrame のあと：離れる画面の一組に書き留めてから消す（先に消すと、戻ったとき「読んでいたところに戻る」が無くなっていた）
  if(focusCard||(opts&&!opts.keep)) App.rxSumOpen=null; // registerFrame のあと：離れる画面の「要点を開いていた」が先に書き留められ、戻ったとき開いたまま（S4 12-26）
  const ix=App.rx.ix, Lc=ix.lecById[lecId];
  if(!Lc){ goHome(); return; }
  const below=viewStack[viewStack.length-2]; // 戻り先の名前を戻るボタンに（演習から根拠へ来た／別の課から来た：U-11・U-10）
  const backLabel=(below&&/^rx-(run|redo|rev)$/.test(below.key))?t('rxBackToRun'):(below&&below.key==='rx-search')?t('rxBackSearch'):((below&&below.xname)?t('rxBackToCourse').replace('{c}',below.xname):null);
  const kids=[ sectionHead('',goBack,backLabel), /* 跳んで来ていれば rxBackLabel が「読んでいたところに戻る」に替える */ // 画面名は直下の h1（第N回 回名）。「ホーム」は戻り先で、この画面の名前ではない（U-31）
    el('h1',{class:'rx-h rx-lec-h jp'},[ t('rxKaiN').replace('{n}',Lc.kai)+'　', el('wbr') ].concat(rxPhraseKids(Lc.title||''))) ]; // 折り所は一覧の回名と同じ：「肝｜臓」「診断・治｜療」と語の中で折れていた（清单 157）
  if(Lc.syllabus && !rxSylDup(Lc)) kids.push(el('p',{class:'rx-syl jp rx-bwd',lang:'ja'},rxPhraseKids(Lc.syllabus,true)));
  kids.push(rxStarKey(Lc)); // ★ の見方（11-23 の一句 → d 甲′ S6 12-06：説明頁も入口も作らず回頁の頭。読む・覚える とも）
  const tools=rxLectureTools(Lc); kids.push(tools); // 頁内の「目次」薬丸は撤去（#38 ②・Q-075）：顶栏の #tocBtn（rx-lec-view で常駐、App.tocOpen＝rxOpenToc）と ≥1200 の左の常設目次（.rx-stoc）が同じ目次を開く
  if(App.rxViewTmp && App.rxViewTmp.lec!==Lc.id) App.rxViewTmp=null;
  if(focusCard && ix.cards[focusCard] && ix.cards[focusCard].lec===Lc.id && rxShownCard(Lc,focusCard)!==focusCard) App.rxViewTmp={lec:Lc.id,view:'read'}; // 行き先が「覚える」に出ないカード（検索・根拠・続きから読む）：この場だけ「読む」で開く。選んだ見せ方は書き換えない（清单 130）
  rxHideFor(Lc.id); RXR={view:rxViewOf(Lc), home:rxHomes(ix,Lc.id,true).home, done:{}}; App.rxHome={lec:Lc.id, map:RXR.home, view:RXR.view};
  const seg=rxViewSeg(Lc); kids.push(seg);
  const prac=rxPracticeBar(Lc); if(prac){ prac.id='rx-prac'; kids.push(prac); } // 演習の入口は要点より前（要点 10 件で首屏の外へ押し出されていた：U-56）
  const gl=rxGlossBlock(Lc); if(gl) kids.push(gl); // 用語ミニ表：要点の前。「覚える」にも出す（F10c：読者が「覚える」で探した。以前は方案 4-3 で「読む」だけ）
  const sum=rxSummaryBlock(Lc); if(sum){ sum.id='rx-sum'; kids.push(sum); }
  const order=rxLecCards(Lc);
  const mainAll=order.filter(function(c){ return c.kind!=='deep'; }), deep=order.filter(function(c){ return c.kind==='deep'; });
  // 窄幅（<1024）は塊ごとに翻頁（臨時方案 3）：ページ＝カード境界の規則で切る（rxPages）。焦点のカードがあればそのページ、無ければ覚えているページ。宽幅は一頁に鋪開（pages=null）
  const pages=readWide()?null:rxPages(Lc,mainAll), pageN=pages?pages.length:1;
  let pgIdx=0; if(pages){ if(opts&&typeof opts.page==='number') pgIdx=opts.page; else if(opts&&opts.page==='last') pgIdx=pageN-1; else if(focusCard){ const k=pages.findIndex(function(pg){ return pg.indexOf(focusCard)>=0; }); pgIdx=k>=0?k:(deep.some(function(c){ return c.id===focusCard; })?pageN-1:((App.rxPage||{})[Lc.id]||0)); } else pgIdx=(App.rxPage||{})[Lc.id]||0; /* 発展・ずれ・次の回は最後の頁にある */ pgIdx=Math.max(0,Math.min(pgIdx,pageN-1)); (App.rxPage||(App.rxPage={}))[Lc.id]=pgIdx; }
  rxTgOwn=!rxOthersKnown() || (rxTgOwn && rxTgOwn.lec===Lc.id && rxTgOwn.pg===pgIdx && document.querySelector('#view .rx-lecture[data-lec="'+Lc.id+'"]'))?{lec:Lc.id,pg:pgIdx}:null; rxConTg=null; // 概念の札：出ている頁をその場で描き直す（読み込みの直後に、記録の読み終わりと書き込み権で二度ある）あいだは、初めに描いたとおりに
  const main=pages?mainAll.filter(function(c){ return pages[pgIdx].indexOf(c.id)>=0; }):mainAll, first=!pages||pgIdx===0, last=!pages||pgIdx===pageN-1;
  if(!first){ [sum,gl,prac].forEach(function(n){ const i=n?kids.indexOf(n):-1; if(i>=0) kids.splice(i,1); }); } // 2 頁目以降：要点・演習・用語表は 1 頁目にある
  else if(prac){ const i=kids.indexOf(seg); kids[i]=el('div',{class:'rx-seg-row'},[ seg, el('button',{class:'btn sm ghost rx-prac-go jp','aria-haspopup':'dialog',onclick:function(){ rxModeSheet(Lc); }},[ t('rxPractice'), el('span',{'aria-hidden':'true',text:' ›'}) ]) ]); } // 手机：演習の六行（約 400px）が最初のカードを一屏半下へ押していた（清单 192）。切り替えの行の右の钮一つにして、押すと同じ六行の面板。どちらを出すかは CSS
  const hd=rxSecHeads(Lc), hasSec=Object.keys(hd).length>0; if(main.length && !pages && !hasSec) kids.push(el('h2',{class:'rx-bh jp',text:t('rxCards')})); // カードの無い回に空の見出しを出さない（break-ui B-3）。翻頁（窄幅）では見出しごと出さない：頁の数は頁底の翻頁条だけ（S6 11-23：同じ所に二つの計数、「カード」が二義）
  const all=(RXR.view==='mem' && main.length)?rxHideAllBar(Lc,main.concat(last?deep:[]).map(function(c){ return 'rxc-'+c.id; }),first):null; // 「覚える」：1 頁目は一句と钮を最初のカードのすぐ上に（S6 12-24）。2 頁目からは钮だけを「読む／覚える」の行の右に（同じ一句が毎頁の頭に四行出ていた：清单 120）
  if(all && first) kids.push(all); else if(all){ const vi=kids.findIndex(function(n){ return n && n.classList && n.classList.contains('rx-viewseg'); }); all.insertBefore(kids[vi],all.firstChild); kids[vi]=all; }
  if(all) rxHideStick(kids,all);
  const gw=RXR.view==='read'?rxGwMatcher(Lc):null, cont=App.rxCont&&App.rxCont.lec===Lc.id?App.rxCont.card:null; // gw：本文に出てくる用語（「覚える」には点線を付けない：意味が見えると思い出す練習にならない）
  const nmT={}; rxLecCards(Lc).forEach(function(c){ const k=rxNmKey(c.title||''); if(k && !nmT[k]) nmT[k]=c.id; });
  const cardN=function(c){ const n=rxCard(c); rxCardRef(n,nmT,Lc); if(gw) rxGwMark(n,gw); if(RXR.view==='mem') rxTieCards(null,[n]); return n; }; // 「覚える」は、隠す所を決める前に。「読む」は布局の直前に（rxTieCards：画面の外のカードは後回し）
  const pr={}; if(!pages && RXR.view==='read') main.reduce(function(p,c){ const ok=rxIsFig(c), far=!!hd[c.id] || (c.outside_final===true)!==(!!p && p.outside_final===true); if(p && ok && !far){ pr[p.id]='l'; pr[c.id]='r'; if(p.id===cont || c.id===cont) pr.at=p.id; return null; } return ok?c:null; },null); // 宽屏：続けて出てくる図・写真を二枚ずつ横に並べる（見比べる組が一画面に入らなかった：清单 158）。間にまとまりの見出しがあれば組まない。余った一枚はふだんどおり
  let ofHead=false; main.forEach(function(c){ if(c.outside_final===true && !ofHead){ ofHead=true; // 国試向けの補足（009 D-8）：内容側が主カードの末尾・発展の前に置く。引擎は並べ替えない
    kids.push(el('h2',{class:'rx-bh jp'+(hasSec?' rx-sec-h':''),id:'rx-outside',text:t('rxOutsideH')})); if(mainAll.filter(function(x){ return x.outside_final===true; })[0]===c) kids.push(el('p',{class:'rx-hint rx-of-d jp',text:t('rxOutsideD')})); } // 説明はこの節の最初のカードの頁だけ：頁送りで五頁にわたる回では、同じ四行が頁ごとに出ていた（清单 272）
    if(hd[c.id]) kids.push(el('h2',{class:'rx-bh rx-sec-h jp',id:hd[c.id].id,lang:'ja'},rxPhraseKids(hd[c.id].title,true))); // 大きなまとまりの見出し
    if(pr.at?c.id===pr.at:c.id===cont) kids.push(rxContRow(Lc)); const cd=cardN(c); if(pr[c.id]) cd.classList.add('rx-pair','rx-pair-'+pr[c.id]); kids.push(cd); }); // 右の一枚を読んでいたときも、行は組の上
  if(last && deep.length){
    const d=el('details',{class:'rx-deep',id:'rx-deep'},[ el('summary',{class:'rx-bh jp',text:t('rxDeep')}), el('p',{class:'rx-hint rx-of-d jp',text:t('rxOutsideD')}) ]);
    deep.forEach(function(c){ if(c.id===cont) d.appendChild(rxContRow(Lc)); const cd=cardN(c), ct=(c.title||'').trim(); if(ct===t('rxDeep').trim() || ct==='発展') cd.classList.add('rx-dup-t'); d.appendChild(cd); }); // 「発展」の直下に同名の見出しが重なるときは見出しを一つに
    kids.push(d);
  }
  const nx=ix.lectures[ix.lectures.indexOf(Lc)+1], pv=ix.lectures[ix.lectures.indexOf(Lc)-1]; // 回の終わりから次の回へ（U-39）
  if(pages) kids.push(rxPager(Lc,pgIdx,pageN,pv,nx)); // 窄幅：旧課読本と同じ翻頁条
  if(last) kids.push(el('div',{class:'rx-next'},[ // 読整屏第 8 条（S6 11-18）：読み終えたら次の一手。本回の演習（練法面板）を先に、その次に次の回（無ければホーム）
    sum?el('button',{class:'rx-next-sum jp',text:t('rxSumEnd'),onclick:function(){ rxSumGo(Lc); }}):null, // 要点を使うのは読み終えたあと：先に自分で確かめてから、題を解く（清单 167、S6 12-26）
    el('button',{class:'btn jp rx-next-prac',text:t('rxThisPrac'),onclick:function(){ rxModeSheet(Lc); }}),
    nx?el('button',{class:'btn ghost jp',text:t('rxNextLec'),onclick:function(){ rxOpenLec(nx.id); }}):el('button',{class:'btn ghost jp rx-next-home',text:t('rxGoHome'),onclick:function(){ goHome(); }}), // 次の回は前に読んだ所から、まだなら 1 頁目から（CR432-9・長回 1）
    nx?el('div',{class:'rx-next-t jp'},[ t('rxKaiN').replace('{n}',nx.kai)+'　', el('wbr') ].concat(rxPhraseKids(nx.title||''))):null ].filter(Boolean)));
  if(gw) kids.push(el('div',{class:'rx-gp-live',role:'status'})); // 用語の意味を出す所（読み上げは入った字を読む）
  const mainCol=el('div',{class:'rx-lec-main'},kids); if(gw) rxGwBind(mainCol,gw); if(folds && folds.v===RXR.view) rxFoldsOpen(mainCol,folds.d);
  const mid=!!focusCard, fast=mid||(!!(opts&&opts.fast)&&!App.rxLand); // mid：回の途中のカードへ（続き・検索・解説のリンク・戻る）。頭から開くときと同じく、見える所までを先に、残りはあとから（清单 255）
  const page=el('div',{class:'rx-lecture rx-lec-grid rx-v-'+RXR.view+(fast?' rx-cv':''),'data-lec':Lc.id},[ rxSideToc(Lc,mainCol), mainCol, rxRail(Lc) ]); // 宽屏（≥1200 目次｜本文、≥1440 ＋辅助栏）：U-41 样张。窄屏は目次と辅助栏を出さず従来どおり
  RXR=null; // 本拠の印し分けはこの描画のあいだだけ（概念ページ・演習の根拠・結果は全文のまま）
  setView(page); document.body.classList.add('rx-lec-view','rx-wide'); rxBackLabel(); rxRetDraw(); rxFitTables(page,mid?rxCvTo(page,focusCard):fast?rxCvNear(page,window.innerHeight*1.2):null); rxSideTocFit(page); if(RX_FIT_RO){ RX_FIT_RO.disconnect(); RX_FIT_RO.observe(mainCol); } if(RX_STEADY_RO){ RX_STEADY_RO.disconnect(); RX_STEADY.n=null; RX_STEADY_RO.observe(mainCol); } App.rxTocLec=Lc; App.tocOpen=function(){ rxOpenToc(Lc); }; // 表は、版面の幅を決める類（rx-wide）を付けてから測る（清单 131） // 目次は顶栏の 44px ボタン（≥1200 は左の常設目次）
  if(fast) requestAnimationFrame(function(){ requestAnimationFrame(function(){ rxFitRest(page); }); }); // 首屏の外は布局が後回し（rx-cv）。残りは次の画から少しずつ // 一度画いてから残りを布局（INP は最初の画までで決まる）
  rxMarkLanding(); rxSpy();
  if(opts&&opts.cont&&focusCard) rxContLand(Lc.id); else if(focusCard){ const n=document.getElementById('rxc-'+focusCard); if(n){ const dt=n.closest('details'); if(dt) dt.open=true; n.scrollIntoView({block:'start'}); } }
}

/* ===== 窄幅の分塊（臨時方案 3）：カード境界の規則で回を数頁に切る。カード id は書かない（データの順序と種類から毎回導く）。
 * 規則：図・写真のカードは直前のカードと同じ頁（答えが前のカードを指す）；頁の長さは本文の字数の当量で約 1800 字を目安、ただし 1 頁 2 枚以上・4 枚以下；
 * まとまり（rxSecs）の頭でも切る。ただし前の頁が 2 枚に足りなければ切らない；
 * 要点・演習・用語表は 1 頁目、発展・ずれ・次の回は末頁（renderRxLecture 側）。S7 の分頁境界（dc11e5aa）は節境界が基本だが、データに節が無いあいだは長さで切る。 ===== */
const RX_PAGE_CHARS=1800, RX_PAGE_MIN=2, RX_PAGE_MAX=4;
function rxCardWeight(c){ const A=function(x){ return Array.isArray(x)?x:[]; }, S=function(x){ return (typeof x==='string')?x.length:0; }; let n=S(c.title)+S(c.names); A(c.fields).forEach(function(f){ n+=S(f&&f.text)+S(f&&f.label); }); A(c.explain).forEach(function(b){ n+=S(b&&b.text); }); A(c.blocks).forEach(function(b){ n+=S(b&&b.text); }); A(c.rows).forEach(function(r){ A(r&&r.cells).forEach(function(x){ n+=S(x); }); }); A(c.symptoms).forEach(function(x){ n+=S(x); }); /* 配列でない・文字列でない欄は数えない（残缺データでも落ちない：HF1 の規則、夹具 N2） */ if(c.kind==='figure'||c.kind==='photo') n+=400; return n+120; }
function rxPages(Lc,main){ // main＝発展以外のカード（order の順）。戻り値＝[[id,...],...]
  const pages=[], hd=rxSecHeads(Lc); let cur=[], w=0, of=false, curOf=false; // of：国試向けの補足（outside_final）の節に入った。その最初のカードの前で必ず改頁（009 D-8）
  main.forEach(function(c){ const glue=(c.kind==='figure'||c.kind==='photo'); const cw=rxCardWeight(c), brk=(c.outside_final===true && !of);
    if(brk) of=true;
    if(cur.length && (brk || (hd[c.id] && cur.length>=RX_PAGE_MIN) || (!glue && ((w+cw>RX_PAGE_CHARS && cur.length>=RX_PAGE_MIN) || cur.length>=RX_PAGE_MAX)))){ pages.push(cur); cur=[]; w=0; curOf=false; }
    if(brk) curOf=true; cur.push(c.id); w+=cw; });
  if(cur.length){ if(pages.length && !curOf && !hd[cur[0]] && cur.length<RX_PAGE_MIN && pages[pages.length-1].length+cur.length<=RX_PAGE_MAX) pages[pages.length-1]=pages[pages.length-1].concat(cur); else pages.push(cur); } // 末尾の 1 枚だけの頁は前の頁に寄せる（国試向けの補足と、まとまりの頭から始まる頁は寄せない）
  return pages.length?pages:[[]];
}
function rxPageCount(L){ return readWide()?1:rxPages(L,rxLecCards(L).filter(function(c){ return c.kind!=='deep'; })).length; }
const RX_DOTS_MAX=10; // これを超える頁数は点を描かない（402pt 幅で約 12 点を超えると中段で切れる：前端計画 009 D-1）
function rxPager(Lc,page,total,pv,nx){ // 旧課 readerPager と同じ形（.rdr-pager）：前へ／次へ・点・n/m。端は隣の回へ
  let dots; if(total>RX_DOTS_MAX) dots=el('div',{class:'rdr-prog','aria-hidden':'true'},[ el('i',{class:'rdr-prog-f',style:'width:'+((page+1)/total*100)+'%'}) ]); // 点の代わりに細い進度線（長さ＝今の頁／総頁数）
  else { dots=el('div',{class:'rdr-dots','aria-hidden':'true'}); for(let i=0;i<total;i++) dots.appendChild(el('span',{class:i===page?'on':''})); }
  const pgn=el('span',{class:'rdr-pgn',role:'text','aria-label':t('dotPage').replace('{n}',String(page+1)).replace('{m}',String(total)),text:(page+1)+'/'+total});
  const go=function(pg){ if(rxAlignOff) rxAlignOff(); /* 前の頁の合わせ直しは終わり：指の触れない押し方（読み上げの二度たたき）だと残っていて、1 頁目の頭から引き下ろす */ if(rxReadTimer) rxReadFlush(); App.rxGlossOpen=null; App.rxSumOpen=null; /* 開いた用語表・要点は、頁をめくったら畳む：1 頁目へ戻ったとき、最初のカードが何屏も下になっていた（清单 240）。描く前に：描いたあとだと、作りかけの表の開閉の知らせが元に戻す */ renderRxLecture(Lc.id,null,{fast:true,page:pg}); if(pg>page){ App.rxHold=null; rxJumpClear(); } rxReadSave(); window.scrollTo(0,0); // 1 頁目は頁の頭。2 頁目以降は「読む／覚える」の行を顶栏のすぐ下に（題と ★ の説明は上に残る：清单 54、S6 12-24。毎回半屏ぶんの旧い頁頭を見ていた）
    if(!(pg>0)) return; const gapSeg=function(){ const n=[].slice.call(document.querySelectorAll('#view .rx-lec-main .rx-viewseg')).filter(function(x){ return !x.closest('.nav-leave-fwd,.nav-leave-back'); }).pop(), tb=rxTopEl(); return n?n.getBoundingClientRect().top-(tb?tb.getBoundingClientRect().bottom:0)-8:null; }, seat=rxPlacer(gapSeg);
    const place=function(){ const g=gapSeg(); if(g!=null && g+window.scrollY>document.documentElement.scrollHeight-window.innerHeight+1){ if(window.scrollY) window.scrollTo(0,0); return; } return seat(); }; // 短い頁で、その行まで上げられない：途中で止めると題が顶栏に半分隠れるので、頁の頭のまま
    place(); rxAlignLanding(null,null,null,Lc.id,place); }; // 図がまだ無い一瞬は頁が短く、Safari が位置を挟み直して 20px 低いままになっていた：動かすまで合わせ続ける（清单 155）
  let prev; if(page>0){ prev=el('button',{text:'‹ '+t('rdrPrev'),onclick:function(){ go(page-1); }}); }
  else { prev=el('button',{text:'‹ '+t('rdrPrev')}); prev.disabled=true; } // 読整屏第 8 条（S6 11-18）：翻頁条は本回の頁だけ。1 頁目の「前へ」に前の回（「‹ 第6回」）を出さない
  let next; if(page<total-1){ next=el('button',{text:t('rdrNext')+' ›',onclick:function(){ go(page+1); }}); }
  else { next=el('button',{text:t('rdrNext')+' ›'}); next.disabled=true; } // 末頁の「次へ」も押せない：次の回へは下の終わりの一块から
  return el('div',{class:'rdr-pager rx-pager'},[ prev, el('div',{class:'rdr-pmid'},[ dots, pgn ]), next ]);
}
function rxPageOf(L,cardId){ // 窄幅でそのカードが何頁目か（発展・無ければ最後の頁）。宽幅は 0
  if(readWide()) return 0; const main=rxLecCards(L).filter(function(c){ return c.kind!=='deep'; });
  const pages=rxPages(L,main), k=pages.findIndex(function(pg){ return pg.indexOf(cardId)>=0; }); return k>=0?k:pages.length-1; }
function rxRelayout(){ // 幅の境界をまたいだとき（core.js）：またぐ前に視口の上端線にかかっていたカードを錨にして描き直し、同じ相対位置へ（S4-041：宽→窄で 1 頁目に落ちて位置が消えていた。iPad の横⇄縦がちょうど 1024 をまたぐ）
  const L=App.rxTocLec; if(!L) return;
  const tb=rxTopEl(), line=(tb?tb.getBoundingClientRect().bottom:52)+8;
  let id=null, off=0;
  const cards=[].slice.call(document.querySelectorAll('#view .rx-lecture .rx-card')).filter(function(c){ return !c.closest('.nav-leave-fwd,.nav-leave-back') && c.id && c.id.indexOf('rxc-')===0; });
  const cur=cards.filter(function(c){ return c.getBoundingClientRect().bottom>line+24; })[0];
  const rec=[App.rxCur,App.rxCurPrev].filter(function(c){ return c && c.lec===L.id && c.card && c.w!==innerWidth && document.getElementById('rxc-'+c.card); })[0]; // 幅が変わる前の記録（今の幅で記された物は視口が戻ったあとの滚り＝信用しない）
  if(rec){ id=rec.card; off=-(rec.off||0); } // 幅が変わる前の記録（滚りごとに同期で記す＝CR432-6 の「速い滚りの直後」も新しい）。change の時点では新しい幅で版面が組み直され scrollY だけ残る（Chromium）か scrollY が 0 に戻っている（WebKit）ので、生の位置は錨にならない
  else if(cur){ id=cur.id.slice(4); off=cur.getBoundingClientRect().top-line; } // 記録が無い（開いてから一度も滚っていない）：今の位置から
  if(!id){ renderRxLecture(L.id,null,{page:(App.rxPage||{})[L.id]||0,keep:true}); return; }
  // off<0＝カードの途中を読んでいた
  const an=rec&&rec.a, ac=an&&an.r.indexOf('rxc-')===0?an.r.slice(4):null;
  renderRxLecture(L.id,null,{page:an&&an.r==='rx-next'?'last':rxPageOf(L,ac||id),keep:true}); rxWasW=innerWidth;
  if(an && rxAnchorTo(an,true,true)) return; // 読んでいた行へ（清单 160）。行が分からないときだけ、下のカードの位置で
  const n=document.getElementById('rxc-'+id); if(!n) return; const dt=n.closest('details'); if(dt) dt.open=true;
  const place=function(){ const m=document.getElementById('rxc-'+id); if(!m) return; const keep=Math.max(off,-(m.getBoundingClientRect().height-40)); // 途中なら途中のまま（幅が変わってカードが短くなった分は末尾 40px で止める）
    const t2=rxTopEl(), ln=(t2?t2.getBoundingClientRect().bottom:52)+8; // 上端線は毎回測り直す（WebKit は change の瞬間、固定の顶栏の矩形が古い scrollY 分ずれて返る）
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
function rxNakaKids(s){ // 「・」で並べた短い語（九字まで）は途中で折らない：表のセルと同じ決まり（宽表 6）
  const o=[]; let p=0, m; const re=/[^・、。，．：；／（）「」『』\s]{2,9}[・、]?/g; while((m=re.exec(s))){ const a=m.index, z=a+m[0].length; if(s[a-1]!=='・' && s[z-1]!=='・') continue; if(a>p) o.push(s.slice(p,a)); o.push(el('span',{class:'rx-nb',text:m[0]})); p=z; } if(p<s.length) o.push(s.slice(p)); return o; }
function rxGlossBlock(Lc){
  if(RX_FLAGS.glossary===false) return null; // 既定 true（オブジェクトごと差し替えられても出す）
  const at=rxGlossAt(Lc), rows=rxGlossRows(Lc).map(function(g,i){ return {g:g,i:i,k:at[g.term]}; }); if(!rows.length) return null; let pk=0; rows.forEach(function(r){ if(r.k<0) r.o=pk; else pk=r.o=r.k; }); rows.sort(function(a,b){ return a.o-b.o || a.i-b.i; }); // 初めて出てくるカードの順（データの並びは、回によって出てくる順ではない）。カードに出てこない語は、隣の語に付けたまま
  const cols=String(t('rxGlossCols')).split('／'); // 用語／読み／意味／注意（宽屏の表頭；窄屏は CSS で各行を縦に積む）
  // 窄屏は CSS で table・tr・td を block にする：表の意味が消えないよう role を明示し、thead は視覚だけ隠す（VoiceOver は列名を読む）。各 td の data-label＝列名（窄屏の「注意：」はここから）
  const cell=function(k,cls,text){ return el('td',{class:cls+' jp',role:'cell','data-label':cols[k]||''},rxNakaKids(text)); };
  const table=el('table',{class:'rx-gloss-t',role:'table'},[
    el('thead',{class:'rx-gloss-th',role:'rowgroup'},[ el('tr',{role:'row'},cols.map(function(c){ return el('th',{scope:'col',role:'columnheader',text:c}); })) ]),
    el('tbody',{role:'rowgroup'},rows.map(function(r){ const g=r.g; return el('tr',{role:'row','data-gloss-term':g.term},[ // data-gloss-term＝検索の落点用（回内で一意）
      r.k<0?cell(0,'rx-gl-term',g.term):el('td',{class:'rx-gl-term jp',role:'cell','data-label':cols[0]||''},[ el('button',{class:'rx-gl-go',onclick:function(){ rxGlossGo(Lc,g.term); }},rxNakaKids(g.term)) ]), cell(1,'rx-gl-yomi',g.yomi), cell(2,'rx-gl-gloss',g.gloss), cell(3,'rx-gl-note',g.note) ]); })) ]);
  const sm=el('summary',{class:'jp','data-close':t('close'),text:tf('rxGlossTitle',{n:rows.length})}); // data-close：開いているあいだ右端に出す「閉じる」（CSS）
  const d=el('details',{class:'rx-gloss',id:'rx-gloss'},[ sm, el('p',{class:'rx-hint rx-gw-hint jp',text:t('rxGlossHow')}), (RXR&&RXR.view==='read')?el('p',{class:'rx-hint rx-gw-hint jp',text:t('rxGwHint')}):null, el('div',{class:'rx-tbl-w'},[table]) ].filter(Boolean));
  sm.addEventListener('click',function(e){ if(!d.open){ requestAnimationFrame(function(){ rxFitTables(d); }); /* 開いた最初の画の前に組む */ return; } e.preventDefault(); rxBlockHead(d,function(){ d.open=false; }); }); // 開いているあいだ見出しは顶栏の下に貼り付く。閉じたら表の頭へ戻す（長い表の途中で閉じても、離れた所へ飛ばない：長回 2）
 // 内容は日本語：lang は付けずページに従う（Q-027）
  if(App.rxGlossOpen===Lc.id) d.open=true; // 開いていた用語表は描き直し（書き手の交代・言語の切替）でも開いたまま（記憶だけ：CR433-5）
  d.addEventListener('toggle',function(){ if(d.open) rxFitTables(d); /* 頁内検索などで開いたとき */ App.rxGlossOpen=d.open?Lc.id:(App.rxGlossOpen===Lc.id?null:App.rxGlossOpen); });
  return d;
}

/* 一枚要点：问句在前，点开才显示命题（先答后看）。没有 recall 的项不进（降级）。 */
function rxSylDup(Lc){ // 副題（シラバスの項目）が回名の言い直しなら出さない（清单 185 ⑤）：「てんかん、ダウン症」と「…（6）てんかん・ダウン症」。「〜系の疾患」の語尾を外した項目が全部回名にあるとき
  const p=function(s){ return s.replace(/[・\s]/g,''); }, T=p(String(Lc.title||'')); return String(Lc.syllabus).split(/[、，。]/).map(function(x){ return p(x).replace(/系?の?疾患$/,''); }).filter(Boolean).every(function(x){ return T.indexOf(x)>=0; }); }
function rxNameKids(s){ return String(s).split(/(「[^」]{1,12}」)/).filter(Boolean).map(function(x){ return x.charAt(0)==='「' && x.length<15?el('span',{class:'rx-btnm',text:x}):x; }); } // 説明の文に出てくる钮の名は、途中で折らない（「覚え｜る」：清单 166・193）
function rxStarKey(Lc){ // 回頁の頭：露しておくのは一句だけ（「読む」「覚える」が何をする所か：清单 193）。★・「•」・「期末試験：」の行の見方は、まだ一つも出てきていないので畳んでおく（清单 166、S6 12-26）。「読む」「覚える」で同じ物を出す：片方だけに置くと、すぐ下の切り替えの行が押した指の下から動く。「•」の付く項目が無い回では「•」の段を出さない（S6 12-24）
  const o=Object.keys(rxHomes(App.rx.ix,Lc.id).out).length>0, p=function(k){ return el('p',{class:'rx-k-ex'},rxNameKids(t(k))); };
  return el('div',{class:'rx-star-note rx-star-key jp'},[ el('p',{class:'rx-k-lead'},rxNameKids(t('rxLead'))),
    el('details',{class:'rx-k-more'},[ el('summary',{text:t(o?'rxStarMore':'rxStarMore0')}), p(o?'rxStarLead':'rxStarLead0'), o?p('rxStarDev'):null, p('rxStarExam'), rxHasAns(Lc)?p('rxStarAns'):null ].filter(Boolean)) ]); }
function rxHasAns(Lc){ const ix=App.rx.ix; return RX.orderOf(Lc).some(function(id){ const e=ix.cards[id], n=e?rxNoteAll(e.card):''; return ((ix.explain&&ix.explain[id])||[]).some(function(b){ return rxNoteExam(b.text||''); }) || (n && rxNoteExam(n)); }); } // 淡い色の文が一つも無い回では、その説明を出さない
function rxSumItems(Lc){ const ix=App.rx.ix; return ((Lc.summary&&Lc.summary.items)||[]).map(function(it){ return ix.props[it.prop]&&ix.props[it.prop].prop; }).filter(function(p){ return p && p.recall; }); }
function rxSummaryBlock(Lc){
  const ix=App.rx.ix, items=rxSumItems(Lc), nLec=items.filter(function(p){ return !rxOutside(p.id); }).length; // 件数の上限は無い（内容量は預設しない：預設数値裁定 v1）。ここでは切らない（.slice(0,10) で 11 件目以降が出ていなかった：旧 S5 指摘）
  if(!items.length) return null;
  const S=rxSecs(Lc), sk={}; S.forEach(function(x,k){ x.ids.forEach(function(id){ sk[id]=k; }); }); const kOf=function(p){ if(!S.length || rxOutside(p.id)) return -1; const k=sk[rxHomeOf(p.id)]; return k==null?S.length:k; }; // まとまりのある回は、本拠のカードのまとまりごとに（目次と同じ順・同じ名）
  items.sort(function(a,b){ return (rxOutside(a.id)-rxOutside(b.id)) || (kOf(a)-kOf(b)); }); // 講義以外の資料から補った問いは後ろへまとめ、小見出しを一つ置く（清单 63）。それぞれの中の順は変えない
  const cnt=el('span',{class:'rx-bar-n'}), x=el('button',{class:'rx-bar-x jp',text:t('close')}), bar=el('div',{class:'rx-sum-bar'},[ el('h2',{class:'rx-bh jp',text:t('rxSummary')}), cnt, x ]);
  const tail=el('span',{class:'rx-sum-tl'}), more=el('button',{class:'rx-sum-more jp','aria-expanded':'false',onclick:function(){ box.__go(); }},[ el('span',{class:'rx-sum-w'},[ el('span',{class:'rx-sum-nm',text:tf('rxSumRow',{n:items.length})}), tail ]) ]);
  const box=el('section',{class:'rx-sum'},[ el('h2',{class:'rx-sum-c'},[ more ]), bar ]); // 閉じているあいだは用語の行と同じ一行だけ（清单 48・167、S6 12-26）：まだ読んでいない回の問いが頁の頭に並ぶと、先に答えるのか飛ばすのか分からず、「残り n 件」はカードの数に読まれた
  const rows=items.map(function(p,i){
    const kk=rxExamK(p), ans=el('div',{class:'rx-sum-a jp hide'},[ rxPropLine(p,{noTriple:true}), kk?(kk.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):null ].filter(Boolean).concat(kk&&kk.differs?rxExamTog(p):[])), hint=el('span',{class:'rx-q-h',text:t('rxShow')}); // 期末照講義：答句と一緒に隠し・一緒に出す（考試行は答えを引いているので問いの横には出さない） // 期末框（期末と国試の答えが違う）の真下にだけ「講義と標準的な説明の違いを見る」（開くと二栏、既定は閉：S6 12-06 rs6 #1。同じ答えの一行には付けない）
    const btn=el('button',{class:'rx-sum-q jp','aria-expanded':'false',onclick:function(){ rxJumpClear();
      const open=ans.classList.toggle('hide')===false; btn.setAttribute('aria-expanded',String(open)); hint.textContent=t(open?'rxHideAns':'rxShow'); }},[ // 開いたら「答えを隠す」
      el('span',{class:'rx-q-t'},rxPhraseKids(p.recall||'',true)), hint ]); // 「核心」の小標は外す（S6 11-22：一行に ★ 一組だけ）
    const k=kOf(p); if(k>=0 && S[k] && (!i || kOf(items[i-1])!==k)) box.appendChild(el('h3',{class:'rx-sum-of rx-sum-s jp',lang:'ja'},rxPhraseKids(S[k].title,true)));
    if(i===nLec) box.appendChild(el('h3',{class:'rx-sum-of jp',text:t('rxDeep')}));
    const row=el('div',{class:'rx-sum-i'},[btn,ans]); box.appendChild(row); return row;
  });
  const xs=[].slice.call(box.querySelectorAll('.rx-sum-i,.rx-sum-of'));
  box.__open=function(on){ xs.forEach(function(r){ r.classList.toggle('rx-sum-x',!on); }); box.classList.toggle('is-open',on); App.rxSumOpen=on?Lc.id:null; // 開いているあいだ、見出しの行は「何件目まで見たか」と「閉じる」を出して顶栏の下に貼り付く（長回 2）
    if(on) rxSumCount(box); else { const n=rxSumFrom(Lc); tail.textContent=n?tf('rxSumCont',{n:n+1}):t('rxSumTail'); } };
  box.__go=function(land){ if(rxAlignOff) rxAlignOff(); /* 目次の着地をまだ合わせている途中なら、そちらはやめる（合わせ直しに引き戻されない） */ const i=Math.min(rxSumFrom(Lc),rows.length-1); App.rxSumPos=null; box.__open(true); // 前に途中まで見ていれば、次の件を見出しのすぐ下に。land：目次・回の終わりから来た（初めからなら頭へ）
    if(i) window.scrollBy(0,rows[i].getBoundingClientRect().top-rxLine()-bar.offsetHeight); else if(land){ box.scrollIntoView({block:'start'}); rxFocusLanding(box); return; }
    rows[i].querySelector('.rx-sum-q').focus({preventScroll:true}); };
  x.addEventListener('click',function(){ rxReadFlush(); rxBlockHead(box,function(){ box.__open(false); }); more.focus({preventScroll:true}); });
  box.__open(App.rxSumOpen===Lc.id);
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
  const homes=[]; ids.forEach(function(pid){ const h=rxHomeOf(pid); if(homes.indexOf(h)<0) homes.push(h); }); // 同じカードにある項目はまとめて、行き先は一つ
  const rows=homes.map(function(home){ const ps=ids.filter(function(pid){ return rxHomeOf(pid)===home; }), lo=ix.cards[home].lec, other=lo!==lec?ix.lecById[lo]:null, id='rxprq-'+(++rxPrqSeq);
    return el('div',{class:'rx-prq-i'},[].concat.apply([],ps.map(function(pid,i){ const p=ix.props[pid].prop, k=rxExamK(p); return [ el('p',{class:'rx-prq-t jp',id:id+'-t'+i,lang:'ja','data-prq-for':pid,text:p.text}), k?(k.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):null ]; })).concat([ // 文はまるごと（清单 143：札に前の十七、八字しか出ず、三人とも押せると気づかなかった）。★は付けない（このカードの学習項目に見える）。行き先は、ほかの所と同じ「「カード名」のカードで確かめる」の文字鏈（清单 126・18）
      el('button',{class:'rx-prq rx-tri-go jp',id:id+'-a','data-prq':ps[0],'aria-labelledby':id+'-a '+ps.map(function(_,i){ return id+'-t'+i; }).join(' '),onclick:function(){ const e=ix.cards[home], L0=e&&ix.lecById[e.lec]; rxJumpMark(L0,home,true); rxGoCard(home,ps[0],{anchor:'prop',hold:true}); }}, // 読み上げ名＝見える字＋学習項目の文（rxPropRef と同じ）。落点＝本拠の行（C-N01 の anchor/hold）。別の回は rxGoCard が描いてから落ちる
        [ other?el('span',{class:'rx-prq-k',text:t('rxKaiN').replace('{n}',other.kai)}):null ].filter(Boolean).concat(rxSeeCardKids(home))) ]).filter(Boolean)); });
  return el('div',blk?{class:'rx-prereq rx-prereq-blk','data-explain-prq':blk}:{class:'rx-prereq'},[ el('div',{class:'rx-prq-l jp',text:t('rxPrereq')}) ].concat(rows));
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

function rxRefs(a){ return el('div',{class:'rx-refs jp'},[ el('span',{class:'rx-ui',text:t('rxRefsLb')}), a.join(App.lang==='zh'?'、':'・') ]); } // 出どころの一行：頭に「出典：」（清单 41）。中文では「・」で区切らない
function rxTriple(tr,o){
  const ix=App.rx.ix, noEx=!!(o&&o.noExam);
  const refs=(tr.standard_refs||[]).map(function(r){ return ix.refs[r]&&ix.refs[r].short; }).filter(Boolean);
  return el('div',{class:'rx-tri'},[
    el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriLec')}), el('p',{class:'jp',text:tr.lecture||''}) ]),
    el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriStd')}), el('p',{class:'jp',text:tr.standard||''}),
      refs.length?rxRefs(refs):null ].filter(Boolean)),
    noEx?null:el('div',{class:'rx-tri-c'},[ el('div',{class:'rx-tri-h jp',text:t('rxTriExam')}), el('p',{class:'jp'},rxExamKids(tr.exam)) ])
  ].filter(Boolean));
}

function rxGoCard(cardId,propId,opts){ // opts.reveal：遮っていれば解く（検索の落点だけ）。opts.anchor==='prop'：その命題の行を顶栏下約 1/3 に。opts.hold：高亮を利用者が動かすまで（最長約 3 秒）。検索の「本文」落点用（复查 C-N01）。他の呼び手は従来どおりカード頭
  opts=opts||{};
  const ce=App.rx.ix.cards[cardId]; if(!ce) return; rxFitFlush(); if(!App.rxSumPos) rxSumMark(propId); if(rxReadTimer) rxReadFlush(); // 跳ぶ前に、読んでいた所を記す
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
  const rowSel=opts.row || ((opts.anchor==='prop' && propId)?'[data-prop="'+propId+'"]':null), row=rowSel&&n.querySelector(rowSel); // opts.row：カードの中の任意の行（検索の落点：讲解块 [data-explain]。4.3.3 #1）。opts.all：当たる物をぜんぶ光らせる（表の一行＝いくつもの格）
  if(row) for(let d=row.closest('details');d && n.contains(d);d=d.parentElement&&d.parentElement.closest('details')) d.open=true; // 「講義以外の資料から」の栏に畳まれている段
  if(row) window.scrollBy(0,row.getBoundingClientRect().top-rxRowTarget()); else n.scrollIntoView({block:'start'}); // 行が見つからなければカード頭
  App.rxLand={card:cardId,prop:propId,row:opts.row||null,all:!!opts.all,until:Date.now()+(opts.hold?3000:1600),hold:!!opts.hold}; rxHoldAt(App.rx.ix.cards[cardId].lec,cardId); rxRetAt(App.rx.ix.cards[cardId].lec,cardId);
  rxMarkLanding(); rxAlignLanding(cardId,row?rowSel:null);
  rxFocusLanding((opts.all && row && !row.closest('.rx-tt') && row.closest('tr'))||row||n); // #31：着いた行（無ければカード）へ焦点——鍵盤・読み上げが「どこに来たか」を得る。別の回なら renderRxLecture が h1 に置いた焦点をここで行へ移す
}
/* 練習の「「…」のカードで確かめる」の行き先（清单 261、S6 01-01）：間違えた人が見たいのは、いま読んだばかりの一文ではなく、そのわけを言っている段。
 * その項目に挂かっている段（いくつもあれば、字のいちばん重なる段）。挂かっていない段でも、その項目の半分以上（挂かっている段が一つも無ければ六割以上）を言っていて、その項目の数字がぜんぶ入っていて、挂かっている段より二割五分以上多ければ、そちら（清单 297：段を分けたあと、挂け先が前の段に残っている）→ 表の行の項目は、半分以上を言っている段が無ければその行ぜんぶ（すべての行に挂かっていれば、カードの名）→ 段の無い図・写真はカードの名 → ほかはその項目の行。 */
function rxWhyAt(cid,pid){
  const ix=App.rx.ix, e=ix.props[pid], c=ix.cards[cid]&&ix.cards[cid].card; if(!e || !c) return {};
  const two=function(x){ const s=String(x||'').replace(/[\s、。，・：「」『』（）()]/g,''), o={}; for(let i=0;i<s.length-1;i++) o[s.slice(i,i+2)]=1; return o; }, a=Object.keys(two(e.prop.text)); let best=null, top=-1;
  const E=ix.explain&&ix.explain[cid]||[], has=function(b){ return (b.props||[]).indexOf(pid)>=0; }, any=E.some(has), num=function(x){ return String(x||'').replace(/,/g,'').match(/\d+(?:\.\d+)?/g)||[]; }, N=num(e.prop.text); let said=0;
  E.forEach(function(b){ const g=two(b.text), m=a.filter(function(k){ return g[k]; }).length, n=has(b)?m:m>=a.length*(any?.5:.6) && N.every(function(q){ return num(b.text).indexOf(q)>=0; })?m-a.length*.25:-1; if(n>top){ top=n; best=b; said=m; } });
  const R=(c.rows&&c.cols)?c.rows.map(function(r,i){ return (r.props||[]).indexOf(pid)>=0?i:-1; }).filter(function(i){ return i>=0; }):[];
  if(best && (!R.length || said*2>=a.length)) return {row:'[data-explain="'+best.id+'"]'};
  if(R.length) return R.length<c.rows.length || R.length===1?{row:R.map(function(i){ return '.rx-tbl [data-r="'+i+'"]'; }).join(','),all:true}:{};
  return c.kind==='figure'||c.kind==='photo'?{}:{prop:pid}; }
function rxGoWhy(cid,pid){ // 「覚える」の人も、この一回だけ「読む」で開く（段は「読む」にしか出ない。次に自分で入れば「覚える」のまま）。戻れば元の題
  const e=App.rx.ix.cards[cid]; if(!e) return; const Lc=App.rx.ix.lecById[e.lec], w=rxWhyAt(cid,pid); if(rxViewOf(Lc)!=='read') App.rxViewTmp={lec:e.lec,view:'read'};
  renderRxLecture(e.lec,cid); rxGoCard(cid,w.prop||null,{anchor:w.prop?'prop':null,row:w.row||null,all:!!w.all,hold:true}); }
function rxFocusLanding(n){ // preventScroll：対位（rxAlignLanding）の位置を動かさない
  if(!n) return;
  const card=n.closest&&n.closest('.rx-card.rx-hidden'); // 「覚える」で遮っているカード（CR433-38 必修 1）：遮った中身（aria-hidden）には焦点を入れず、その場の「答えを見る」鈕（遮った単位 role=button）か、無ければカード頭の「表示する」鈕へ
  let toHead=false;
  if(card && n!==card){ const u=n.closest(RX_UNIT); if(u && u.getAttribute('role')==='button') n=u; else if(!n.closest('[aria-hidden="true"],[inert]')){ /* 行そのものは読み上げ木に残っている（遮りの外）：そのまま行へ */ } else { n=card.querySelector('.rx-hide-t:not(.rx-hide-off)')||card.querySelector('.rx-fig-o')||card; toHead=true; } }
  if(n.closest && n.closest('[aria-hidden="true"],[inert]')) { const c2=n.closest('.rx-card'); n=(c2&&(c2.querySelector('.rx-hide-t:not(.rx-hide-off)')||c2.querySelector('.rx-fig-o')))||c2||n; toHead=true; } // 念のため：読み上げ木から外れた所へは入れない
  if(!n.hasAttribute('tabindex')){ n.setAttribute('tabindex','-1'); n.setAttribute('data-rxfocus','1'); n.addEventListener('blur',function off(){ n.removeEventListener('blur',off); if(n.getAttribute('data-rxfocus')==='1'){ n.removeAttribute('tabindex'); n.removeAttribute('data-rxfocus'); } }); } // 自分が付けた tabindex は焦点が離れたら外す（Tab 順に残さない）
  if(toHead){ const c=n.closest('.rx-card'); if(rxAlignOff) rxAlignOff(); // 頭へ回退：行への錨（rxAlignLanding）を止めないと 400ms 後の対位が行を 1/3 に引き戻し、焦点の頭が視口の外へ出る（CR433-38c Codex 1）
    if(c && c.id.indexOf('rxc-')===0) rxAlignLanding(c.id.slice(4),null); // 錨を頭に付け替える（カード頭を顶栏の下に、利用者が動くまで保つ）
    const r=n.getBoundingClientRect(), tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0; if(r.top<top || r.bottom>window.innerHeight) n.scrollIntoView({block:'start'}); } // 最初の一回はすぐ合わせる（錨の最初の刻みは 400ms 後）
  try{ n.focus({preventScroll:true}); }catch(e){} }
function rxRowTarget(){ const tb=rxTopEl(), b=tb?tb.getBoundingClientRect().bottom:52; return b+(window.innerHeight-b)/3; } // 行の落ち着き先：顶栏の下、残りの高さの 1/3
let rxAlignOff=null, rxAlignPlace=null; // rxAlignPlace：いま合わせ続けている合わせ方（fn のときだけ）
function rxAlignLanding(cardId,rowSel,rootId,lecId,fn){ // fn：合わせ方そのもの（rxAnchorTo・rxContLand：何が動いても同じ行へ） // rootId・lecId：カード以外の根（用語表：rx-gloss） // rowSel：命題の行に合わせる（C-N01）。無ければカード頭 // 着地したカードを「要素」で錨止め：図の非同期読み込み・書き手確定後の描き直し・入場の変形で版面が動くあいだ、顶栏の下へ合わせ直す。
  // 利用者がスクロール・タップ・キーを使うまで（最長 10 秒）錨を保つ：その間に版面が伸び縮みしたら合わせ直す（收尾清单 U-10：数字の y で戻すと押し流されていた）
  if(rxAlignOff) rxAlignOff();
  const view=document.getElementById('view'), t0=Date.now(), evs=['wheel','touchstart','keydown','pointerdown']; // popstate では止めない：切課のときアプリ自身の履歴整理（見張りを外す history.back）が後から届き、新しい落点の対齐まで止めていた（U-10b）
  rxRetDraw(); // 着いた所が決まってから：帯が出る分は、下の align が合わせる
  const ce=cardId?App.rx.ix.cards[cardId]:null, lk=ce?ce.lec:lecId, fk=lk?'rx-lec:'+lk:null, rid=rootId||('rxc-'+cardId); // 合わせ直すのは、この回が最前面の画面のあいだだけ
  let done=false;
  const align=function(){ if(done) return; if(Date.now()-t0>10000){ finish(); return; } // 合わせ続けるのは利用者が動くまで（evs で finish）か落点から 10 秒まで（ここで判る：tick・ResizeObserver・画像の load のどの経路から来ても。CR433-33）。強調の窓（rxLand.until）とは切り離す：利用者が動いていないあいだに遅れて届いた図などで版面が伸びたら、落点を元の位置へ補償する（ブラウザの滚动锚定と同じ。総指揮 10-19 の CR433-11 更正・U10b）。動いたあとに引き戻す「回跳」は evs で止まる
    const fr=viewStack[viewStack.length-1]; if(!fr || fr.key!==fk){ finish(); return; } // 別の画面へ移った：止める（離場層のカードを見つけて新しい画面を動かしていた：N-A）
    if(fn){ if(fn()===false) finish(); return; }
    const n=document.getElementById(rid); if(!n || n.closest('.nav-leave-fwd,.nav-leave-back')) return;
    const r=rowSel&&n.querySelector(rowSel); if(r){ const d=r.getBoundingClientRect().top-rxRowTarget(); if(Math.abs(d)>24) window.scrollBy(0,d); return; }
    const tb=rxTopEl(), b=(tb?tb.getBoundingClientRect().bottom:52)+16, m=parseFloat(getComputedStyle(n).scrollMarginTop), to=m>b+20?m:b, top=n.getBoundingClientRect().top; // 全部隠しているあいだは「読む／覚える」の行も貼り付く（scroll-margin が 46px 深い）：帯が出た分を足りていると数えて、その行に隠れていた（320）
    if(top<to-17 || top>to+32) n.scrollIntoView({block:'start'}); };
  const ro=(typeof ResizeObserver==='function')?new ResizeObserver(function(){ align(); }):null; // その場で合わせる（描く前）：次のフレームに回すと、前の図が遅れて入ったとき、目標が一、二フレームずれて見えた（清单 151）
  if(ro && view) ro.observe(view);
  const onLoad=function(e){ if(e.target && e.target.tagName==='IMG') requestAnimationFrame(align); };
  document.addEventListener('load',onLoad,true);
  const tick=setInterval(function(){ align(); if(Date.now()-t0>10000) finish(); },400);
  const root=document.documentElement; root.classList.add('rx-aligning'); // 合わせているあいだは、ブラウザ自身の滚动锚定（overflow-anchor）を止める：WebKit が合わせたあとにもう一度押し下げ、rxPlacer が「利用者が動かした」と数えて手を離していた（S6 12-24、12 回に 4 回）
  function finish(){ if(done) return; done=true; root.classList.remove('rx-aligning'); clearInterval(tick); if(ro) ro.disconnect(); document.removeEventListener('load',onLoad,true); evs.forEach(function(ev){ window.removeEventListener(ev,finish,{capture:true}); }); if(rxAlignOff===finish){ rxAlignOff=null; rxAlignPlace=null; } }
  evs.forEach(function(ev){ window.addEventListener(ev,finish,{passive:true,capture:true}); });
  rxAlignOff=finish; rxAlignPlace=fn||null; align();
}
function rxMarkLanding(){ // 着いたカード（命題）を一瞬示す。直後の描き直し（書き手の交代など）で DOM が替わっても残りの時間だけ付け直す
  const L=App.rxLand; if(!L || Date.now()>=L.until) return;
  const rid=L.gloss!=null?'rx-gloss':'rxc-'+L.card, n=document.getElementById(rid); if(!n) return; // L.gloss：用語表の行への着地（検索：CR433-5）
  if(L.gloss!=null && n.tagName==='DETAILS') rxDtOpen(n); // 用語表は畳んで描かれる：描き直しても開いたまま
  const pl=(L.prop&&n.querySelector('[data-prop="'+L.prop+'"]'))||(L.row&&n.querySelector(L.row)), tgt=pl||n, cls=pl?'rx-hl':'rc-flash'; // L.row：讲解块・用語表など命題以外の行（4.3.3 #1）
  const T=L.all&&L.row?[].slice.call(n.querySelectorAll(L.row)):[tgt]; T.forEach(function(x){ x.classList.add(cls); }); setTimeout(function(){ T.forEach(function(x){ x.classList.remove(cls); }); },Math.max(0,L.until-Date.now()));
  const mk=L.card?n:pl; if(mk && pl && L.terms && L.terms.length && typeof rxsMarkIn==='function' && !mk.querySelector('mark')) rxsMarkIn(mk,L.terms); // 検索語の色も描き直しのあとに付け直す
  if(L.hold && !L.holdOn){ L.holdOn=true; const evs=['wheel','touchstart','keydown','pointerdown']; // 保持：利用者が動かした時点で消す（最長は until まで）
    const stop=function(){ evs.forEach(function(ev){ window.removeEventListener(ev,stop,{capture:true}); }); if(App.rxLand!==L) return; L.until=Date.now();
      document.querySelectorAll('#'+rid+' .rx-hl, #'+rid+'.rc-flash').forEach(function(x){ x.classList.remove('rx-hl','rc-flash'); }); };
    evs.forEach(function(ev){ window.addEventListener(ev,stop,{passive:true,capture:true}); }); }
}

/* 目次（U-39 前半・長回 3）：上に固定の四つ（要点・演習・用語・講義以外の資料から）、下にカード名。図・写真は直前のカードの続きなので行を立てない */
function rxIsFig(c){ return !!c && (c.kind==='figure'||c.kind==='photo'); }
/* 大きなまとまり（長回の後半：設計単 50 第三・五節）：Lc.sections＝[{title,first}]。話題の名と、その最初のカード。次のまとまりの手前まで。
 * 本文の見出し・頁の切れ目・目次・左の目次・要点の組は、必ずここから引く。データに無い回は []（これまでどおりの画面）。
 * 国試向けの補足と回末のカードは入れない（それぞれ自分の見出しを持つ）。見つからない・順番の合わない・図から始まる項は、それだけを飛ばす */
function rxSecs(Lc){
  const ix=App.rx.ix, src=Array.isArray(Lc.sections)?Lc.sections:[]; if(!src.length) return [];
  const ids=RX.orderOf(Lc).filter(function(id){ const e=ix.cards[id]; return e && e.card.kind!=='deep' && e.card.outside_final!==true; }), out=[]; let at=-1;
  src.forEach(function(x){ const tt=x&&typeof x.title==='string'?x.title.trim():'', i=tt?ids.indexOf(x.first):-1; if(i<=at || (i>0 && rxIsFig(ix.cards[ids[i]].card))) return; at=i; out.push({title:tt,from:i}); });
  if(out.length) out[0].from=0; // 最初の図・名の無いカードは最初のまとまりに
  return out.map(function(x,k){ return {id:'rx-sec-'+(k+1),title:x.title,ids:ids.slice(x.from,k+1<out.length?out[k+1].from:undefined)}; }); }
function rxSecHeads(Lc){ // {カード：まとまり}：いまの見せ方で、まとまりの最初に出るカード（見出しはその上）。一枚も出ないまとまりは立てない
  const S=rxSecs(Lc), out={}; if(!S.length) return out; const on={}; rxLecCards(Lc).forEach(function(c){ on[c.id]=1; });
  S.forEach(function(x){ const f=x.ids.filter(function(id){ return on[id]; })[0]; if(f) out[f]=x; }); return out; }
function rxCardNo(Lc,cardId){ const ix=App.rx.ix; let n=-1, at=-1; RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card; if(!c) return false; if(!rxIsFig(c)||n<0) n++; if(id!==cardId) return false; at=n; return true; }); return at; } // 回の何枚目か（図・写真は直前のカードと同じ番）。無ければ -1
function rxTocCard(Lc,cardId){ const ix=App.rx.ix, sh=rxLecCards(Lc), cs=sh.some(function(c){ return c.id===cardId; })?sh:RX.orderOf(Lc).map(function(id){ return ix.cards[id]&&ix.cards[id].card; }).filter(Boolean); const hd=rxSecHeads(Lc); let last=null; cs.some(function(c){ if(!rxIsFig(c)||!last||hd[c.id]) last=c.id; return c.id===cardId; }); return last; } // そのカード（図・写真なら直前のカード）
function rxTocTop(Lc){ const out=[], sec=function(on,id,label){ if(on) out.push({id:id,label:label}); };
  sec(rxSumItems(Lc).length,'rx-sum',t('rxTocSum')); sec(rxModesFor(Lc).length||RX.qnone(Lc),'rx-prac',t('rxPractice')); sec(RX_FLAGS.glossary!==false&&rxGlossRows(Lc).length,'rx-gloss',t('rxTocGloss'));
  sec(rxLecCards(Lc).some(function(c){ return c.kind==='deep'; }),'rx-deep',t('rxDeep')); return out; }
function rxTocRows(Lc){ // どの頁を開いていても、回にあるカードを全部並べる（清单 97）。窄幅（頁送り）：各頁の最初のカードの行の右端に「n/m」
  const ix=App.rx.ix, rows=[], cs=rxLecCards(Lc).filter(function(c){ return c.kind!=='deep'; }), hd=rxSecHeads(Lc), head={}; let of=false;
  if(!readWide()){ const pages=rxPages(Lc,cs); if(pages.length>1) pages.forEach(function(pg,k){ const f=pg.filter(function(id){ return !rxIsFig(ix.cards[id].card); })[0]; if(f) head[f]=tf('rxPgN',{n:k+1}); }); }
  cs.forEach(function(c,i){ if(rxIsFig(c) && i>0 && !hd[c.id]) return;
    if(c.outside_final===true && !of){ of=true; rows.push({card:c.id,label:t('rxOutsideH'),sec:true}); } // 国試向けの補足の節行（009 D-8）：節見出しは別の頁にあり得るので、行き先は節の最初のカード
    rows.push({card:c.id,label:c.title||'',pg:head[c.id]||null}); });
  return rows;
}
function rxTocGroups(Lc){ // まとまりごとの目次：[{id,title,card,rows}]。国試向けの補足も一つに数える。まとまりの無い回は null
  const hd=rxSecHeads(Lc), out=[]; if(!Object.keys(hd).length) return null; let g=null;
  rxTocRows(Lc).forEach(function(r){ if(r.sec){ out.push(g={id:'rx-outside',title:r.label,card:r.card,rows:[]}); return; } const h=hd[r.card]; if(h) out.push(g={id:h.id,title:h.title,card:r.card,rows:[]}); if(g) g.rows.push(r); });
  return out; }
let rxTgSeq=0;
function rxTocGroup(g,rows,go){ // 一つのまとまり：名（押すとその見出しへ）と、右の「∨」（その場でカード名を出す）の二つの钮。手机の面板と左の目次で同じもの
  const lid='rxtg-'+(++rxTgSeq), list=el('div',{class:'rx-tg-l',id:lid},rows), now=el('span',{class:'rx-tg-now'});
  const b=el('button',{class:'rx-tg-b jp','data-target':g.id,onclick:go},[ el('span',{class:'rx-tg-t'},rxPhraseKids(g.title,true)), now ]);
  const x=el('button',{class:'rx-tg-x','aria-controls':lid,'aria-label':tf('rxTocKids',{s:g.title}),html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'});
  const n=el('div',{class:'rx-tg'},[ el('div',{class:'rx-tg-h'},[b,x]), list ]); let on=false, open=false, mine=false;
  const set=function(v){ open=v; list.hidden=!v; x.setAttribute('aria-expanded',String(v)); n.classList.toggle('is-open',v); if(on && !v) b.setAttribute('aria-current','location'); else b.removeAttribute('aria-current'); if(v) rxSideTocFit(list); const w=n.closest('.rx-toc,.rx-stoc-in'); if(w) rxTocMore(w); };
  n.__cur=function(v,label,auto){ if(label===g.title) label=''; if(label!=null && now.textContent!==label) now.replaceChildren.apply(now,rxPhraseKids(label,true)); /* まとまりの名と同じカード名は二度書かない */ if(v===on) return; on=v; n.classList.toggle('on',v); set(auto && !mine?v:open); }; // 今読んでいるまとまり：左の目次は自分で開き、離れたら閉じる（手で開いたものはそのまま）
  x.addEventListener('click',function(){ set(!open); mine=open; if(!open) return; const box=n.parentElement, a=box.getBoundingClientRect(), r=n.getBoundingClientRect(); if(box.scrollHeight>box.clientHeight+1 && r.bottom>a.bottom-44) box.scrollTop+=Math.min(r.bottom-a.bottom+44,r.top-a.top); }); // 開いたカード名が面板の下に隠れていれば、見える所まで
  mine=g.id==='rx-outside'; set(mine); return n; } // 国試向けの補足だけは、はじめから開いておく（清单 295：精神第8回は、回の名になっている話題のカードが全部この中にある）
function rxGoSec(id,cardId){ // まとまりの見出しへ。別の頁なら、その頁を描いてから
  const ce=App.rx.ix.cards[cardId]; if(!ce) return; if(rxReadTimer) rxReadFlush(); App.rxLand=null;
  let n=document.getElementById(id); if(!n){ renderRxLecture(ce.lec,cardId); n=document.getElementById(id); } if(!n) return;
  n.scrollIntoView({block:'start'}); rxTocHold(App.rx.ix.lecById[ce.lec],cardId); rxRetAt(ce.lec,cardId); rxAlignLanding(null,null,id,ce.lec); rxFocusLanding(n); }
function rxTocGo(r){
  const Lc=App.rxTocLec; rxFitFlush(); if(r.id!=='rx-prac') rxJumpMark(Lc,r.card||(r.id==='rx-deep'&&Lc?(rxLecCards(Lc).filter(function(c){ return c.kind==='deep'; })[0]||{}).id:null)); rxSumMark(); if(r.head){ rxGoSec(r.head,r.card); return; } if(r.card){ rxGoCard(r.card); if(Lc) rxTocHold(Lc,r.card); return; }
  if(!Lc) return;
  if(r.id==='rx-prac'){ rxModeSheet(Lc); return; } // 回の終わりの「この回の演習へ」と同じ：その場で演習の面板（長回 7）
  if(r.id==='rx-sum'){ rxSumMark(); if(rxReadTimer) rxReadFlush(); rxSumGo(Lc); return; }
  if(rxReadTimer) rxReadFlush();
  let n=document.getElementById(r.id); if(!n && !readWide()){ renderRxLecture(Lc.id,null,{page:r.id==='rx-deep'?'last':0}); n=document.getElementById(r.id); } // 要点・用語は 1 頁目、発展は末頁
  const dp=r.id==='rx-deep'?rxLecCards(Lc).filter(function(c){ return c.kind==='deep'; })[0]:null; rxTocHold(Lc,dp?dp.id:null);
  if(n){ rxRetAt(Lc.id,dp?dp.id:null); if(n.tagName==='DETAILS') rxDtOpen(n); n.scrollIntoView({block:'start'}); if(typeof rxFocusLanding==='function') rxFocusLanding(n); rxAlignLanding(null,null,r.id,Lc.id); } // 節（要点・発展・用語）へも焦点（#31・CR433-38d で確定）。上の図が遅れて届いても、利用者が動かすまでその見出しに合わせ続ける（清单 222）
}
function rxTocHead(Lc,cls,pick){ // 目次の頭：読んでいた所へ戻る一行（跳んで来ているときだけ）と四つの钮。手机の面板（rx-toc）と宽屏の左（rx-stoc）で同じもの
  const back=el('button',{class:cls+'-back jp',onclick:function(){ pick(function(){ rxBackGo(Lc); }); }},[ el('span',{class:'rx-tb-l'}), el('span',{class:'rx-tb-t'}) ]);
  back.__sync=function(){ const a=rxBackInfo(Lc), c=a&&!a.j&&App.rx.ix.cards[rxTocCard(Lc,a.c)]; back.style.display=a?'':'none'; if(a){ const w=a.j?rxRetOf(a.j):{l:t('rxTocBack'),t:(c&&c.card.title)||''}; [['.rx-tb-l',w.l],['.rx-tb-t',w.t]].forEach(function(x){ const n=back.querySelector(x[0]); if(n.textContent!==x[1]) n.textContent=x[1]; }); } }; back.__sync();
  const qs=rxTocTop(Lc).map(function(r){ return el('button',{class:cls+'-q jp rx-bwd','data-target':r.id,onclick:function(){ pick(function(){ rxTocGo(r); },r); }},rxPhraseKids(r.label,true)); }); // 「講義以外の資料から」は「の」の後ろで折る（清单 213）
  return el('div',{class:cls+'-top'},[ back, qs.length?el('div',{class:'rx-tq'+(qs.length===3?' rx-tq3':'')},qs):null ].filter(Boolean)); }
function rxOpenToc(Lc){
  if(rxReadTimer) rxReadFlush();
  const rows=rxTocRows(Lc), cur=rxCurUpdate(), curId=cur&&cur.card?rxTocCard(Lc,cur.card):null; // 今読んでいるカード：続き読みの錨と同じ取り方（009 D-2）。図・写真なら直前のカード
  let on=null;
  const mk=function(r){
    const b=el('button',{class:'rx-toc-i jp'+(r.sec?' rx-toc-sec':''),'data-target':'rxc-'+r.card,onclick:function(){ closeModal(false,{noReturn:true}); rxTocGo(r); }},r.pg?[ el('span',{class:'rx-toc-t'},rxPhraseKids(r.label,true)), el('span',{class:'rx-toc-pg','aria-hidden':'true',text:r.pg}) ]:rxPhraseKids(r.label,true)); // noReturn：着地先（カード／節）に置いた焦点を #tocBtn へ戻さない（#31・S4 実測） // data-target：左目次（rxSideToc）と同じ印（契約が押した項の目標を直接読む）
    if(!r.sec && r.card===curId){ b.classList.add('on'); b.setAttribute('aria-current','location'); on=b; }
    return b; };
  const G=rxTocGroups(Lc), kids=G?G.map(function(g){ const n=rxTocGroup(g,g.rows.map(mk),function(){ closeModal(false,{noReturn:true}); rxTocGo({head:g.id,card:g.card}); }), at=g.rows.filter(function(r){ return r.card===curId; })[0]; if(at){ n.__cur(true,at.label); on=n; } return n; }):rows.map(mk); // まとまりのある回は、まとまりの名だけを並べて開く。今の所にはカード名も小さく
  const box=el('div',{class:'rx-toc'+(G?' rx-toc-g':''),onscroll:function(){ rxTocMore(this); }},kids);
  const head=rxTocHead(Lc,'rx-toc',function(go,r){ closeModal(false,{noReturn:true}); if(r && r.id==='rx-prac'){ const tb=document.getElementById('tocBtn'); if(tb) tb.focus({preventScroll:true}); } go(); }); // 演習の面板は、閉じたら顶栏の「目次」へ焦点を返す
  openModal(modalShell(t('rdrToc'),[ head, box ]));
  if(on) box.scrollTop=Math.max(0,on.offsetTop-(box.clientHeight-on.offsetHeight)/2); // 今のカードを面板の見える範囲の中ほどへ
  let sz=''; const fit=function(){ const z=innerWidth+'x'+innerHeight; if(z===sz){ rxTocMore(box); return; } sz=z; rxTgFit(box); box.style.maxHeight=''; if(!rxTocMore(box)) return; // 下端が行と行の間に来たら、一つ前の行の途中まで縮める：半分だけ見える行が「まだ続く」の目印になる（清单 245）
    const y=box.getBoundingClientRect().bottom, n=[].filter.call(box.children,function(x){ return x.getBoundingClientRect().bottom>y+3; })[0], v=n?y-n.getBoundingClientRect().top:99; if(v<26) box.style.maxHeight=(box.offsetHeight-v-18)+'px'; rxTocMore(box); };
  if(typeof ResizeObserver==='function') new ResizeObserver(fit).observe(box.closest('.modal')); fit(); // 向きを変えたら量り直す
}
/* 宽屏の左目次（≥1200 で表示・sticky）：読んでいる所を追って強調（scrollspy：U-39 後半の样张） */
function rxSideToc(Lc,mainCol){
  const G=rxTocGroups(Lc), mk=function(r){ // 条目は最大 2 行で省略（総指挥 2026-10-12）。全名はマウスなら title、タッチなら長押しで一時的に全部出す
    const b=el('button',{class:'rx-stoc-i jp'+(r.sec?' rx-stoc-sec':''),'data-target':'rxc-'+r.card,title:r.label,onclick:function(e){ if(b._lp){ b._lp=false; e.preventDefault(); return; } rxTocGo(r); }},[
      el('span',{class:'rx-stoc-t'},rxPhraseKids(r.label,true)) ]); // 折り所はカード名と同じ（清单 137）。それで二行に入らない条目は rxSideTocFit が字のままに戻す
    let tm=null;
    b.addEventListener('pointerdown',function(e){ if(e.pointerType!=='touch') return; tm=setTimeout(function(){ tm=null; b._lp=true; b.classList.add('full'); setTimeout(function(){ b.classList.remove('full'); },2500); },500); });
    ['pointerup','pointerleave','pointercancel'].forEach(function(ev){ b.addEventListener(ev,function(){ if(tm){ clearTimeout(tm); tm=null; } }); });
    b.addEventListener('contextmenu',function(e){ if(b._lp) e.preventDefault(); });
    return b; };
  const list=el('div',{class:'rx-stoc-l'+(G?' rx-stoc-g':'')},G?G.map(function(g){ return rxTocGroup(g,g.rows.map(mk),function(){ rxTocGo({head:g.id,card:g.card}); }); }):rxTocRows(Lc).map(mk));
  return el('nav',{class:'rx-stoc','aria-label':t('rdrToc')},[ el('div',{class:'rx-stoc-in',onscroll:function(){ rxTocMore(this); }},[ el('div',{class:'rx-stoc-h jp',text:t('rdrToc')}), rxTocHead(Lc,'rx-stoc',function(go){ go(); }), list ]) ]);
}
function rxTgFit(root){ // 目次のまとまりの名：カード名と同じ折り方（片仮名の語の中で折らない・最後の行に一字だけ残さない。清单 253）。幅が変わったものだけ
  const L=[].filter.call(root.querySelectorAll('.rx-tg-t'),function(n){ const w=n.clientWidth; return w>0 && n.__tw!==w; }); rxLnFit(L); L.forEach(function(n){ n.__tw=n.clientWidth; }); }
function rxSideTocFit(page){ rxTgFit(page); const L=[].filter.call(page.querySelectorAll('.rx-stoc-t'),function(n){ return n.scrollHeight>n.clientHeight+2; }); L.forEach(function(n){ n.classList.add('rx-raw'); n.textContent=n.textContent; }); } // 語で折ると二行を超える条目だけ、字の間で折って入るだけ入れる
function rxTocMore(box){ const m=box.scrollHeight-box.clientHeight-box.scrollTop>2+(parseFloat(getComputedStyle(box).paddingBottom)||0); /* 隠れているのが下の余白だけなら続きではない */ box.classList.toggle('rx-fade',m); box.classList.toggle('rx-fade-t',box.scrollTop>2); return m; } // 目次の下（rx-fade）・上（rx-fade-t）にまだ続きがあるか：左の目次は清单 178、手机の面板は清单 245（最後の行がちょうど下端に収まると、そこで終わりに見えた）
let rxSpyRaf=0;
function rxSpy(){
  if(rxSpyRaf) return;
  rxSpyRaf=requestAnimationFrame(function(){ rxSpyRaf=0;
    rxSumCount(document.querySelector('#view #rx-sum.is-open'));
    const nav=document.querySelector('#view .rx-stoc'); if(!nav || !nav.offsetParent) return;
    const bk=nav.querySelector('.rx-stoc-back'); if(bk) bk.__sync();
    const items=[].slice.call(nav.querySelectorAll('.rx-stoc-q:not([data-target="rx-prac"]),.rx-stoc-i')), line=rxLine()+88; // 四つの钮のうち演習は場所ではないので除く
    let cur=null, ct=-Infinity;
    items.forEach(function(b){ const n=document.getElementById(b.dataset.target), y=(n && n.offsetParent)?n.getBoundingClientRect().top:Infinity; if(y<=line && y>=ct){ cur=b; ct=y; } }); // 钮の並びは頁の並びと違う：判定線より上でいちばん下にある物
    const L=App.rxLand; if(L && Date.now()<L.until){ const lb=items.filter(function(b){ return b.dataset.target===('rxc-'+L.card); })[0]; if(lb) cur=lb; } // 落点の強調中は落点のカードを今の項目に（命題行を 1/3 に置くと、卡頭が判定線より下に残って上のカードを指していた：复验 N-C）
    if(!cur) cur=items[0];
    items.forEach(function(b){ const on=(b===cur); b.classList.toggle('on',on); if(on) b.setAttribute('aria-current','location'); else b.removeAttribute('aria-current'); });
    const tg=cur?cur.closest('.rx-tg'):null; [].forEach.call(nav.querySelectorAll('.rx-tg'),function(x){ x.__cur(x===tg,x===tg?cur.title:null,true); }); // 読んでいるまとまりだけを開く
    const box=nav.querySelector('.rx-stoc-in'), more=box?rxTocMore(box):false; if(cur && box && cur.classList.contains('rx-stoc-i')){ const br=box.getBoundingClientRect(), cr=cur.getBoundingClientRect(), hd=nav.querySelector('.rx-stoc-top'), up=40+(hd?hd.offsetHeight:0); // 頭の四つは目次の中で上に貼り付く：その下に
      if(cr.top<br.top+up) box.scrollTop-=(br.top+up-cr.top); else if(cr.bottom>br.bottom-(more?56:40)) box.scrollTop+=(cr.bottom-br.bottom+(more?56:40)); } // 淡くなる 44px の外に止める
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
function rxTopEl(){ const r=document.querySelector('#view .rx-ret.on>.rx-ret-b'); return r && !r.closest('.nav-leave-fwd,.nav-leave-back')?r:rxBarEl(); } // 戻る帯（清单 236）が出ていれば、その下から読む
function rxBarEl(){ return (document.body.classList.contains('writer-ro') && document.getElementById('writerBanner'))||document.querySelector('.topbar'); } // 画面の上に貼り付くもののうち一番下：顶栏、「このコースは別のタブ…」の帯が出ていればその帯（CSS は --rx-bar：清单 86・99①）
function rxLine(){ // 読む線：顶栏（「このコースは別のタブ…」の帯が出ていればその帯）の 8px 下
  const tb=rxTopEl(); return (tb?tb.getBoundingClientRect().bottom:52)+8; }
let rxWasW=innerWidth;
window.addEventListener('resize',function(){ // 同じ組み方のまま幅だけ変わった（スマートフォンの縦⇄横）：読んでいた行を動かさない。1024 をまたぐときは rxRelayout が描き直す
  if(innerWidth===rxWasW || (window.visualViewport && visualViewport.scale>1.01)) return; const w0=rxWasW; // 二本指で拡大しているあいだは innerWidth が小さく返ることがある（iOS）：向きが変わったのではない
  rxWasW=innerWidth; const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || (w0>=1024)!==readWide()) return;
  const rec=[App.rxCur,App.rxCurPrev].filter(function(c){ return c && c.lec===pg.getAttribute('data-lec') && c.w===w0 && c.a; })[0]; if(rec && window.scrollY>0) rxAnchorTo(rec.a,true,true); });
function rxCurUpdate(){ // 今の錨（上端線に 24px 以上かかっているカード＋相対位置）を同期で記す：幅の境界をまたぐとき（rxRelayout）に使う。幅が変わる前の記録は rxCurPrev に残す（WebKit は視口が変わった時点で scrollY が戻り、その滚り事件で新しい幅の記録が入るため）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg) return null;
  const top=rxLine(); // 戻る帯が出ているときはその下（顶栏だけで量ると、跳んだ先の一つ前のカードを「今ここ」としていた）
  const card=Array.prototype.find.call(pg.querySelectorAll('.rx-card'),function(c){ return c.getBoundingClientRect().bottom>top+24; });
  const cur={lec:pg.getAttribute('data-lec'),card:card?card.id.replace(/^rxc-/,''):null,off:card?Math.round(top-card.getBoundingClientRect().top):0,w:innerWidth,t:Date.now(),a:rxTurnHeld()||rxAnchor(true)}; // a：線にかかっている行（幅が変わると行の数が変わるので、カードの頭からの px では別の行になる：清单 160）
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
  if(Number.isInteger(e.s) && e.s>3 && e.s<rxSumItems(Lc).length) out.s=e.s; if(e.f) out.f=1; return out; } // f：回の終わりまで読んだことがある（首页の「最後まで読んだ」：清单 183）
function rxHoldAt(lecId,cardId,n){ const Lc=App.rx.ix.lecById[lecId]; if(Lc){ const i=cardId?Math.max(0,rxCardNo(Lc,cardId)):0, k=cardId?rxCardNo(Lc,rxTopCard()):-1; App.rxHold={lec:lecId,i:i,n:n||2,t:k>=0&&k<i?k:i}; } } // 検索・根拠・概念・目次・「最初から読む」で跳んだ：そこから下へ二枚読むか「次へ」を押すまで、読んだ所を書き換えない（一枚確かめに来ただけで、読んでいた所を失わない）
function rxTocHold(Lc,cardId){ if(rxAtOf(Lc.id).c) rxHoldAt(Lc.id,cardId,cardId?1:2); else App.rxHold=null; } // 目次で跳ぶのは、たいていそこを読みに行くとき：次のカードまで読み進めたら書き換える。この回にまだ記録が無ければ（初めて・前に読み終えた）、失うものが無いのでふだんどおり記す（清单 164）
function rxReadFlush(){
  clearTimeout(rxReadTimer); rxReadTimer=null;
  if(typeof replacingData!=='undefined' && replacingData) return; // 取り込み・全消去のあと：再読み込みの前に古い所を書き戻さない（読本の readerPersistNow と同じ約束）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || !isRxCourse()) return; if(App.rxJump){ const c0=rxCurUpdate(), L0=c0&&App.rx.ix.lecById[c0.lec]; if(L0) rxJumpRead(L0.id,rxCardNo(L0,c0.card)); } else if(App.rxRet){ const c0=rxCurUpdate(), R=App.rxRet, L0=c0&&App.rx.ix.lecById[c0.lec], i0=L0&&R.lec===L0.id?rxCardNo(L0,c0.card):-1; if(i0>=R.i+2){ App.rxRet=null; rxRetDraw(); } else if(i0>=0 && i0<=R.i-2) R.i=i0; } if(!writerOk) return;
  const c=rxCurUpdate(), ix=App.rx.ix, Lc=c&&ix.lecById[c.lec]; if(!Lc) return;
  const old=rxReadAll(), at={}; ix.lectures.forEach(function(L){ const a=rxAtOf(L.id,old); if(a.c||a.s||a.f) at[L.id]=a; }); // 合わない分はここで落ちる
  const e=at[c.lec]||{}, out={lec:old.lec,card:old.card,off:old.off}, i=rxCardNo(Lc,c.card), s=rxSumSeen(pg.querySelector('#rx-sum.is-open'));
  if(s!=null){ App.rxSumPos=null; if(s>3 && s<rxSumItems(Lc).length) e.s=s; else delete e.s; } // 終わりまで見たら、次は初めから
  let H=App.rxHold&&App.rxHold.lec===c.lec?App.rxHold:null;
  if(H){ if(i>=0 && i<=H.i-2 && i<H.t) H.t=H.i=i; else if(i>=H.i+(H.n||2)) H=App.rxHold=null; } // t＝着いたときにいちばん上に見えていたカード：短いカードが二枚、着いた所の上に見えているだけなら、戻ったことにしない（清单 197）。二枚より上へ戻って読みはじめたら、そこから数え直す
  if(!H){ const head=!c.card || (i<=0 && c.off<=0 && !((App.rxPage||{})[c.lec]>0)), end=pg.querySelector('.rx-next .btn');
    out.lec=c.lec; out.card=head?null:c.card; out.off=c.off;
    if(end && end.getBoundingClientRect().bottom<=innerHeight+1){ delete e.c; delete e.off; e.f=1; App.rxHold={lec:c.lec,i:Math.max(0,i),n:2,t:Math.max(0,i)}; } // 回の終わりの钮が見えた＝読み終えた：次に開くときは初めから。首页の「続きから読む」はこの所のまま
    else if(i<=0){ delete e.c; delete e.off; } else { e.c=c.card; e.off=c.off; } }
  if(e.c||e.s||e.f) at[c.lec]=e; else delete at[c.lec];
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
  const q=function(){ return document.querySelector('#view .rx-cont'); }, n=q(); if(!n) return; if(App.rxCont) rxRetAt(lecId,App.rxCont.card); const dt=n.closest('details'); if(dt) dt.open=true;
  const place=rxPlacer(function(){ const m=q(); return m?m.getBoundingClientRect().top-rxLine():null; });
  place(); rxAlignLanding(null,null,null,lecId,place); rxFocusLanding(n); }
function rxFromTop(Lc){ rxJumpMark(Lc,null); if(rxReadTimer) rxReadFlush(); renderRxLecture(Lc.id,null,{fast:true,page:0}); rxHoldAt(Lc.id,null); window.scrollTo(0,0); const h=document.querySelector('#view .rx-lecture h1'); if(h) rxFocusLanding(h); } // 押し間違えても、読んでいた所は目次の一行から戻れる
/* 跳ぶ前の所（清单 177）：同じ回の中で跳ぶとき（目次・「最初から読む」・「この回の要点で確かめる」・本文のリンク）、跳ぶ前の画面を一つだけ覚える。覚えているあいだ「戻る」（頁の頭・ブラウザ・指で払う）と目次の一行は、まずそこへ。
 * 続けて何度跳んでも最初の一つのまま（find 中の寄り道は数えない）。本文のリンクと用語表の語だけは「見に行ってすぐ戻る」ものなので、押した今の行に置き換える。置き換えられた最初の一つは up に残し、そこへ戻ったら、また出す（清单 262。残すのは最初の一つだけ：「戻る」を何度も押さないと出られない、にはしない）。跳んだ先で次のカードまで読み進めたら（rxHold と同じ線）忘れる。画面の一組（rxFrameState の j）に入るので、別の画面から戻っても・再読み込みでも残る */
function rxJumpMark(Lc,card,force){ const top=viewStack[viewStack.length-1]; if(!Lc || !top || top.key!=='rx-lec:'+Lc.id) return; if(rxReadTimer) rxReadFlush(); /* 今の所の「読み進めた」はここで済ませる：新しい着地を書いたあとに前の所で判定すると、上へ跳び直したとき一つ目を忘れる */ const J=App.rxJump, i=card?Math.max(0,rxCardNo(Lc,card)):0, n=card?1:2;
  if(J && J.lec===Lc.id && !force){ J.i=i; J.n=n; return; }
  const st=rxFrameState(Lc.id); if(!st || !st.a) return; delete st.j; st.a=rxAnchor(true)||st.a; const up=J&&J.lec===Lc.id?J.up||J:null; App.rxJump={lec:Lc.id,st:st,i:i,n:n}; if(up) App.rxJump.up=up; rxBackLabel(); }
function rxJumpClear(){ if(!App.rxJump) return; App.rxJump=null; App.rxRet=null; rxBackLabel(); rxRetDraw(); navStamp(); }
function rxJumpRead(lec,i){ const J=App.rxJump; if(!J || J.lec!==lec) return; if(i>=0 && i<=J.i-2) J.i=i; else if(i>=J.i+J.n) rxJumpClear(); }
function rxBackLabel(){ const b=document.querySelector('#view .rx-lecture[data-lec] .sechd .back'); if(!b) return; if(b.__l==null) b.__l=b.textContent; const J=App.rxJump, s=J && J.lec===b.closest('.rx-lecture').getAttribute('data-lec')?'‹ '+rxRetOf(J.st).l:b.__l; if(b.textContent!==s) b.textContent=s; }
/* 戻り先の言い方（清单 236、S6 01-01）：l＝行き先、t＝その下の名（要らなければ空）。開いた用語表・要点を読んでいたのでなければ、一枚目のカードより前は「この回のはじめ」（読む線がたまたま「用語」の行に掛かっていただけで「用語」と書いていた） */
function rxRetOf(st){ const a=st.a||{}, r=String(a.r||''), o={l:t('rxTocBack'),t:''}, Lc=App.rx.ix.lecById[st.lec], hd=Number.isFinite(a.top) && !(st.p>0 && !readWide()); if(r==='rx-gloss' && st.g && (st.f || !hd)) return {l:t('rxBackGloss'),t:''}; if(r==='rx-sum' && st.s && !hd) return {l:t('rxBackSum'),t:''}; // hd：まだ頁の頭。用語表が開いていても、読んでいたのはそこではない（語を押したときは別）
  const id=r.indexOf('rxc-')===0?r.slice(4):null; if(r==='rx-gloss' || r==='rx-sum' || hd){ o.t=t('rxAtTop'); return o; }
  const c=id&&Lc?App.rx.ix.cards[rxTocCard(Lc,id)]:null; o.t=(c&&c.card.title)||''; return o; }
function rxRetWhere(Lc){ // いま「戻る」を押すとどこへ行くか。首页・回一覧から開いたときは出さない
  const J=App.rxJump; if(J && J.lec===Lc.id) return rxRetOf(J.st); const b=viewStack[viewStack.length-2], k=(b&&b.key)||''; if(k==='rx-search') return {l:t('rxBackSearch'),t:''}; if(/^rx-(run|redo|rev)$/.test(k)) return {l:t('rxBackToRun'),t:''}; if(b && b.xname) return {l:t('rxBackToCourse').replace('{c}',b.xname),t:''};
  if(k.indexOf('rx-lec:')===0 && b.rx && b.rx.a) return rxRetOf(b.rx); if(k.indexOf('rx-concept:')===0) return {l:t('back'),t:rxConceptLabel(k.slice(11))||''}; return null; }
/* 戻る帯（清单 236）：跳んで着いたあいだだけ、顶栏のすぐ下に「‹ 読んでいたところに戻る　カード名」。着く所はこの帯の分だけ下げるので、字は隠れない。下へ読み進めると引っ込み、上へ戻すとまた出る。次のカードまで読んだら（跳ぶ前の所を忘れるのと同じ線）無くなる。頁の頭の「‹ 戻る」が見えているあいだは出さない（同じ物が二つ並ぶ）。
 * 本文の列の中に高さ 0 で貼り付ける：版面は動かない。--rx-bar を帯の分だけ増やすので、着地の余白も、貼り付く見出し（用語・要点・「読む／覚える」）もその下に来る */
function rxRetAt(lec,card){ const Lc=App.rx.ix.lecById[lec]; App.rxRet={lec:lec,i:card&&Lc?Math.max(0,rxCardNo(Lc,card)):0,off:false,y:null}; }
function rxRetDraw(){ // 出す・引っ込める。読む線が動いた分（px）を返す
  const pg=[].filter.call(document.querySelectorAll('#view .rx-lecture[data-lec]'),function(x){ return !x.closest('.nav-leave-fwd,.nav-leave-back'); })[0], m=pg&&pg.querySelector('.rx-lec-main'); if(!m) return 0;
  const id=pg.getAttribute('data-lec'), R=App.rxRet, tp=viewStack[viewStack.length-1], w=R && R.lec===id && tp && tp.key==='rx-lec:'+id?rxRetWhere(App.rx.ix.lecById[id]):null; let n=m.querySelector(':scope>.rx-ret'); const was=!!n && n.classList.contains('on');
  if(!w){ if(n){ n.classList.remove('on'); pg.classList.remove('rx-ret-on'); n.firstChild.tabIndex=-1; } return was?-rxRetH(n):0; }
  if(!n) m.prepend(n=el('div',{class:'rx-ret'},[ el('button',{class:'rx-ret-b jp',onclick:function(){ goBack(); }},[ el('span',{class:'rx-ret-l'}), el('span',{class:'rx-ret-t'}) ]) ]));
  const L=n.querySelector('.rx-ret-l'), T=n.querySelector('.rx-ret-t'); if(L.textContent!=='‹ '+w.l) L.textContent='‹ '+w.l; if(T.textContent!==w.t) T.textContent=w.t;
  const bk=m.querySelector('.sechd .back'), bar=rxBarEl(), on=!R.off && !(bk && bk.getBoundingClientRect().bottom>(bar?bar.getBoundingClientRect().bottom:52)+4); n.classList.toggle('on',on); pg.classList.toggle('rx-ret-on',on); n.firstChild.tabIndex=on?0:-1;
  return on===was?0:(on?1:-1)*rxRetH(n); }
function rxRetH(n){ return n.firstChild.offsetHeight; }
window.addEventListener('scroll',function(){ const R=App.rxRet; if(!R) return; const y=window.scrollY; if(rxAlignOff || R.y==null){ R.y=y; if(!rxAlignOff) rxRetDraw(); return; } // 着地を合わせているあいだの動きは数えない
  if(R.off?y>R.y:y<R.y){ R.y=y; if(!R.off) rxRetDraw(); return; } if(R.off?R.y-y>40:y-R.y>24){ R.off=!R.off; R.y=y; rxRetDraw(); } },{passive:true});
function rxJumpBack(){ // 跳ぶ前の行へ戻る。戻ったら true（「戻る」はこの一回で終わり）
  const J=App.rxJump, top=viewStack[viewStack.length-1]; if(!J || !top || top.key!=='rx-lec:'+J.lec) return false; const st=J.st, up=J.up||null, Lc=App.rx.ix.lecById[J.lec], pg=document.querySelector('#view .rx-lecture[data-lec]'), n0=document.getElementById(st.a.r);
  if(rxReadTimer) rxReadFlush(); App.rxJump=null; App.rxRet=null; rxRetDraw();
  if(pg && n0 && pg.contains(n0) && pg.classList.contains('rx-v-mem')===(st.v==='mem') && (App.rxSumOpen===J.lec)===!!st.s && (readWide() || ((App.rxPage||{})[J.lec]||0)===st.p)){ App.rxHold=null; App.rxJump=up; const rt=Number.isInteger(st.rt)?st.rt:up?up.i:null; if(rt!=null){ App.rxRet={lec:J.lec,i:rt,off:false,y:null}; rxRetDraw(); } rxBackLabel(); rxAnchorTo(st.a,true); } // もう画面にある：描き直さずその行へ
  else rxReopen(J.lec,up?Object.assign({},st,{j:up}):st);
  const root=document.getElementById(st.a.r), gr=st.f?[].filter.call(document.querySelectorAll('#view #rx-gloss tr[data-gloss-term]'),function(r){ return r.getAttribute('data-gloss-term')===st.f; })[0]:null, x=gr || root&&((st.a.e>=0 && root.querySelectorAll(RX_AN_IN)[st.a.e])||root); if(x){ rxFocusLanding(x); if(gr || !Number.isFinite(st.a.top)){ x.classList.add('rx-hl'); setTimeout(function(){ x.classList.remove('rx-hl'); },1600); } } // 着いた行を淡く一度光らせる。頁の頭へ戻ったときは光らせない（読んでいた行ではないものが光った：清单 259）
  navStamp(); if(st.u) openUpdates(st.u); return true; }
function rxBackInfo(Lc){ if(App.rxJump && App.rxJump.lec===Lc.id) return {j:App.rxJump.st}; const H=App.rxHold; if(!writerOk || !H || H.lec!==Lc.id) return null; const a=rxAtOf(Lc.id), c=App.rxCur; return (a.c && !(c && c.lec===Lc.id && c.card===a.c))?a:null; } // 跳んで来ていて、覚えている所と今の所が違うときだけ
function rxBackGo(Lc){ // 目次の「読んでいたところに戻る」：同じ行へ
  if(rxJumpBack()) return; // 「戻る」と必ず同じ所（清单 177 d）
  const a=rxAtOf(Lc.id); if(!a.c) return; if(rxShownCard(Lc,a.c)!==a.c) renderRxLecture(Lc.id,a.c); else if(!document.getElementById('rxc-'+a.c)) renderRxLecture(Lc.id,null,{page:rxPageOf(Lc,a.c)}); App.rxHold=null; // 「覚える」に出ないカードを読んでいた：この場だけ「読む」で開く（ほかの行き先と同じ：清单 130）
  const n=document.getElementById('rxc-'+a.c); if(!n) return; App.rxLand={card:a.c,prop:null,row:null,until:Date.now()+1600,hold:false}; rxMarkLanding();
  rxAnchorTo({r:'rxc-'+a.c,e:-1,d:-Math.min(a.off,Math.max(0,n.getBoundingClientRect().height-40))},true); rxFocusLanding(n); }
/* 画面の行：線にかかっている一番上の部品（根＝カード・要点・用語表・終わりの钮、その中の何番目か）と線からの距り。画素の位置と違い、上の高さが変わっても（図・「前に読んでいたところ」の行・開いた要点）同じ行に戻せる */
const RX_AN_ROOT='.rx-card,#rx-gloss,#rx-sum,.rx-next', RX_AN_IN='h2,h3,p,li,tr,figure,.rx-explain,.rx-f-l,.rx-sum-i,.rx-prop,.rx-tri1,.rx-kim-l,.rx-basis>summary';
function rxInSum(d,x){ const s=d.querySelector(':scope>summary'); return !!s && s.contains(x); } // 畳みの見出しの行（閉じていても見えている）
function rxCharRect(x,k){ // x の中の k 字目の矩形（見えない字は null）
  const w=document.createTreeWalker(x,NodeFilter.SHOW_TEXT), g=document.createRange(); let n; while(n=w.nextNode()){ if(k<n.length){ g.setStart(n,k); g.setEnd(n,k+1); const b=g.getClientRects()[0]; return b&&b.height?b:null; } k-=n.length; } return null; }
function rxCharAt(x,ln){ // 線の下の最初の字：何字目か（c）と、線からの高さ（y）。字ごとに量らず、節の中を二つに割って探す
  const w=document.createTreeWalker(x,NodeFilter.SHOW_TEXT), g=document.createRange(), top=function(n,i){ for(;i<n.length;i++){ g.setStart(n,i); g.setEnd(n,i+1); const b=g.getClientRects()[0]; if(b&&b.height) return {i:i,t:b.top}; } return null; }; let n, k=0;
  while(n=w.nextNode()){ g.selectNodeContents(n); const b=g.getBoundingClientRect(); if(b.height && b.bottom>ln-6){ let lo=0, hi=n.length, hit=null; while(lo<hi){ const m=(lo+hi)>>1, r=top(n,m); if(!r){ hi=m; continue; } if(r.t>=ln-6){ hit=r; hi=m; } else lo=r.i+1; } if(hit) return {c:k+hit.i,y:Math.round(hit.t-ln)}; } k+=n.length; } return null; }
function rxAnchor(sized){ const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg) return null; const ln=rxLine(), on=function(x){ if(!x.getClientRects().length) return false; for(let p=x.parentElement;p && p!==pg;p=p.parentElement) if(p.tagName==='DETAILS' && !p.open && !rxInSum(p,x)) return false; return true; }; // 閉じた畳みの中の行は、見えなくても矩形を持つことがある
  const root=[].find.call(pg.querySelectorAll(RX_AN_ROOT),function(x){ return x.getBoundingClientRect().bottom>ln && on(x); }); if(!root) return null;
  const id=root.id||'rx-next', d0=Math.round(root.getBoundingClientRect().top-ln), c0=pg.querySelector('.rx-card'), bk=pg.querySelector('.sechd'), inside=d0<0 && (root.open===true || root.classList.contains('is-open'));
  if(!inside && (!c0 || c0.getBoundingClientRect().top>=ln) && (!bk || bk.getBoundingClientRect().bottom>ln)) return {r:id,e:-1,d:d0,top:Math.round(window.scrollY),w:(App.rxPage||{})[pg.getAttribute('data-lec')]>0&&!readWide()?innerWidth:0}; // w：頁送りの二頁目からの頭は、その幅でだけの位置（横にすると一枚の長い頁になり、同じ数は回の一番上になる）。
    // まだ頁の頭（一枚目のカードより前で、「‹ 戻る」も見えている）：下のカードの行に合わせると、頭に一行増えた分だけ頁が送られ「‹ 戻る」が顶栏に隠れる。位置そのものを保つ（清单 219）。開いた要点・用語表の中を読んでいるときは、その行
  if(d0>=0) return {r:id,e:-1,d:d0};
  const ks=root.querySelectorAll(RX_AN_IN); for(let i=0;i<ks.length;i++){ if(ks[i].closest('.rx-sum-bar') || !on(ks[i])) continue; const b=ks[i].getBoundingClientRect(); if(b.bottom>ln) return Object.assign({r:id,e:i,d:Math.round(b.top-ln)},sized?{h:b.height}:null,sized&&b.top<ln-6?rxCharAt(ks[i],ln):null); } // 貼り付いた見出し（.rx-sum-bar）は常に線の所にあるので除く
  return {r:id,e:-1,d:d0}; }
function rxAnchorTo(a,keep,turn){ // その行を元の所へ。keep：利用者が動かすまで合わせ続ける。無ければ false。turn：画面を回した（幅が変わった）ときの合わせ：rxTurnHeld
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || !a || typeof a.r!=='string' || !Number.isFinite(a.d)) return false;
  if(Number.isFinite(a.top) && (!a.w || a.w===innerWidth)){ if(keep && rxAlignOff) rxAlignOff(); /* 前の着地の合わせ直しに引き戻されない */ window.scrollTo(window.scrollX,a.top); return true; } // 頁の頭にいた（rxAnchor）。a.y（段の途中の字の、線からの高さ）とは別の数。幅の変わった二頁目からの頭は、下のカードを同じ高さに
  const find=function(){ const m=document.querySelector('#view .rx-lec-main'), root=!m?null:a.r==='rx-next'?m.querySelector('.rx-next'):document.getElementById(a.r); if(!root || !m.contains(root)) return null; return (a.e>=0 && root.querySelectorAll(RX_AN_IN)[a.e]) || root; };
  const n=find(); if(!n) return false; if(n.classList.contains('rx-sum-x')){ const sb=n.closest('.rx-sum'); if(sb && sb.__open) sb.__open(true); }
  for(let p=n.parentElement;p && p!==pg;p=p.parentElement) if(p.tagName==='DETAILS' && !rxInSum(p,n)) rxDtOpen(p); // 畳みの中を読んでいた：開いて戻す（見出しの行を読んでいたなら閉じたまま）
  const gap=function(){ const x=find(); if(!x || !x.getClientRects().length) return null; const cr=a.c>=0?rxCharRect(x,a.c):null; if(cr) return cr.top-rxLine()-a.y; const b=x.getBoundingClientRect(); return b.top-rxLine()-(a.h>0&&a.d<0?a.d*b.height/a.h:a.d); }, place=rxPlacer(gap); // a.c：段の途中を読んでいたときの、線の下の最初の字（段の頭から何字目か）。その字を元の高さへ。字が分からなければ、段が伸び縮みした割合（a.h＝量ったときの段の高さ）だけ動かす
  place(); if(keep) rxAlignLanding(null,null,null,pg.getAttribute('data-lec'),place); App.rxTurn=turn?{a:a,gap:gap,place:place}:null; return true; }
function rxTurnHeld(){ // 画面を回して合わせた字が、まだその高さにある＝手で動かしていない：次に回すときも同じ字で合わせる（回すたびに新しい字を取り直すと、往復ごとに一、二行ずつ前へずれる：清单 98・231）。頁の端で届かなかったときも、まだ動かしていない
  const T=App.rxTurn, g=T?T.gap():null; if(g!=null && (rxAlignPlace===T.place /* まだ合わせている途中：上の表や図が組まれて版面が伸びた直後は、いったん離れて見える */ || Math.abs(g)<=2 || (g>0?window.scrollY>=document.documentElement.scrollHeight-innerHeight-2:window.scrollY<=1))) return T.a; App.rxTurn=null; return null; }
function rxAnchorKeep(a){ // その場で描き直したあと（書き手になった・過去問が開いた・言語）。描いた時点では図がまだ入っていない＝一度合わせただけでは上の図の高さの分だけずれるので、利用者が動かすまで合わせ続ける
  if(rxAlignPlace && rxAlignPlace.again && rxAlignPlace.again()) return true; // 前の合わせがまだ続いている：いま量った行は途中の位置のことがあるので、元の行へ合わせ直す
  return rxAnchorTo(a,!rxAlignOff || !!rxAlignPlace); } // カード・命題への着地の途中：その合わせが自分で続く
/* 読んでいる行を動かさない（清单 203・210）：字体や図が遅れて届いて上の高さが変わっても、いま読んでいる行は画面の同じ所に。
 * 跳んだ直後（利用者が動かすまで・最長 10 秒）は rxAlignLanding が合わせる。これは、自分で動かして読みはじめたあとの分。ブラウザ自身の滚动锚定だけでは足りない：顶栏に隠れた行を基準に取るので見えている行が 10px ほど動き（NET4 で実測）、働かない版の Safari もある。
 * 行＝読む線より下で始まる最初の一行。頁の頭では何もしない（まだ読みはじめていない）。押した・打った直後（0.7 秒）の変化にも手を出さない（畳みを開くなど、押した物のほうが動かない作り）。 */
const RX_STEADY={n:null,doc:0,y:0,w:0,act:-1e4,tm:null};
function rxSteadySet(ln0){ const S=RX_STEADY; clearTimeout(S.tm); S.tm=null; S.n=null; S.y=window.scrollY; const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg) return; const ln=ln0>0?ln0:rxLine();
  for(const root of pg.querySelectorAll(RX_AN_ROOT)){ if(root.getBoundingClientRect().bottom<=ln || !root.getClientRects().length) continue;
    const tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT); let last=null;
    while(tw.nextNode()){ if(!tw.currentNode.data.trim()) continue; let x=tw.currentNode.parentElement; if(!x || x.closest('svg,.rx-sum-bar,[hidden]') || (x.closest('details:not([open])') && !x.closest('summary'))) continue; while(x!==root && getComputedStyle(x).display==='inline') x=x.parentElement; if(x===last) continue; last=x; // 字そのものを持つ塊：外側の枠で取ると、枠の頭が線に掛かっただけで一つ下の行を基準にしてしまう。閉じた畳みの中は、見えなくても矩形を持つことがあるので除く
      const b=x.getBoundingClientRect(); if(!b.height || b.top<ln || !x.getClientRects().length) continue; if(b.top>=innerHeight) return; S.n=x; S.doc=b.top+S.y; S.w=innerWidth; return; } } }
function rxSteadyHold(){ const S=RX_STEADY, n=S.n;
  if(!rxAlignOff && n && n.isConnected && S.w===innerWidth && S.y>2 && performance.now()-S.act>700){ const p=n.getBoundingClientRect().top, d=p-(S.doc-S.y), grew=p+window.scrollY-S.doc; if(Math.abs(d)>=1 && Math.abs(grew)>=1 && Math.abs(d)<=Math.abs(grew)+1){ window.scrollBy(0,d); const R=App.rxRet; if(R && R.y!=null) R.y+=d; /* 人の送りではない：戻る所を書いた帯（rxRetDraw）を隠す合図に数えない */ } } // grew＝上が伸び縮みした分だけ埋める：頁の中の場所が変わっていないのは、画面のほうが送られただけ（Safari は「戻る」のとき前の滚り位置を一度だけ告げ、次の回の頭がその高さへ引き戻された：清单 250）
  rxSteadySet(); }
const RX_STEADY_RO=(typeof ResizeObserver==='function')?new ResizeObserver(rxSteadyHold):null; // 布局のあと・描画の前に来るので、動いた所は一度も見えない
window.addEventListener('scroll',function(){ const S=RX_STEADY; S.y=window.scrollY; if(!S.tm) S.tm=setTimeout(rxSteadySet,120); },{passive:true});
['click','keydown'].forEach(function(ev){ window.addEventListener(ev,function(){ RX_STEADY.act=performance.now(); },{passive:true,capture:true}); });
function rxFolds(pg){ // 開いている畳み（★ の学習項目・補足・発展など）：[カードの id（カードの外なら空）, その中の何番目か]。用語表は g が別に持つ（清单 262）
  const m=pg.querySelector('.rx-lec-main'), out=[]; if(!m) return out; m.querySelectorAll('details[open]').forEach(function(d){ if(d.id==='rx-gloss') return; const c=d.closest('.rx-card'); out.push([c?c.id:'',rxFoldIn(m,c).indexOf(d)]); }); return out; }
function rxFoldIn(m,c){ return c?[].slice.call(c.querySelectorAll('details')):[].filter.call(m.querySelectorAll('details'),function(d){ return !d.closest('.rx-card'); }); }
function rxFoldsOpen(m,ls){ ls.forEach(function(x){ const c=x[0]?[].filter.call(m.querySelectorAll('.rx-card'),function(n){ return n.id===x[0]; })[0]:null, d=(c||!x[0])&&rxFoldIn(m,c)[x[1]]; if(d) d.open=true; }); }
function rxJumpOk(j,lec){ return j && j.lec===lec && j.st && j.st.a && typeof j.st.a.r==='string' && Number.isInteger(j.i)?{lec:lec,st:j.st,i:j.i,n:j.n===1?1:2}:null; } // 書いてあった「跳ぶ前の所」を読む：形が合わなければ無かったことに
function rxFrameState(id){ // この画面の一組：頁・行・跳んで来た印・開いている要点と用語表と畳み・読む／覚える（戻る・再読み込みで使う）
  const pg=document.querySelector('#view .rx-lecture[data-lec]'); if(!pg || pg.getAttribute('data-lec')!==id) return null; const H=App.rxHold;
  return {lec:id,p:(App.rxPage||{})[id]||0,a:rxAnchor(),h:H&&H.lec===id?H.i:null,hn:H&&H.lec===id?H.n:null,ht:H&&H.lec===id?H.t:null,s:App.rxSumOpen===id,g:App.rxGlossOpen===id,v:pg.classList.contains('rx-v-mem')?'mem':'read',vt:App.rxViewTmp&&App.rxViewTmp.lec===id?1:0,j:App.rxJump&&App.rxJump.lec===id?App.rxJump:null,rt:App.rxRet&&App.rxRet.lec===id?App.rxRet.i:null,d:rxFolds(pg)}; }
function rxFrameSet(x){ const j=x.j; if(x.vt && (x.v==='read'||x.v==='mem')) App.rxViewTmp={lec:x.lec,view:x.v}; else if(App.rxViewTmp && App.rxViewTmp.lec===x.lec) App.rxViewTmp=null; /* 検索で一時だけ開いていた「読む」の画面へ戻る：そのまま「読む」。「覚える」の画面へ戻る：練習の「…のカードで確かめる」などで一時だけ「読む」にしていた印を消す（答えが出たままになっていた） */ App.rxJump=rxJumpOk(j,x.lec); { const up=App.rxJump&&rxJumpOk(j.up,x.lec); if(up) App.rxJump.up=up; } App.rxCont=null; App.rxFolds={lec:x.lec,v:x.v,d:Array.isArray(x.d)?x.d.filter(function(e){ return Array.isArray(e) && typeof e[0]==='string' && Number.isInteger(e[1]); }):[]}; App.rxHold=Number.isInteger(x.h)?{lec:x.lec,i:x.h,n:x.hn===1?1:2,t:Number.isInteger(x.ht)?x.ht:x.h}:null; App.rxSumOpen=x.s?x.lec:null; if(x.g) App.rxGlossOpen=x.lec; App.rxRet=Number.isInteger(x.rt)?{lec:x.lec,i:x.rt,off:false,y:null}:null; }
function rxReopen(id,x){ // 再読み込み・「進む」：同じ頁の同じ行へ。「前に読んでいたところ」の行は出さない（学生は離れていない）
  const ix=App.rx.ix, Lc=ix.lecById[id], cid=x.a && typeof x.a.r==='string' && x.a.r.indexOf('rxc-')===0?x.a.r.slice(4):null; rxFrameSet(Object.assign({},x,{lec:id}));
  if((x.v==='read'||x.v==='mem') && x.v!==rxViewOf(Lc)) App.rxViewTmp={lec:id,view:x.v}; // 検索で一時だけ「読む」を開いていた
  renderRxLecture(id,null,{page:cid && rxCardNo(Lc,cid)>=0?rxPageOf(Lc,cid):(Number.isInteger(x.p)?x.p:0),keep:true}); if(x.a) rxAnchorTo(x.a,true); }
/* 要点・用語表（長回 2）：開いているあいだ見出しの行が顶栏の下に貼り付く（CSS） */
function rxBlockHead(n,shut){ const up=function(){ const d=n.getBoundingClientRect().top-rxLine(); if(d<0) window.scrollTo(window.scrollX,window.scrollY+d); }; up(); shut(); up(); } // 閉じて、頭が線より上に隠れていれば頭まで戻す。先に送ってから閉じる：閉じると頁が短くなり、頁の下端より下にいるとブラウザが後から位置を挟み直して、頁の頭まで飛ぶことがある
function rxSumSeen(box){ // 開いている要点の、何件目まで画面に出たか。閉じている・まだ下にある：null
  if(!box) return null; const rs=box.querySelectorAll('.rx-sum-i'), bx=box.getBoundingClientRect(); if(!rs.length || bx.top>=innerHeight || bx.bottom<=rxLine()+45) return null; // もう上へ過ぎている（目次で下のカードへ跳んだ）：全部見たとは数えない（清单 194）
  let n=0; for(;n<rs.length && rs[n].getBoundingClientRect().bottom<=innerHeight+1;) n++; return Math.max(1,n); }
function rxSumFrom(Lc){ const p=App.rxSumPos; return p&&p.lec===Lc.id?p.i:(rxAtOf(Lc.id).s||0); } // 次に開くとき、何番目の問いから（0 から数える）：跳ぶ前に見ていた問い、無ければ前に見た件の次
function rxSumMark(pid){ // 要点を見ている途中で別の所へ跳ぶ（目次・カード）：見ていた問いを覚える。戻ったら同じ問いから（清单 194）
  const Lc=App.rxTocLec, box=document.querySelector('#view #rx-sum.is-open'); if(!Lc || !box) return; const b=box.getBoundingClientRect(), ln=rxLine()+45; if(b.bottom<=ln || b.top>=innerHeight) return;
  rxReadFlush(); const rs=[].slice.call(box.querySelectorAll('.rx-sum-i')), see=function(r){ const q=r.getBoundingClientRect(); return q.bottom>ln+20 && q.top<innerHeight; };
  let i=pid?rs.findIndex(function(r){ return r.querySelector('[data-prop="'+pid+'"]') && see(r); }):-1; if(i<0) i=rs.findIndex(see); if(i>=0) App.rxSumPos={lec:Lc.id,i:i}; }
function rxSumGo(Lc){ // 目次の「要点」・回の終わりの「この回の要点で確かめる」：開いて、前に見ていた問いから
  rxJumpMark(Lc,null); let n=document.getElementById('rx-sum'); if(!n && !readWide()){ renderRxLecture(Lc.id,null,{page:0}); n=document.getElementById('rx-sum'); } rxTocHold(Lc,null); if(n && n.__go){ rxRetAt(Lc.id,null); n.__go(true); const d=rxRetDraw(); if(d) window.scrollBy(0,-d); } }
function rxSumCount(box){ const c=rxSumSeen(box)==null?null:box.querySelector('.rx-bar-n'); if(!c) return; const ln=box.querySelector('.rx-sum-bar').getBoundingClientRect().bottom, n=1+Math.max(0,[].findIndex.call(box.querySelectorAll('.rx-sum-i'),function(r){ const b=r.getBoundingClientRect(); return b.top>ln-14 || b.bottom>ln+66; })); // いま一番上に見えている問いの番号（画面の下端で数えると、開いたとたんに「23」になり、済んだ数に読まれた：清单 237）
  const s=tf('rxSumAt',{n:n,m:box.querySelectorAll('.rx-sum-i').length}); if(c.textContent!==s) c.textContent=s; }
/* 本文の用語（長回 4）：用語表にある語に、カードごとに初めて出た所だけ細い点線。押すとその行のすぐ下（入らなければ上）に意味。直接読む字（解説・欄の字・「講義以外の資料から」の文）だけで、畳んだ学習項目・表・図・「覚える」・演習には付けない */
const RX_GW_IN='.rx-explain,.rx-f-tx,.rx-blk>p,.rx-basis-dev .rx-pt';
function rxGwKind(ch){ return !ch?'':/[\u3400-\u9FFF々〆]/.test(ch)?'k':/[ァ-ヺー]/.test(ch)?'a':/[A-Za-z0-9\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/.test(ch)?'l':''; } // 字の種類。隣が同じ種類なら長い語の一部とみて付けない（「誤嚥性肺炎」の「誤嚥」）。平仮名は助詞が続くので見ない
function rxGwMatcher(Lc){ if(RX_FLAGS.glossary===false) return null; const map={}, ts=[]; rxGlossRows(Lc).forEach(function(g){ if(!Object.prototype.hasOwnProperty.call(map,g.term)){ map[g.term]=g; ts.push(g.term); } }); if(!ts.length) return null;
  ts.sort(function(a,b){ return b.length-a.length; }); return {map:map,re:new RegExp(ts.map(function(x){ return x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }).join('|'),'g')}; } // 長い語から
function rxGwUnw(p,G){ // 「割らない語」の箱（rx-w）が用語の途中で切れている所（「P-F」＋「スタディ」・「第1」＋「選択薬」）は、箱をほどいて一続きの字に戻す：そのままだと用語が見つからない。箱は印を付けるときに中で作り直す
  [].forEach.call(p.querySelectorAll('rx-t'),function(t){ if(!t.querySelector('rx-w')) return; const s=t.textContent, R=[], re=G.re; let m, at=0, hit=false; re.lastIndex=0; while((m=re.exec(s))) R.push([m.index,m.index+m[0].length]);
    [].slice.call(t.childNodes).forEach(function(n){ const a=at, b=at+=n.textContent.length; if(n.nodeName==='RX-W' && R.some(function(q){ return q[0]<b && q[1]>a && !(q[0]>=a && q[1]<=b); })){ t.replaceChild(document.createTextNode(n.textContent),n); hit=true; } }); if(hit) t.normalize(); }); }
function rxGwMark(card,G){ const seen={};
  [].forEach.call(card.querySelectorAll(RX_GW_IN),function(p){ if(p.closest('details,table')) return; // このカードはまだ頁に入っていない：ここで見つかる details はカードの中の畳みだけ
    rxGwUnw(p,G); const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT), list=[]; while(w.nextNode()) if(!w.currentNode.parentNode.closest('.rx-cref')) list.push(w.currentNode);
    list.forEach(function(n){ const s=n.nodeValue, tx=n.parentNode.nodeName==='RX-W'?function(x){ return document.createTextNode(x); }:rxTxt, re=G.re, f=document.createDocumentFragment(); let c=0, m; re.lastIndex=0;
      while((m=re.exec(s))){ const x=m[0], i=m.index, j=i+x.length, a=rxGwKind(x.charAt(0)), z=rxGwKind(x.charAt(x.length-1));
        if((a && rxGwKind(s.charAt(i-1))===a) || (z && rxGwKind(s.charAt(j))===z)){ re.lastIndex=i+1; continue; }
        const tl=z==='l'?/^(?:-[A-Za-z0-9]+)+/.exec(s.slice(j)):null, k=tl?j+tl[0].length:j; if(tl && !/版/.test((G.map[x].gloss||'')+(G.map[x].note||''))){ re.lastIndex=k; continue; } // 「DSM-5」：後ろの版の番号まで一語（清单 184）。版の話でないもの（「WHO QOL-26」の QOL）は別の語の一部なので付けない
        re.lastIndex=k; if(Object.prototype.hasOwnProperty.call(seen,x)) continue; seen[x]=1;
        if(i>c) f.appendChild(tx(s.slice(c,i))); f.appendChild(el('span',{class:'rx-gw',role:'button',tabindex:'0','aria-expanded':'false','data-term':x,text:s.slice(i,k)})); c=k; } // button 要素は行の途中で折れない（長い語が丸ごと次の行へ落ちる）ので span
      if(!c){ const y=tx(s); if(y.nodeType!==3) n.parentNode.replaceChild(y,n); return; } if(c<s.length) f.appendChild(tx(s.slice(c))); n.parentNode.replaceChild(f,n); }); }); }
/* 割らない所（清单 282・280）と、本文のカード名（清单 284）：段の字を一続きに読み、決まった範囲だけを箱に包む */
function rxChars(p,skip){ // 段の字。N＝[[文字節点, 段の頭からの位置]…]。br は \n に数える。skip＝数えない所（※ の印・出典・読み上げだけの字）
  const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT), N=[]; let s='', n; while((n=w.nextNode())){ if(n.nodeType===1){ if(n.nodeName==='BR') s+='\n'; continue; } if(!n.length || (skip && n.parentNode.closest(skip))) continue; N.push([n,s.length]); s+=n.data; } return {p:p,N:N,s:s}; }
let rxRg=null; // 使い回す一つの Range：その場で作ると、捨てるまで頁の字の動きを全部追いかけ、長い回を開くのが 30ms 遅くなった
function rxWrapAt(q,a,z,box,max){ // 段の a〜z 字目を box に入れる。印や点線の語の途中から始まる（終わる）なら、その外側まで広げ（max 字まで）、それで長すぎるなら、そこを除く。後ろの範囲から順に呼ぶこと（前の位置は変わらない）
  const N=q.N; let i=N.length-1, j=N.length-1; while(i>0 && N[i][1]>a) i--; while(j>0 && N[j][1]>=z) j--; if(i<0 || a<N[i][1] || z>N[j][1]+N[j][0].length) return null;
  const A=N[i][0], Z=N[j][0], g=rxRg||(rxRg=document.createRange()); g.setStart(A,a-N[i][1]); g.setEnd(Z,z-N[j][1]);
  if(A!==Z){ const c=g.commonAncestorContainer; let x=A, y=Z; while(x.parentNode!==c) x=x.parentNode; while(y.parentNode!==c) y=y.parentNode;
    const at=function(k,b){ while(k>0 && b.contains(N[k-1][0])) k--; return [N[k][1],N[k][1]+b.textContent.length]; }; // 箱の初めと終わりの位置（もう包んだ後ろの字も数える）
    if(x!==A){ const v=at(i,x); if(z-v[0]<=max){ a=v[0]; g.setStartBefore(x); } else { a=v[1]; g.setStartAfter(x); } }
    if(y!==Z){ const v=at(j,y); if(v[1]-a<=max){ z=v[1]; g.setEndAfter(y); } else { z=v[0]; g.setEndBefore(y); } } }
  if(z-a<2 || g.collapsed) return null; try{ g.surroundContents(box); }catch(e){ return null; } return box; }
const RX_TIE='.rx-explain,.rx-f-tx,.rx-blk>p,.rx-pt,.rx-kim-l,.rx-tri1-x,.rx-tbl-note,.rx-ph-cap,.rx-prq-t,.rx-tri-c>p', RX_TIE_MAX=12;
/* 数と単位・「数〜数」・「N分のN」。前の「約」「（」と、後ろの「以上」「、」も一緒に */
const RX_TIE_U='(?:分の\\d+|か月|カ月|年代|年間|時間|週間|日間|歳代|番目|世代|段階|種類|項目|(?:mg|μg|ng|mL|dL|kg|cm|mm|kcal)(?:/[A-Za-z]+)?|[年月日歳代人割%％回倍つ点名件分秒度級位階種枚本個段行週例章節問])?目?', RX_TIE_D='\\d+(?:[.,]\\d+)*(?:万|億|千)?';
const RX_TIE_N=new RegExp('[（「『]*(?:約|およそ|第)?'+RX_TIE_D+RX_TIE_U+'(?:(?:[〜～]約?|、(?=\\d(?!\\d)))?'+RX_TIE_D+RX_TIE_U+')*(?:以上|以下|以内|以降|未満|前後|程度|ごろ|ほど|まで|から|間)?[、。）」』]*','g'), RX_TIE_1=new RegExp('約?'+RX_TIE_D+RX_TIE_U+'[、。）」』]*','g');
/* 仮名ばかりの長い終わり（「…と考えられているからであ｜る。」：清单 289）。形だけの名詞（1）・助詞（2）・補助の述語（3）が句の終わりに並ぶところから。助詞だけが行の頭に立つなら、述語から */
const RX_TIE_K=/(から|の|こと|もの|わけ|はず|ため|だけ|まま|など|まで|ほど|か?どうか|がち|いちばん|まれ|とき|ところ|おそれ|ねらい|よう|ほう|くらい|ふつう|ほとんど|たり)?([でにがもはとを]|では|でも|とは|には)?(ある|ない|あった|なかった|あたる|だった|な(?:る|った|っている|ってきた|ってきている|っていく|くなる|らない)|い(?:う|った|われる|われている|える|えない|けない)|され(?:る|ている|た)|みられ(?:る|ている|ない)|みなされない|よばれ(?:る|ている)|(?:し|でき)(?:た|ている|ていない)|す(?:る|ぎない)|できる|できない|よい|やすい|にくい|かもしれない|しまう|おきたい|わからない|まとめた|たまらない|多い|しよう|とる|とっている)$/;
const RX_TIE_R=/[\u3400-\u9FFF々〆ァ-ヺーA-Za-z0-9.%]+[ぁ-ゖ]*$|[ぁ-ゖ]+$/;
function rxTail(s){ // 終わりの文節の始まる位置（後ろの「。」「」」も入れて RX_TIE_MAX 字まで。三字に足りなければ、前の文節から）。見当が付かなければ -1
  const m=/[」』）〉)、。\s]*$/.exec(s), e=m.index, k=Math.max(s.lastIndexOf('、',e-1),s.lastIndexOf('。',e-1),s.lastIndexOf('「',e-1),s.lastIndexOf('『',e-1),s.lastIndexOf('（',e-1),s.lastIndexOf('：',e-1),s.lastIndexOf('／',e-1),s.lastIndexOf('・',e-1),s.lastIndexOf('\u3000',e-1))+1; let a=e;
  while(a>k && e-a<3){ const r=RX_TIE_R.exec(s.slice(k,a)); if(!r) break; a=k+r.index; }
  if(e-a<3 && a===k && k && /[「『（]/.test(s[k-1])) a--; // 「（無効）」：括弧ごと
  if(e-a<3 && /[」』）]/.test(s[a-1]||'')){ const o={'」':'「','』':'『','）':'（'}[s[a-1]], b=s.lastIndexOf(o,a-1); if(b>=0 && s.length-b<=RX_TIE_MAX) a=b; else { const r=RX_TIE_R.exec(s.slice(0,a-1)); if(r && s.length-r.index<=RX_TIE_MAX) a=r.index; } } // 「…「抑うつ気分」だ。」
  if(s.length-a>RX_TIE_MAX){ const W=rxWordCuts(s.slice(Math.max(k,e-16),e)); let b=e; while(W.length>1 && e-b<3) b-=W.pop().length; a=b; }
  if(s.length-a>RX_TIE_MAX || e-a<2){ const r=RX_TIE_K.exec(s.slice(k,e)); if(!r) return -1; a=k+r.index+(!r[1] && r[3].length>2 && /^(?:[がをにもはで]|には|でも)$/.test(r[2]||'')?r[2].length:0); return e-a>2 && a>0 && s.length-a<=RX_TIE_MAX?rxTailBr(s,a):-1; }
  a=rxTailWord(s,a,k,e,RX_TIE_MAX+2); return e-a>1?rxTailBr(s,a):-1; }
function rxTailBr(s,a){ return a>0 && /[「『（]/.test(s[a-1])?a-1:a; } // 始まりの括弧は箱の中へ：外に残すと、行の終わりに「（」だけが残る（清单 304）
let RX_SEG=null; // 語の切れ目（ブラウザの辞書。無い古いブラウザでは見ないだけ）
function rxTailWord(s,a,k,e,max){ // 終わりの箱の始まり a が語の途中（「うつ｜病になる」「取り｜上げて」）なら、その語の頭から。長くなりすぎるなら語のあとから（三字以上残るときだけ。残らなければ包まない）。k：句の頭。「に当たる」の「に」は前の語の助詞なので、そのまま（清单 282 の補）
  if(a<=k || a>=e) return a; if(RX_SEG===null){ try{ RX_SEG=new Intl.Segmenter('ja',{granularity:'word'}); }catch(_){ RX_SEG=false; } } if(!RX_SEG) return a;
  const I=RX_SEG.segment(s.slice(k,e))[Symbol.iterator](); let o=k; for(let w=I.next();!w.done && o<a;w=I.next()){ const x=w.value.segment, z=o+x.length; if(z>a){ if(!w.value.isWordLike || (x[0]==='に' && a===o+1)) return a; return s.length-o<=max?o:e-z>2?z:e; } o=z; } return a; }
function rxTie(p){ // 一段。用語の点線（rxGwMark）・カード名（rxCardRef）を付けたあとに。量らない
  const q=rxChars(p,'.rx-tbl-note-m,.rx-refs,.rx-srx,wbr'), R=[]; let o=0; q.s.split('\n').forEach(function(s){ const at=o; o+=s.length+1; if(s.length<9) return; let m;
    if(/＝/.test(s) && /[×÷]/.test(s) && !/。/.test(s)){ const re=/(?:[＝×÷−＋]\s*)?[^\s＝×÷−＋]+/g; while((m=re.exec(s))) if(m[0].length>1 && m[0].length<=RX_TIE_MAX) R.push([at+m.index,at+m.index+m[0].length]); if(s===q.s && p.classList.contains('rx-explain')) p.classList.add('rx-fml'); return; } // 算式は「＝×÷−＋」の前でだけ折る（「÷ 標｜準偏差」：清单 283）。それだけで一段なら、前後の説明と見分けが付くように（清单 285）
    const t=rxTail(s); if(/\d/.test(s)){ RX_TIE_N.lastIndex=0; while((m=RX_TIE_N.exec(s))){ if(m[0].length<2) continue; if(m[0].length<=RX_TIE_MAX+2) R.push([at+m.index,at+m.index+m[0].length]); else { RX_TIE_1.lastIndex=0; let k; while((k=RX_TIE_1.exec(m[0]))) if(k[0].length>1 && k[0].length<=RX_TIE_MAX) R.push([at+m.index+k.index,at+m.index+k.index+k[0].length]); } } }
    if(t>=0){ let a=at+t; const z=at+s.length; while(R.length && R[R.length-1][1]>a){ const r=R[R.length-1]; if(r[0]>=a || z-r[0]<=RX_TIE_MAX){ a=Math.min(a,r[0]); R.pop(); } else { a=r[1]; break; } } if(z-a>1) R.push([a,z]); } });
  for(let i=R.length-1;i>=0;i--) if(!/^[!-~]+$/.test(q.s.slice(R[i][0],R[i][1]))){ const w=document.createElement('rx-w'); rxWrapAt(q,R[i][0],R[i][1],w,RX_TIE_MAX+2); if(w.textContent.length>9) w.className='l'; } return p; } // 英数字だけなら、もともと折れない
function rxTieIn(n){ [].forEach.call(n.querySelectorAll(RX_TIE),function(p){ if(!p.closest('table,.rx-sym')) rxTie(p); }); return n; }
function rxTieCards(root,only){ (only||[].slice.call(root.querySelectorAll('.rx-card'))).forEach(function(c){ if(c.__ti) return; c.__ti=1; rxTieIn(c); }); } // カードごとに一度だけ
/* 本文の「カード名」（清单 284）：解説・表の注・図注で、この回のほかのカードの名前をそのまま挙げて「…のカードで学ぶ」と言う所。名前ぜんぶを押せるようにし、中の用語には点線を付けない（手前で包む）。「カードで見る」と同じ道で跳び、「読んでいたところに戻る」で戻る */
const RX_CREF=/^(?:の(?:カード|表|図)|で(?:学|みる|見)|にある)/;
function rxCardRef(card,T,Lc){ [].forEach.call(card.querySelectorAll('.rx-explain,.rx-tbl-note,.rx-ph-cap'),function(p){ if(!p.closest('table')) (p.__cr=function(){ rxCardRefP(p,card.id.slice(4),T,Lc); })(); }); }
function rxCardRefP(p,self,T,Lc){ if(!/[「『]/.test(p.textContent)) return; const q=rxChars(p,'.rx-tbl-note-m,.rx-refs'), s=q.s, st=[], R=[];
    for(let i=0;i<s.length;i++){ if(s[i]==='「' || s[i]==='『') st.push(i); else if((s[i]==='」' || s[i]==='』') && st.length){ const a=st.pop(), id=T[rxNmKey(s.slice(a+1,i))]; if(id && id!==self) R.push([a+1,i,id]); } }
    for(let k=R.length-1, ok=false;k>=0;k--){ const r=R[k], nx=s.slice(r[1]+1,r[1]+8); ok=RX_CREF.test(nx) || (ok && /^[とや、]/.test(nx) && R[k+1][0]-r[1]<4); if(!ok) continue; const go=function(){ if(p.closest('.rx-hidden') && p.classList.contains('rx-note-an') && !p.classList.contains('rx-shown')) return; /* 隠してある注：一度目は出すだけ */ rxJumpMark(Lc,r[2],true); rxGoCard(r[2]); }; // 「A」と「B」のカード：両方
      rxWrapAt(q,r[0],r[1],el('span',{class:'rx-cref',role:'link',tabindex:'0','data-card':r[2],onclick:function(){ const x=window.getSelection&&window.getSelection(); if(!x || x.isCollapsed) go(); },onkeydown:function(e){ if(e.key==='Enter'){ e.preventDefault(); go(); } }}),99); } }
function rxNmKey(s){ return String(s).replace(/『/g,'「').replace(/』/g,'」').trim(); }
let rxGpOff=null; // 開いている意味を閉じる関数（同時に一つだけ）
function rxGpClose(){ if(rxGpOff) rxGpOff(); }
function rxGpOpen(main,w,g,pt){ rxGpClose(); const host=main.querySelector('.rx-gp-live'), card=w.closest('.rx-card'); if(!host || !card || !g) return;
  const box=el('div',{class:'rx-gp jp'},[ el('p',{class:'rx-gp-h'},[ el('b',{text:w.textContent}), g.yomi&&w.textContent===g.term?el('span',{class:'rx-gp-y',text:g.yomi}):null ].filter(Boolean)), el('p',{class:'rx-gp-g',text:g.gloss}), g.note?el('p',{class:'rx-gp-n',text:g.note}):null ].filter(Boolean)); host.appendChild(box);
  const rs=[].slice.call(w.getClientRects()), r=(pt && rs.filter(function(q){ return pt.y>=q.top-8 && pt.y<=q.bottom+8 && pt.x>=q.left-10 && pt.x<=q.right+10; })[0]) || rs[0], m=main.getBoundingClientRect(), k=card.getBoundingClientRect(), bw=box.offsetWidth, bh=box.offsetHeight; // 二行にまたがる語は押した側の行
  const lo=r.bottom+6, hi=r.top-6-bh, y=(lo+bh>innerHeight-8 && hi>=rxLine()-4)?hi:lo; box.style.left=Math.round(Math.max(k.left,Math.min(r.left-14,k.right-bw))-m.left)+'px'; box.style.top=Math.round(y-m.top)+'px';
  w.setAttribute('aria-expanded','true'); w.classList.add('on'); const W=innerWidth;
  const key=function(e){ if(!w.isConnected){ off(); return; } if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); off(); w.focus({preventScroll:true}); } }, out=function(e){ if(!main.contains(e.target)) off(); }, rs2=function(){ if(innerWidth!==W) off(); }; // 高さだけの変化（iPhone の網址欄）では閉じない
  const off=function(){ if(rxGpOff!==off) return; rxGpOff=null; box.remove(); w.setAttribute('aria-expanded','false'); w.classList.remove('on'); document.removeEventListener('keydown',key,true); document.removeEventListener('click',out,true); window.removeEventListener('resize',rs2); };
  rxGpOff=off; document.addEventListener('keydown',key,true); document.addEventListener('click',out,true); window.addEventListener('resize',rs2); }
function rxGwBind(main,G){ let cur=null; // 押せる高さは行いっぱい（字の上下 6px・左右 8px まで）。段の一行目では字のすぐ上が段の外になるので、カードの中で探す
  const near=function(e){ const p=e.target.closest('.rx-card'); return !p?null:[].filter.call(p.querySelectorAll('.rx-gw'),function(w){ return [].some.call(w.getClientRects(),function(q){ return e.clientY>=q.top-6 && e.clientY<=q.bottom+6 && e.clientX>=q.left-8 && e.clientX<=q.right+8; }); })[0]||null; };
  const go=function(w,pt){ const again=rxGpOff && cur===w; rxGpClose(); cur=null; if(w && !again){ rxGpOpen(main,w,G.map[w.getAttribute('data-term')],pt); cur=w; } };
  main.addEventListener('click',function(e){ if(e.target.closest('.rx-gp')) return; const w=e.target.closest('.rx-gw')||(e.target.closest('button,a,summary,input,[role="button"],[role="link"]')?null:near(e)), sel=window.getSelection&&window.getSelection(); go(w && sel && !sel.isCollapsed?null:w,{x:e.clientX,y:e.clientY}); }); // 字を選んでいる最中は開かない
  main.addEventListener('keydown',function(e){ const w=e.target.classList&&e.target.classList.contains('rx-gw')?e.target:null; if(w && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); go(w,null); } }); }

/* ---------- カード ---------- */
function rxFLabel(l){ l=l||''; const m=/^発展(?:\s*[：:]\s*([\s\S]*))?$/.exec(l); if(!m) return l; return m[1]?t('rxDeep')+'：'+m[1]:t('rxDeep'); } // 栏名の「発展：」前缀は界面の字（rxDeep「講義以外の資料から」）に替えて画く：字を変えるのは界面だけ、データは触らない（快审第七十六批第 5 条・S6 12-04）
function rxDevKids(s){ const u=t('rxDeep'); if(s!==u && s.indexOf(u+'：')!==0) return rxPhraseKids(s,true); return [ el('span',{class:'rx-ui'},rxPhraseKids(s===u?u:u+'：',true)) ].concat(s===u?[]:rxPhraseKids(s.slice(u.length+1),true)); } // 「講義以外の資料から：」は界面の字（.rx-ui：検索語の色を付けない）、その後ろの題は稿の字
function rxFC(s){ return 'rx-f'+(!s?' rx-f-nolb':String(s).indexOf(t('rxDeep'))===0?' rx-f-sup':''); } // 「講義以外の資料から：…」の欄は名が長い：広い画面でも名を上、条目を下に（左の細い列だと四行に折れた：清单 241）
function rxDevRow(s,n){ // 補足の一行（畳みの見出し）：一行に入らなければ「講義以外の資料から：」の後ろで折って、題はまるごと二行目に（清单 165）。件数は題の最後の語に付ける：件数だけの行・語の途中で折れた行ができていた
  const u=t('rxDeep'), c=function(){ return el('span',{class:'rx-ui',text:'（'+n+'）'}); }; if(s.indexOf(u+'：')!==0) return rxDevKids(s).concat([ c() ]);
  const k=rxPhraseKids(s.slice(u.length+1),true); let z=k.pop(); while(z && z.nodeName==='WBR') z=k.pop(); const x=typeof z==='string'?z:z?z.textContent:'', m=x.length>10?x.length-2:0; if(m) k.push(x.slice(0,m));
  return [ el('span',{class:'rx-ui'},[ u+'：' ]), el('wbr'), el('span',{class:'rx-bd-x'},k.concat([ el('span',{class:'rx-nb'},[ x.slice(m), c() ]) ])) ]; }
function rxFL(s){ return el('div',{class:'rx-f-l jp'},rxDevKids(s||'')); } // 栏名：折り所はカード名と同じ（清单 148 後半：Mac の左の列（7 字）で「講義以外の資料か｜ら」と語の中で折れた）
function rxCardH3(c){ return el('h3',{class:'jp'},rxPhraseKids(c.title||'',true).concat([ c.outside_final===true?el('span',{class:'rx-of-tag',text:t('rxDeep')}):null ])); } // 折り所は回名と同じ（rxPhraseKids：語の中で割らない・行を均す。小改清单 117）。期末範囲外のカード（009 D-8）：標題の文字の後ろに小標。小標自体は折り返さず、入りきらなければ小標ごと次の行頭へ（標題の末尾と絡めない：S6 11-17）
function rxSymRow(c){ return (c.symptoms && c.symptoms.length)?el('div',{class:'rx-f rx-sym'},[ el('div',{class:'rx-f-l jp'+(c.symptom_name?' rx-sym-l':''),'data-s':c.symptom_name?t('rxSymLabel'):null},[ el('span',{},[ c.symptom_name?tf('rxSymOf',{x:c.symptom_name}).slice(0,-t('rxSymLabel').length):null, el('span',{class:'rx-nb',text:t('rxSymLabel')}) ].filter(Boolean)) ]), el('div',{class:'rx-f-b'},[ el('p',{class:'rx-f-tx jp'},c.symptoms.reduce(function(o,x,i,a){ const z=x+(i<a.length-1?'・':''); o.push(el('span',x.length<16?{class:'rx-nb',text:z}:{class:'rx-sym-x'},x.length<16?null:rxPhraseKids(z,true)),el('wbr')); return o; },[])) ]) ]):null; } // 病名のカードの最後の行：欄と同じ形で名目をつける（名目が無いと、前の段落の切れ端に見えた）。「答えを隠す」でも欄と同じく名目だけ残る（清单 138）。データに病名（symptom_name）があれば名目に入れる：前の段落がほかの病気の話で終わると、その病気の症状に読めた（清单 142）。「主な症状」は途中で折らない：Mac で名目が左の列に来ると「主な症｜状」と折れた（清单 148）。隠しているあいだは病名を外して「主な症状」だけ（.rx-sym-l、清单 153：思い出す語が病名そのものだった）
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
    body.appendChild(g.label?el('div',{class:rxFC(g.label)},[ rxFL(g.label), el('div',{class:'rx-f-b'},lines) ]):el('div',{class:'rx-f rx-f-nolb'},[ el('div',{class:'rx-f-b'},lines) ])); // label が空の栏（最初の見出しより前の行）：標籤の列を作らず全幅（S6 12-04）
  });
  if(sy) body.appendChild(sy);
  if(c.rows && c.cols){ body.appendChild(rxTable(c)); rxNotes(c,body); }
  if(c.kind==='figure') body.appendChild(rxFigFold(rxFigure(c)));
  if(c.kind==='photo') body.appendChild(rxPhoto(c));
  (c.blocks||[]).forEach(function(b){
    const refs=(b.refs||[]).map(function(r){ return ix.refs[r]&&ix.refs[r].short; }).filter(Boolean);
    body.appendChild(rxBlkNode(b,refs,rxNoteAll(c)));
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
/* 試験での答え方を言う句（清单 189・229、S6 12-26・12-31）：框の無い所にも「…を問われたら、…と答える」と書いてあり、框だけを探す人が見落とす。句の下半分に淡い色を敷く（.rx-ans）。解説の段落も、表の下の注も、図注も、「覚える」で隠す注も、この一つの見分け方で決める。
 * データには印を足さない。① 段（表の注は、その表の注ぜんぶ）が試験の話をしていて、② その句が、答えそのものを言う終わり方（RX_ANS_END：〜と答える・〜を選ぶ・正しいとみてよい …）をしているか、試験の場を言う出だし（RX_ANS_OPEN：期末試験では、…）か、答えるきっかけ（RX_ANS_CUE：…を問われたら・…という文が出たら・試験に「X」と出てきたら）に、言い切りの終わり（RX_ANS_SAY）が続いている。
 * 付けない（RX_ANS_PTR）：「答え方が違う」「答えが変わる」（行き先を言う句：答えはすぐ下の框にある）、スライドのどこに何と書いてあるか、答える前に何を見るか。「〜とは答えない」には付ける（S2 01-01）。当たった句の一覧は 用例 ANS1 が数える */
const RX_ANS_CTX=/期末|(?:公認心理師|国家|どちらの|二つの)試験|国試|試験(?:では|でも|で|に|なら)|問われ|問題文|問題に|問い(?:は|には|に|を|が|で|だ|、)|選択肢|出題|答えるとき|聞かれたら|言い方が出|文が出(?:た|て)|答えになるのは/;
const RX_ANS_PTR=/(?:答え方|答え|呼び方|答える数字)(?:が|は|も)?.{0,14}(?:違う|変わる|分かれる)|とで(?:は)?、?違う|とで、?答える数字|分けて考える。|気をつけたい。|見分ける。|よく似た問い|変わらない。|とは書かない|見出しの下には|(?:か|選択肢|問題文|問い)を[見み]る。|からである。|書いてある。$/;
const RX_ANS_CUE=/(?:期末(?:試験)?|公認心理師試験|国家試験|国試|(?:どちらの|二つの)試験|試験)(?:で|なら|に「)|(?:を|か|と|で|が)問われ(?:たら|ても|たとき|れば)|(?:という|と書いた|書いた|書かれた|の)文(?:が|も|は)|「[^」]+」と(?:出|書いて)|(?:(?:どちらの数|言葉|言い方)が|書き方で)出(?:たら|ても|てきたら|てきても)|問題文に|答えるとき(?:は|も)|答えになるのは|と聞かれたら|並んで(?:いれば|いるとき)|と書かれているとき/;
const RX_ANS_OPEN=/(?:期末(?:試験)?|公認心理師試験|どちらの試験)で[はも]、/;
const RX_ANS_END=/(?:答える|とは答えない|答えてよい|答えればよい|答えられる|答えに入れる|答えに書いてもよい|必ず(?:入れる|書く)|(?:を|として|から|で)選(?:ぶ|べばよい)|(?:とおりに|こう)書く|判断(?:する|しない)|(?:正しい|誤り)とする|正しいと(?:みてよい|はいえない)|誤りとみてよい|答えは同じで.*|が答えになる|正しい(?:もの|文)として扱う)$/;
const RX_ANS_SAY=/(?:正しい|文になる|文である|誤りになる|誤りである|になる|である|だ|考える|考えてよい|考えればよい|読めばよい|含めない|含める|入る|入らない|含まれない|含まれる|とする)$/;
function rxSents(s){ const out=[]; let cur='', d=0; for(const ch of String(s)){ cur+=ch; if('（「『［'.indexOf(ch)>=0) d++; else if('）」』］'.indexOf(ch)>=0) d=Math.max(0,d-1); if((ch==='。' && !d) || ch==='\n'){ out.push(cur); cur=''; } } if(cur) out.push(cur); return out; } // 一句ずつ（かっこの中の「。」では切らない）。つなげばもとの字
const RX_ANS_MID=/[とを]答える(?:が|ので|けれど)、/;
function rxAnsCtx(t){ return RX_ANS_CTX.test(t); }
function rxIsAns(s,ctx){ if(!ctx || RX_ANS_PTR.test(s.trim())) return false; const e=s.replace(/\s+$/,'').replace(/。$/,'').replace(/(?:（[^（）]*）)+$/,''); // ctx＝その段が試験の話をしているか
  return RX_ANS_END.test(e) || RX_ANS_OPEN.test(s) || (RX_ANS_CUE.test(s) && RX_ANS_SAY.test(e)) || RX_ANS_MID.test(s); }
function rxAnsKids(tx,ctx){ if(ctx==null) ctx=rxAnsCtx(tx); const out=[]; let run=''; const put=function(){ if(run) out.push(run); run=''; };
  if(!ctx) return tx?[tx]:[]; rxSents(tx).forEach(function(z){ if(rxIsAns(z,ctx)){ put(); out.push(el('span',{class:'rx-ans',text:z})); } else run+=z; }); put(); return out; }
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
    if(f.text) body.appendChild(el('div',{class:rxFC(f.label?rxFLabel(f.label):'')},[ f.label?rxFL(rxFLabel(f.label)):null, el('div',{class:'rx-f-b'},[ el('p',{class:'rx-f-tx jp',text:f.text}) ]) ].filter(Boolean)));
  });
  const hasTbl=!!(c.rows && c.cols), late=function(b){ return hasTbl && b.after; }; // late：表を見てから読む段（データの after_table。清单 188）。表の無いカードでは、書いてある順のまま
  const devX={}; ex.forEach(function(b){ if(b.field && !late(b) && G.some(function(g){ return g.dev && g.f && g.f.label===b.field; })) (devX[b.field]=devX[b.field]||[]).push(b); }); const inDev=function(b){ return !!b.field && !!devX[b.field] && devX[b.field].indexOf(b)>=0; }; // 稿で「### 発展：…」の下に書いた段（データの field）：カードの終わりの、その欄の見出しの下に出す。講義の話の続きに混ざると、どこから講義以外なのか分からなかった（清单 251、S6 01-01）
  const exOne=function(b,to){ to=to||body; // 讲解块：一段ずつ。直下に、挂かる命題のうち三栏のあるものの「試験では」を一行ずつ（カード内で重ねない：M8）
    const bp=b.prereq?rxPrereqRow(c,b.prereq,{blk:b.id}):null; if(bp) to.appendChild(bp); // 塊級の先修（#13）：その塊の本文の直前に「先に確認」
    to.appendChild(el('div',{class:'rx-explain jp','data-explain':b.id},rxAnsKids(b.text||'')));
    const tl=[]; (b.props||[]).forEach(function(pid){ const e=ix.props[pid]; if(first.indexOf(pid)<0) first.push(pid); if(!e || !e.prop.triple || seenTri[pid]) return; const k=rxExamK(e.prop); if(!k) return; seenTri[pid]=1; if(rxKimLec(e.prop)) kimDone[pid]=1; tl.push(rxKimShow(e.prop,kH(pid,k),optK,false)); }); // 考試の字が無い三栏は「このカードの学習項目を見る」の行の「比較」だけ（空の考試行を出さない）
    if(tl.length) to.appendChild(el('div',{class:'rx-tprops rx-xtri'},tl)); };
  ex.forEach(function(b){ if(!late(b) && !inDev(b)) exOne(b); }); Object.keys(devX).forEach(function(k){ const w=el('div'); devX[k].forEach(function(b){ exOne(b,w); }); devX[k].box=w; }); // 欄の段の考試行・期末框はここで取っておく（あとの krEx が講義の流れへ引き出さない）
  const krEx=function(){ const kr=kimRest(null); if(kr) body.appendChild(kr); }; // 段に挂かっていない期末框：表のあるカードは表と表注の後ろ（「次の表は…」と表のあいだに挟まると、表が下に落ちて読み返しになる。S2・S1 12-23、医学12 t02）。表の無いカードは段の直後のまま
  if(ex.length && !hasTbl) krEx();
  if(c.names) body.appendChild(el('p',{class:'rx-names jp',text:c.names}));
  if(c.kind==='figure') body.appendChild(rxFigure(c)); // 図・写真の answers は図の直下に小標題つきで全文（読整屏 #16：S6 12-18 設計単 C）。畳み・降級には入れない
  if(c.kind==='photo') body.appendChild(rxPhoto(c));
  if(hasTbl){ body.appendChild(rxTable(c)); rxNotes(c,body); }
  (c.blocks||[]).forEach(function(b){ body.appendChild(rxBlkNode(b,null,rxNoteAll(c))); });
  ex.filter(late).forEach(function(b,i){ const n=body.children.length; exOne(b); if(!i) body.children[n].classList.add('rx-ex-aft'); }); // 表・表注・正文块のあと。先頭だけ間を空ける（表の注ではなく、解説の続き）
  if(hasTbl && ex.length) krEx(); // 表の注と、表の後ろの段が全部終わってから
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
  if(lec.length){ const out=!!body.querySelector('.rx-top3 .rx-prop, .rx-kim-rest .rx-prop'); const d=el('details',{class:'rx-basis'},[ el('summary',{class:'jp',text:tf(lec.every(function(pid){ return !rxOutside(pid,ix); })?(out?'rxBasisSRest':'rxBasisS'):(out?'rxBasisNRest':'rxBasisN'),{n:lec.length})}) ]); // 学習項目の一部をカードの流れに露していれば「ほかの」（S6 12-06 rs6 #3：数は畳みの中だけ）。数えるのは★の項目だけなので字もそう言う。中が全部「•」のカード（精神第8回の範囲外）は従来の字（清单 144）
    const left=lec.slice(), add=function(lb,ps){ if(!ps.length) return; d.appendChild(el('div',{class:'rx-basis-s'+(lb?'':' rx-basis-nl')},[ lb?rxFL(lb):null ].concat(ps.map(function(pid){ left.splice(left.indexOf(pid),1); return line(pid); })).filter(Boolean))); };
    G.forEach(function(g){ if(!g.dev) add(g.label,g.props.filter(function(pid){ return left.indexOf(pid)>=0; })); }); add('',left.slice()); body.appendChild(d); } // 「覚える」と同じ栏名・同じ順（清单 56・64）
  const devOpen=isDeep || c.outside_final===true || ![].some.call(body.children,function(x){ return !x.classList.contains('rx-prereq'); }); // まるごと補足のカードと、ほかに何も見えないカードは畳まない
  G.forEach(function(g){ if(!g.dev) return; const ps=g.props.filter(inF), dx=devX[g.f.label]; if(!dx && !ps.length && !(g.f.text && devF.indexOf(g.f)>=0)) return;
    const bd=el('div',{class:'rx-f-b'}); if(g.f.text) bd.appendChild(el('p',{class:'rx-f-tx jp',text:g.f.text}));
    ps.forEach(function(pid){ bd.appendChild(line(pid)); });
    if(dx){ body.appendChild(el('div',{class:'rx-basis-dev rx-dev-tx'},[ g.label?rxFL(g.label):null ].concat([].slice.call(dx.box.childNodes),bd.firstChild?[ el('details',{class:'rx-basis rx-basis-d'},[ el('summary',{class:'jp',text:tf('rxBasisD',{n:ps.length})}), bd ]) ]:[]).filter(Boolean))); return; } // 段のある欄：見出し→段→畳んだ項目（清单 251）。段は畳まない：頭を打ったあと・リチウム中毒など、すぐ役に立つ話がある
    if(devOpen || !ps.length){ body.appendChild(el('div',{class:'rx-basis-dev'},[ g.label?rxFL(g.label):null, bd ].filter(Boolean))); return; }
    body.appendChild(el('details',{class:'rx-basis rx-basis-d'},[ el('summary',{class:'jp rx-bd-s'},[ el('span',{class:'rx-bd-t'},rxDevRow(rxFLabel(g.f.label),ps.length)) ]), el('div',{class:'rx-basis-dev'},[ bd ]) ])); }); // 補足の栏は一つずつ畳む（清单 165、S6 12-26。12-04 の「畳まない」を取り消し）：★ は畳まれているのに「•」だけ開いていて、補足のほうが大事だと読まれ、覚えてしまう人がいた。行に題と件数を書くので、何が入っているかは見える
  const links=rxCardLinks(c); if(links) body.appendChild(links);
  return card;
}

function rxVariantLine(v){
  return el('div',{class:'rx-var'},[
    el('span',{class:'rx-var-x','aria-hidden':'true',text:'✕'}), el('span',{class:'rx-var-t jp',text:v.text||''}),
    v.correct?rxTie(el('div',{class:'rx-var-c jp'},[ el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), rxTxt(v.correct) ])):null
  ].filter(Boolean));
}

function rxPhrases(tx,head){ // 表頭の字を語の塊に（「（」の前、「・」「、」「）」の後で切る）。≥600 では塊の中で折らない（CSS .rx-ph）。字は一字も変えない（S6 12-04 宽表 (3)）
  const parts=[]; let cur=''; String(tx).split('').forEach(function(ch){ if(ch==='（' && cur){ parts.push(cur); cur=''; } cur+=ch; if('・、）＼'.indexOf(ch)>=0){ parts.push(cur); cur=''; } }); if(cur) parts.push(cur); // 後読み正規表現は旧い iOS Safari（16.4 未満）で構文エラーになるので使わない
  if(parts.length<2) return head?[ el('span',{class:'rx-ph',text:String(tx)}) ]:[String(tx)]; // 表頭（thead）は区切りの無い栏名も一つの塊に：≥600 で「固有の名／称」と語の中で折れていた（S6 12-06 rs6 #6、医学10 t02・t06・t07）。溢れる表は従来どおり rx-ph-free で戻す
  const out=[]; parts.forEach(function(z,i){ if(i) out.push(el('wbr')); out.push(el('span',{class:'rx-ph',text:z})); }); return out; }
function rxListItems(tx){ // 一格に並べて書いた項目。甲（rx-lis のまま）：「／」が一つ・各段 8 字以上・「かつ／または」でない → 縦に積んだ表だけ一項目一行（S6 12-04 宽表 (1)）。「／」は前の項目の末に残し、最後の字とくっつけて単独で次の行に落ちないように
  // 乙（rx-lix）：どの置き方でも一項目一行（清单 55、S6 01-01）＝「／」が二つ以上・「①…　②…　③…」が三つ以上・「語：意味。」が二組以上。一項目一行にすると横に入らなくなる表だけ、続けて流す（rxTblFit の rx-lin）。区切りの字は一項目一行のあいだ隠す（.rx-li-sep）。字は一字も変えない
  const or=/(かつ|または)／|／(かつ|または)/.test(tx), a=tx.split('／'), rows=function(v,sep){ return el('span',{class:'rx-lis rx-lix'},v.reduce(function(o,z,i){ if(i && sep) o.push(el('span',{class:'rx-li-sep',text:sep})); o.push(el('span',{class:'rx-li'},[z])); return o; },[])); };
  if(!or && a.length>2 && a.every(function(z){ return z.length>=5; })){ const q=/^([^。]+。)(.+)$/.exec(a[0]); return q && !a.slice(1).some(function(z){ return z.indexOf('。')>=0; })?el('span',{class:'rx-lis rx-lix'},[ el('span',{class:'rx-li'},[q[1]]) ].concat([].slice.call(rows([q[2]].concat(a.slice(1)),'／').childNodes))):rows(a,'／'); } // 頭の一文（「暮らし方で分ける。」）は、それだけで一行
  if(/^①[^①-⑳\u3000]+\u3000②[^①-⑳\u3000]+$/.test(tx)) return rows(tx.split('\u3000'),'\u3000'); // 二つだけでも、頭から「①…　②…」なら同じ（清单 283）
  if((tx.match(/[①-⑳]/g)||[]).length>2){ const v=tx.replace(/。(?=①)/,'。\u3000').split('\u3000'); if(v.filter(function(z){ return /^[①-⑳]/.test(z); }).length>2){ const k=tx.indexOf('。①'); return k<0?rows(v,'\u3000'):el('span',{class:'rx-lis rx-lix'},[ el('span',{class:'rx-li'},[v[0]]) ].concat([].slice.call(rows(v.slice(1),'\u3000').childNodes))); } }
  const st=[]; let b='', d=0; for(const ch of tx){ b+=ch; if('（「『'.indexOf(ch)>=0) d++; else if('）」』'.indexOf(ch)>=0) d--; else if(ch==='。' && d<=0){ st.push(b); b=''; } } if(b) st.push(b); // 文ごと（括弧の中の「。」では切らない）
  if(st.length===1 && tx.indexOf('、')>0){ const v=[]; let q='', n=0; for(const ch of tx){ if('（「『'.indexOf(ch)>=0) n++; else if('）」』'.indexOf(ch)>=0) n--; if(ch==='、' && n<=0){ v.push(q); q=''; } else q+=ch; } v.push(q); // 「前立腺がん：ほぼ100%、女性の乳がん：約94%」：「語：値」が「、」で並ぶ（清单 252）
    if(v.length>1 && v.every(function(z){ return /^[^。：]{1,18}：[^：]+$/.test(z); })) return rows(v.map(function(z){ const i=z.indexOf('：')+1; return z.length-i<=8?el('span',null,[ z.slice(0,i), el('wbr'), el('span',{class:'rx-lv',text:z.slice(i)}) ]):z; }),'、'); } // 値は割らない：一行に入らなければ「：」のあとで
  const one=/^([^。：、（）／]{1,18}：)([^：（）。、]{1,6})(（[^）]*）)?$/.exec(tx); if(one) return el('span',null,[ one[1], el('wbr'), el('span',{class:'rx-lv',text:one[2]}) ].concat(one[3]?[ el('wbr'), one[3] ]:[])); // 「膵臓がん：約11%（最も低い）」：一組だけでも同じ
  const hd=st.map(function(z){ return /^[^。、：（）]{1,18}(?:（[^）]{1,14}）)?：/.test(z); }); if(hd.filter(Boolean).length>1) return rows(st.reduce(function(o,z,i){ if(hd[i] || !o.length) o.push(z); else o[o.length-1]+=z; return o; },[])); // 頭の一文がどの組のものでもなければ、それだけで一行
  if(a.length<2 || or || !a.every(function(z){ return z.length>=8; })) return null;
  return el('span',{class:'rx-lis'},a.map(function(z,i){ return i<a.length-1?el('span',{class:'rx-li'},[ z.slice(0,-1), el('span',{class:'rx-li-end',text:z.slice(-1)+'／'}) ]):el('span',{class:'rx-li',text:z}); })); }
function rxIsDash(tx){ return /^[\u2010-\u2015\u2212\uFF0D\-]$/.test(tx.trim()); } // 「—」だけのセル
function rxTable(c){
  const thead=el('thead',null,[ el('tr',null,c.cols.map(function(h){ return el('th',{class:'jp'},rxPhrases(h||'',true)); })) ]);
  const tbody=el('tbody',null,c.rows.map(function(r,ri){
    const cells=r.cells||[r.label].concat(r.cells||[]);
    return el('tr',null,cells.map(function(x,i){ const tx=x==null?'':String(x), li=i>0?rxListItems(tx):null;
      return el(i===0?'th':'td',{'data-r':String(ri),class:'jp'+(tx.length<=8?' rx-nw':tx.length>=16?' rx-long':'')+(i>0&&rxIsDash(tx)?' rx-dash':''),'data-label':i>0?(c.cols[i]||''):(c.cols[0] && c.cols[0]!=='項目' ? c.cols[0] : null)},i===0?rxPhrases(tx):tx===''?null:[ el('span',{class:'rx-cb'},[li||tx]) ]); })); // rx-cb：セルの中身は一つに包む（縦に積むとセルは二列の格子になり、中で字を分けると一つずつ格に入ってしまう） // 首列の th にも栏名（縦に積むと行頭の太字が何の名前か分からなくなる：ICD-10 の型名を ICD-11 の型名と読んだ、S6 12-23・読整屏 X136 r11 #25）。空と「項目」（何も言っていない栏名。縦に積む表の半分）は出さない。縦に積んだとき標籤を値の上に出すかは表ごとに測って決める（rxFitTables → rxLabelsWrap：S6 12-06 宽表丁。以前は栏名 10 字以上のセルごと）
  }));
  const w=el('div',{class:'rx-tbl-w'},[ el('table',{class:'rx-tbl'},[thead,tbody]) ]); w.addEventListener('scroll',function(){ w.classList.add('rx-scr'); },{once:true,passive:true}); return w; // 縦に積むかは描いた後に幅を測って決める（rxFitTables）
}
function rxNoteLines(note){ return (typeof note==='string'?note:'').split('\n').map(function(s){ return s.trim().replace(/^※\s*/,''); }).filter(Boolean); } // 表・年表・薬のカードの注（「―」の意味・出典・数値の読み方）：表のすぐ下に小さく、※を前に出して本文とも学習項目とも違う見た目に。「答えを隠す」でも隠さない（答えではない）。S6 12-04 U14：どの面でも画いていなかった。続けて書いた注は改行で一つの字になって来る（データ側 12-24）：一条ずつ別の段にし、試験の答え方を言う注かどうかも一条ごとに見る（まとめて一段にすると、二条めから字下げがずれ、答え方の注が目立たなくなった）
function rxNoteP(s,refs,all){ all=all||s; const p=el('p',{class:'rx-tbl-note jp'+(rxNoteBig(all)?' rx-note-ex':'')+(rxNoteExam(s,all)?' rx-note-an':''),role:'note'},[ el('span',{class:'rx-tbl-note-m','aria-hidden':'true',text:'※'}) ].concat(rxAnsKids(s,rxAnsCtx(all)),refs||[])); p.__note=s; p.__refs=refs||[]; p.__all=all; return p; } // __note：注の元の字（rxTblLegend が「―」の凡例を切り出す）
function rxNoteExam(s,all){ const c=rxAnsCtx(all||s); return rxSents(s).some(function(z){ return rxIsAns(z,c); }); } // 試験でどう答えるかを言う注か（段落と同じ見分け方。「覚える」で隠すのもこの注）
function rxNoteBig(all){ return rxNoteExam(all,all); } // 一枚の表の注に答え方を言う句が一つでもあれば、その表の注はぜんぶ本文の大きさと色（清单 115・229：全カードでここにしか書いていないことがあるのに、いちばん小さく淡い字だった。一条ごとに大小が入れ替わると、違いのわけが分からない）
function rxNoteAll(c){ return ((c.rows && c.cols)?rxNoteLines(c.note):[]).concat((c.blocks||[]).filter(function(b){ return /^\s*※/.test((b&&b.text)||''); }).map(function(b){ return b.text.trim().replace(/^※\s*/,''); })).join('\n'); } // このカードの表の注ぜんぶ（段落の側に「※」で書いてある分も）
function rxNotes(c,body){ const all=rxNoteAll(c); rxNoteLines(c.note).forEach(function(s){ body.appendChild(rxNoteP(s,null,all)); }); }
function rxBlkNode(b,refs,all){ const s=String(b.text||'').trim(), r=refs&&refs.length?rxRefs(refs):null; // 段落。「※」で始まるものは表の注の続き：表の注と同じ形に（一枚の表に二つ以上あると、一つめだけ小さい灰色の字、二つめから本文の大きさだった：小改清单 115）
  return /^※/.test(s)?rxNoteP(s.replace(/^※\s*/,''),r?[r]:null,all):el('div',{class:'rx-blk'},[ el('p',{class:'jp',text:b.text||''}), r ].filter(Boolean)); }
/* ===== 表の置き方（清单 114、S6 12-24）=====
 * いまの幅で、①横のまま入る → ②行のほうが少なければ、行と列を入れ替えて横に → ③一行ずつ縦に積む、の順に試し、最初に入った置き方にする。
 * 600 以上：横に入っている表も、折れたセルがあれば欄の幅を割り当て直し、もとより高くならないときだけ使う（S6 12-27：隣の欄が空いているのに「中世〜ルネッサン｜ス」「1926｜年」と折れていた）。縦には積まない。どうしてもはみ出す表だけ、入れ替え → 欄の幅の割り当ての順に試す。
 * 栏名・行名が語の中で折れる表は、まずもとの幅のまま語の切れ目で折り直し、それでも割れるなら、一割まで高くなっても幅を割り当てる（「スピリチュ｜アル」）。
 * 入ったとみなさない：欄の字数の平均が RX_FIT_LONG を超える（手机だけ）・横に置くと RX_FIT_LINES 行を超えるセルがある（文を短く何度も折った表は、縦に積んだほうが読める）。600 以上は積まないので、その倍まで：横に動かすよりよい（精神9 t03 の 744・768）。
 * 欄の幅は中身から決める：短い欄は一行ぶん、長い欄は 8 字（入らなければ 7・6・5 字）から始め、残りの幅は行数がいちばん減る欄へ少しずつ。並べて比べる欄どうしは同じ幅に。
 * 字は一字も変えない。セルは作り直さず動かすだけ（「答えを隠す」の開けた印・読み上げの印が残る） */
const RX_FIT_LONG=35, RX_FIT_LINES=7, RX_FIT_EM=13, RX_FIT_NAME=10.3;
const RX_KT='[「『（〈(]*第?(?:[0-9]{1,2}\\s)?[①-⑳0-9A-Za-z.\\-]*[ァ-ヴー]{2,}(?:／|[\\u3400-\\u9FFF]$)?'; // 片仮名の語（.rx-kh）：前に続く括弧・数字・英字（「21トリソミー」「HPVワクチン」「3 コミュニケーション」）、セルの終わりの「病」「症」などの一字もいっしょに
const RX_TK=new RegExp(RX_KT+'|'+/[Ⅰ-Ⅻ]+(?:型|度|軸|期|群|相|級)|第?[0-9０-９][0-9０-９.,]*(?:\s?[〜～]\s?[0-9０-９][0-9０-９.,]*)?\s?(?:世紀|年代|か月|ヶ月|カ月|週間|時間|種類|mmHg|mg|kg|mL|cm|mm|年|歳|回|週|日|分|秒|倍|[千万億]?[人円例]|[千万億]|つ|個|点|度|番|型|群|期|%|％)?(?:以上|以下|未満|以内|前後|ごろ)?|[①-⑳]?[^\s／]／/.source,'g'); // 表のセルの中で割らない一かたまり：片仮名の語・数と単位・「／」とその前の字
const RX_WD_KEEP=/もう一|筋ジス|うつ病|くも膜|たんぱく質|見た目|担い手|その他|もの忘れ|せん妄|がん|ひと|[0-9０-９]か[月国所年]/g; // 仮名のあとに漢字が来ても一つの語
const RX_WD_HEAD=/(?:気分障害|研究事業|技能訓練|訓練|分圧|障害群|関連症群|症候群|症群|変性症|硬化症|萎縮症|失調症|亢進症|低下症|狭心症|血栓症|認知症|依存症|後遺症|異常症|高血圧|作業療法士|療法士|養護者|栄養士|聴覚士|指定医|障害|症状|発作|解離|梗塞|血腫|貧血|検査|療法|治療|疾患|感染|肝炎|血圧|神経|皮質|麻痺|出血|体験|年齢|能力|評価|領域|機能|異常|反応|物質|病棟|苦痛|統計|分類|尺度|面接|代謝|行動|入院|中毒|妄想|幻覚|会話|思考|記憶|発達|同意|診察|説明|基準|割合|人数|段階|事業|研究|腫瘍|過程|理論|仮説|要因|効果|時期|関係|場面|内容|状態|変化|種類|方法|問題|活動|支援|制度|統制|障碍)$/; // 漢字だけの長い語の終わりに来る語
const RX_WD_TAIL=/^(?:症候群|障害|発作|検査|療法|尺度|反応|欠乏|欠損|異常症|血症|尿症|依存症|中毒|貧血|感染症)/; // 片仮名の語のあとで折ってよい語の頭
const RX_WD_KT=/トランス(?=ジェ|セク|ベス)|ソーシャル(?=ワーカ|トレーニ|スキル)|スピリチュアル(?=ペイン|ケア)|ニトロ(?=グリ)|ワーキング(?=メモリ)|マジック(?=マッシュ)|(?:ドナー|レシピエント)(?=コーデ)|ドメスティック(?=バイオ)|フォンレクリング(?=ハウゼン)|(?:インフルエンザ|コロナ)(?=ウイルス)|エンドオブライフ(?=ケア)|メンタル(?=ローテ|ヘルス)|グループ(?=セラピー|ホーム|ワーク)|コンサル(?=テーションとは)|エンジェル(?=ダスト)|ボーダーライン(?=パターン)|トリヨード(?=サイロニン)|コミュニ(?=ケーション)|リハビリ(?=テーション)/g; // 二つの語でできた長い片仮名の語。幅は一つの語として取り、それでも入らないときだけ、その間で折る（.rx-pj。「トランスセ｜クシャル」にしない：S6 12-27）
function rxWordCuts(s){ // 栏名・行名の一節を、語の頭（仮名のあとの漢字・片仮名、「もの」「こと」など）で分ける。漢字ばかり六字以上の語は、「〜性」「〜的」「〜期」のあとと、よくある終わりの語（障害・症状・検査…）の前で。見当の付かない語は分けない
  const kind=function(c){ return /[\u3400-\u9FFF々〆]/.test(c)?'K':/[ぁ-ゖ]/.test(c)?'H':/[ァ-ヺー]/.test(c)?'T':/[A-Za-z0-9０-９.\-]/.test(c)?'A':'O'; }, S=String(s), a=Array.from(S), k=a.map(kind), cut={}, keep={};
  if(a.length!==S.length) return [S]; // 二単位の字がある語は分けない
  RX_WD_KEEP.lastIndex=0; let m; while((m=RX_WD_KEEP.exec(S))) for(let i=1;i<m[0].length;i++) keep[m.index+i]=1;
  for(let i=1;i<a.length;i++){ if(keep[i]) continue; const p=k[i-1], q=k[i], was=a[i-1], now=a[i]; let h=0; while(i-1-h>=0 && k[i-1-h]==='H') h++; const bf=k[i-1-h]; // h＝すぐ前に続く平仮名の数、bf＝その前の字
    if(p==='H' && (now==='後' || now==='前') && /[たる]/.test(was) && /^.[のにでは、]/.test(S.slice(i))) continue; // 「打った後の｜進み方」
    if(p==='T' && q==='K' && i>=3 && RX_WD_TAIL.test(S.slice(i))){ cut[i]=1; continue; } // 「ハーラー｜症候群など」：片仮名の名前のあと
    if(p==='H' && (q==='K' || q==='T' || q==='A')){
      if((!bf || bf==='O') && h===1 && /[おご]/.test(was)) continue; // 「お金」「ご家族」
      if(/[っゃゅょ]/.test(was) || (h===1 && bf==='K' && !/[のがをにはとでもへやかなたるいうくすつむぶぬて]/.test(was))) continue; // 送り仮名（「取り組み」「引き起こす」）
      if(now==='方' && k[i+1]!=='K' && !/[のなるた]/.test(was)) continue; // 「とらえ方」「言い方」
      cut[i]=1; }
    else if(p==='T' && q==='K' && k[i+1]==='K' && !/[酸症性型病系期剤薬群的法者等量値式版因波]/.test(now)) cut[i]=1; // 「アルコール依存症」。「パニック症」「ピルビン酸」は割らない
    else if((p==='K' && q==='T' && !(/[抗非脱反]/.test(was) && k[i-2]!=='K')) || (p==='O' && /[」』）、・／〜～→＝]/.test(was) && q!=='O')) cut[i]=1;
    else if(q==='O' && /[「『（]/.test(now)) cut[i]=1;
    else if((p==='K' && q==='H' && /^(?:および|または|ならびに)/.test(S.slice(i))) || (p==='T' && q==='H' && /^できる/.test(S.slice(i)))) cut[i]=1; // 「双極性障害｜および関連障害群」「アセスメント｜できる」
    else if(p==='H' && q==='H'){ const rest=S.slice(i); // 平仮名どうし：助詞のあと、「もの・こと・とき」などの前
      if((/[がをに]/.test(was) && k[i-2]!=='H' && !/^(?:[はもんりるれらっゃゅょ]|つい)/.test(rest)) || (was==='の' && k[i-2]!=='H' && !/^(?:[はもにでをがみか]|と(?!ら))/.test(rest)) || (/[るの]/.test(was) && /^うつ/.test(rest)) || (/[るたいな]/.test(was) && /^(もの|こと|とき|ため|ところ)/.test(rest)) || (was==='の' && /^ない/.test(rest)) || (was==='り' && a[i-2]==='た' && /^する/.test(rest))) cut[i]=1; } }
  for(let i=0;i<a.length;i++){ if(k[i]!=='K') continue; let j=i; while(j<a.length && k[j]==='K') j++; // 漢字の続き i〜j
    if(j-i>=6){ for(let x=i+3;x<=j-2;x++) if(/[性的期]/.test(a[x-1])) cut[x]=1; let e=j; while(e-i>=6 || (e<j && e-i>=5)){ const hd=RX_WD_HEAD.exec(S.slice(i,e)); if(!hd || hd[0].length>e-i-2) break; e-=hd[0].length; cut[e]=1; } }
    i=j; }
  const out=[]; let cur=''; a.forEach(function(c,i){ if(cut[i] && cur){ out.push(cur); cur=''; } cur+=c; }); if(cur) out.push(cur); return out; }
/* ---------- カード名などの折り所（清单 221・165、S6 12-31） ----------
 * 一行に入らない名前だけ、折る所を自分で決める：行数はいちばん少なく、「：」の前後がそれぞれ一行に入るなら「：」のあと、次に「、」のあと（短い方が二割あまり以上）、そうでなければ 読点・括弧 → 文節 → 語 → 長い片仮名の語の継ぎ目 の順。最後の行に一、二字だけ残さない。語が一行より長いときは CSS のまま。
 * CSS の balance と keep-all だけだと、文節が一行より長い所で語の中から折れた（「…扱われてき｜たか」「おたふく風｜邪」） */
const RX_LN_HH=/[はがをにでとも](?=どう|どの|どんな|なぜ|いつ|いろいろ|なら|なり|なる|うまく|かかり|でき|わか|よい|よく|こわ|おも|ふつう|もう|つなが|うつ|おたふく|おとな|おなか|お金)|の(?=こと|もの|とき|ため|ところ|いろいろ|よい|うつ|もう)|[いるた](?=とき|こと|もの|ところ|ため|いろいろ)|[ァ-ヴー]型(?=[\u3400-\u9FFF])|[都県市国府]立(?=[\u3400-\u9FFF]{2})/g;
const RX_LN_TO=/[\u3400-\u9FFFァ-ヶー](?=との(?:違い|関係|区別|比較|見分け|つながり))|では(?=ない)/g; // 「自閉スペクトラム症｜との違い」「治ったわけでは｜ない発疹」：ほかに折る所が無く、最後の行が「違い」「発疹」だけになるときの最後の手
function rxLnCuts(s){ // 折ってよい所：[[字の位置, 折りにくさ]…]
  const at={}, put=function(k,c){ if(k>0 && k<s.length && !(at[k]<=c)) at[k]=c; }, free=function(k){ let d=0; for(let i=0;i<k;i++){ if('（「『'.indexOf(s[i])>=0) d++; else if('）」』'.indexOf(s[i])>=0) d--; } return !d; }; let k=0, run='', b=0; // free：括弧の外
  const words=function(add){ let p=b; rxWordCuts(run).forEach(function(w){ p+=w.length; if(p<b+run.length) put(p,(/[\u3400-\u9FFF々]{2}/.test(run.slice(p-b-1,p-b+1))?30:10)+add); }); [[RX_LN_HH,12],[RX_WD_KT,18]].forEach(function(r){ r[0].lastIndex=0; let m; while((m=r[0].exec(run))){ if(m.index+m[0].length<run.length) put(b+m.index+m[0].length,r[1]+add); } }); run=''; b=k; };
  rxPhraseKids(s,true).forEach(function(x){ const t=typeof x==='string'?x:x.textContent; if(!t){ words(0); const c=s[k-1]; put(k,c==='：'?0:/[」』）]/.test(c||'') && /[ぁ-ん]/.test(s[k])?14:c==='、'?(free(k)?.5:1):s[k]==='（'||/[・」』）]/.test(c||'')?2:5); return; } if(typeof x!=='string' && x.className==='rx-nb'){ words(0); run=t; k+=t.length; words(8); return; } run+=t; k+=t.length; }); words(0); { RX_LN_TO.lastIndex=0; let m; while((m=RX_LN_TO.exec(s))) put(m.index+m[0].length,30); }
  return Object.keys(at).map(function(i){ return [+i,at[i]]; }).sort(function(p,q){ return p[0]-q[0]; }); }
function rxLnPick(cuts,x,end,W,em){ // x(k)＝頭から k 字目までの幅、end＝全部の幅。折る位置を返す（入らない語があれば null）
  const co=cuts.filter(function(c){ return c[1]===0 && x(c[0])<=W && end-x(c[0])<=W; })[0]; if(co) return [co[0]];
  const cm=cuts.filter(function(c){ const a=x(c[0]); return c[1]===.5 && a<=W && end-a<=W && Math.min(a,end-a)>=end*.22; }).sort(function(p,q){ return Math.abs(x(p[0])-end/2)-Math.abs(x(q[0])-end/2); })[0]; if(cm) return [cm[0]]; // 括弧の外の「、」で二行に分かれ、短い方も二割あまりあれば、そこで（「大動脈瘤と、大動脈の｜壁が裂ける様子」と、かかる語と名詞のあいだで折れていた：清单 278）
  const P=[[0,0]].concat(cuts,[[-1,0]]), n=P.length, X=P.map(function(p,i){ return i===n-1?end:x(p[0]); }), L=[0]; // L＝そこまでの最少の行数
  for(let j=1;j<n;j++){ L[j]=Infinity; for(let i=0;i<j;i++) if(X[j]-X[i]<=W) L[j]=Math.min(L[j],L[i]+1); }
  if(!isFinite(L[n-1])) return null; const av=end/L[n-1], C=[0], B=[-1]; for(let j=1;j<n;j++){ C[j]=Infinity; for(let i=0;i<j;i++){ const w=X[j]-X[i]; if(w>W || L[i]+1!==L[j] && j===n-1 || !isFinite(C[i])) continue; const d=(w-av)/em, v=C[i]+P[j][1]+d*d*.5+(j===n-1 && w<em*2.6?80:0); if(v<C[j]){ C[j]=v; B[j]=i; } } }
  const o=[]; for(let j=B[n-1];j>0;j=B[j]) o.unshift(P[j][0]); return o; }
function rxLnOff(h){ h.__lw=null; if(!h.classList.contains('rx-ln')) return; h.classList.remove('rx-ln'); h.querySelectorAll('.rx-br').forEach(function(x){ x.remove(); }); h.normalize(); }
function rxLnFit(L){ // L＝字の入った塊（カード名の h3 など）。折れているものだけ、いったん一行に延ばして字の幅を量り、決めた所で折る（.rx-br。字は変わらない）。まとめて、読む → 書く → 読む → 書く の順に。offsetWidth を先に読むのは、組んでいない所（画面の外）だと WebKit の Range が幅 0 を返すから：0 だと一行に入るとみなし、折らずにはみ出した
  L.forEach(rxLnOff); const D=[]; L.forEach(function(h){ const W=h.clientWidth; if(W<60) return; const cs=getComputedStyle(h), em=parseFloat(cs.fontSize), lh=parseFloat(cs.lineHeight)||em*1.6; if(h.getBoundingClientRect().height<lh*1.6) return; D.push({h:h,W:W-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)+.5,em:em}); });
  D.forEach(function(d){ d.h.classList.add('rx-ln'); }); const g=document.createRange();
  D.forEach(function(d){ if(!d.h.offsetWidth) return; const N=[], w=document.createTreeWalker(d.h,NodeFilter.SHOW_TEXT); let s='', n; while((n=w.nextNode())) if(!n.parentNode.closest('.rx-of-tag,.rx-srx')){ N.push([n,s.length]); s+=n.nodeValue; } if(!N.length) return; d.N=N;
    g.setStart(N[0][0],0); const x=function(k){ let i=N.length-1; while(N[i][1]>k) i--; g.setEnd(N[i][0],Math.min(k-N[i][1],N[i][0].length)); return g.getBoundingClientRect().width; }, tag=d.h.querySelector('.rx-of-tag'), all=x(s.length), l0=tag?(g.setEnd(N[0][0],1),g.getBoundingClientRect().left):0; d.P=rxLnPick(rxLnCuts(s),x,tag?Math.max(all,tag.getBoundingClientRect().right-l0+2):all,d.W,d.em); });
  D.forEach(function(d){ if(!d.P){ rxLnOff(d.h); return; } d.P.slice().reverse().forEach(function(k){ let i=d.N.length-1; while(d.N[i][1]>k) i--; const n=d.N[i][0], o=k-d.N[i][1], b=el('span',{class:'rx-br'}); if(o) n.splitText(o); (o?n.nextSibling:n).before(b); }); }); }
function rxLnAll(root,only){ // 画面の中のカード名：幅が変わったものだけ
  const L=[].filter.call(root.querySelectorAll('.rx-card-hd>h3'),function(h){ if(only && only.indexOf(h.closest('.rx-card'))<0) return false; const w=h.parentNode.clientWidth; if(!w || h.__lw===w) return false; return true; }); rxLnFit(L); L.forEach(function(h){ h.__lw=h.parentNode.clientWidth; }); }
function rxThKids(tx){ // 割り当てた幅で使う栏名・行名：節（.rx-pp）の間で折り、節が入らない欄では語（.rx-ps）の間で。どちらも入らないときだけ字の間（rxThFold）
  const ps=function(s){ return rxWordCuts(s).reduce(function(o,z,i){ if(i) o.push(el('wbr')); const w=el('span',{class:'rx-ps',text:z}); RX_WD_KT.lastIndex=0; const m=RX_WD_KT.exec(z); if(m){ w.firstChild.splitText(m.index+m[0].length).before(el('wbr')); if(z[0]==='（') w.classList.add('rx-po'); } o.push(w); return o; },[]); };
  const out=[]; let run=''; const put=function(){ if(run) out.push(el('span',{class:'rx-pp'},ps(run))); run=''; }; // 禁則の二字の塊（.rx-kn「（か」「つ）」）は折り目ではない：前後の字とつなげて一つの節に戻してから、語で分ける（つなげないと「観念奔逸（か｜んねんほんい｜つ）」と折れた）
  rxPhraseKids(tx,true).forEach(function(x){ if(typeof x==='string') run+=x; else if(/rx-(?:nb|kn)/.test(x.className)) run+=x.textContent; else { put(); out.push(x); } }); put();
  for(let i=0;i<out.length;i++){ const tx=out[i].textContent; if(tx[0]!=='（' || tx.indexOf('）')>=0) continue; let j=i, all=tx; while(++j<out.length){ all+=out[j].textContent; if(all.indexOf('）')>=0) break; } if(j>=out.length || all.length>14 || /[、。]/.test(all)) continue; // 短い括弧（「（自分を守ろうとする）」）は一つの節に：入る欄では途中で折らない
    const p=el('span',{class:'rx-pp'}); out.splice(i,j-i+1,p).forEach(function(x){ if(x.nodeName==='WBR') p.appendChild(x); else [].slice.call(x.childNodes).forEach(function(z){ p.appendChild(z); }); }); }
  return out; }
function rxTblTok(tb){ // 割り当てに使う印を一度だけ付ける：割らない語（.rx-tk）、片仮名の語と短い括弧（.rx-kh）、最後の二字（一字だけ次の行に落ちない）、栏名・行名の二通りの切り方（__nat＝もとの切り方・__fit＝rxThKids）
  if(tb.__tok) return; tb.__tok=1; const kh=function(s,c){ const e=el('span',{class:'rx-kh'+(c||''),text:s}); RX_WD_KT.lastIndex=0; const m=RX_WD_KT.exec(s), i=m?m.index+m[0].length:0; if(i && i<s.length) e.replaceChildren(el('span',{class:'rx-kh',text:s.slice(0,i)}),el('span',{class:'rx-kh',text:s.slice(i)})); return e; }; // 二つの語でできた長い語は、中にも印
  const wrap=function(s,kt){ if(!kt) return el('span',{class:'rx-tk',text:s}); const n=s.replace(/[「『（〈(／]/g,'').length; return kh(s,/[ァ-ヴー]{10}/.test(s)||n>11?'':n>7?' rx-tk rx-tk2':' rx-tk'); }; // 九字までは、欄の幅もその語が入るように取る
  const mark=function(x){ const w=document.createTreeWalker(x,NodeFilter.SHOW_TEXT), L=[]; while(w.nextNode()) L.push(w.currentNode); L.forEach(function(n){ if(n.parentNode.closest('.rx-nb,.rx-kn')) return; const ps=n.parentNode.closest('.rx-ps'); if(ps && ps.querySelector('wbr')) return; const s=n.nodeValue, re=new RegExp(RX_KT,'g'); let m, at=0, f=null; while((m=re.exec(s))){ f=f||document.createDocumentFragment(); if(m.index>at) f.appendChild(document.createTextNode(s.slice(at,m.index))); f.appendChild(kh(m[0])); at=m.index+m[0].length; } if(f){ if(at<s.length) f.appendChild(document.createTextNode(s.slice(at))); n.replaceWith(f); } }); };
  tb.querySelectorAll('th').forEach(function(h){ if(!h.textContent) return; const t=h.textContent; mark(h); const cbr=/^[^：（）]{2,12}：(?=.)/.exec(t), co=function(box){ if(!cbr || h.closest('thead')) return box; const w=document.createTreeWalker(box,NodeFilter.SHOW_TEXT); let n, o=0; while((n=w.nextNode())){ if(o+n.length>=cbr[0].length){ if(cbr[0].length-o<n.length) n.splitText(cbr[0].length-o); n.after(el('span',{class:'rx-cbr'})); break; } o+=n.length; } return box; }; // 行名の「：」のあとに折り所を一つ（ふだんは効かない。rxThColon）
    co(h); h.__nat=[].slice.call(h.childNodes); const fk=rxThKids(t); fk.forEach(function(x){ if(x.nodeType===1) mark(x); }); h.__fit=[].slice.call(co(el('span',null,fk)).childNodes); });
  const paren=function(td,re){ const N=[], w=document.createTreeWalker(td,NodeFilter.SHOW_TEXT); let s=''; while(w.nextNode()){ N.push([w.currentNode,s.length]); s+=w.currentNode.nodeValue; } const M=[]; let m; while((m=re.exec(s))){ if(m[0][0]!=='（' && s[m.index-1]!=='・' && m[0].slice(-1)!=='・') continue; M.push([m.index,m.index+m[0].length]); } // セルの短い括弧も、一行に入るなら途中で折らない（「主に中枢性（神｜経性）」：S6 12-31）
    M.reverse().forEach(function(z){ const at=function(k,end){ let i=N.length-1; while(N[i][1]>k-(end?1:0)) i--; return [N[i][0],k-N[i][1]]; }, a=at(z[0]), b=at(z[1],true), r=document.createRange(); r.setStart(a[0],a[1]); r.setEnd(b[0],b[1]); try{ r.surroundContents(el('span',{class:'rx-kh'})); }catch(e){} }); }; // 印（点線の語など）をまたぐ括弧は、そのまま
  tb.querySelectorAll('td').forEach(function(td){ if(td.textContent.indexOf('（')>=0) paren(td,/（[^（）、。]{1,12}）/g); if(td.textContent.indexOf('・')>=0) paren(td,/[^・、。，．：；／（）「」『』\s]{2,9}[・、]?/g); /* 「・」で並べた短い語も（「不安・焦燥・不｜眠」：S6 12-31） */ const w=document.createTreeWalker(td,NodeFilter.SHOW_TEXT), L=[]; while(w.nextNode()) if(!w.currentNode.parentNode.closest('rx-w')) L.push(w.currentNode);
    L.forEach(function(n){ const s=n.nodeValue; RX_TK.lastIndex=0; let m, at=0, f=null; while((m=RX_TK.exec(s))){ const kt=/[ァ-ヴー]{2}/.test(m[0]); if(m[0].length<2) continue;
        f=f||document.createDocumentFragment(); if(m.index>at) f.appendChild(document.createTextNode(s.slice(at,m.index))); f.appendChild(wrap(m[0],kt)); at=m.index+m[0].length; }
      if(f){ if(at<s.length) f.appendChild(document.createTextNode(s.slice(at))); n.replaceWith(f); } });
    if(td.textContent.length<6) return; const w2=document.createTreeWalker(td,NodeFilter.SHOW_TEXT); let n=null; while(w2.nextNode()) n=w2.currentNode; if(!n || n.parentNode.closest('.rx-tk,rx-w')) return;
    const m=/[^、。）」』・\s][^、。）」』・\s][、。）」』]*$/.exec(n.nodeValue); if(!m) return; const e=wrap(m[0]); if(m.index){ n.nodeValue=n.nodeValue.slice(0,m.index); n.after(e); } else n.replaceWith(e); }); }
function rxTextAfter(x,root){ let n=x; while(n && n!==root){ if(n.nextSibling){ n=n.nextSibling; if(n.textContent) return n.textContent; } else n=n.parentNode; } return ''; } // root の中で、x のすぐ後ろの字
function rxTblKt(L){ // 置き方が決まったあと：途中で折れた片仮名の語・短い括弧（.rx-kh）が、その欄の一行に（後ろの読点も）入るなら、割らない（.rx-kb：まるごと次の行へ）。一つ動くと後ろの折れ方も変わるので、セルごとに前から一つずつ、動くものが無くなるまで。まとめて、読む → 書く の順に（箱（inline-block）にすると、WebKit は表の欄の下限を広く取りすぎ、360 で横にはみ出した）
  const g=document.createRange(), top=function(r){ return r.length?r[r.length-1].top:null; }, alone=function(x){ const c=x.closest('td,th'), tw=document.createTreeWalker(c,NodeFilter.SHOW_TEXT); tw.currentNode=x; let n=tw.nextNode(); while(n && (x.contains(n) || !n.length)) n=tw.nextNode(); if(!n || !/[、。，．・：；）」』〉]/.test(n.data[0])) return false; g.setStart(n,0); g.setEnd(n,1); return Math.abs(top(g.getClientRects())-top(x.getClientRects()))>6; }; // alone：送った語の後ろの「。」だけが、次の行の頭に落ちた（量った幅が 0.5px 足りない：「（同じ話を何度もする）｜。時間や…」）：送るのをやめる
  let T=L.map(function(w){ return w.querySelector('table'); }), P=[]; T.forEach(function(tb){ tb.querySelectorAll('.rx-kh').forEach(function(x){ x.__nk=0; }); }); for(let k=0;k<9 && (T.length || P.length);k++){ const B=[], N=[]; P.filter(alone).forEach(function(x){ x.classList.remove('rx-kb'); x.__nk=1; }); T.forEach(function(tb){ let any=false, was=null; tb.querySelectorAll('.rx-kh:not(.rx-kb)').forEach(function(x){ const c=x.closest('td,th'); if(c===was || x.__nk) return; const r=x.getClientRects(); if(r.length<2 || r[r.length-1].top-r[0].top<6) return; let b=x.parentNode; while(getComputedStyle(b).display==='inline') b=b.parentNode; const cs=getComputedStyle(b);
      const nx=/^[、。，．・：；）」』〉]+/.exec(rxTextAfter(x,c)); if([].reduce.call(r,function(a,q){ return a+q.width; },nx?nx[0].length*parseFloat(cs.fontSize):0)>b.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)+.5) return; was=c; any=true; B.push(x); }); if(any) N.push(tb); }); B.forEach(function(x){ x.classList.add('rx-kb'); }); T=k<7?N:[]; P=B; } }
function rxThUse(tb,fit){ tb.querySelectorAll('th').forEach(function(h){ if(!h.__nat || !!h.__on===fit || (fit && !h.__fit)) return; h.__on=fit; h.replaceChildren.apply(h,fit?h.__fit:h.__nat); h.classList.toggle('rx-kp',fit); }); }
function rxWd64(x){ return Math.round(x.getBoundingClientRect().width*64)/64; } // 幅は 1/64px に丸める：カードが出る動き（transform）の途中で量ると 104 が 104.0000076 になり、切り上げで欄が 1px ずれた
function rxThRaw(tb){ rxThUse(tb,true); tb.querySelectorAll('.rx-pk,.rx-pn,.rx-pj').forEach(function(x){ x.classList.remove('rx-pk','rx-pn','rx-pj'); }); } // 割り当て用の切り方に替え、前に折った印を外す：残っていると、一行の長さを短く量って横にはみ出したり（精神1 t06、Chromium の 360・375）、折れていないとみなして何もしなかったり（430）する
function rxThWide(tb){ tb.querySelectorAll('th .rx-pp,th .rx-ps').forEach(function(x){ x.__w=rxWd64(x); }); } // 節と語の一行の長さ：折らずに置いているあいだ（rx-m1）に一度だけ量る
function rxThFold(tb,pad,ws){ const L=[].map.call(tb.querySelectorAll('th.rx-kp'),function(h){ return [h,(ws?ws[h.parentNode.parentNode.tagName==='TBODY'?0:h.__col]-1:h.clientWidth)-pad+2]; }); L.forEach(function(p){ const h=p[0], mx=p[1], fits=function(x){ const on=x.__w<=mx; x.classList.toggle('rx-pk',on); return on; }; // 節がまるごと入れば節で、入らなければ語で割らない。ここでは量らない（書いては量ると、栏名の数だけ頁を組み直す）
  h.querySelectorAll('.rx-pp').forEach(function(p){ const ps=p.querySelectorAll('.rx-ps'); ps.forEach(function(x){ x.classList.remove('rx-pk','rx-pn','rx-pj'); }); if(!fits(p)) ps.forEach(function(x){ if(fits(x)) return; if(x.querySelector('wbr')) x.classList.add('rx-pj'); if(h.textContent.indexOf(x.textContent)>0) x.classList.add('rx-pn'); }); }); }); } // rx-pn＝どうしても途中で折れる長い語（「（かんねんほんいつ）」）：前の語の後ろに一字だけ残さず、次の行の頭から
function rxThBroken(tb,par){ // 栏名・行名のうち、語の中で行が変わっている語の数。いまの切り方がどちらでも、字の位置で見る。二つの語でできた語（RX_WD_KT）が、その間だけで折れているのは半分に数える。par：短い括弧（「（ハーラー症候群など）」）が二行に分かれている数も足す
  const g=document.createRange(); let out=0; tb.querySelectorAll('th').forEach(function(h){ if(!h.__fit) return; const nd=[], w=document.createTreeWalker(h,NodeFilter.SHOW_TEXT); let o=0; while(w.nextNode()){ nd.push([w.currentNode,o]); o+=w.currentNode.length; }
    const at=function(k){ for(let i=nd.length-1;i>=0;i--) if(nd[i][1]<=k) return [nd[i][0],k-nd[i][1]]; }, top=function(k){ const p=at(k); g.setStart(p[0],p[1]); g.setEnd(p[0],p[1]+1); const r=g.getClientRects(), q=r[r.length-1]; return q?q.top:null; };
    let k=0; h.__fit.forEach(function(x){ if(typeof x==='string'){ k+=x.length; return; } const pt=x.textContent; if(par && pt[0]==='（' && pt.length<15){ const a=top(k), b=top(k+pt.length-1); if(a!=null && b!=null && Math.abs(a-b)>6) out++; } (x.querySelectorAll('.rx-ps').length?[].slice.call(x.querySelectorAll('.rx-ps')):[x]).forEach(function(z){ const n=z.textContent.length, q=z.querySelector('wbr')?z.firstChild.length:0; if(n>1){ const a=top(k), b=top(k+n-1); if(a!=null && b!=null && Math.abs(a-b)>6) out+=q && top(k+q-1)===a && top(k+q)===b && a!==b?.5:1; } k+=n; }); }); }); return out; }
function rxThBal(L){ const g=document.createRange(), H=function(h){ g.selectNodeContents(h); return g.getBoundingClientRect().height; }, D=[]; // 節で折ると行が増える行名（「自分の｜行動について誰かが｜発言する幻聴」）は、語で折る（「自分の行動について｜誰かが発言する幻聴」）。まとめて、書く → 読む の順に
  L.forEach(function(w){ w.querySelectorAll('tbody th.rx-kp').forEach(function(h){ const lh=parseFloat(getComputedStyle(h).lineHeight)||20, x=H(h), P=x>lh*2.5?[].filter.call(h.querySelectorAll('.rx-pp.rx-pk'),function(p){ return p.querySelectorAll('.rx-ps').length>1; }):[]; if(P.length) D.push({h:h,x:x,P:P}); }); });
  const set=function(d,on){ d.P.forEach(function(p){ p.classList.toggle('rx-pk',!on); p.querySelectorAll('.rx-ps').forEach(function(z){ z.classList.toggle('rx-pk',on); }); }); };
  D.forEach(function(d){ set(d,true); }); D.filter(function(d){ return H(d.h)>d.x-2; }).forEach(function(d){ set(d,false); }); }
function rxTblTon(w,tb,hN,over){ // 幅はもとのまま、割らない語（数と単位・片仮名の語）を効かせる。表が高くなるなら、高くならない行だけに（「1.7万人に1｜人」）
  tb.classList.add('rx-ton'); if(!over() && w.offsetHeight<=hN) return; tb.classList.remove('rx-ton');
  const R=[].filter.call(tb.tBodies[0].rows,function(r){ return r.querySelector('td .rx-tk'); }), h=R.map(function(r){ return r.offsetHeight; }), on=function(L,v){ L.forEach(function(r){ r.classList.toggle('rx-tnr',v); }); };
  on(R,true); on(R.filter(function(r,i){ return r.offsetHeight>h[i]; }),false); if(over() || w.offsetHeight>hN) on(R,false); }
function rxTblWraps(tb){ // 折れたセルがあるか：無ければ、幅を割り当て直しても低くならない
  const c=tb.querySelector('td,th'), lh=c?parseFloat(getComputedStyle(c).lineHeight)||22:22; return [].some.call(tb.rows,function(r){ return r.offsetHeight>lh*1.6+16; }); }
function rxTblRows(tb){ return [].slice.call(tb.rows).map(function(r){ return [].slice.call(r.cells); }); }
function rxTblTurn(tb,on){ // 行と列を入れ替える・戻す。左上は空け、首列の栏名（「病名」など、上に並ぶ名前が何か）は名前の上に横いっぱいで。読み上げの見出しの向き（scope）も入れ替える
  if(!!tb.__turn===on) return; const hd=tb.tHead, bd=tb.tBodies[0], mk=function(cells){ return el('tr',null,cells); };
  if(on){ const g=rxTblRows(tb), keep=[[].slice.call(hd.rows),[].slice.call(bd.rows)], nR=g.length-1, cap=g[0][0].textContent.trim(), show=!!cap && cap!=='項目', co=el('td',{class:'rx-tt-co','aria-hidden':'true'}); keep[0].concat(keep[1]).forEach(function(r){ r.remove(); });
    const names=[]; for(let i=1;i<=nR;i++){ g[i][0].setAttribute('scope','col'); names.push(g[i][0]); }
    if(show){ co.rowSpan=2; const c=el('th',{class:'rx-tt-cap jp',scope:'colgroup',text:cap}); c.colSpan=nR; hd.appendChild(mk([co,c])); hd.appendChild(mk(names)); } else hd.appendChild(mk([co].concat(names)));
    for(let j=1;j<g[0].length;j++){ g[0][j].setAttribute('scope','row'); const cs=[g[0][j]]; for(let i=1;i<=nR;i++) cs.push(g[i][j]); bd.appendChild(mk(cs)); }
    tb.__turn={g:g,keep:keep}; tb.classList.add('rx-tt'); }
  else { const T=tb.__turn; tb.__turn=null; [].slice.call(hd.rows).concat([].slice.call(bd.rows)).forEach(function(r){ r.remove(); });
    T.keep[0].forEach(function(r,i){ T.g[i].forEach(function(c){ r.appendChild(c); }); hd.appendChild(r); }); T.keep[1].forEach(function(r,i){ T.g[i+1].forEach(function(c){ r.appendChild(c); }); bd.appendChild(r); });
    tb.querySelectorAll('th[scope]').forEach(function(h){ h.removeAttribute('scope'); }); tb.classList.remove('rx-tt'); } }
function rxTblClear(w,tb){ tb.style.removeProperty('--rx-lbw'); tb.querySelectorAll('th.rx-ln').forEach(rxLnOff); [].slice.call(tb.querySelectorAll('.rx-tnr,.rx-kb,.rx-co')).forEach(function(r){ r.classList.remove('rx-tnr','rx-kb','rx-co'); }); [].slice.call(tb.querySelectorAll('.rx-lw')).forEach(function(b){ b.replaceWith.apply(b,[].slice.call(b.childNodes)); }); if(!/rx-(?:stk|ph-free|l8|lb-|fx|kw|f1|nk|ton|tt)/.test(tb.className)) return; const cg=tb.querySelector('colgroup'); if(cg) cg.remove(); rxTblTurn(tb,false); if(tb.__tok) rxThUse(tb,false); w.classList.remove('rx-stk-w'); tb.classList.remove('rx-stk','rx-ph-free','rx-l8','rx-lb-up','rx-lb-last','rx-fx','rx-kw','rx-f1','rx-nk','rx-ton'); }
function rxTblTry(w,tb,phone,read,any,loose){ // いまの向きで、中身から欄の幅を割り当てる。入れば表に当てて高さを返し、入らなければ 0。read＝行名の長い語も、この字数までは一行に入る幅から始める。any＝字数と行数の上限を見ない（もとの置き方でも横に入っている表）。loose＝縦に積む前にもう一度だけ：一行に入らない欄の下限を半字（名前の読みを割らずに済むなら一字）詰め、どのセルも 5 行までなら横に（医学8 t21 は 2px 足りずに縦になり、高さが倍だった）
  const E=RX_FIT_EM, PAD=phone?13:17, W=w.clientWidth-1, cg0=tb.querySelector('colgroup'); if(cg0) cg0.remove(); tb.classList.remove('rx-nk','rx-fx','rx-f1'); tb.classList.add('rx-ton'); rxThRaw(tb);
  const rows=rxTblRows(tb), nh=tb.tHead.rows.length, body=rows.slice(nh), n=body[0].length, hc=nh>1?[null].concat(rows[nh-1]):rows[nh-1]; // 入れ替えた表の見出しが二行のとき、二行目には左上のセルが無い
  if(body.some(function(r){ return r.length!==n; })) return 0;
  hc.forEach(function(c,j){ if(c) c.__col=j; }); const len=body[0].map(function(_,j){ return body.reduce(function(a,r){ return a+r[j].textContent.length; },0)/body.length; }); if(phone && !any && Math.max.apply(null,len)>RX_FIT_LONG) return 0;
  const rg=document.createRange(), cw=function(c){ const li=c.querySelectorAll('.rx-lix>.rx-li'); if(li.length && !tb.classList.contains('rx-lin')) return [].reduce.call(li,function(a,x){ rg.selectNodeContents(x); return a+rxWd64(rg); },0); rg.selectNodeContents(c); return rxWd64(rg); }; /* 一項目一行のセルは、項目の長さの和（行数の見積もりに使う） */ let M=tb.__m; if(!M || M.turn!==!!tb.__turn){ // 中身の長さは、同じ向きなら一度だけ量る（rxTblFit の初めに捨てる）
    tb.classList.add('rx-m1'); M=tb.__m={turn:!!tb.__turn,mins:[],one:body.map(function(r){ return r.map(cw); }),H:hc.map(function(c){ return c?cw(c):0; }), // 一行に置いたときの長さ
      wd:hc.map(function(c,j){ const v=[0]; [c].concat(body.map(function(r){ return r[j].tagName==='TH'?r[j]:null; })).forEach(function(h){ if(h) h.querySelectorAll('.rx-ps').forEach(function(x){ v.push(rxWd64(x)); }); }); return v; })}; rxThWide(tb); M.pp=hc.map(function(c){ return c?[].map.call(c.querySelectorAll('.rx-pp'),function(x){ return x.__w; }):[]; }); tb.classList.remove('rx-m1'); } // 栏名・行名の語の長さ。pp＝栏名の節の長さ
  const one=M.one, H=M.H, wd=M.wd, lead=function(j,cap){ return Math.max.apply(null,wd[j].filter(function(v){ return v<=(read && !j?read:cap)*E; })); }, // その欄でいちばん長い語（cap 字まで。それより長い語は字の間で折る）
    mins=function(st){ if(!M.mins[st]){ tb.classList.toggle('rx-f1',st===1); tb.classList.add('rx-m0'); M.mins[st]=body[0].map(function(c){ return rxWd64(c)-PAD; }); tb.classList.remove('rx-m0'); } return M.mins[st]; };
  const B=one[0].map(function(_,j){ return Math.max.apply(null,one.map(function(r){ return r[j]; })); });
  const lines=function(ws){ return one.reduce(function(a,r){ return a+Math.max.apply(null,r.map(function(o,j){ return Math.max(1,o/(ws[j]-PAD-4)); })); },0); };
  for(const t of loose?[[1,8.3,.5],[1,8.3,1],[1,6.3,.5],[1,5.3,.5],[1,0,.5]]:[[0,8.3],[0,6.3],[1,8.3],[1,6.3],[1,5.3],[1,0]]){ const st=t[0], mn=mins(st), cut=(t[2]||0)*E; // 欄の下限：広め → 狭め、栏名の語は八字まで → 六字まで → 五字まで割らない → 割ってもよい
    const fl=B.map(function(b,j){ const fb=b<=5.5*E?b:st===0?Math.min(b,8*E):(b<=8*E?Math.max(b/2+E/2,4.5*E):(len[j]<=8?5:len[j]<=14?6:7)*E)-(b<=5.5*E?0:cut), h=H[j], fh=h<=4*E+1?h:Math.max(h/(st===0?2:3)+E*.6,(st===0?4:3)*E); return Math.ceil(Math.max(fb,fh,mn[j],lead(j,t[1])+1))+PAD+1; });
    let left=W-fl.reduce(function(a,b){ return a+b; },0); if(left<0) continue; const ws=fl.slice();
    while(left>0){ const s=Math.min(4,left), f0=lines(ws); let bj=-1, bd=1e-9; for(let j=0;j<n;j++){ ws[j]+=s; const d=f0-lines(ws); ws[j]-=s; if(d>bd){ bd=d; bj=j; } } if(bj<0){ for(let j=0;j<n;j++) ws[j]+=left/n; break; } ws[bj]+=s; left-=s; }
    if(!phone){ const real=function(v){ return one.reduce(function(a,r){ return a+Math.max.apply(null,r.map(function(o,j){ return Math.ceil(o/(v[j]-PAD-2)-.01); })); },0); }; // 少しずつ配ると「あと一字で一行」に気づかない：その欄がまるごと一行に入る幅にして、行が減るならそうする（分類の欄が「①アミノ酸代謝異｜常症」と全部の行で折れていた）
      for(let j=0;j<n;j++){ const up=B[j]+PAD+4-ws[j], sl=ws.map(function(x,i){ return i===j?0:Math.max(0,x-fl[i]); }), sum=sl.reduce(function(a,b){ return a+b; },0); if(up<=0 || B[j]>16*E || sum<up) continue; const v=ws.map(function(x,i){ return i===j?x+up:x-up*sl[i]/sum; }); if(real(v)<real(ws)) v.forEach(function(x,i){ ws[i]=x; }); } }
    const eq=[]; for(let j=1;j<n;j++) if(B[j]>5.5*E) eq.push(j); // 並べて比べる欄（一行に入らず、字数の平均が近い欄。入れ替えた表では名前の欄ぜんぶ）は同じ幅に
    if(eq.length>1){ const l=eq.map(function(j){ return len[j]; }), base=ws.slice(); if(Math.max.apply(null,l)/Math.max(1,Math.min.apply(null,l))<=(tb.__turn?2.6:1.6)){ let sum=eq.reduce(function(a,j){ return a+ws[j]; },0), free=eq.slice();
      while(free.length){ const av=sum/free.length, big=free.filter(function(j){ return fl[j]>av; }); if(!big.length){ free.forEach(function(j){ ws[j]=av; }); break; } big.forEach(function(j){ ws[j]=fl[j]; sum-=fl[j]; }); free=free.filter(function(j){ return big.indexOf(j)<0; }); }
      if(lines(ws)>lines(base)*1.15) base.forEach(function(x,j){ ws[j]=x; }); } }
    if(!phone && M.pp) M.pp.forEach(function(L,j){ const sl=ws.map(function(x,i){ return i===j?0:Math.max(0,x-fl[i]); }), sum=sl.reduce(function(a,b){ return a+b; },0), up=Math.min.apply(null,L.map(function(x){ return x+PAD+3-ws[j]; }).filter(function(x){ return x>0; })); if(!(up<=2.5*E) || sum<up) return; // 栏名の節（「（自分を守ろうとする）」）：あと二字あまりで一行に入り、どの行も増えないなら、その欄を広げる
      const v=ws.map(function(x,i){ return i===j?x+up:x-up*sl[i]/sum; }), n0=function(z){ return one.reduce(function(a,r){ return a+Math.max.apply(null,r.map(function(o,i){ return Math.ceil(o/(z[i]-PAD-2)-.01); })); },0); }; if(n0(v)<=n0(ws)) v.forEach(function(x,i){ ws[i]=x; }); });
    const cg=el('colgroup',null,ws.map(function(x){ return el('col',{style:'width:'+x+'px'}); })); tb.insertBefore(cg,tb.firstChild); tb.classList.toggle('rx-f1',st===1); tb.classList.add('rx-fx'); rxThFold(tb,PAD,ws);
    const lh=parseFloat(getComputedStyle(body[0][0]).lineHeight)||22, lim=loose?5:phone || tb.__turn?RX_FIT_LINES:RX_FIT_LINES*2; if(loose) rxTblKt([w]); let mx=0; if(!any) body.forEach(function(r){ r.forEach(function(c){ rg.selectNodeContents(c); mx=Math.max(mx,Math.round(rg.getBoundingClientRect().height/lh)); }); });
    if(mx<=lim && w.scrollWidth<=w.clientWidth+1) return tb.offsetHeight; cg.remove(); tb.classList.remove('rx-fx'); if(loose) tb.querySelectorAll('.rx-kb').forEach(function(x){ x.classList.remove('rx-kb'); }); }
  return 0; }
function rxTblKeep(w,tb,hN,pad){ // 幅の割り当てが要らなかった横の表：栏名・行名が語の中で折れていれば、欄の幅はそのままで、語の切れ目で折り直す（「第2レベ｜ルの例」「抗てん｜かん薬」）。一割より高くなるなら元のまま
  rxThRaw(tb); if(![].some.call(tb.querySelectorAll('.rx-ps'),function(x){ return x.getClientRects().length>1; })){ rxThUse(tb,false); return; }
  const cg=el('colgroup',null,[].map.call(tb.rows[0].cells,function(c){ return el('col',{style:'width:'+rxWd64(c)+'px'}); })); tb.insertBefore(cg,tb.firstChild); tb.classList.add('rx-m1'); rxThWide(tb); tb.classList.remove('rx-m1'); tb.classList.add('rx-fx','rx-kw'); rxThFold(tb,pad||13);
  const co=[].slice.call(cg.children), wd=co.map(function(c){ return parseFloat(c.style.width); }), P=pad||13; let need=0; tb.querySelectorAll('tbody th .rx-ps').forEach(function(x){ const n=x.textContent.length, q=x.querySelector('wbr')?x.firstChild.length:0, v=q?Math.max(q,n-q)*x.__w/n:x.__w; if(v+P>wd[0] && v+P<=wd[0]+RX_FIT_EM*2.2) need=Math.max(need,v+P); });
  if(need && tb.rows[0].cells.length===wd.length){ // 行名の語があと一、二字で入る（「第2レベ｜ル」「トランス｜ジェンダ｜ー」）：いちばん広い欄から、その分だけもらう。語の割れが減らないか、一割より高くなるなら戻す
    const h0=w.offsetHeight, b0=rxThBroken(tb), j=wd.indexOf(Math.max.apply(null,wd.slice(1)),1), add=need+1-wd[0], put=function(a){ co[0].style.width=(wd[0]+a)+'px'; co[j].style.width=(wd[j]-a)+'px'; rxThFold(tb,pad||13); }; if(j>0 && wd[j]-add>wd[0]){ put(add); if(w.scrollWidth>w.clientWidth+1 || w.offsetHeight>Math.max(h0,hN*1.1) || rxThBroken(tb)>=b0) put(0); } }
  if(w.scrollWidth>w.clientWidth+1 || w.offsetHeight>hN*1.1){ cg.remove(); tb.classList.remove('rx-fx','rx-kw'); rxThUse(tb,false); } }
function rxTblFitL(w){ // 一項目一行のセル（.rx-lix）のある表：そのせいで縦積み・横すべりになるなら、続けて流して（rx-lin）もう一度。それでも横に入らなければ一項目一行のまま（清单 55）
  const tb=w.querySelector('table'), bad=function(){ return tb.classList.contains('rx-stk') || w.scrollWidth>w.clientWidth+1; }, again=function(on){ rxTblClear(w,tb); tb.classList.toggle('rx-lin',on); rxTblFit(w); };
  tb.classList.remove('rx-lin'); rxTblFit(w); if(!tb.querySelector('.rx-lix') || !bad()) return; again(true); if(bad()) again(false); }
function rxTblFit(w){ // 一枚の表
  const tb=w.querySelector('table'); if(!tb || !tb.tHead || !tb.tBodies[0] || !tb.tBodies[0].rows.length) return; tb.__m=null; const phone=window.innerWidth<600, gl=tb.classList.contains('rx-gl-tbl'), over=function(){ return w.scrollWidth>w.clientWidth+1; }; // 外框で量る（表の scrollWidth は border-collapse の外側半分の罫線を数えず、1〜2px だけはみ出す表を見逃していた：mi-L09-t05 の 320、S6 12-07）
  const nR=tb.tBodies[0].rows.length, nC=tb.rows[0].cells.length, turn=nR<nC-1; // 下の hN＝もとの高さ、br＝もとの置き方で語の中で折れた栏名・行名の数
  if(!phone){ const ph=tb.querySelector('.rx-ph'), base=function(f,l){ tb.classList.toggle('rx-ph-free',f); tb.classList.toggle('rx-l8',l); }; let F=false, L8=false; // もとの置き方：そのまま → 表頭を塊の中でも折る（rx-ph-free：S6 12-04 宽表 (3) の退路） → 長い欄の下限を 11 字から 8 字に（rx-l8：清单 135） → 両方
    if(over() && ph){ F=true; base(F,L8); } if(over()){ F=false; L8=true; base(F,L8); if(ph && over()){ F=true; base(F,L8); } }
    if(gl) return; if(over()){ base(false,false); rxTblTok(tb); if(turn){ rxTblTurn(tb,true); if(rxTblTry(w,tb,false)) return; rxTblClear(w,tb); } if(rxTblTry(w,tb,false)) return; rxTblClear(w,tb); base(F,L8); return; } // どうしてもはみ出す表だけ、入れ替え → 幅の割り当て
    if(!rxTblWraps(tb)) return; const hN=w.offsetHeight, back=function(){ rxTblClear(w,tb); base(F,L8); }; base(false,false); rxTblTok(tb); const h=rxTblTry(w,tb,false);
    if(h && h<=hN){ if(tb.querySelector('tbody .rx-pp:not(.rx-pk)>.rx-ps:not(.rx-pk)')){ const r=rxTblTry(w,tb,false,24); if(!r || r>hN || r>h*1.06) rxTblTry(w,tb,false); } return; } // 行名の読みが途中で折れるなら、読みが一行に入る幅も試す
    back(); const br=rxThBroken(tb), stay=function(){ rxTblTon(w,tb,hN,over); if(br) rxTblKeep(w,tb,hN,17); }; stay(); // もとの幅のまま、行名だけ語の切れ目で折り直す
    if(br && h && h<=hN*1.1){ const kb=rxThBroken(tb,true); if(kb){ for(const rd of [0,24]){ rxTblClear(w,tb); const q=rxTblTry(w,tb,false,rd); if(q && q<=hN*1.1 && rxThBroken(tb,true)<kb) return; } back(); stay(); } } return; } // まだ語の中で折れる行名があり、割り当てると減るなら、一割まで高くなってもそちら
  if(!gl){ rxTblTok(tb); tb.classList.add('rx-ton'); let nat=!over(), nk=false; if(!nat){ tb.classList.add('rx-nk'); nat=nk=!over(); } const hN=nat?w.offsetHeight:0, br=nat?rxThBroken(tb):0; // nat＝幅を割り当てなくても横に入る（nk＝語の中で折れば）
    const any=nat, h=rxTblTry(w,tb,true,0,any), wide=function(h){ const b=rxThBroken(tb); if(!b) return; const r=rxTblTry(w,tb,true,RX_FIT_NAME,any); if(!r || r>h*1.1 || (nat && r>hN*1.1) || rxThBroken(tb)>=b) rxTblTry(w,tb,true,0,any); }; // wide：まだ語の中で折れる行名（「スピリチュ｜アルペイン」「ニトログ｜リセリン」）は、一割まで高くなっても首列を広げて一行に
    if(h && (!nat || h<=hN*(nk?1.12:br?1.02:1))){ wide(h); if(tb.classList.contains('rx-fx') && (!nat || nk || br || (w.offsetHeight<=hN && !rxThBroken(tb)))) return; } // 割り当てても低くならなければ、もとの横のまま。はじめから横に入っていた表も同じ（「基準」の一字の欄が広いまま、読む欄が一行九字で十五行だった：清单 281）：高くならず、行名も割れないときだけ。語の中で折ってやっと入る表（rx-nk）は、一割あまり高くなっても、語を割らない分け方を取る（3 倍の画面で 6〜11% 高いだけの五枚が落ちていた：清单 301）
    if(nat){ const stay=function(){ rxTblClear(w,tb); tb.classList.add('rx-ton'); if(nk) tb.classList.add('rx-nk'); rxTblKeep(w,tb,hN); }; stay(); // もとの幅のまま、行名だけ語の切れ目で折り直す。まだ割れるなら、一割まで高くなっても割り当てる
      const kb=br && h && h<=hN*1.1?rxThBroken(tb):0; if(kb){ rxTblClear(w,tb); rxTblTry(w,tb,true,0,any); wide(h); if(!tb.classList.contains('rx-fx') || rxThBroken(tb)>=kb) stay(); } return; }
    if(turn){ rxTblTurn(tb,true); if(rxTblTry(w,tb,true)) return; rxTblClear(w,tb); } if(rxTblTry(w,tb,true,0,false,true)) return; rxTblClear(w,tb); }
  if(over()){ w.classList.add('rx-stk-w'); tb.classList.add('rx-stk'); const lm=rxLabelsWrap(tb); if(lm==='all') tb.classList.add('rx-lb-up'); else if(lm==='last') tb.classList.add('rx-lb-last'); } }
function rxThColon(L){ // 行名に「：」があって一行に入らない：まず「：」のあとで折る（「内分泌系：高｜プロラクチン｜血症」。同じ表のほかの行は「中枢神経系：｜錐体外路症状」：S6 12-31）。行が高くなるなら元のまま。まとめて、読む → 書く の順に。折り所（.rx-cbr）は rxTblTok が置いてある
  const g=document.createRange(), H=function(h){ g.selectNodeContents(h); return g.getBoundingClientRect().height; }, D=[];
  L.forEach(function(w){ const tb=w.querySelector('table'); if(tb.classList.contains('rx-stk')) return; tb.querySelectorAll('tbody th').forEach(function(h){ if(!h.querySelector('.rx-cbr')) return; const x=H(h); if(x>(parseFloat(getComputedStyle(h).lineHeight)||20)*1.6) D.push({h:h,x:x,r:h.parentNode.offsetHeight}); }); });
  D.forEach(function(d){ d.h.classList.add('rx-co'); }); D.filter(function(d){ return H(d.h)>d.x+2 && d.h.parentNode.offsetHeight>d.r+1; }).forEach(function(d){ d.h.classList.remove('rx-co'); }); }
function rxTblLone(L){ // 小句や括弧をまるごと次の行へ送ったあと、前に残った一、二字だけで一行になった所（「原因に対処すれ｜ば、｜改善が見込める」）：上の行から二、三字もらって並べる。セルが高くなるなら、送ったほうを元に戻す。どちらも駄目ならそのまま（S6 12-31）
  const g=document.createRange(), Y=function(n,i){ g.setStart(n,i); g.setEnd(n,i+1); const r=g.getClientRects(), q=r[r.length-1]; return q&&q.width?q.top+q.height/2:null; }, H=function(td){ g.selectNodeContents(td); return g.getBoundingClientRect().height; }, T=function(c){ return /[\u3400-\u9FFF々]/.test(c)?1:/[ァ-ヺー]/.test(c)?2:/[ぁ-ゖ]/.test(c)?3:0; };
  L.forEach(function(w){ w.querySelectorAll('td .rx-cn,td .rx-kb').forEach(function(x){ if(!/rx-(?:cn|kb)/.test(x.className)) return; const td=x.closest('td'), tw=document.createTreeWalker(td,NodeFilter.SHOW_TEXT), P=[]; let n; while((n=tw.nextNode()) && !x.contains(n)) for(let i=0;i<n.length;i++) P.push([n,i]);
    const at=function(k){ return Y(P[k][0],P[k][1]); }; let e=P.length-1; if(e<2) return; const y=at(e), first=x.getClientRects()[0]; if(y==null || !first || first.top<y) return; let s=e; while(s>=0 && e-s<3){ const v=at(s); if(v==null || Math.abs(v-y)>6) break; s--; } if(s<0 || e-s>2) return; // s＝上の行の終わりの字
    const li=x.closest('.rx-li'); if(li && !li.contains(P[s][0])) return; const h0=H(td), t0=w.offsetHeight, ch=function(k){ return P[k][0].data[P[k][1]]; }, sp=[3,2,4,1].filter(function(q){ return s-q>=0 && !/[ぁぃぅぇぉっゃゅょんァィゥェォッャュョンー]/.test(ch(s-q+1)); }), dif=function(q){ return T(ch(s-q))!==T(ch(s-q+1)) || /[、。・]/.test(ch(s-q)); }, good=sp.filter(function(q){ return dif(q) && !(T(ch(s-q))===1 && T(ch(s-q+1))===3); }).concat(sp.filter(function(q){ return q>1 && dif(q); }),(T(ch(s))===1?[2,4,3]:[3,2,4]).filter(function(q){ return sp.indexOf(q)>=0; }))[0]; if(!good) return; // 語の頭（漢字・片仮名の始まり）から。無ければ漢字のあとの仮名。漢字ばかりなら二字ずつ（「人工｜心臓を」）。「ん」「っ」からは始めない
    const a=P[s-good+1], z=P[e], b=el('span',{class:'rx-lw rx-kb'}); g.setStart(a[0],a[1]); g.setEnd(z[0],z[1]+1); let on=false; try{ g.surroundContents(b); on=true; }catch(_){} if(on && H(td)<=h0+1 && w.offsetHeight<=t0+1 && w.scrollWidth<=w.clientWidth+1) return; if(on) b.replaceWith.apply(b,[].slice.call(b.childNodes));
    const c=x.classList.contains('rx-cn')?'rx-cn':'rx-kb'; x.classList.remove(c); if(H(td)>h0-2) x.classList.add(c); }); }); }
function rxStkCol(L){ // 縦に積んだ表：左の栏名の列は、いちばん長い栏名の幅まで（広げることはない。清单 279：「群」「ねらい」の二、三字に 32% を取り、右の字が五、六字ずつ早く折れていた）。最後の栏名だけが上にある表（rx-lb-last）では、それを数えない
  L.forEach(function(w){ const tb=w.querySelector('table'); if(!tb.classList.contains('rx-stk') || tb.classList.contains('rx-lb-up')) return; const last=tb.classList.contains('rx-lb-last'), T=[].filter.call(tb.querySelectorAll('tbody td[data-label]'),function(t){ return !last || t!==t.parentNode.lastElementChild; }); if(!T.length) return;
    const cs=getComputedStyle(T[0],'::before'), cv=rxLbCv||(rxLbCv=document.createElement('canvas').getContext('2d')); cv.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily; const m=Math.max.apply(null,T.map(function(t){ return t.getAttribute('data-label'); }).filter(function(x,i,a){ return a.indexOf(x)===i; }).map(function(x){ return cv.measureText(x).width; })); tb.style.setProperty('--rx-lbw',(Math.ceil(m)+2)+'px'); }); }
let rxLbCv=null;
function rxStkHead(L){ // 縦に積んだ表の一枚の頭（行名）が一行に入らない：カード名と同じ折り方（「あ｜るとき」と「な｜いとき」が同じ題に見えた：清单 280）
  const g=document.createRange(), H=[], ht=function(h){ g.selectNodeContents(h); return g.getBoundingClientRect().height; }; L.forEach(function(w){ const tb=w.querySelector('table'); if(!tb.classList.contains('rx-stk')) return; tb.querySelectorAll('tbody th').forEach(function(h){ const x=ht(h); if(x>(parseFloat(getComputedStyle(h).lineHeight)||22)*1.6) H.push([h,x]); }); }); if(!H.length) return; rxLnFit(H.map(function(p){ return p[0]; })); H.filter(function(p){ return ht(p[0])>p[1]+2; }).forEach(function(p){ rxLnOff(p[0]); }); } // 一行増えるなら、もとのまま
/* 表のセル：漢字の語を途中で折らない・終わりに一、二字だけの行を残さない（清单 280）。語をまるごと（前後の括弧・読点も）次の行へ送る（.rx-lw.rx-kb）。行（tr）が高くならず、送った語が一行に入り、欄の幅も変わらないときだけ。
 * ぜんぶの表をまとめて、読む → 書く → 読む → 戻す の順に、三、四回まで。高くなったセルは、次からは一語ずつ試す */
const RX_KW=/[「『（〈(]*([\u3400-\u9FFF々]{2,})[」』）〉)]*[、。・／]?/g, RX_KW_T=/[「『（〈(]*[\u3400-\u9FFF々](?=[ァ-ヴー]{2})[ァ-ヴー]+[」』）〉)]*[、。・／]?/g;
function rxTblWords(L){
  const g=document.createRange(), D=[], T=[], off=function(s){ s.replaceWith.apply(s,[].slice.call(s.childNodes)); }, H=function(td){ g.selectNodeContents(td); return g.getBoundingClientRect().height; };
  const Y=function(q,k){ const N=q.N; let i=N.length-1; while(i>0 && N[i][1]>k) i--; const o=k-N[i][1]; if(o<0 || o>=N[i][0].length) return null; g.setStart(N[i][0],o); g.setEnd(N[i][0],o+1); const r=g.getClientRects(), b=r[r.length-1]; return b&&b.width?b.top+b.height/2:null; }, apart=function(q,a,b){ const y=Y(q,a), z=Y(q,b); return y!=null && z!=null && Math.abs(y-z)>6; };
  const wid=function(t){ return [].map.call(t.tb.tBodies[0].rows[0].cells,function(c){ return c.offsetWidth; }).join(); };
  L.forEach(function(w){ const tb=w.querySelector('table'), c=tb&&tb.querySelector('tbody td'); if(!c || !w.clientWidth) return; const cs=getComputedStyle(c), lh=parseFloat(cs.lineHeight)||22, t={w:w,tb:tb,h:tb.offsetHeight,S:[]}; t.x=wid(t); let any=false;
    tb.querySelectorAll('tbody td').forEach(function(td){ if(td.textContent.length<6) return; const h=H(td); if(h<lh*1.5) return; any=true; D.push({t:t,td:td,tr:td.parentNode,h:h,th:td.parentNode.offsetHeight,pr:parseFloat(cs.paddingRight),no:{}}); }); if(any) T.push(t); });
  const words=function(d){ const q=d.q=rxChars(d.td), s=q.s, B=[]; let m, ly=null; RX_KW.lastIndex=0; while((m=RX_KW.exec(s))){ let p=m.index+m[0].indexOf(m[1]); const W=m[1].length>=4?rxWordCuts(m[1]):[m[1]], end=m.index+m[0].length; W.forEach(function(x,i){ const a=p; p+=x.length; if(x.length<2 || x.length>7) return; const b=i?a:m.index, y=Y(q,p-1), was=ly; if(y!=null) ly=y; if(y==null || d.no[b] || (was!=null && Math.abs(y-was)<6)) return; const v=Y(q,a); if(v!=null && Math.abs(v-y)>6) B.push([b,i===W.length-1?end:p]); }); } // 前の語の終わりと同じ行で終わる語は、折れていない
    RX_KW_T.lastIndex=0; while((m=RX_KW_T.exec(s))){ const k=m.index+m[0].search(/[\u3400-\u9FFF々]/); if(/[\u3400-\u9FFF々]/.test(s[k-1]||'') || d.no[m.index] || !apart(q,k,k+1)) continue; B.push([m.index,m.index+m[0].length]); }
    return B.sort(function(x,y){ return x[0]-y[0]; }).filter(function(x,i,v){ return !i || x[0]>=v[i-1][1]; }); }; // 「筋｜ジストロフィー」：片仮名の名前の前の一字も一緒に
  const tail=function(d){ const q=d.q=rxChars(d.td), s=q.s, e=s.replace(/[」』）〉)、。\s]+$/,'').length-1; if(e<4 || !(apart(q,e,e-2) || apart(q,e,e-1))) return []; let a=rxTail(s); if(d.sh && a>=0){ const W=rxWordCuts(s.slice(a,e+1)); a=e+1; while(W.length>1 && e+1-a<3) a-=W.pop().length; if(e+1-a<3) return []; a=rxTailWord(s,a,Math.max(0,a-20),e+1,s.length-rxTail(s)-1); } return a<0 || e-a<2?[]:[[rxTailBr(s,a),s.length]]; }; // sh：一つの文節が長すぎて入らなければ、語で切った短い方で
  const put=function(A,max){ A.forEach(function(d){ d.S=[]; for(let i=d.B.length-1;i>=0;i--){ const s=rxWrapAt(d.q,d.B[i][0],d.B[i][1],el('span',{class:'rx-lw rx-kb'}),max); if(s) d.S.push([s,d.B[i][0]]); } });
    A.forEach(function(d){ const r=d.td.getBoundingClientRect().right-d.pr+1; d.bad=d.S.filter(function(x){ const k=x[0].getClientRects(); return !k.length || [].some.call(k,function(b){ return Math.abs(b.top+b.height/2-k[0].top-k[0].height/2)>6 || b.right>r; }); }); d.up=d.tr.offsetHeight>d.th+1 && H(d.td)>d.h+1; });
    A.forEach(function(d){ const U=d.up?d.S:d.bad; U.forEach(function(x){ off(x[0]); if(!d.up || d.S.length===1) d.no[x[1]]=1; }); if(d.up && d.S.length>1) d.one=true; d.t.S=d.t.S.concat(d.S.filter(function(x){ return U.indexOf(x)<0; }).map(function(x){ return x[0]; })); });
    T.filter(function(t){ return !t.dead && t.S.length && (t.tb.offsetHeight>t.h+1 || wid(t)!==t.x || t.w.scrollWidth>t.w.clientWidth+1); }).forEach(function(t){ t.dead=true; t.S.forEach(off); t.S=[]; }); }; // 欄の幅まで変わる表は、手を付けない
  let A=D; for(let k=0;k<4 && A.length;k++){ A.forEach(function(d){ d.B=words(d); if(d.one) d.B=d.B.slice(0,1); }); A=A.filter(function(d){ return d.B.length; }); put(A,16); A=A.filter(function(d){ return !d.t.dead; }); }
  A=D.filter(function(d){ return !d.t.dead; }); for(let k=0;k<2;k++){ A.forEach(function(d){ d.B=tail(d); d.no={}; d.sh=true; }); A=A.filter(function(d){ return d.B.length; }); put(A,RX_TIE_MAX); A=A.filter(function(d){ return !d.t.dead && Object.keys(d.no).length; }); } }
function rxChipFit(root,only){ // 「ほかの回にも」の札：一行に入らなければ、括弧の前の名だけを書く（清单 283：「パーキンソニズム（パーキンソン病様症状）」）。読み上げは全名
  const g=document.createRange(), L=[].filter.call(root.querySelectorAll('.rx-chip'),function(c){ if(!c.querySelector('.rx-chip-x') || (only && only.indexOf(c.closest('.rx-card'))<0)) return false; const w=c.parentNode.clientWidth; if(!w || c.__cw===w) return false; c.__cw=w; return true; }); if(!L.length) return;
  L.forEach(function(c){ c.classList.remove('rx-chip-s'); c.removeAttribute('aria-label'); }); L.filter(function(c){ g.selectNodeContents(c); return g.getBoundingClientRect().height>(parseFloat(getComputedStyle(c).lineHeight)||18)*1.6; }).forEach(function(c){ c.setAttribute('aria-label',c.textContent); c.classList.add('rx-chip-s'); }); }
function rxTblCl(td){ // セルの文を、小句（「、」「。」まで）ごとに一度だけ包む（.rx-cl）
  if(td.__cl) return; td.__cl=1; let k=td.querySelector('.rx-cb'); if(k && k.childNodes.length===1 && k.firstChild.nodeName==='RX-T') k=k.firstChild; if(!k || k.querySelector('ul,ol,li,div,p')) return; const li=k.querySelectorAll('.rx-lix>.rx-li'); if(li.length){ li.forEach(rxTblClIn); return; } rxTblClIn(k); }
function rxTblClIn(k){
  const out=[]; let cur=null; const put=function(n,end){ if(!cur){ cur=el('span',{class:'rx-cl'}); out.push(cur); } cur.appendChild(n); if(end) cur=null; };
  [].slice.call(k.childNodes).forEach(function(n){ if(n.nodeType!==3){ put(n,/[、。][」』）]*$/.test(n.textContent)); return; } (n.nodeValue.match(/[^、。]*[、。]+[」』）]*|[^、。]+$/g)||[]).forEach(function(z){ put(document.createTextNode(z),/[、。][」』）]*$/.test(z)); }); });
  k.replaceChildren.apply(k,out); }
function rxTblClause(L,kb){ // 横の表：一行に入る小句は途中で折らず、次の行の頭から（清单 198：「収縮期130〜139、かつ／または、拡｜張期80〜89」）。そのセルの行が増えるなら元のまま。全部の表をまとめて、読む → 書く の順に。kb：括弧・片仮名の語を次の行へ送った（rx-kb）表だけをもう一度（送って一行増えたあとなら、増やさずに入ることがある：清单 275）
  const g=document.createRange(), H=function(td){ g.selectNodeContents(td); return g.getBoundingClientRect().height; }, D=[];
  L.forEach(function(w){ const tb=w.querySelector('table'), c=tb.querySelector('td'); if(!c || tb.classList.contains('rx-stk') || (kb && !tb.querySelector('.rx-kb'))) return; const cs=getComputedStyle(c), lh=parseFloat(cs.lineHeight)||22, pd=parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight);
    tb.querySelectorAll('tbody td').forEach(function(td){ if(!/[、。][^、。」』）]/.test(td.textContent)) return; const h=H(td); if(h>lh*1.5) D.push({w:w,tb:tb,td:td,h:h,cw:td.clientWidth-pd,ht:tb.offsetHeight}); }); });
  D.forEach(function(d){ rxTblCl(d.td); });
  D.forEach(function(d){ let cut=false; d.cl=[].filter.call(d.td.querySelectorAll('.rx-cl'),function(x){ const rs=x.getClientRects(); let s=0; [].forEach.call(rs,function(r){ s+=r.width; }); if(s>d.cw-1) return false; if(rs.length>1) cut=true; return true; }); d.cl=cut?d.cl.filter(function(x){ return !x.classList.contains('rx-cn'); }):[]; });
  const E=D.filter(function(d){ return d.cl.length; }), un=function(d){ d.cl.forEach(function(x){ x.classList.remove('rx-cn'); }); }; E.forEach(function(d){ d.cl.forEach(function(x){ x.classList.add('rx-cn'); }); });
  E.filter(function(d){ return H(d.td)>d.h+2; }).forEach(un);
  const T=E.filter(function(d){ return d.tb.offsetHeight>d.ht+1 || d.w.scrollWidth>d.w.clientWidth+1; }); T.forEach(un);
  return E.filter(function(d){ return d.cl[0].classList.contains('rx-cn'); }).map(function(d){ return d.w; }).filter(function(w,i,v){ return v.indexOf(w)===i; }); } // 変わった表
function rxFitTables(root,only){ // 回のページを描いたとき・本文の幅が変わったとき。同じ幅では測り直さない。only：このカードの中の表だけ（開いた一回目：rxCvNear、そのあと：rxFitRest）
  rxFontWatch();
  if(!root) return; rxTieCards(root,only); rxLnAll(root,only); rxChipFit(root,only); if(!only) rxTgFit(root);
  const phone=window.innerWidth<600, L=[].filter.call(root.querySelectorAll('.rx-tbl-w'),function(w){ if(only && only.indexOf(w.closest('.rx-card'))<0) return false; const dt=w.closest('.rx-gloss'); if(dt && !dt.open) return false; /* 畳んである用語表は開くときに */ const k=w.clientWidth+'|'+phone; if(!w.clientWidth || w.__fit===k || !w.querySelector('table')) return false; w.__fit=k; return true; });
  if(!L.length) return; L.forEach(function(w){ w.querySelectorAll('.rx-cn').forEach(function(x){ x.classList.remove('rx-cn'); }); rxTblClear(w,w.querySelector('table')); }); // 先に全部もとへ戻し、はみ出すかを一度に測る（一枚ごとに戻しては測ると、長い回の電脳の頁で 0.3 秒かかった）
  const go=phone?L:L.filter(function(w){ return w.scrollWidth>w.clientWidth+1 || rxTblWraps(w.querySelector('table')); }); go.forEach(rxTblFitL); rxThBal(go); rxThColon(go); rxTblClause(L); rxTblKt(go); for(let k=0,C=go;k<3 && C.length;k++) C=rxTblClause(C,true); rxTblLone(go); rxStkCol(go); rxStkHead(go); rxTblWords(go); rxTblLone(go); /* 語を送ったあとの「を」「の」だけの行も（清单 289） */ L.forEach(function(w){ rxTblLegend(w,w.querySelector('table').classList.contains('rx-stk')); }); }
function rxCvNear(page,maxY){ // 開いた一回目の描画（rx-cv）：上から maxY までに入るカードだけを先に布局し、その一覧を返す。画面の外のカードは大きさを読んだだけでも布局が走るので、触らない
  const out=[]; [].some.call(page.querySelectorAll('.rx-lec-main .rx-card'),function(c){ if(c.getBoundingClientRect().top>maxY) return true; rxTieCards(page,[c]); c.classList.add('rx-cvv'); out.push(c); return c.getBoundingClientRect().bottom>maxY && !c.classList.contains('rx-pair-l'); }); return out; }
function rxCvTo(page,id){ // 回の途中のカードへ：そのカードまでの全部（上の高さがあとから変わると、着いた所が動く）と、下は一画面あまりまで。講義以外の段の中なら、全部を先に（従来どおり）
  const L=[].slice.call(page.querySelectorAll('.rx-lec-main .rx-card')), n=document.getElementById('rxc-'+id), k=L.indexOf(n); if(k<0 || n.closest('.rx-deep')){ page.classList.remove('rx-cv'); return null; }
  const out=L.slice(0,k+1); rxTieCards(page,out); out.forEach(function(c){ c.classList.add('rx-cvv'); }); const y=n.getBoundingClientRect().top+window.innerHeight*1.2;
  for(let i=k+1;i<L.length && L[i].getBoundingClientRect().top<=y;i++){ rxTieCards(page,[L[i]]); L[i].classList.add('rx-cvv'); out.push(L[i]); } return out; }
function rxDtOpen(d){ if(d.open) return; d.open=true; if(d.id==='rx-gloss') rxFitTables(d); } // 畳んだ用語表の表は、開くときに組む（rxFitTables）：行の高さが決まってから、その中の行へ送る
let rxFitQ=null;
function rxFitRest(page){ // 一回目の画のあと、残りのカードを上から順に、一つの画に数枚ずつ布局して表も測る（長い回をまとめてすると、電脳で 0.1 秒あまり固まる）。読む人が動かしはじめたら・跳ぶときは、残りをその場で済ませる（rxFitFlush）：読んでいる所より上の高さが後から変わらないように
  const ev=['wheel','touchstart','pointerdown','keydown'], q={page:page,end:function(){ ev.forEach(function(k){ window.removeEventListener(k,rxFitFlush,true); }); }}, C=[].slice.call(page.querySelectorAll('.rx-lec-main .rx-card:not(.rx-cvv)'));
  if(rxFitQ) rxFitQ.end(); rxFitQ=q; ev.forEach(function(k){ window.addEventListener(k,rxFitFlush,{capture:true,passive:true}); });
  const step=function(){ if(rxFitQ!==q) return; if(!page.isConnected || !C.length){ rxFitFlush(); return; } const t=performance.now(); do{ const c=C.shift(); rxTieCards(page,[c]); c.classList.add('rx-cvv'); c.offsetHeight; rxFitTables(page,[c]); }while(C.length && performance.now()-t<8); requestAnimationFrame(step); }; requestAnimationFrame(step); /* 着いた画面をまず出す */ }
function rxFitFlush(){ const q=rxFitQ; if(!q) return; rxFitQ=null; q.end(); if(q.page.isConnected){ q.page.classList.remove('rx-cv'); rxFitTables(q.page); } }
const RX_FIT_RO=(typeof ResizeObserver==='function')?new ResizeObserver(function(es){ es.forEach(function(e){ const n=e.target, x=Math.round(e.contentRect.width); if(!x || n.__fw===x) return; const first=n.__fw==null; n.__fw=x; if(!first) requestAnimationFrame(function(){ if(n.isConnected) rxFitTables(n); }); }); }):null; // 本文の幅が変わったら測り直す（画いた直後の幅で決めて、版面が落ち着いた幅では入るのに語の中で折った栏名が残った：清单 131）
function rxTblLegendText(note){ // 表の注から「―」の凡例だけを切り出す：「「―」は…。」の一文と、それに続く「…という意味ではない。」の文（S6 12-06 c 乙：精神9 t03 の二文目）。ほかの注（出典など）は持ってこない
  const s=String(note||''), m=/「[‐-―−－-]」は[^。]*。/.exec(s); if(!m) return null; let out=m[0], rest=s.slice(m.index+m[0].length), k;
  while((k=/^[^。]*という意味ではない。/.exec(rest))){ out+=k[0]; rest=rest.slice(k[0].length); }
  return out; }
function rxTblLegend(w,on){ // 縦に積んだ長い表：「―」の格があり、表の下の注に「―」の凡例があれば、その文を表の上へ移す（S6 12-06 c 乙。上と下に二度出すと、別の二つの注に見えた：清单 65）。※ は付けない：セルの「※」から探した人がここで止まる（清单 207）。横の表では注のまま（すぐ下にある）
  const old=w.previousElementSibling; if(old && old.classList.contains('rx-tbl-legend')) old.remove();
  const ns=[]; for(let n=w.nextElementSibling;n && n.classList.contains('rx-tbl-note');n=n.nextElementSibling){ ns.push(n); if(n.__full){ n.replaceChildren.apply(n,n.__full); n.__full=null; n.hidden=false; if(n.__mute) n.__mute(); } } // 前に移した分を元の注へ戻してから
  if(!on || !w.querySelector('td.rx-dash')) return; const nt=ns.filter(function(n){ return rxTblLegendText(n.__note); })[0]; if(!nt) return;
  const tx=rxTblLegendText(nt.__note), rest=nt.__note.replace(tx,'').trim(); nt.__full=[].slice.call(nt.childNodes); if(!rest && !nt.__refs.length) nt.hidden=true; else if(rest) { nt.replaceChildren.apply(nt,[nt.__full[0]].concat(rxAnsKids(rest,rxAnsCtx(nt.__all)).map(function(x){ return typeof x==='string'?rxTxt(x):x; }),nt.__refs)); if(nt.__cr) nt.__cr(); rxTie(nt); } if(nt.__mute) nt.__mute(); // 凡例のほかに書いてあることは下に残す
  w.parentNode.insertBefore(rxTie(el('p',{class:'rx-tbl-legend jp'},[ rxTxt(tx) ])),w); }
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
let rxFontRO=null;
function rxFontWatch(){ // 本文の字体が後から届くと、数字や約物の幅が変わる：仮の字体で決めた置き方を決め直す（「1926｜年」と折れたままになる）。見えない一片の幅で気づく：WebKit は字体が三秒ほど遅れると、届いても loadingdone を出さない
  if(rxFontRO || typeof ResizeObserver!=='function') return;
  const ps=[400,700].map(function(w){ return el('span',{style:'font-weight:'+w,text:'0123456789、。「」（）・〜%ABCabc'}); });
  document.body.appendChild(el('div',{class:'rx-fprobe','aria-hidden':'true'},ps));
  rxFontRO=new ResizeObserver(function(es){ let ch=false; es.forEach(function(e){ const x=Math.round(e.contentRect.width); if(e.target.__fw!=null && e.target.__fw!==x) ch=true; e.target.__fw=x; }); if(!ch) return;
    clearTimeout(rxFitTables.f); rxFitTables.f=setTimeout(function(){ const v=document.getElementById('view'); if(!v) return; v.querySelectorAll('.rx-tbl-w').forEach(function(w){ w.__fit=null; }); v.querySelectorAll('.rx-card-hd>h3,.rx-tg-t').forEach(function(h){ h.__lw=h.__tw=null; }); rxFitTables(v); },60); });
  ps.forEach(function(p){ rxFontRO.observe(p); });
}
window.addEventListener('resize',function(){ clearTimeout(rxFitTables.t); rxFitTables.t=setTimeout(function(){ rxFitTables(document.getElementById('view')); },120); });

/* 答えを隠す（「覚える」だけ：清单 64、S6 12-24）：栏の文・図や写真の下の文は一文ずつ、表はセルごとに隠し（標題と栏名と図は残す）、一か所ずつ押して開ける。文は、問いがあれば問いを、無ければ出だしを見せておく（RX.hideCues。清单 169・170、S6 12-27：前は栏ごとまとめて隠していて、何を思い出すのか分からず、一度に四文が開いた）。文の下の考試行・期末の框は、その文といっしょに開く。表の「—」だけのセルと空のセルは隠さない（思い出すものが無い：清单 106）。※ の注は、表の下ならどれも、ほかの所では試験でどう答えるかを言う注（rxNoteExam）だけ隠す（表を隠しても、注が答えを言っていた：清单 128・264）。
 * 隠しているカードはこの回を開いているあいだだけ覚える（保存しない。別の回・ホームへ移れば元に戻る）：RX_HID＝{カード要素 id: 開けた箇所の番号[]}。rxHidAll＝「答えをすべて隠す」を押したあと */
const RX_HID={}, RX_UNIT='.rx-f-b>*,.rx-tprops>*,.rx-fig-b>*,.rx-tbl td:not(.rx-dash):not(:empty),.rx-note-an'; let rxHidAll=false, rxHidLec=null;
function rxHideFor(lid){ if(rxHidLec===lid) return; rxHidLec=lid; rxHidAll=false; Object.keys(RX_HID).forEach(function(k){ delete RX_HID[k]; }); }
function rxCanHide(c){ // このカードに隠す箇所があるか（rxCard が画く RX_UNIT と同じ条件。別の頁のカードも DOM なしで判る）
  const ix=App.rx.ix; return rxGroups(c).some(function(g){ return g.props.length || (g.f && (g.f.text || (g.f.variants||[]).some(function(v){ const e=ix.variants[v]; return e && !e.quiz; }))); })
    || rxNoteBig(rxNoteAll(c))
    || !!(c.rows && c.cols && c.rows.some(function(r){ return (r.cells||[]).slice(1).some(function(x){ x=x==null?'':String(x); return x!=='' && !rxIsDash(x); }); }))
    || !!(c.symptoms && c.symptoms.length)
    || c.kind==='figure' || (c.kind==='photo' && rxFigProps(c,true).length>0); } // 画いた図は、図そのものも隠す（清单 233）
function rxHideBtn(cls,on,off,go){ // 隠す⇄見る の钮：幅は長いほうの字で決めておく（data-w：押しても幅が変わらない）
  const a=t(on), z=t(off), b=el('button',{class:cls+' rx-hw jp','data-w':a.length>=z.length?a:z,text:a,onclick:go}); b.__sync=function(h){ const x=h?z:a; if(b.textContent!==x) b.textContent=x; }; return b; } // 同じ字なら書かない：貼り付いた行の字を書き直すと、頁のいちばん下では WebKit が 10px 巻き戻した（「図を見る」を押すと钮が動いた）
function rxHideCues(card,all){ // 隠す文ごとに、見せておくもの（u.__cue）と、その文の字の節点（u.__pt）を決める。表のセル（列の名がある）・注・症状の行（名目がある）は、まるごと隠す
  const ix=App.rx.ix, ce=ix.cards[card.id.slice(4)], L=[]; all.forEach(function(u){ if(u.tagName==='TD' || u.classList.contains('rx-note-an') || u.closest('.rx-sym')) return;
    const r=u.classList.contains('rx-prop')?u:u.querySelector('.rx-prop'), e=r&&ix.props[r.getAttribute('data-prop')], pt=r?r.querySelector('.rx-pt'):(u.classList.contains('rx-f-tx')?u:null); if(!pt) return;
    u.__pt=pt; L.push({u:u,text:pt.textContent,q:e?String(e.prop.recall||'').trim():'',imp:e?e.prop.imp:0}); });
  RX.hideCues(L,(ce&&ce.card.title)||'').forEach(function(x,i){ L[i].u.__cue=x; }); }
function rxHideCut(u){ // 隠す所（.rx-cut）に印を付ける。問いは文の上に一行で出す：開けたあとも残す（消すと、押した所より下が動く）
  if(u.tagName==='TD' || u.classList.contains('rx-note-an')) return; const q=u.__cue||{}, pt=u.__pt, r=pt&&pt.closest('.rx-prop'); if(!pt){ u.classList.add('rx-cut'); return; }
  if(r && r!==u) [].slice.call(u.children).forEach(function(n){ if(n!==r) n.classList.add('rx-cut'); }); // 考試行・期末の框・比較の钮
  if(q.q && r && !r.querySelector('.rx-cue')){ r.insertBefore(el('span',{class:'rx-cue jp',lang:'ja'},rxPhraseKids(q.q,true)),pt); r.classList.add('rx-cued'); }
  (pt.querySelector('[data-rxtail]') || ((q.n||q.t) && rxHideMid(pt,q.n||0,q.t||0)) || pt).classList.add('rx-cut'); }
function rxHideMid(pt,n0,t0){ // 出だし n0 字と句尾 t0 字を残して、あいだを一つの span に包む。開けたあともこの span は残す（外すと、字の並びが計り直されて 1〜3px ずれ、行の折り目が動くこともあった）
  const at=function(n){ const w=document.createTreeWalker(pt,NodeFilter.SHOW_TEXT); let x, y; while((x=w.nextNode()) && n>x.nodeValue.length) n-=x.nodeValue.length; if(!x) return null;
    while(x!==pt && (!n || n===(x.nodeType===3?x.nodeValue.length:x.childNodes.length))){ y=x.parentNode; n=[].indexOf.call(y.childNodes,x)+(n?1:0); x=y; } return [x,n]; }; // 部品（割らない語・用語の点線）の端なら、部品の外で切る
  const A=n0?at(n0):[pt,0], Z=t0?at(pt.textContent.length-t0):[pt,pt.childNodes.length]; if(!A || !Z) return null;
  const g=document.createRange(), c=el('span',{'data-rxtail':'1'}); g.setStart(A[0],A[1]); g.setEnd(Z[0],Z[1]); c.appendChild(g.extractContents()); g.insertNode(c); return c; }
function rxHideUncut(u){ u.classList.remove('rx-cut'); u.querySelectorAll('.rx-cut').forEach(function(n){ n.classList.remove('rx-cut'); }); }
function rxHideToggle(card){ // 隠しているあいだ、各箇所は「ここを見る」ボタン（読み上げに答えを出さない・キーボードで一つずつ開ける：S6 U-08）
  if(card.querySelector('.rx-tbl td')) card.querySelectorAll('.rx-tbl-w~.rx-tbl-note').forEach(function(n){ const tx=rxTblLegendText(n.__note); if(!tx || n.__note.replace(tx,'').trim()) n.classList.add('rx-note-an'); }); // 表の下の注は、答え方を言っていなくても隠す：セルの答えがそのまま書いてあることがある。「―」の意味だけの注は出しておく（手机では表の上に出ている）。清单 264
  const all=[].slice.call(card.querySelectorAll(RX_UNIT)), units=function(){ return all; }; // 描いた時の順で番号を固定する（表は幅によって行と列が入れ替わる：清单 114）
  all.forEach(function(u){ u.__role=u.getAttribute('role')||''; u.classList.add('rx-cu'); }); // もとの役（注の note）：開けたときに戻す
  const mute=function(u,on){ // 隠している間は中身を読み上げ木から外す（ボタン名の下に答えが見えていた：Codex 复查 U-08）。文字だけの子は span に包んでから外す。inert：中の钮に Tab で入らない・押しても中の钮は動かず開くだけ
    if(on){ [].slice.call(u.childNodes).forEach(function(n){
      if(n.nodeType===3){ if(!n.nodeValue.trim()) return; const w=el('span',{'data-rxmute':'1'}); u.insertBefore(w,n); w.appendChild(n); n=w; }
      if(n.nodeType===1 && !n.hasAttribute('aria-hidden')){ n.setAttribute('aria-hidden','true'); n.setAttribute('inert',''); n.setAttribute('data-rxmute','1'); } }); }
    else u.querySelectorAll('[data-rxmute]').forEach(function(n){ if(n.parentNode===u){ n.removeAttribute('aria-hidden'); n.removeAttribute('inert'); n.removeAttribute('data-rxmute'); } });
  }; all.forEach(function(u){ if(u.__note!=null) u.__mute=function(){ mute(u,false); if(u.getAttribute('role')==='button') mute(u,true); }; }); // 注の中身が入れ替わったとき（rxTblLegend：「―」の凡例を表の上へ移す・戻す）に合わせ直す
  const open=function(u){ // 中身を戻す。焦点がここにあれば tabindex は -1 で残し、離れたら外す（外すと焦点が落ちる：Chromium）
    if(u.__role) u.setAttribute('role',u.__role); else u.removeAttribute('role'); u.removeAttribute('aria-label'); mute(u,false); rxHideUncut(u); // __role：もとの役（注の note）
    if(document.activeElement!==u){ u.removeAttribute('tabindex'); return; }
    u.setAttribute('tabindex','-1'); u.addEventListener('blur',function off(){ u.removeEventListener('blur',off); if(u.getAttribute('role')!=='button') u.removeAttribute('tabindex'); }); };
  let cued=false; const say=function(u){ const q=u.__cue||{}; return u.tagName==='TD'?(u.getAttribute('data-label')?u.getAttribute('data-label')+'：':''):q.q?q.q+' ':(q.n||q.t)?(function(s){ return s.slice(0,q.n||0)+(q.t?'……'+s.slice(-q.t):'')+' '; })(u.__pt.textContent):''; }; // 読み上げの名：見えている字（栏名・問い・出だしと句尾）を先に
  const fb=card.querySelector('.rx-fig-o'), fig=function(open){ card.classList.toggle('rx-figoff',!open); fb.setAttribute('aria-expanded',String(open)); fb.__sync(open); };
  const only=!!fb && !all.length; // 隠すものが図だけのカード：「図を見る／図を閉じる」一つで足りるので、隠しているあいだカードの頭の「答えを見る」は出さない（場所は残す。清单 263）
  if(fb) fb.addEventListener('click',function(){ const op=card.classList.contains('rx-figoff'); fig(op); if(RX_HID[card.id]){ RX_HID[card.id].fig=op; RX_HID[card.id].done=only&&op; } if(only) rxHideSync(); });
  const set=function(on,last){ if(on && !cued){ cued=true; rxHideCues(card,all); } card.classList.toggle('rx-hidden',on); b.__sync(on); if(only){ if(on && document.activeElement===b) setTimeout(function(){ fb.focus({preventScroll:true}); },0); b.classList.toggle('rx-hide-off',on); } if(on) RX_HID[card.id]=[]; else delete RX_HID[card.id]; if(fb && !last){ card.classList.toggle('rx-figfold',on); fig(!on); } // last：最後の一か所を開けたとき。図は畳んだまま（上で図が開くと、押した文が下へ逃げる）
    units().forEach(function(u){ u.classList.remove('rx-shown'); open(u); if(on){ u.setAttribute('role','button'); u.setAttribute('tabindex','0'); u.setAttribute('aria-label',say(u)+t('rxHideCell')); rxHideCut(u); mute(u,true); } }); };
  const reveal=function(u){ if(u.classList.contains('rx-shown')) return; u.classList.add('rx-shown'); open(u);
    const m=RX_HID[card.id], us=units(), i=us.indexOf(u); if(m && i>=0 && m.indexOf(i)<0) m.push(i);
    if(us.every(function(x){ return x.classList.contains('rx-shown'); })) set(false,true); }; // 最後の一か所を開けたら、カードは隠していない状態に（钮も「答えを隠す」に戻る：S6 12-24）
  const b=rxHideBtn('rx-hide-t','rxHideMode','rxHideOff',function(){ set(!card.classList.contains('rx-hidden')); rxHideSync(); });
  card.__rxHide=set; // 落点（rxGoCard）と「答えをすべて隠す」の口
  const kept=RX_HID[card.id]; // 描き直し（翻頁・検索から戻る・書き手の交代など）で、隠した状態と開けた箇所を戻す（CR-04・N-01）
  if(kept){ const us=units(); set(true); if(fb && kept.fig){ fig(true); RX_HID[card.id].fig=true; RX_HID[card.id].done=only; } kept.forEach(function(i){ if(us[i]) reveal(us[i]); }); }
  card.addEventListener('click',function(e){ if(!card.classList.contains('rx-hidden')) return; const u=e.target.closest(RX_UNIT); if(u){ reveal(u); rxHideSync(); } });
  card.addEventListener('keydown',function(e){ if(!card.classList.contains('rx-hidden') || (e.key!=='Enter'&&e.key!==' ')) return;
    const u=e.target.closest&&e.target.closest(RX_UNIT); if(u && u.getAttribute('role')==='button'){ e.preventDefault(); if(e.repeat) return; reveal(u); rxHideSync(); } }); // repeat：札の Enter を押し続けたまま着地すると、同じ鍵の繰り返しが答えを開けてしまう（CR433-38b 必修 6）
  return b;
}
function rxHideAllBar(Lc,here,full){ // full＝一句つき（1 頁目）。false＝钮だけの行。 here＝この頁に画くカード（描き替えの途中は前の頁の DOM が残っているので、画面からは数えない）。「答えをすべて隠す」：この回のカード全部（別の頁も、図・写真・回末のカードも）。钮の字は実際の状態に従う。一句は二つを重ねて置き、入れ替わっても高さが変わらない（钮もカードも動かない）
  const ix=App.rx.ix, ids=RX.orderOf(Lc).filter(function(id){ return ix.cards[id] && rxCanHide(ix.cards[id].card); }).map(function(id){ return 'rxc-'+id; }); if(!ids.length) return null;
  const how=[ el('span',{},rxNameKids(t('rxMemHow'))), el('span',{},rxNameKids(t('rxMemHowOn'))) ];
  const go=function(){ if(rxAlignOff) rxAlignOff(); /* 着地の合わせ直しの途中なら終わり：行が貼り付く・外れると合わせ先の高さが変わり、読んでいた文が動く */ const row=bar.__row&&bar.__row.classList.contains('on')?bar.__row:null; rxSteadySet(row?row.getBoundingClientRect().bottom+2:0); const st=RX_STEADY.n, sy=st?st.getBoundingClientRect().top:0; /* 図が開く・畳まると上の高さが変わる（清单 233）：読んでいた行を押したときの高さへ戻す */ const on=!hidden(); ids.forEach(function(k){ if(on) RX_HID[k]=[]; else delete RX_HID[k]; }); rxHidAll=on;
    document.querySelectorAll('#view .rx-lec-main .rx-card').forEach(function(c){ if(c.__rxHide) c.__rxHide(on); }); rxHideSync(); if(st && window.scrollY>2){ let d=0; if(st.getClientRects().length) d=st.getBoundingClientRect().top-sy; else { const c=st.closest('.rx-card'), h=c?c.getBoundingClientRect().top-rxLine():0; if(h<0) d=h; } /* 畳まった図の図注を読んでいた：そのカードの頭へ */ if(Math.abs(d)>=1) window.scrollBy(0,d); rxSteadySet(); } };
  const b=rxHideBtn('btn sm ghost rx-hide-all','rxHideAll','rxShowAll',go);
  const hidden=function(){ const cov=function(k){ return RX_HID[k] && !RX_HID[k].done; }, left=ids.filter(cov); if(!left.length) rxHidAll=false; else if(left.length===ids.length) rxHidAll=true; // 一枚ずつ全部隠した・全部開けた
    if(!rxHidAll) return false; const mine=ids.filter(function(k){ return here.indexOf(k)>=0; }); return !mine.length || mine.some(cov); }; // この頁の分を全部開けたら「答えをすべて隠す」に戻る（別の頁はまだ隠れている）
  const bar=el('div',{class:'rx-mem-hd'+(full?'':' rx-mem-row')},[ full?el('p',{class:'rx-hint rx-mem-how jp'},how):null, b ]);
  bar.__sync=function(){ const h=hidden(); b.__sync(h); how[0].classList.toggle('off',h); how[1].classList.toggle('off',!h); if(bar.__stick) bar.__stick(h); }; bar.__go=go; bar.__hid=hidden; bar.__sync();
  return bar; }
let rxHideIO=null;
function rxHideStick(kids,all){ // 「覚える」のあいだは、「読む／覚える」の行を顶栏の下に貼り付けて、右に「答えをすべて隠す／見る」（清单 171：途中で開けたくなると、一屏半上まで戻っていた。清单 260：隠していないときも。「覚える」は解説を出さないのに、いまどちらを見ているかが画面のどこにも無く、解説はこれだけだと思って十数屏読んだ人がいた）。
  // 貼り付くのは、カードの上の钮が顶栏の下に隠れてから（要点・用語はそれより上：貼り付く見出しどうしが重ならない）。見るほうへ戻せば、行は元の所へ。背の低い画面（横向きの手机）では貼り付けない：CSS
  if(rxHideIO){ rxHideIO.disconnect(); rxHideIO=null; } if(typeof IntersectionObserver!=='function') return;
  let i=kids.indexOf(all), row=all, hb=null; if(!all.classList.contains('rx-mem-row')){ const j=kids.findIndex(function(n){ return n && n.classList && (n.classList.contains('rx-viewseg') || n.classList.contains('rx-seg-row')); }); if(j<0) return;
    if(kids[j].classList.contains('rx-viewseg')) kids[j]=el('div',{class:'rx-seg-row'},[ kids[j] ]); row=kids[j]; hb=rxHideBtn('btn sm ghost rx-hs-b','rxHideAll','rxShowAll',all.__go); row.appendChild(hb); }
  const at=el('i'), m=el('div',{class:'rx-hs-m','aria-hidden':'true'},[at]); kids.splice(i+1,0,m); row.classList.add('rx-hs'); all.__row=row; let past=false; // at：钮の行のすぐ下から、顶栏の高さだけ上に置いた点（上に外れた＝行は顶栏の下に隠れた）
  const tall=function(){ const c=getComputedStyle(row); return row.offsetHeight+parseFloat(c.marginTop)+parseFloat(c.marginBottom); };
  all.__stick=function(h){ if(hb) hb.__sync(h); const on=past, turn=on!==row.classList.contains('on'), h0=turn&&row.isConnected?tall():null; row.classList.toggle('on',on); if(!turn) return; row.style.marginBottom='';
    if(on && h0!=null){ const d=h0-tall(); if(Math.abs(d)>=1) row.style.marginBottom=(parseFloat(getComputedStyle(row).marginBottom)+d)+'px'; } }; // 貼り付くと一行になる（320 では元の所が二行）：減った分を下の余白で持ち、読んでいる文を動かさない
  all.__stick(all.__hid());
  rxHideIO=new IntersectionObserver(function(es){ const e=es[es.length-1]; past=!e.isIntersecting && e.boundingClientRect.top<0; all.__stick(all.__hid()); },{rootMargin:'0px 0px 100000px 0px'}); rxHideIO.observe(at); } // 下へは限りなく広げる：背の低い画面では、頁の頭でこの点がまだ画面の下にあり、そこから一気に跳ぶと一度も画面に入らず、知らせが来なかった（清单 260）
function rxHideSync(){ document.querySelectorAll('#view .rx-mem-hd').forEach(function(n){ if(n.__sync) n.__sync(); }); }

/* ---------- 図（原創 SVG を内联：脚本・事件属性を除き、id を卡片前缀で一意化し、<style> を本図に閉じ込める） ---------- */
/* 図（SVG）の会話内キャッシュ（S6 009 第5条 C）：URL→取った文字列の Promise、（URL＋id 前置）→消毒済みの節点。重画（覚える⇄読む・翻頁・回の出入り）で取り直さず、解析し直さず複製で使う。
 * 失敗した取得は残さない（次の描画で取り直す：オフラインから戻った時など）。頁を読み直せば消える（版の更新は読み直しを伴う）。進視口で取る方式は採らない（取る前に高さが分からず版面が跳ぶ）。 */
const RX_SVG_TXT=new Map(), RX_SVG_NODE=new Map();
function rxSvgText(url){
  let p=RX_SVG_TXT.get(url);
  if(!p){ p=fetch(url,{cache:'no-store'}).then(function(r){ if(!r.ok) throw new Error(r.status); return r.text(); }).then(function(x){ p.__txt=x; return x; }); RX_SVG_TXT.set(url,p); // __txt：取れた図は、次の描画では文字といっしょに入れる（rxFigure。清单 243 ③）
    p.catch(function(){ if(RX_SVG_TXT.get(url)===p) RX_SVG_TXT.delete(url); }); }
  return p;
}
function rxSvgNode(url,txt,pre){ const k=url+'\n'+pre; if(!RX_SVG_NODE.has(k)) RX_SVG_NODE.set(k,rxSafeSvg(txt,pre)); const n=RX_SVG_NODE.get(k); return n?n.cloneNode(true):null; } // 解析に失敗した図は null を覚える（同じ文字列なら何度やっても同じ）
/* 図・写真が届くまでと、届かなかったとき（清单 246・210）。場所は先に取っておく（図の宽高は配布のときに viewBox から写してある：card.width／height。写真は images の width／height）。
 * 2.5 秒たっても届かなければ、その場所に一言。取れなければ、図が出ていないことをはっきり書き、もう一度読み込むボタンを置く。通信が戻れば自分で取り直す。図の説明は補いとして残す */
const RX_FIG_LATE=2500;
function rxFigLate(box,done){ box.setAttribute('data-w',t('figWait')); setTimeout(function(){ if(!done()) box.classList.add('rx-late'); },RX_FIG_LATE); }
function rxFigMiss(alt,again){ const off=figIsOffline(), n=el('div',{class:'fig-off rx-fig-miss jp'},[ rxSay('span','rx-fig-say',off?'figOff':'figMiss'), off?null:el('button',{class:'btn ghost',text:t('figAgain'),onclick:rxFigAgain}), alt?el('p',{class:'rx-alt',text:alt}):null ].filter(Boolean));
  n.__again=again; return n; }
function rxFigAgain(){ document.querySelectorAll('.rx-fig-miss').forEach(function(n){ n.__again(); }); } // 一つで押せば、この頁で取れなかったものを全部取り直す
window.addEventListener('online',rxFigAgain);
function rxFigure(c,fo){ fo=fo||{};
  const im=(typeof c.image==='string' && c.image)?((App.rx.content.images||[]).filter(function(x){ return x && x.id===c.image; })[0]||null):null; // 外部の底図を改めた図（S6・S1 12-04）：写真と同じ登記（content.images）を指していれば、図の下に署名。自絵の図は image を持たない＝署名なし
  const credit=(im && typeof im.credit==='string')?im.credit.trim():'', fcap=(typeof c.caption==='string')?c.caption.trim():''; // 図注（稿の（図注）→ card.caption）：写真と同じ部品で図の直下に（S6 12-18 甲）
  const holder=el('div',{class:'rx-fig',role:'group','aria-label':c.alt||c.title||''});
  const url=App.course.dir+'/figures/'+c.svg;
  const w=+c.width, h=+c.height, sized=w>0 && h>0 && isFinite(w) && isFinite(h);
  const tall=function(a,b){ holder.classList.toggle('rx-fig-tall',b>=a*1.5); }; // 縦長の図は高さの上限を緩める（清单 105）
  const hold=function(){ const hh=holder.offsetHeight; if(!hh) return function(){}; holder.style.minHeight=hh+'px'; // 入れ替えの一瞬、高さを持たせておく：WebKit は入れたばかりの SVG を一度 0px で布局し、頁の下のほうにいると、縮んだ頁に合わせて巻き戻してしまう（読んでいた行が 273px 下がった。「もう一度読み込む」で空の図に戻すときも 58px）
    return function(){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ holder.style.minHeight=''; }); }); }; };
  const put=function(txt){ const svg=rxSvgNode(url,txt,'rxf-'+c.id), vb=svg && svg.viewBox && svg.viewBox.baseVal, kids=svg?[ svg, el('button',{class:'rc-zoom','aria-label':t('figZoom'),title:t('figZoom'),onclick:function(){ openViewer({svg:svg.cloneNode(true),title:c.title||c.alt||t('figTitle'),alt:c.alt||'',cap:[fcap,credit].filter(Boolean).join('\n')||undefined}); }},[ el('span',{html:NEW_ICONS.expand}) ]) ]:[ el('p',{class:'rx-alt jp',text:c.alt||''}) ]; // 署名は全画面ビューアの底栏にも（写真と同じ）
    const free=hold(); holder.replaceChildren.apply(holder,kids); holder.classList.remove('rx-fig-wait','rx-late'); if(vb && vb.width) tall(vb.width,vb.height);
    free(); };
  const load=function(){ const had=holder.contains(document.activeElement); let done=false; // had：「もう一度」を押したときは、焦点をなくさない
    const focus=function(){ const a=document.activeElement, b=had && (!a || a===document.body) && holder.querySelector('button'); /* 待つあいだに人が別の所へ移っていたら、引き戻さない */ if(b) b.focus({preventScroll:true}); };
    holder.classList.remove('rx-late');
    if(sized){ tall(w,h); holder.classList.add('rx-fig-wait'); const ph=document.createElementNS('http://www.w3.org/2000/svg','svg'); ph.setAttribute('viewBox','0 0 '+w+' '+h); ph.setAttribute('aria-hidden','true'); const free=hold(); holder.replaceChildren(ph); free(); // 同じ viewBox の空の SVG を置く：高さの上限（70vh・85vh・手机の縦）を式で写さずに済む
      rxFigLate(holder,function(){ return done; }); } else holder.replaceChildren();
    rxSvgText(url).then(function(txt){ done=true; put(txt); focus(); },function(){ done=true; holder.classList.remove('rx-late'); holder.appendChild(rxFigMiss(c.alt||'',load)); focus(); }); };
  const got=RX_SVG_TXT.get(url); if(got && got.__txt!=null) put(got.__txt); else load();
  const cap=fo.noAns?null:rxFigAns(c);
  const capP=rxCapKids(fcap);
  return el('div',null,[holder].concat(capP,[credit?el('p',{class:'rx-credit'},rxCredKids(credit)):null, cap]).filter(Boolean)); // 図注・署名は写真と同じ部品・同じ順（図の直下に図注、その下に署名、答えの行の上）
}
function rxFigProps(c,mem){ // 図・写真の下に並べる学習項目。「覚える」では、同じ回の前のカードにもう出たものは並べない（清单 233、S6：問われたばかりの同じ六句が、図の下でもう一度問われていた）。「読む」はそのまま
  const ix=App.rx.ix, ps=(c.answers||[]).filter(function(pid){ return ix.props[pid]; }); if(!(mem || (RXR && RXR.view==='mem')) || !ix.cards[c.id]) return ps;
  const lid=ix.cards[c.id].lec, H=rxHomes(ix,lid); if(!H.asked){ H.asked={}; const seen={}; RX.orderOf(ix.lecById[lid]).forEach(function(id){ const e=ix.cards[id]; if(!e) return; const fig=e.card.kind==='figure'||e.card.kind==='photo'; if(fig) H.asked[id]=Object.assign({},seen); rxGroups(e.card).forEach(function(g){ g.props.forEach(function(p){ seen[p]=1; }); }); if(fig) (e.card.answers||[]).forEach(function(p){ seen[p]=1; }); }); }
  const A=H.asked[c.id]||{}; return ps.filter(function(pid){ return !A[pid]; }); }
function rxFigAns(c){ // 図・写真の直下：小標題（稿の「この図から読み取れること：」）＋ answers を全文で、データの順に。読む・覚える とも同じ（読整屏 #16・#46、S6 12-18 設計単 C）。
  // 本拠が別のカードでも全文（図で確かめ直す句：稿の書き方）。11-23 に外した旧欄名「この図で答えられる問い」とは別物
  const ix=App.rx.ix, ps=rxFigProps(c); if(!ps.length) return null;
  const bd=el('div',{class:'rx-fig-b'},ps.map(function(pid){ // .rx-fig-b：隠すときの一か所
    const p=ix.props[pid].prop; return RXR?rxPL(pid,c.id,{cardId:c.id}):rxPropLine(p,{noTriple:true}); }));
  if(RXR && RXR.view==='read' && RXR.home && ps.every(function(pid){ return RXR.home[pid]!==c.id; })) return el('details',{class:'rx-basis rx-basis-f'},[ el('summary',{class:'jp',text:tf(ps.some(function(pid){ return rxOutside(pid,ix); })?'rxBasisN':'rxBasisS',{n:ps.length})}), bd ]); // 「読む」：どれもほかのカードにある項目なら、一行に畳む（清单 190、S6 12-26）：読んだばかりの同じ句を、図の下でもう一度読まされていた。この図にしか無い項目が一つでもあれば、まるごと出しておく（同じ図の下で開いたのと閉じたのを混ぜない）。★ と「•」が混ざるときも分けない：図の順に並んでいる
  return el('div',{class:'rx-fig-ans'},[ el('div',{class:'rx-fig-ah jp',text:t('rxFigAnsH')}), bd ]); }
function rxFigFold(box){ // 「覚える」で答えを隠しているあいだ、画いた図は「図を見る」の一行に畳む（清单 233：図の中の字が、すぐ下で問うている答えになっていた）。写真は出したまま。ボタンは図の上：開いても押した所は動かない。畳む・開くの状態は rxHideToggle が持つ（カードの rx-figoff）
  const w=el('div',{class:'rx-figx'},[].slice.call(box.childNodes).filter(function(n){ return !n.classList.contains('rx-fig-ans'); })), b=rxHideBtn('btn sm ghost rx-fig-o','rxFigOpen','rxFigClose');
  box.insertBefore(w,box.firstChild); box.insertBefore(b,w); return box; }
function rxCapKids(s){ return s?String(s).split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean).map(function(x){ return el('p',{class:'rx-ph-cap jp'},rxAnsKids(x)); }):[]; } // 答え方を言う句は解説・表の注と同じ淡い色（清单 300）。（図注）が何行かあれば一行ずつ段落に（医学11 f05 は四つ：S6 12-18）。写真も同じ（小改清单 113）
function rxCredKids(s){ // 署名：「／」ごとに一塊（.rx-cr-s）で、入る塊はまるごと次の行へ。入らない長い塊の中は文節で折り、「CC BY-SA 4.0」は割らない（清单 283：「縮小｜して使用」「CC｜BY-SA 4.0」）
  const end=/[^\s／]{1,2}／$/, cc=/(CC0(?: \d\.\d)?／?|CC BY(?:-[A-Z]{2})*(?: \d\.\d)?／?)/; return (String(s).match(/[^／]*／|[^／]+$/g)||[]).map(function(z){ const c=z.split(cc), k=c.length>1 && !c[c.length-1]?null:end.exec(z), t=k?el('span',{class:'rx-nb',text:k[0]}):null; if(k) z=z.slice(0,k.index); return el('span',{class:'rx-cr-s'},[].concat.apply([],z.split(cc).map(function(x,i){ return i%2?[ el('span',{class:'rx-nb',text:x}) ]:x?rxPhraseKids(x,true):[]; })).concat(t||[])); }); }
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
    let cur=src; const open=function(){ if(ph.complete && !ph.naturalWidth) return; openViewer({src:cur,w:d.w,h:d.h,alt:c.alt||'',title:c.title||c.alt||t('figTitle'),cap:[cap,(im.credit||'')].filter(Boolean).join('\n')}); };
    const zb=el('button',{class:'rc-zoom','aria-label':t('figZoom'),title:t('figZoom'),onclick:open},[ el('span',{html:NEW_ICONS.expand}) ]);
    ph.addEventListener('click',function(){ zb.focus({preventScroll:true}); open(); }); // 図そのものを押しても開く（焦点はボタンに置いてから：閉じたら戻る先）
    const pw=el('div',{class:'rx-photo-w rx-ph-box',style:'width:min(100%,'+d.w+'px'+(tall?',calc(60vh * '+d.w+' / '+d.h+')':'')+');--ar:'+d.w+'/'+d.h},[ ph, zb ]); let miss=null; // 枠の幅＝図の幅（拡大ボタンが図の右下に来る）。縦長は高さ 60vh になる幅まで
    const again=function(){ const had=miss && miss.contains(document.activeElement); if(miss) miss.remove(); miss=null; pw.classList.remove('ph-err','rx-late'); late(); if(had) zb.focus({preventScroll:true});
      fetch(src,{cache:'no-store'}).then(function(r){ if(!r.ok) throw new Error(r.status); return r.blob(); }).then(function(b){ if(ph.isConnected) ph.src=cur=URL.createObjectURL(b); }).catch(failed); }; // 同じ URL を入れ直すだけでは、WebKit は取り直さずにまた失敗と答える
    const late=function(){ rxFigLate(pw,function(){ return ph.naturalWidth>0 || !!miss; }); }; late();
    const failed=function(){ pw.classList.add('ph-err'); pw.classList.remove('rx-late'); if(!miss) pw.appendChild(miss=rxFigMiss(c.alt||'',again)); }; ph.addEventListener('error',failed); // 取れない図（在線の 404 も）は拡大ボタンを出さず、取れなかったと書く
    const shown=function(){ if(ph.naturalWidth){ pw.classList.add('ph-ok'); pw.classList.remove('rx-late'); } }; ph.addEventListener('load',shown); if(ph.complete) shown(); // 011 P-2：図が届くまでは淡い占位だけ（「可放大」の記号は届いてから）
    kids.push(pw); }
  else kids.push(el('p',{class:'rx-alt jp',text:c.alt||''}));
  rxCapKids(cap).forEach(function(x){ kids.push(x); });
  if(im && im.credit) kids.push(el('p',{class:'rx-credit'},rxCredKids(im.credit)));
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
  const now=Date.now(), seqN=evs.reduce(function(a,ev){ return Math.max(a,ev.seq|0); },0);
  let sched=r0[kS].v||{v:1,props:{}}; sched.v=1;
  let st=null, log=r0[kL].v||[];
  evs.forEach(function(ev){
    ev.props.forEach(function(pid){ sched.props[pid]=RX.schedUpdate(sched.props[pid],!!ev.ok,!!ev.unsure,today); });
    if(!ev.ok && ev.tamper){
      if(!st){ st=r0[kT].v||{v:1}; st.v=1; if(!st.byTamper) st.byTamper={}; if(!st.byConceptTamper) st.byConceptTamper={}; }
      st.byTamper[ev.tamper]=(st.byTamper[ev.tamper]||0)+1;
      (ev.concepts||[]).forEach(function(c){ const k=c+'|'+ev.tamper; st.byConceptTamper[k]=(st.byConceptTamper[k]||0)+1; });
    }
    log.push(Object.assign({at:now-10*(seqN-(ev.seq|0)),p:ev.props,ok:!!ev.ok,u:!!ev.unsure,m:ev.mode||''},ev.seq!=null?{q:1}:null)); // seq：まとめて採点した模擬試験の何問目か。一問ずつ 10 ミリ秒ずらして残す（同じ時刻＝同じ一問：rxWeekActivity）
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
function rxReviewRun(back){ // back＝結果の「…「今日のおさらい」に入っています」から始めたとき、その一轮：終わっても途中でも、「戻る」でその結果へ（清单 270）
  const q=rxQueue(), ix=App.rx.ix;
  const items=rxDailyItems(q.list.slice(0,RX_REVIEW_BATCH).map(function(pid){ return ix.props[pid].prop; }));
  rxRun('rxDailyTitle',items,null,{kind:'daily',back:back&&back.items?back:null}); // kind：この一轮が今日のおさらいか（結果ページの分岐。題名の鍵では判断しない：V-7）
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
  const m=RX.mastery(Lc,lsGet(nk('rx:sched'),null)); if(!m.mastered && !m.learning) return tf('rxDailyN',{n:m.new}); // まだ一題も解いていない回は総数だけ：読んだのに「覚えた 0」で、覚えていないと言われたように見えた（清单 265）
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
  App.rxOther=App.rxOther||{};
  rxOtherCourses().forEach(function(c){
    if(App.rxOther[c.id]) return; if(App.rxOtherNo) delete App.rxOtherNo[c.id]; // 取り直すあいだは「まだ分からない」に戻す
    const none=function(){ (App.rxOtherNo=App.rxOtherNo||{})[c.id]=1; };
    fetchJSONv(c.dir+'/content.json').then(function(v){
      if(!v || !v.data || v.data.schema!==RX.CONTRACT){ none(); return; }
      App.rxOther[c.id]={meta:c,content:v.data,ix:RX.buildIndex(v.data)};
      rxConIx=rxConTg=null; // 出ている頁は一字も動かさない：概念の札の回数と、もう一方の課にしか無い概念は、頁をめくるか戻って来たときから（清单 224。札だけ差し込むと、読み込みのたびに頁が 60〜430px 跳んだ）
      rxCourseRowRefresh(c.id);
    }).catch(function(){ none(); rxCourseRowGiveUp(c.id); });
  });
}
function rxOthersKnown(){ return rxOtherCourses().every(function(c){ return !!((App.rxOther&&App.rxOther[c.id]) || (App.rxOtherNo&&App.rxOtherNo[c.id])); }); } // ほかの新課の中身が届いたか、取れないと分かったか。それまでは、両方の課を合わせた数（概念の札「6回分」・検索の一行「44 件」）を出さない：出した数があとから自分で変わる（清单 224）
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
let rxConIx=null, rxConTg=null, rxTgOwn=null; // rxTgOwn＝もう一方の課が届く前に描いた頁 {lec,pg}：札はこの課の分だけ、回数なし
function rxConIndex(){ // 概念 → それが出てくる回：{g:[{src:{meta,ix,here}, Lc, props}]}。いまの課の回が先（回の順）、次にほかの新課の回。一度の描画のあいだだけ使い回す（ほかの課は後から届く）
  if(rxConIx) return rxConIx; const M={}; [{meta:App.course,ix:App.rx.ix,here:true}].concat(rxOthers().map(function(o){ return {meta:o.meta,ix:o.ix,here:false}; })).forEach(function(src){ src.ix.lectures.forEach(function(Lc){ (Lc.props||[]).forEach(function(p){ (p.concepts||[]).forEach(function(g){
    const a=M[g]||(M[g]=[]), z=a[a.length-1]; if(!z || z.Lc!==Lc) a.push({src:src,Lc:Lc,props:[p]}); else if(z.props.indexOf(p)<0) z.props.push(p); }); }); }); });
  setTimeout(function(){ rxConIx=rxConTg=null; },0); return (rxConIx=M); }
function rxConceptN(slug){ // 概念頁（renderRxConcept）に並ぶ学習項目の数：{n：合計, m：いくつの課に出てくるか}
  const a=rxConIndex()[slug]||[], c=[]; let n=0; a.forEach(function(x){ n+=x.props.length; if(c.indexOf(x.src)<0) c.push(x.src); }); return {n:n,m:c.length}; }
const RX_CON_WIDE=['differential-diagnosis','gender-difference','prognosis','family-history','referral','treatment','diagnosis','prevention','psychiatric-symptoms','organ','blood-vessel','nutrition','anxiety','sleep-deprivation','dsm','icd'].map(function(x){ return 'g:'+x; }); // 札にしない概念：どの回にも付くほど広く、押しても読みたい所が決まらない（鑑別診断・性差・予後など。清单 37、内容負責線 12-27）。検索からは今までどおり開ける
function rxConTags(Lc){ // この回で概念の札を出すカード：{カード id:[{g,n}]}（清单 37、S6 12-27）。ほかの回にも出てくる概念だけ（この回にしか無い札は、押しても今いる回が出るだけだった）、一つの回の中では最初に出てくるカードにだけ（同じ札が二十枚のカードに並んでいた）。n＝ほかの回の数（新課の両方を合わせて）。もう一方の課が届く前に描いた頁（rxTgOwn）は、この課のほかの回に出てくる概念だけを、回数なしで（清单 224）
  const v=rxViewOf(Lc); if(rxConTg && rxConTg.Lc===Lc && rxConTg.v===v) return rxConTg.T; const M=rxConIndex(), known=rxOthersKnown() && !(rxTgOwn && rxTgOwn.lec===Lc.id), seen={}, T={}; rxLecCards(Lc).forEach(function(c){ rxConceptsOfCard(c).forEach(function(g){ if(seen[g] || RX_CON_WIDE.indexOf(g)>=0) return; seen[g]=1;
    const n=(M[g]||[]).filter(function(x){ return x.Lc!==Lc && (known || x.src.here); }).length; if(n && rxConceptLabel(g)) (T[c.id]||(T[c.id]=[])).push({g:g,n:known?n:0}); }); });
  rxConTg={Lc:Lc,v:v,T:T}; return T; }
function rxConceptsOfCard(c){
  const ix=App.rx.ix, out=[];
  RX.cardProps(c).forEach(function(pid){ const e=ix.props[pid]; ((e&&e.prop.concepts)||[]).forEach(function(g){ if(out.indexOf(g)<0) out.push(g); }); });
  return out;
}
function rxGoOther(meta,lecId,cardId,propId){ navGoFar(meta,function(){ renderRxLecture(lecId); if(cardId) rxGoCard(cardId,propId); },{name:true}); } // 別の課の回へ：カードに着地し、戻るで元の課・元の位置へ（U-10・清单 202）
function rxGoPoint(pid,at){ // 更新内容のカード名から：その学習項目の試験の答えの行（無ければ、それを説明している段。「覚える」なら項目の行）へ。項目がもう無ければ、その回の頭へ。at＝戻ったときに更新内容を開き直す位置。今と同じ回の中で跳んだときだけ、ここで「跳ぶ前の所」と一緒に覚えて true
  const ix=App.rx.ix, e=ix.props[pid], k=!e&&ix.cards[pid], lec=e?e.lec:k?k.lec:pid.replace(/-[a-z]\d+$/,''), Lc=ix.lecById[lec], cid=e?rxHomeOf(pid):k?pid:null, top=viewStack[viewStack.length-1], same=!!top && top.key==='rx-lec:'+lec; let kept=false;
  if(!Lc) return false; if(same && at){ rxJumpMark(Lc,cid||null,true); if(App.rxJump && App.rxJump.lec===lec){ App.rxJump.st.u=at; kept=true; } }
  if(!cid){ renderRxLecture(lec,null,{page:0}); window.scrollTo(0,0); return kept; }
  if(k){ rxGoCard(pid); return kept; } // 図のカード
  const mem=rxViewOf(Lc)==='mem' && rxShownCard(Lc,cid)===cid, b=(ix.explain&&ix.explain[cid]||[]).filter(function(x){ return (x.props||[]).indexOf(pid)>=0; })[0], row=mem?null:rxExamK(e.prop)?'[data-tri-for="'+pid+'"]':b?'[data-explain="'+b.id+'"]':null;
  rxGoCard(cid,row?null:pid,row?{row:row,hold:true}:{anchor:'prop',hold:true,reveal:true}); return kept; }
function rxCardLinks(c){ // カードの下の一行：「ほかの回にも　統合失調症」。回の数は付けない：「（3回分）」が何の数か、四人のうち三人が立ち止まった（清单 266）
  const ce=App.rx.ix.cards[c.id], Lc=ce&&App.rx.ix.lecById[ce.lec], gs=Lc&&rxConTags(Lc)[c.id]; if(!gs) return null;
  // 「関連」（他の課の回）は外す（S6 11-22：概念の重なりで自動に出ていた一列、選んだものではない）
  return el('div',{class:'rx-links'},[ el('div',{class:'rx-rel',role:'group','aria-label':t('rxConceptsLb')},[ el('span',{class:'rx-rel-lb jp','aria-hidden':'true',text:t('rxConceptsLb')}), el('div',{class:'rx-rel-c'},gs.map(function(x){ return el('button',{class:'rx-chip jp','data-con':x.g,onclick:function(){ renderRxConcept(x.g,Lc.id); }},rxConceptLabel(x.g).split(/(?=（)/).reduce(function(o,z,i){ if(i) o.push(el('wbr')); o.push(el('span',{class:(z.length<15?'rx-nb':'')+(i?' rx-chip-x':''),text:z})); return o; },[])); })) ]) ]); }
/* 概念页：本课与其他新课里挂这个概念的命题与卡片；旧课映射（单向） */
const RX_CON_OPEN=20; // これより多ければ、回の名前だけを並べて、押した回を開く（知的障害は 162 件：開いたままだと、どの回にあるのかが何十件も下）
function renderRxConcept(slug,from,op){ // from＝カードの札から来たとき、その回：いま読んでいた回なので、この課の回の最後に（清单 37、S6 12-27）。ほかの課の回はそのあと：間に挟まると、前の課の続きの回に見えた（清单 266）。op＝開け閉めの覚え（カードへ行って戻っても同じ形）
  op=op||{}; registerFrame(function(){ renderRxConcept(slug,from,op); },'rx-concept:'+slug);
  const kids=[ sectionHead(t('rxConcepts'),goBack), el('h1',{class:'rx-h jp',text:rxConceptLabel(slug)||''}), el('p',{class:'rx-syl rx-concept-lead jp',text:t('rxConceptLead')}) ]; // 頭の一行：この頁が何か・カード名を押すとどこへ行くか（S6 12-06 概念签 4、12-27） // 見出し＝この画面の種類（「戻る 戻る」にしない：U-31）
  const all=rxConIndex()[slug]||[], own=function(x){ return x.Lc.id===from; }, here=function(x){ return x.src.here; }, G=all.filter(function(x){ return here(x) && !own(x); }).concat(all.filter(own),all.filter(function(x){ return !here(x) && !own(x); })), total=G.reduce(function(n,x){ return n+x.props.length; },0);
  G.forEach(function(x){ const Lc=x.Lc, src=x.src, open=Lc.id in op?op[Lc.id]:(total<=RX_CON_OPEN||G.length===1);
    const d=el('details',{class:'rx-basis rx-con-g','data-lec':Lc.id},[ el('summary',{},[ el('h2',{class:'rx-con-h jp'},[ src.here?null:el('span',{class:'rx-con-c',text:L(src.meta.title)}), el('span',{class:'rx-con-t'},[ t('rxKaiN').replace('{n}',Lc.kai)+'　' ].concat(rxPhraseKids(Lc.title||''))) ].filter(Boolean)), el('span',{class:'rx-con-n',text:tf('rxSrN',{n:x.props.length})}) ]) ].concat(x.props.map(function(p){
      const card=RX.firstCardOf(src.ix,p.id), nm=card&&src.ix.cards[card].card.title; return el('div',{class:'rx-gap'},[ el('div',{class:'rx-prop'},[ rxMark(p,src.ix), el('span',{class:'rx-pt jp',text:p.text}) ]),
        el('button',{class:'rx-tri-go jp',onclick:function(){ if(!src.here) rxGoOther(src.meta,Lc.id,card,p.id); else if(card) rxGoCard(card,p.id); else renderRxLecture(Lc.id); }},nm?[ el('span',{class:'rx-nm'},['「'].concat(rxPhraseKids(nm,true),['」'])) ]:[ t('rxKaiN').replace('{n}',Lc.kai)+'　'+(Lc.title||'') ]) ]); })));
    d.open=open; d.addEventListener('toggle',function(){ op[Lc.id]=d.open; }); kids.push(d); });
  const lm=App.rx.content.legacy, legacy=(lm && typeof lm==='object' && lm[slug] && typeof lm[slug]==='object')?lm[slug]:{};
  Object.keys(legacy).forEach(function(oid){
    const meta=courseList().filter(function(c){ return c.id===oid && c.contract!==RX.CONTRACT; })[0]; if(!meta || typeof legacy[oid]!=='string') return;
    kids.push(el('h2',{class:'rx-bh jp',text:L(meta.title)}));
    kids.push(el('button',{class:'rx-tri-go jp',text:legacy[oid],onclick:function(){ navGoFar(meta,function(){ renderConcept(legacy[oid]); },{name:true}); }}));
  });
  setView(rxTieIn(el('div',{class:'rx-lecture'},kids)));
}

