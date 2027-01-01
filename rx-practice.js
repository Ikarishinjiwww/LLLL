/* rx-practice.js ― 新课的练法与逐肢反馈：命題○×・選択・訂正ドリル・症状→疾患・人物年代グリッド・国試形。
 * 所有练法默认遮住答案，只有「わからない」（计为答错）；每次作答可标「自信なし」。
 * 每个题项自带状态对象：跳到根拠カード再返回时按原状态重绘（作答现场保留）。 */
'use strict';

/* 作答记录：交给调度器（rx-sched）；未载入时为空操作 */
function rxRecord(ev){ if(typeof rxSchedRecord!=='function') return true; const r=rxSchedRecord(ev); if(r==='partial') toast(t('rxPartialSave')); return r!==false; } // 'partial'＝戻しも書けず一部が残った（契約外）：判題は出す（重答は求めない）が「未完整保存」を知らせ、帯は残す（合成稿 v3.3） // ev＝一笔作答の事件（配列可：一題の全命題を一つの事務で）。戻り値＝全部保存できたか（CR-07・CR-10）。失敗なら作答は待答のまま
function rxNotSaved(){ if(canWrite()) pulseWriterBanner(); } // 記録できなかった作答ごとに目に見える合図を（N-E：何度押しても画面が変わらず固まって見えた）。書き手でなくなっていれば canWrite が説明を出す
function rxW(fn){ return function(){ if(!canWrite()) return; return fn.apply(this,arguments); }; } // 作答と作答状態の変更は書き手だけ：交接の窓口期（帯が出る前の約 400ms）に判分だけ出て記録が黙って捨てられていた（CR-01）。只読なら待答のまま、説明を出す

/* ---------- 练法一览（按数据可用性） ---------- */
const RX_CAP={tf:20,fix:10,grid:15}; // 一轮的上限（入口の題数表示と出題で同じ値を使う：S6 U-89）
const RX_CAP_ALL={tf:20,choice:20,kokushi:10,fix:10,sym:10,grid:15}; // 全範囲の演習：一つの回なら全部出す種類にも上限を付ける（清单 79）
function rxModesFor(Lc){ // Lc＝一つの回、または回の配列（全範囲の演習：清单 79）。出してよいかの規則は回ごとに当ててから合わせる＝回から始めても全範囲から始めても同じ規則
  const many=Array.isArray(Lc), Ls=many?Lc:[Lc], cap=many?RX_CAP_ALL:RX_CAP, modes=[];
  const from=function(ls,f){ return ls.reduce(function(a,L){ return a.concat(f(L)||[]); },[]); };
  const add=function(key,lk,n,max,build,x){ if(n) modes.push(Object.assign({key:key,lk:lk,label:t(lk),n:n,k:Math.min(max,cap[key]||max),build:build},x)); }; // n＝池の総数、max＝一轮に出せる最大、k＝一轮に実際に出る数
  const gen=Ls.filter(function(L){ return !RX.qnone(L); }); // questions_none の回：内容から自動で作る練習（○×・訂正・症状・人物と年代）は一つも出さず、過去問だけ（S6 011 第十三之四・総指揮 11-17）
  // ○×：誤文（v.text && v.wrong）が一つも無い回は出さない（全部「○」になり ○ だけで満点：S6 12-06 両課第9・10回）。掌握度・今日の復習も同じ回を外す（RX.nowrong）
  const tfN=from(gen.filter(function(L){ return !RX.nowrong(L); }),RX.practiceProps).length; // 練習に出す命題：no_practice のカードに挂かる命題を除く（S1 設計 v1・S2 12-18）
  add('tf','rxModeTF',tfN,tfN,function(){ return rxBuildTF(Lc); });
  const qs=from(Ls,function(L){ return L.questions; }), byType=function(k){ return qs.filter(function(q){ return q.type===k; }); };
  const hasCase=function(v){ return v.some(function(q){ return !!String(q.case||'').trim(); }); };
  const ch=byType('choice'); add('choice','rxModeChoice',ch.length,ch.length,function(){ return rxDrawQ(ch,cap.choice); },{cases:hasCase(ch)});
  const ko=byType('kokushi'); add('kokushi','rxModeKokushi',ko.length,ko.length,function(){ return rxDrawQ(ko,cap.kokushi); },{cases:hasCase(ko)});
  const fx=from(gen,RX.practiceProps).filter(function(p){ return rxFixVars(p).length; }); // 一轮に同じ項目は一度（誤文が二つある項目の片方に答えると、出てくる正しい文がもう片方の答えになる：清单 79）。総数は誤文の数、一轮の数は項目の数で決まる
  add('fix','rxModeFix',fx.reduce(function(a,p){ return a+rxFixVars(p).length; },0),fx.length,function(){
    return rxShuffle(rxDrawOrder(fx).slice(0,cap.fix)).map(function(p){ const vs=rxFixVars(p); return rxFixItem(p,vs[Math.floor(App.rng()*vs.length)]); }); });
  const hasSym=function(c){ return (c.symptoms||[]).length; }, sym=from(gen,function(L){ return rxPracCards(L,'body').filter(hasSym); });
  if(sym.length && rxCourseCards('body').filter(hasSym).length>=2) add('sym','rxModeSym',sym.length,sym.length,function(){ const it=rxBuildSym(sym); return cap.sym?rxApart(it,cap.sym):it; });
  if(!many){ // 過去問は回ごとだけ：全部をまぜて解くのは「期末の模擬試験」
    if(rxVaultState()==='unlocked'){
      const qz=rxQuizOf(Lc.id);
      add('quiz','rxModeQuiz',qz.length,qz.length,function(){ return rxShuffle(qz).map(function(q){ return rxQItem(rxQuizQ(q)); }); });
    } else if(rxVaultState()==='locked') modes.push({key:'quiz-locked',label:t('rxModeQuiz'),n:0,locked:true});
  }
  const grid=from(gen,function(L){ return rxPracCards(L,'timeline').filter(function(c){ return (c.rows||[]).length>=2; }); });
  const gn=grid.reduce(function(a,c){ return a+rxGridN(c); },0);
  add('grid','rxModeGrid',gn,gn,function(){ const it=rxBuildGrid(grid); return many?rxApart(it,cap.grid):it.slice(0,cap.grid); });
  return modes;
}
function rxFixVars(p){ return (p.variants||[]).filter(function(v){ return v.correct; }); }
/* 出す順：まだ答えていない項目（★の多い順）→ 答えた項目のうち「覚えた」でないもの → 「覚えた」。同じ段の中は毎回ばらばら。
 * 答えたかどうかは今ある学習の記録を読むだけで、別には残さない（S6 12-24：最後に見直すべき ★★★ が全体の二割弱で、均一に引くとなかなか当たらなかった） */
function rxDrawOrder(ps){
  const rec=rxSchedProps(), key=function(p){ const s=RX.status(rec[p.id]); return s==='new'?3-Math.min(3,p.imp|0):s==='learning'?4:5; };
  return rxShuffle(ps).map(function(p,i){ return {p:p,i:i,k:key(p)}; }).sort(function(a,b){ return a.k-b.k || a.i-b.i; }).map(function(x){ return x.p; });
}
function rxSchedProps(){ return (lsGet(nk('rx:sched'),null)||{}).props||{}; }
/* 選択式・国試の形：max が無ければ（一つの回）全部。あれば（全範囲）、この起動でまだ画面に出していない題を先に max 題（出した回数は App.rxShown＝内存だけ） */
function rxDrawQ(qs,max){
  if(!max) return rxQuietFirst(rxShuffle(qs).map(rxQItem));
  const n=function(q){ return (App.rxShown&&App.rxShown[q.id])|0; };
  return rxApart(rxShuffle(qs).map(function(q,i){ return {q:q,i:i}; }).sort(function(a,b){ return n(a.q)-n(b.q) || a.i-b.i; }).map(function(x){ return rxQItem(x.q); }),max);
}
/* 一つの回の題：先に答えた題の解説に、後の題の答えが出ていることが多い（清单 247：医学第2回は 28 題のうち平均 9.8 題）。残りから順に「解説が残りのどの答えも見せない」最初の題を取る。互いに見せ合って一つも無ければ、見せる数の少ない題。ほかは混ぜたまま */
function rxQuietFirst(items){
  const vs=App.rx.ix.variants, show=items.map(function(it){ const o={}; rxItemPropIds(it).forEach(function(p){ o[p]=1; }); return o; }),
    ans=items.map(function(it){ return ((it.q&&it.q.options)||[]).filter(function(o){ return o&&o.correct; }).reduce(function(a,o){ const v=o.variant&&vs[o.variant]; return a.concat(o.prop||[],(v&&v.prop)||[]); },[]); });
  const left=items.map(function(_,i){ return i; }), out=[];
  while(left.length){ let at=0, min=1e9; for(let k=0;k<left.length && min;k++){ const n=left.filter(function(j){ return j!==left[k] && ans[j].some(function(p){ return show[left[k]][p]; }); }).length; if(n<min){ min=n; at=k; } } out.push(items[left.splice(at,1)[0]]); }
  return out; }
/* 先頭から max 題。前に取った題と学習項目（rxItemPropIds：答えたあとに画面に出るもの全部）が一つでも重なる題は飛ばす＝先に答えた題の解説が後の題の答えにならない */
function rxApart(items,max){
  const used={}, out=[];
  items.forEach(function(it){ if(out.length>=max) return; const ids=rxItemPropIds(it); if(ids.some(function(p){ return used[p]; })) return; ids.forEach(function(p){ used[p]=1; }); out.push(it); });
  return out;
}
function rxCardsOf(Lc,kind){ return (Lc.cards||[]).filter(function(c){ return c.kind===kind; }); }
function rxPracCards(Lc,kind){ return rxCardsOf(Lc,kind).filter(function(c){ return c.no_practice!==true; }); } // no_practice のカードは症状→疾患・人物と年代の題にしない（S1 設計 v1）
function rxCourseCards(kind){ return App.rx.ix.lectures.reduce(function(a,L){ return RX.qnone(L)?a:a.concat(rxPracCards(L,kind)); },[]); } // questions_none の回のカードは他の回の症状題の選択肢にも使わない（S6 011 第十三之四）
function rxShuffle(a){ const o=RX.shuffledOrder(a.length,App.rng); return o.map(function(i){ return a[i]; }); }

function rxPracticeBar(Lc){
  const modes=rxModesFor(Lc), none=RX.qnone(Lc);
  if(!modes.length && !none) return null; // questions_none の回は入口が一つも無くても欄を出して一行で知らせる（011 Q-1）
  return el('section',{class:'rx-prac'},[ el('h2',{class:'rx-bh jp',text:t('rxPractice')}),
    modes.length?el('div',{class:'rx-modes'},modes.map(function(m){
      if(m.locked) return el('button',{class:'rx-mode rx-mode-locked jp','data-mode':m.key,'aria-label':m.label+'（'+t('rxLocked')+'）',onclick:rxUnlockDialog},[
        rxModeHead(m), rxModeDesc(m) ]);
      return el('button',{class:'rx-mode jp','data-mode':m.key,onclick:function(){ rxModeStart(m,Lc); }},[
        rxModeHead(m), rxModeDesc(m) ].filter(Boolean));
    })):null, Lc.questions_pending===true?el('p',{class:'rx-hint rx-qpend jp',text:t('rxQPendingNote')}):null,
    none?el('p',{class:'rx-hint rx-qpend rx-qnone jp',text:t('rxQNoneNote')}):null ].filter(Boolean)); // 011 Q-1：過去問のほかに演習の無い回は、入口の下に一行（D-7 の一行と同じ部品）。 題が未そろいの回：練法の下に一行（右の辅助栏の写しも同じ部品：009 D-7）
}

function rxModeStart(m,Lc,opt){ // 練法を一つ始める（回ページの chip と首页の練法面板で共用：Q-074）。opt.from＝'home' なら結果の戻る鈕は「ホームへ戻る」
  if(!m || m.locked || typeof m.build!=='function') return;
  const all=Array.isArray(Lc); rxRun(m.lk,m.build(),all?null:Lc.id,{remake:m.build,from:opt&&opt.from,next:all?(m.n>=m.k*2?m.k:0):null}); // next：全範囲だけ。結果に「別の n 問を解く」を出す（池が二轮ぶん無い種類は、ほぼ同じ題がまた出るので「もう一度」）
}
function rxModeHead(m){ return el('span',{class:'rx-mode-t'},[ m.locked?el('span',{class:'rx-lock-i','aria-hidden':'true',html:NEW_ICONS.lock}):null, el('span',{class:'rx-mode-l',text:m.label}), m.locked?null:el('span',{class:'rx-mode-n',text:rxModeCountText(m)}) ].filter(Boolean)); } // 名前と題数の行（回ページの演習欄と首页の練法面板で共用：S6 12-23）。題数は名前の右、入らなければ次の行
function rxSay(tag,cls,k){ const zh=App.lang==='zh', a=t(k).split('\n'), one=function(s){ return zh?[s]:rxPhraseKids(s); }; return el(tag,{class:cls+(zh?'':' rx-bwd')},a.length<2?one(a[0]):a.map(function(s){ return el('span',{class:'rx-say-l'},one(s)); })); } // 界面の短い説明：日本語は語の中で折らない（「講｜義」「部｜分」）
function rxModeDesc(m){ const k=m.key==='kokushi'&&!m.cases?'rxMdKokushiNc':{tf:'rxMdTf',choice:'rxMdChoice',kokushi:'rxMdKokushi',fix:'rxMdFix',sym:'rxMdSym',grid:'rxMdGrid',quiz:'rxMdQuiz','quiz-locked':'rxMdQuizLock'}[m.key]; return k?rxSay('span','rx-mode-d',k):null; } // 押す前に何をするかが分かる一行（S6 12-23）。国試の形は、事例の題が一つも無い回で「事例」と言わない。選択式は、どの回でも同じ一句（国試の形と同じ字だと、どちらを選ぶか分からない：清单 28）
function rxModeCountText(m){ // U-89: 一轮に実際に出る数。上限で切られるときは「k問（ランダム）」。池の総数も書く（S6 12-23：K-23 B を改める）。n は出題と同じ数え方（rxModesFor の m.n）を使い、別に数えない
  const k=m.k!=null?m.k:RX_CAP[m.key]?Math.min(m.n,RX_CAP[m.key]):m.n;
  return k<m.n ? tf('rxModeCount',{k:k,n:m.n}) : tf('rxQCount',{n:m.n}); // ○× も他の練法も同じ一句。V-2 の rxModeCountTF は撤去
}

/* ---------- ランナー ---------- */
let rxTopT=0;
function rxTopDraw(draw){ // 長い画面を下まで送ったところから、短い題を頭で画く。Safari は道具帯が縮んでいると、頁が急に短くなった瞬間に「送れる一番下」で画面を止め、scrollTo(0,0) のあとも動かない（題名が顶栏に隠れる：清单 92）。画き替えのあいだだけ、頁の高さをもとのままに
  const de=document.documentElement; de.style.minHeight=de.scrollHeight+'px'; clearTimeout(rxTopT); rxTopT=setTimeout(function(){ de.style.minHeight=''; },150);
  draw(); window.scrollTo(0,0); }
function rxRun(titleKey,items,lecId,opt){ // titleKey＝i18n の鍵：表示のたびに今の言語で引く（演習中に言語を切り替えても見出しが古い言語に残らない：S6 U-32）
  if(!items.length || !canWrite()) return; // 只读标签不开始练习（单写者）
  rxClearTimer();
  if(typeof navSkipLeave!=='undefined' && document.querySelector('#view .rx-lecture')) navSkipLeave=true; // 回ページから練習へ：旧画面を離場層に残さない（進練習の INP：272→152）
  App.rxRun={titleKey:titleKey,items:items,pos:0,lecId:lecId,cid:App.course.id,remake:(opt&&opt.remake)||null,from:(opt&&opt.from)||null,next:(opt&&opt.next!=null)?opt.next:null,kind:(opt&&opt.kind)||null, // kind＝'daily'（今日のおさらい：V-7）／null // from＝来た所（'home'＝首页から直接；結果の戻る文言に使う：Q-074） // cid＝この練習の課（限時の再試行・記録が別の課に流れないよう照合：CR-23） // remake＝同じ練法でもう一轮（結果の「もう一度」）
    deadline:(opt&&opt.secPerItem)?Date.now()+items.length*opt.secPerItem*1000:null, sec:(opt&&opt.secPerItem)||null, blind:!!(opt&&opt.blind), parent:(opt&&opt.parent)||null, saved:(opt&&opt.saved)||null, back:(opt&&opt.back)||null}; // back＝結果の画面の上に積んだ別の一轮（rxReviewRun）：下の結果の一轮 // blind＝整場盲答（期末模試：4.3.3 #11） // parent＝解き直しの元の一轮（結果の画面は一轮に一つ：清单 173）、saved＝その題の元の作答
  rxRunRender();
}
function rxInterrupt(){ // 限時の練習中に書き手でなくなった（総指揮 2026-10-15 定 (c)）：その場で終える。計時を止め、作答の状態と時限は捨てる（書き手が替わったあとに自動で記録する道を残さない：合成稿 原則 3）。題の並びだけ残して「中断」画面から最初からやり直せる
  const R=App.rxRun; if(!R || !R.deadline || R.timedOut || R.interrupted || R.graded) return; // 採点済みの期末模試（結果・見直し）は中断しない
  rxClearTimer();
  App.rxRun={interrupted:true, titleKey:R.titleKey, lecId:R.lecId, cid:R.cid, remake:R.remake, from:R.from, kind:R.kind, sec:R.sec, blind:R.blind, items:R.items.map(rxResetItem)}; // 盲答の作答は記録前なので全部捨てる（(c) と同じ：何も記録しない）
  if(currentView===rxRunRender) rxRunRender();
}
function rxResetItem(it){ const o=it.st||{}; it.st=o.order?{order:RX.shuffledOrder(o.order.length,App.rng)}:{}; if(it.kind==='q') it.st.picked=[]; if(it.kind==='fix') it.st.text=''; return it; } // 解き直し用：作答の状態だけ白紙に（選択肢は並べ直す）
function rxClearTimer(){ if(App.rxTimer){ clearInterval(App.rxTimer); App.rxTimer=null; } }
function rxTimeLeftText(R){ const s=Math.max(0,Math.round((R.deadline-Date.now())/1000)); return t('rxTimeLeft').replace('{m}',Math.floor(s/60)).replace('{s}',String(s%60).padStart(2,'0')); }
function rxTimeUp(){ // 時間切れ：未回答は不正解として記録し、結果へ。記録が全部保存できてから時間切れを確定する（CR-12）
  const R=App.rxRun; if(!R || R.interrupted) return; // 中断した練習は記録しない
  if(R.blind && !R.graded){ rxBlindGrade(R,true); return; } // 期末模試：時間切れ＝その時点の解答で提出（未回答は不正解）
  if(!App.course || App.course.id!==R.cid){ rxClearTimer(); return; } // 別の課へ移った練習は打ち切る（CR-23）
  if(!fenceOk()){ rxClearTimer(); R.tuFail=true; rxRunRender(); return; } // 書けない（只読・準備中）：計時を止め「もう一度記録する」へ。書き手に戻っても自動では記録しない（書き手が替わった後の遅れた書き込みを作らない：WLR1 合并裁定 三-9）
  const evs=[]; R.items.forEach(function(it,i){ if(!it.st.done) (it.props||[]).forEach(function(pid){ evs.push({mode:'mock',props:[pid],ok:false,unsure:false,seq:i}); }); });
  if(evs.length && !rxRecord(evs)){ rxClearTimer(); if(typeof rxDataNewer==='function' && rxDataNewer()){ R.newer=true; rxRunRender(); return; } R.tuFail=true; pulseWriterBanner(); rxRunRender(); return; } // 先の版の記録で書けない：押し直しても必ず失敗する＝「もう一度保存する」は出さない（CR433-10） // 保存できなければ未回答のまま計時を止め、「もう一度記録する」を出す（合成稿 v3.3：自動では試し直さない。事務は戻してあるので押し直しても二重に数えない）
  rxClearTimer(); R.tuFail=false;
  R.items.forEach(function(it){ if(!it.st.done){ it.st.done=true; it.st.ok=false; it.st.timeout=true; } });
  R.pos=R.items.length; R.timedOut=true; rxRunRender();
}
let rxStep=false; // 「次へ」から来た一回だけ、旧課 runner と同じ換題の歩み（.rbody.qstep-next）を付ける（前端計画 002）
function rxRunRender(){
  const step=rxStep; rxStep=false;
  const R=App.rxRun; if(!R){ goHome(); return; }
  registerFrame(rxRunRender,R.parent||R.back?'rx-redo':'rx-run'); // 解き直しは結果の画面の上に積む：「戻る」でも最後まで解いても、下の結果に戻る（清单 173）
  if(R.pos>=R.items.length){ if(R.parent) goBack(); else rxRunEnd(); return; }
  if(R.interrupted){ // 書き手が替わって中断した限時の練習（(c)）：未回答を時間切れとして記録はしない。最初からやり直すか離れるか
    rxClearTimer();
    setView(el('div',{class:'rx-run rbody'},[ sectionHead(t(R.titleKey),function(){ App.rxRun=null; goBack(); }),
      el('p',{class:'rx-hint jp',role:'status',text:t('rxInterrupted')}),
      el('div',{class:'row',style:'gap:10px;margin-top:12px'},[
        el('button',{class:'btn',text:t('rxRestart'),onclick:function(){ if(!canWrite()) return; rxRun(R.titleKey,R.items.map(rxResetItem),R.lecId,{remake:R.remake,secPerItem:R.sec,blind:R.blind,from:R.from,kind:R.kind}); }}), // 盲答（blind）も来た所（from）も引き継ぐ：首页から始めた模試を中断→やり直しても盲答のまま・結果は「ホームへ戻る」（#11・#40）
        el('button',{class:'btn ghost',text:t('rxLeave'),onclick:function(){ App.rxRun=null; goBack(); }}) ]) ]));
    return;
  }
  if(R.newer){ // 端末の記録が先の版：書けない（押し直しても同じ）。知らせて離れるだけ（CR433-10）
    rxClearTimer();
    setView(el('div',{class:'rx-run rbody'},[ sectionHead(t(R.titleKey),function(){ App.rxRun=null; goBack(); }),
      el('p',{class:'rx-hint jp',role:'status',text:t('dataNewer')}),
      el('button',{class:'btn ghost',text:t('rxLeave'),onclick:function(){ App.rxRun=null; goBack(); }}) ]));
    return;
  }
  if(R.tuFail){ // 時間切れの記録が保存できなかった：作答はもう受け付けず、押し直しだけを出す
    rxClearTimer();
    setView(el('div',{class:'rx-run rbody'},[ sectionHead(t(R.titleKey),function(){ App.rxRun=null; goBack(); }),
      el('p',{class:'rx-hint jp',role:'status',text:t('rxTimeUpFail')}),
      el('button',{class:'btn',text:t('rxTimeUpRetry'),onclick:function(){ if(!canWrite()) return; rxTimeUp(); }}) ])); // 書けないときは canWrite の知らせ（只読の説明・準備中）を出して何もしない（三-9）
    return;
  }
  if(R.blind) return rxBlindRender(R,step); // 期末模試：答えている間は判定・解説を出さない
  const it=R.items[R.pos]; if(it.q && it.q.id && !it.shown){ it.shown=true; (App.rxShown=App.rxShown||{})[it.q.id]=(App.rxShown[it.q.id]|0)+1; } // 画面に出した題だけ数える（引いただけで途中でやめた題は、次の一轮でまだ出していない題のまま）
  const body=el('div',{class:'rx-run-b',tabindex:'-1'});
  const foot=el('div',{class:'rx-run-f'+(getHand()==='left'?' lefthand':'')}); // 答えたあとの「次へ」：画面下に貼り付く（利き手の側）
  let timer=null;
  if(R.deadline){
    timer=el('span',{class:'rx-timer mono','aria-live':'off',text:rxTimeLeftText(R)});
    rxClearTimer();
    App.rxTimer=setInterval(function(){ if(App.rxRun!==R || !App.course || App.course.id!==R.cid){ rxClearTimer(); return; }
      if(Date.now()>=R.deadline){ rxTimeUp(); return; } timer.textContent=rxTimeLeftText(R); },500);
  }
  const next=function(){ const back=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.rx-run');
    rxTopDraw(function(){ R.pos++; rxStep=true; rxRunRender(); });
    if(back){ const b=document.querySelector('.rx-run-b'); if(b) b.focus({preventScroll:true}); } }; // 键盘で次へ：焦点を新しい問題へ（BODY に落とさない）
  const qb=el('button',{type:'button',class:'rx-quit-h jp',text:t('rxQuitRun'),onclick:rxW(rxQuitRun)}), qbOff=function(){ if(R.pos+1<R.items.length) return; qb.style.visibility='hidden'; qb.setAttribute('aria-hidden','true'); qb.tabIndex=-1; }; // 最後の題を答えたら題頭の「ここで終えて結果を見る」は隠す（下の「全問の結果を見る」と行き先が同じ：医学 #41、S6 12-18）。場所は残す（題文を動かさない）
  const ab=(it.kind==='q'||it.kind==='tf'); const run=el('div',{class:'rx-run rx-q rbody'+((it.st.done && !ab && !it.still)?'':' rx-ask')+((it.st.done && ab)?' rx-answered':'')+(step?' qstep-next':'')}); // 選択式・国試は答えたあとも rx-ask（答える前の配置を保つ）：描き直し（根拠から戻る等）でも同じ布局にする（CR432c-3：題頭の余白が消えて 366px ずれていた） // reduce は styles.css:346 の全停止で止まる
  App._rxVb={body:body,it:it,next:next}; // 固定の判定行（rxVbSync）が見る今の題
  it.render(body,function(){ rxRunFoot(foot,it,next,body); qbOff(); if(it.kind==='q'){ run.classList.add('rx-answered'); rxKeepOpts(body,it); rxVbSync(); rxFootClear(body,foot,it); rxOkChip(body,foot); rxVbFit(body); } else if(it.kind==='tf'){ run.classList.add('rx-answered'); rxVbFit(body); rxVbSync(); } else if(!it.still) run.classList.remove('rx-ask'); rxRevealed(body,foot); rxFootStuck(); requestAnimationFrame(rxFootStuck); }); // 答えて操作条に中身が入ったら、どの題型でも吸底を判定し直す（哨兵の交差は変わらないので IntersectionObserver は鳴らない：○×で .stuck が付かなかった） // 選択式・国試：答える前の配置を保ったまま（rx-ask を外さない）——ページも押した肢も動かない（S8 V-08、総指揮 (c)／(c2)）
  if(it.st.done){ rxRunFoot(foot,it,next,body); qbOff(); if(it.kind==='tf') requestAnimationFrame(function(){ rxVbFit(body); rxVbSync(); }); if(it.kind==='q'){ const o=body.querySelector(':scope > .rx-verdict-band')||body.querySelector('.opts'); if(o && it.st.keepTop && it.st.keepW===innerWidth) o.style.marginTop=it.st.keepTop+'px'; /* 幅が変わっていたら古い留白は当てない（#17⑤） */ const late=function(){ if(!body.querySelector('.rx-verdict-band .rx-ok-chip')) rxOkChip(body,foot); rxVbFit(body); rxVbSync(); }; if(App._navRestoring){ requestAnimationFrame(rxVbSync); setTimeout(late,50); } else requestAnimationFrame(late); } } // 答えた題の描き直し：正解の肢が視口外なら札も出し直す（S4 10-18：WebKit で帯は視口内・正解肢は視口外なのに札が無かった）。戻る（restoreFrame）のときは位置が戻ってから判る // 答えた題の再描画：留白を再現してから、固定の判定行を評価（CR432c-3） // 答えた題の再描画（根拠のカードから戻る等）：布局・位置の復元のあとで固定の判定行を評価し直す（CR432c-3）
  [ sectionHead(t(R.titleKey),function(){ rxClearTimer(); if(!R.parent && !R.back) App.rxRun=null; goBack(); }),
    el('div',{class:'qnum'},[ qb, timer, el('span',{class:'prog',text:(R.pos+1)+' / '+R.items.length}) ].filter(Boolean)), // 練習を終える出口は題頭（答え方の钮と分ける：S6 12-04 复选设计单 v1 甲(3)）。各題は答えた時点で記録済み（rxRecord）なので確認は出さない
    body, foot ].forEach(function(n){ run.appendChild(n); });
  setView(run); rxFootWatch(foot); rxFootStuck(); requestAnimationFrame(rxFootStuck); run.addEventListener('animationend',function onEnd(e){ if(e.target!==run) return; run.removeEventListener('animationend',onEnd); rxVbSync(); rxFootStuck(); }); // 過場動画（run 自身の animation）が終わってから固定行・吸底をもう一度合わせる（動画中は祖先の transform で fixed の矩形がずれる）。子の animationend では動かない（CR432e 小修）
}
function rxRunFoot(foot,it,next,body){ // 操作条：左＝判定（role=status ごと題内から移す）・右＝次へ（利き手で鏡像）。文書の流れの中で sticky：短ければ選択肢のすぐ下、長ければ画面下に吸い付く（收尾清单 二）
  foot.innerHTML='';
  const btn=el('button',{class:'btn',text:App.rxRun.pos+1<App.rxRun.items.length?t('rxNext'):t('rxFinish'),onclick:next});
  const band=body&&body.querySelector('.rx-verdict-band:not(.rx-vb-empty)');
  if(band){ band.appendChild(btn); return; } // 選択式・国試（帳簿 A′）：「次へ」は題文の下の判定帯の右端（V-14 方向 4・Q-060）。底の操作条は空のまま非表示（帯が視口外のときは固定の一行 rxVbSync：位置が確定したあとで判る）
  const v=body&&body.querySelector('.rx-verdict'); if(v) foot.appendChild(v);
  foot.appendChild(btn);
}
/* 揭示直後：連打で新しい控件を押さないよう 300ms だけ受け付けない／判定行を見える位置へ／焦点は「次へ」へ */
function rxGuard(n){ if(!n) return; n.classList.add('rx-guard'); setTimeout(function(){ n.classList.remove('rx-guard'); },300); }
function rxRevealed(body,foot){
  rxGuard(body); rxGuard(foot);
  const b=foot.querySelector('.btn')||(body&&body.querySelector('.rx-verdict-band .btn')); if(b){ const y=window.scrollY; b.focus({preventScroll:true}); if(window.scrollY!==y) window.scrollTo(0,y); } // 「次へ」へ焦点。WebKit は吸底の帯の中の要素に焦点を当てると preventScroll でも流れ上の位置へ送ることがある（c2 で 158px）：同じタスク内で戻す＝描かれない
  // R-06 の「正解を可視区へ scrollBy」は廃止：作答瞬間の位移 0 が放行門（予算 v1）。正解と所選は、押した肢を覆うなら操作条を流れに戻す（rxFootClear）・正解が視口外なら札（rxOkChip）で隠れない
}
function rxSaid(p,shown){ // その学習項目の文が、もう画面の解説（shown：肢の文・理由・「正しくは」）に一文として丸ごと入っているか：同じ文を続けて二度出さない（Codex 評判 2/2・S6 12-04・清单 123）
  const pt=String((p&&p.text)||'').trim(), whole=/。$/.test(pt)?pt:pt+'。'; if(!pt) return false; // 整句：句末の「。」まで含む命題の全文
  const inside=function(x){ x=String(x); let i=x.indexOf(whole); while(i>=0){ if(i===0 || /[。．！？!?\s]/.test(x.charAt(i-1))) return true; i=x.indexOf(whole,i+1); } return false; }; // 文頭から句末まで丸ごと一文として入っているとき（長い一文の一部・句末が別のときは省かない）
  return (shown||[]).some(function(x){ return x && (String(x).trim()===pt || inside(x)); }); }
function rxWhyProps(ix,pids,had,shown){ // 解説を支える命題（options[].why_props）：小さな見出し＋学習項目（rxPropRef：★・全文・考試行・「カードで見る」）。無ければ何も置かない。文が一つも無ければ（リンクだけ）見出しも出さない（清单 104）。had＝もうリンクを出したカード
  const ps=(pids||[]).map(function(id){ return ix&&ix.props&&ix.props[id]&&ix.props[id].prop; }).filter(Boolean); if(!ps.length) return null;
  const seen=Object.assign({},had), kids=[], links=[]; let rows=0; const pend=function(p){ return typeof rxExamPending==='function' && rxExamPending(p.id); };
  ps.forEach(function(p){ if(!pend(p) && !rxSaid(p,shown)){ const c=rxHomeOf(p.id); if(c) seen[c]=1; } }); // 文の出る項目には「カードで見る」が付く：同じカードへのリンクだけの行は出さない。リンクだけの行は組の最後に（二つの学習項目の間に挟まって、前の項目の続きに見えた：清单 249）
  ps.forEach(function(p){ // この練習でまだ答えていない別の題が同じ命題を使う（rxExamPending）：命題の字は一字も出さない（見える字・title・読み上げ名とも）。「「…」のカードで確かめる」だけ（CR1206-3 #01、S6 12-06：正肢の組・押した誤肢・「ほかの選択肢」の三つの道とも、ここ一か所で）
    if(pend(p)){ const card=rxHomeOf(p.id); if(!card || !ix.cards[card] || seen[card]) return; seen[card]=1;
      links.push(el('div',{class:'rx-wcl'},[ el('button',{class:'rx-tri-go jp',onclick:function(){ rxGoWhy(card,p.id); }},rxSeeCardKids(card)) ])); return; }
    if(rxSaid(p,shown)){ const card=rxHomeOf(p.id), e=rxEvidence(p.id,shown,true); if(!e) return; // 解説の中にもう書いてある：カードへのリンク（と考試行）だけ。同じカードへのリンクは一度
      if(seen[card]){ const b=e.querySelector('.rx-tri-go'); if(b) b.remove(); if(!e.childNodes.length) return; } seen[card]=1; (e.querySelector('.rx-ev-x')?kids:links).push(e); return; }
    rows++; kids.push(rxPropRef(p)); });
  if(!kids.length && !links.length) return null;
  return el('div',{class:'rx-why-props'},(rows?[ el('div',{class:'rx-why-props-h jp',text:t('rxWhyProps')}) ]:[]).concat(kids,links));
}
function rxTamperName(code,name){ // 篡改型の名：中文界面は i18n の型码表（快审第三十一批 K-02 签发）、無ければデータの名（ja）
  if(App.lang==='zh'){ const m=(T.zh&&T.zh.rxTamperNames)||{}; if(m[code]) return m[code]; }
  return name||(App.rx&&App.rx.ix&&App.rx.ix.tamper[code])||code;
}
function rxVisBandBottom(scope){ // 見えている帯の下端（画面座標）：固定の一行（上に出ているとき）→ 流れの帯（視口内）→ 顶栏の下端
  const fx=document.querySelector('#view .rx-run .rx-vb-fixed'), tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0;
  if(fx && getComputedStyle(fx).display!=='none' && !fx.classList.contains('bottom')) return fx.getBoundingClientRect().bottom;
  const band=scope&&scope.querySelector(':scope > .rx-verdict-band'); if(band && rxBandInView(band)) return Math.max(top,band.getBoundingClientRect().bottom);
  return top; }
function rxMultiLand(box,pre){ // 複選の判定後（S6 12-06、P-2 12-18）：最初に解説の出る肢が、判定前に帯の下・視口の中にあったなら何も動かさない。そうでなければ一度だけ卷く——その肢が第一肢なら流れの帯の上端を顶栏の下端に（帯がそのまま見え、肢は帯の本来の空きの下）、中の肢ならその肢の上端を「顶栏の下端＋上に出る固定の一行の高さ」に。次の帧でもう一度確かめて、ずれていれば一度だけ直す。
  // 以前は「いま見えている帯」（固定の一行の有無・上下は卷き位置と視口の高さでその場その場に変わる）の下端に合わせて繰り返し卷いていた：視口が低い（iPhone の工具栏が出ている）と帯ごと顶栏の上へ卷き上げ、高いと帯の上半分が顶栏に隠れたまま止まった（4.3.3.4 冒烟 P-2）
  const d=box.querySelector('.opts .rx-opt-d'), b=d&&d.previousElementSibling; if(!b || !b.classList.contains('opt')) return;
  const band=box.querySelector(':scope > .rx-verdict-band'), first=box.querySelector('.opts .opt'), viaBand=!!band && b===first;
  const t0=pre.tops[b.getAttribute('data-oi')]; if(t0==null) return;
  const off=function(){ const tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0; // あるべき位置からのずれ（正＝下に卷く）。顶栏は位置固定なので矩形をそのまま使う
    return viaBand ? band.getBoundingClientRect().top-top : b.getBoundingClientRect().top-(top+rxVbTopH()); };
  const go=function(){ const dy=off(); if(Math.abs(dy)>1) window.scrollTo(0,window.scrollY+dy); rxVbSync(); };
  const land=function(){ go(); requestAnimationFrame(function(){ if(box.isConnected && Math.abs(off())>1) go(); }); };
  if(t0>=pre.bandB-1){ // 判定前からその肢は見えている帯の下にあった：卷かない。ただし流れの帯が見えきっていないときだけ少し戻す（肢は視口の中のまま）
    const tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0, br=band&&band.getBoundingClientRect();
    if(!br || br.top>=top-1) return;
    if(br.bottom>top+1){ window.scrollTo(0,window.scrollY+(br.top-top)); rxVbSync(); return; } // 半分隠れている（視口が高い側）：帯が丸ごと見えるまで（帯の高さ以内）
    // 帯がまるごと顶栏の下（肢が顶栏のすぐ下にあった）：そのままだと判定は下の固定の一行にしか出ない（P-2 と同じ見え方）。第一肢なら帯を顶栏の下へ、中の肢なら上の固定の一行の下へ（どちらも帯の高さ＋空き以内）
    if(viaBand){ land(); return; }
    rxVbSync(); if(b.getBoundingClientRect().top<top+rxVbTopH()-1) land();
    return; }
  if(!viaBand) rxVbSync(); // 中の肢：固定の一行を先に作っておく（高さを量るため）
  land(); }
function rxVbTopH(){ // 固定の一行を顶栏の下に置いたときの高さ（位置は量らない：過場で fixed の矩形は信用できない。高さは中身で決まる）
  const fx=document.querySelector('#view .rx-run .rx-vb-fixed'); if(!fx) return 44;
  const disp=fx.style.display, bot=fx.classList.contains('bottom'); fx.style.display=''; fx.classList.remove('bottom');
  const h=fx.getBoundingClientRect().height||44; fx.style.display=disp; if(bot) fx.classList.add('bottom'); return h; }
function rxKeepOpts(body,it){ // 押した肢を同じ y に：auto margin（親指の届く下側）が消える分を、全部並べ終えてから補う
  const opts=body.querySelector('.opts'); const y0=it&&it.st&&it.st.optsY; if(!opts || y0==null) return;
  const tgt=body.querySelector(':scope > .rx-verdict-band')||opts; // 選択式・国試：親指側の余白は判定帯の上に持たせる（帯と肢の間に空きを残さない：S6 12-04）。補正もそこへ
  const top=function(){ return Math.round(opts.getBoundingClientRect().top+scrollY); };
  const d=y0-top(); if(!d) return;
  if(d<0){ // 答えた後に下が縮んで（E-5 の「根拠のカードへ」の負の外余白など）auto margin が増え、肢が下がった：いまの auto の実値から差を引いた固定値に（S1 11-18：候補 a035047 の RP44 が 17〜18px 下へ）
    const m=parseFloat(getComputedStyle(tgt).marginTop)||0; if(m+d<-1) return; tgt.style.marginTop=Math.max(0,m+d)+'px'; // top() は丸めた整数、m は端数（11-21：auto 7.7px に d −8 で −0.3 → 以前は何もせず返って 8px 下がったまま：E5 の改样式後の RP44）。1px 未満の不足は 0 に寄せて直す
    const d3=y0-top(); if(d3) tgt.style.marginTop=Math.max(0,m+d+d3)+'px';
    it.st.keepTop=parseFloat(tgt.style.marginTop)||0; it.st.keepW=innerWidth; return; }
  const m0=(tgt===opts)?0:(parseFloat(getComputedStyle(tgt).marginTop)||0); tgt.style.marginTop=(m0+d)+'px'; // auto margin を固定値に置き換えると、残っていた auto の分（答えた後も僅かに残る）が消えて d だけでは足りない（S8 V-13：第 5 題で 8px 上がった）→ もう一度測って差を足す
  const d2=y0-top(); if(d2) tgt.style.marginTop=(m0+d+d2)+'px';
  it.st.keepTop=parseFloat(tgt.style.marginTop)||0; it.st.keepW=innerWidth; // 答えた題を描き直すとき（根拠のカードから戻る等）同じ留白を再現する（CR432c-3：戻った位置が 390px ずれていた）。留白は幅に依るので幅も記す（#17⑤）
}
function rxFootWatch(foot){ // 吸底の判定は哨兵（条の直後の 0 高さ）＋IntersectionObserver：哨兵が視口の下に外れていれば条は吸い付いている。視口の高さ・工具欄（iPhone Safari で innerHeight と見える底が違う）に依らない（CR432d-5）
  if(App._rxFootIO){ App._rxFootIO.disconnect(); App._rxFootIO=null; }
  const s=el('div',{class:'rx-run-s','aria-hidden':'true'}); foot.insertAdjacentElement('afterend',s);
  if(typeof IntersectionObserver==='undefined'){ App._rxFootBelow=null; return; }
  App._rxFootBelow=false;
  App._rxFootIO=new IntersectionObserver(function(es){ const e=es[es.length-1]; App._rxFootBelow=!e.isIntersecting && e.boundingClientRect.top>=0; rxFootStuck(); });
  App._rxFootIO.observe(s);
}
function rxFootStuck(){ // 新課の操作条（.rx-run-f）が画面下に吸い付いているときだけ .stuck（裙は吸い付いているときだけ：S2 10-18）
  // .rx-bl-nav＝期末模試（盲答）の下の三つのボタン（S6 の版式：.stuck で裙）
  const f=document.querySelector('#view .rx-run-f, #view .rx-bl-nav'); if(!f) return; let below=App._rxFootBelow; if(below==null){ const r=f.getBoundingClientRect(); below=r.bottom>=innerHeight-2 && r.top<innerHeight; } // IntersectionObserver が無いときだけ幾何で
  const stuck=getComputedStyle(f).position==='sticky' && f.childElementCount>0 && !!below; f.classList.toggle('stuck',stuck);
}
window.addEventListener('scroll',rxFootStuck,{passive:true}); window.addEventListener('resize',rxFootStuck);
function rxFootClear(body,foot,it){ // (c2) 押した肢が視口の下端に貼り付いていると、答えた瞬間に吸底の操作条がその肢を覆う（S8 persona 740・S1 trial 375×667）：覆うなら操作条を流れに戻す（位移 0 のまま；判定と「次へ」は説明の下、ひと滚りで届く）
  foot.classList.remove('flow'); const opts=body.querySelector('.opts'); if(!opts || getComputedStyle(foot).position!=='sticky') return;
  const fr=foot.getBoundingClientRect(); const hit=((it&&it.st&&it.st.picked)||[]).some(function(oi){ const b=opts.querySelector('.opt[data-oi="'+oi+'"]'); if(!b) return false; const r=b.getBoundingClientRect(); return r.bottom>fr.top+1 && r.top<fr.bottom-1; });
  if(hit) foot.classList.add('flow');
}
function rxVbSync(){ // 帯が視口の外（長い肢で下の方を押した・矮い視口・答えた題に戻った：CR432-8／CR432c-3）：判定・札・「次へ」の一行を固定で出す——顶栏の下、押した肢を覆うなら画面の下端（両方覆う極端は顶栏の下）。所選肢は動かさない。帯が見えれば隠す。role=status は帯だけ
  const S=App._rxVb; const run=document.querySelector('#view .rx-run'); let fx=run&&run.querySelector('.rx-vb-fixed');
  if(fx) fx.style.display=''; // 判定のたびに display を戻してから量る（両端とも覆う分岐で none にしたまま、視口が高くなっても出なかった：CR433-3 第 5 条）
  const body=S&&S.body, band=body&&body.isConnected&&body.querySelector('.rx-verdict-band:not(.rx-vb-empty)');
  if(!run || !band){ if(fx) fx.remove(); return; }
  if(rxBandInView(band)){ if(fx) fx.style.display='none'; const c=band.querySelector('.rx-ok-chip'), o=body.querySelector('.opts'); if(c && o){ const a=c.textContent; rxOkDir(c,o); if(c.textContent!==a) rxVbFit(body); } return; }
  const it=S.it, next=S.next, opts=body.querySelector('.opts');
  if(!fx){ const v=band.querySelector('.rx-vb-v'); fx=el('div',{class:'rx-verdict-band rx-vb-fixed'},[ el('span',{class:'rx-vb-v '+(v?v.className.replace('rx-vb-v','').trim():'')},v?[].map.call(v.childNodes,function(n){ return n.cloneNode(true); }):[]), el('button',{class:'btn',text:App.rxRun.pos+1<App.rxRun.items.length?t('rxNext'):t('rxFinish'),onclick:next}) ]); run.appendChild(fx); }
  fx.style.display='';
  const tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0; // 顶栏の実測の下端（上側の安全区込み）
  const picked=((it&&it.st&&it.st.picked)||[]).map(function(oi){ return opts&&opts.querySelector('.opt[data-oi="'+oi+'"]'); }).filter(Boolean);
  const hits=function(y0,y1){ return picked.some(function(b){ const r=b.getBoundingClientRect(); return r.bottom>y0+1 && r.top<y1-1; }); };
  fx.classList.remove('bottom'); fx.style.top=top+'px'; const hT=fx.getBoundingClientRect().height||44; fx.classList.add('bottom'); fx.style.top=''; const hB=fx.getBoundingClientRect().height||hT; // 上に置いたとき・下に置いたときの実際の高さ（中身と下側の安全区で変わる：CR432d-3）。位置は顶栏の下端・視口の下端から組む（過場動画で祖先に transform が掛かっている間、fixed の矩形は祖先基準になり信用できない：戻った直後に札が落ちた）
  const rt={top:top,bottom:top+hT}, rb={top:innerHeight-hB,bottom:innerHeight};
  if(hits(rt.top,rt.bottom) && hits(rb.top,rb.bottom)){ fx.style.display='none'; return; } // 上に置いても下に置いても押した肢を覆う（極端に低い視口）：固定行を出さず、流れの帯に任せる（#17③）
  const bottom=hits(rt.top,rt.bottom) && !hits(rb.top,rb.bottom); if(!bottom){ fx.classList.remove('bottom'); fx.style.top=top+'px'; }
  const chip=fx.querySelector('.rx-ok-chip'); // 札：正解の肢のどれかが（固定の一行の下も含めて）視口に無いとき（複選は全部の正解の字母：T02）
  const okOut=!!opts && (function(){ const y0=bottom?top:rt.bottom, y1=bottom?rb.top:innerHeight; return rxOkOut(opts,y0,y1); })();
  if(okOut && !chip){ fx.insertBefore(rxOkChipEl(opts),fx.querySelector('.btn')); } else if(!okOut && chip) chip.remove(); else if(chip) rxOkDir(chip,opts);
  const c=fx.querySelector('.rx-ok-chip'), k=innerWidth+'|'+(c?c.textContent:''); if(fx.__k!==k){ fx.__k=k; rxVbFitB(fx); } // 幅か札が変わったときだけ（滚るたびには量らない）
}
let rxVbRaf=0;
window.addEventListener('scroll',function(){ if(!App._rxVb || rxVbRaf) return; rxVbRaf=requestAnimationFrame(function(){ rxVbRaf=0; rxVbSync(); }); },{passive:true}); // 滚って帯が見えたら隠す・隠れたら出す
window.addEventListener('resize',function(){ if(!App._rxVb || rxVbRaf) return; rxVbRaf=requestAnimationFrame(function(){ rxVbRaf=0; rxVbSync(); }); }); // 視口の高さが変わったら（転屏・鍵盤）判定し直す
function rxBandInView(band){ const r=band.getBoundingClientRect(), tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0; return r.bottom>top+8 && r.top<innerHeight-8; } // 判定帯が視口に（一部でも）見えているか
function rxOkMarks(opts){ // 正解の肢の字母を表示順に「、」で連ねる（「あなたの選択：A、B」と同じ区切り）。複選の双正肢＝「G、H」。以前は querySelector('.opt.ok') で最初の一つだけだった（積压 二-15・T02）
  const all=[].slice.call(opts.querySelectorAll('.opt')); return all.filter(function(b){ return b.classList.contains('ok'); }).map(function(b){ const m=b.querySelector('.mk'); return m?m.textContent:rxOptMk(all.indexOf(b)); }).filter(Boolean).join('、'); } // 札の記号は肢に画いた記号そのもの（国試形の 1〜5 も同じ）
function rxOkOut(opts,y0,y1){ // 正解の肢のどれか一つでも可視区（上端 y0・下端 y1）の外にあれば真（複選で片方だけ見えていても札を出す：見えている方だけ正解と読まれないように）。正解の肢が無ければ偽
  return [].some.call(opts.querySelectorAll('.opt.ok'),function(b){ const r=b.getBoundingClientRect(); return r.top<y0 || r.top+44>y1; }); }
function rxOkChipEl(opts){ // 札「正答：F ↓」（清单 176・V-15：札が押せず、長い肢では自分で探すしかなかった）：押すとその肢が画面の上から三分の一に来て一度光る。↑↓＝今その肢がある側（rxOkDir）。「正答：」と字母を分ける：320 で字母が入らないときは「正答：」も見た目から消す（S6 12-04 E7 甲；読み上げは一句のまま） // 札の部品（判定帯と固定の一行で共用）。multi＝字母が二つ以上：375 幅で「あなたの選択：A、B」が削れないよう「次へ」との間を詰める（styles.css）。単正肢の札は元のまま
  const mk=rxOkMarks(opts); const c=el('button',{type:'button',class:'rx-ok-chip'+(mk.length>1?' multi':''),onclick:function(){ rxOkGo(opts); }},[ el('span',{class:'rx-okc-l',text:t('rxAnsTag')+'：'}), el('span',{class:'rx-okc-m',text:mk}), el('span',{class:'rx-okc-a','aria-hidden':'true'}) ]); rxOkDir(c,opts); return c; }
function rxOkView(){ const tb=rxTopEl(), fx=document.querySelector('#view .rx-run .rx-vb-fixed'), on=fx&&getComputedStyle(fx).display!=='none', b=on&&fx.classList.contains('bottom'), h=on?fx.getBoundingClientRect().height:0, top=tb?tb.getBoundingClientRect().bottom:0; return [top+(on&&!b?h:0), innerHeight-(b?h:0)]; } // 肢が見える範囲（顶栏と固定の一行のあいだ）
function rxOkFar(opts){ const v=rxOkView(); let far=null; [].forEach.call(opts.querySelectorAll('.opt.ok'),function(b){ const r=b.getBoundingClientRect(), d=r.top<v[0]-1?'up':(r.top+44>v[1]+1?'down':''); if(d && !far) far={b:b,d:d}; }); return far; } // 見えていない正解の肢（複選なら最初の一つ）とその側
function rxOkDir(c,opts){ const f=rxOkFar(opts), a=c.querySelector('.rx-okc-a'), x=f?(f.d==='up'?'↑':'↓'):''; if(a.textContent!==x) a.textContent=x; } // 見えているあいだ（選錯句は見えていても札を出す）は矢印なし
function rxOkGo(opts){ const f=rxOkFar(opts), b=f?f.b:opts.querySelector('.opt.ok'); if(!b) return; const rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(f) window.scrollBy({top:b.getBoundingClientRect().top-Math.max(rxOkView()[0]+8,innerHeight/3),behavior:rm?'auto':'smooth'});
  b.classList.remove('rx-ok-hit'); void b.offsetWidth; b.classList.add('rx-ok-hit'); setTimeout(function(){ b.classList.remove('rx-ok-hit'); },1600); }
function rxOkChip(body,foot){ // 正解の肢が視口に無いとき（長い選択肢で上か下に外れている）：判定の横に「正解：C」の札を出す（複選は「正解：G、H」）。ページは動かさない
  const opts=body.querySelector('.opts'); const ok=opts&&opts.querySelector('.opt.ok'), band=body.querySelector('.rx-verdict-band:not(.rx-vb-empty)'), fv=foot&&foot.querySelector('.rx-verdict'); const v=(band&&rxBandInView(band))?band:(fv||band); if(!ok || !v) return; // 帳簿（A′）：札は見えている方の判定（帯が視口外なら吸底の控え）の、「次へ」の左（CR432-8）
  const tb=rxTopEl(), top=tb?tb.getBoundingClientRect().bottom:0, bar=(foot&&getComputedStyle(foot).position==='sticky')?foot.getBoundingClientRect().height:0;
  if(rxOkOut(opts,top,innerHeight-bar) || opts.classList.contains('rx-neg')){ const chip=rxOkChipEl(opts); const nb=v.querySelector('.btn'); if(nb) v.insertBefore(chip,nb); else v.appendChild(chip); } // rx-neg：選錯句は答えを色だけで示さない、いつも札（S6 12-19 甲）
}
function rxVbFit(scope){ [].forEach.call((scope||document).querySelectorAll('.rx-run .rx-verdict-band:not(.rx-vb-fixed) .rx-vb-v'),function(v){ rxVbFitB(v.closest('.rx-verdict-band')); }); } // 固定の一行は rxVbSync が自分で合わせる（隠れているあいだは量れない）
function rxVbFitB(band){ // 結果帯の字母は必ず自分の札と一緒（rs6 #5 甲・S6 12-06：「不正解 B」が二通りに読めた）：「あなたの選択：…」は一句全部入るときだけ見せ、入らなければ一句ごと見た目から外す（読み上げは一句のまま；選んだ肢は下で赤地×）。「正答：」は外さない。それでも入らなければ帯の钮の左右を詰める
  const p=band.querySelector('.rx-vb-p'), l=p&&p.querySelector('.rx-vb-pl'), b=band.querySelector('.btn'), over=function(){ return b?b.getBoundingClientRect().right>band.getBoundingClientRect().right-(parseFloat(getComputedStyle(band).paddingRight)||0)+.5:band.scrollWidth>band.clientWidth+1; };
  if(p) p.classList.remove('rx-vb-off'); band.classList.remove('rx-vb-tight','rx-vb-nl'); if(b && b.__fin){ b.__fin=false; b.textContent=t('rxFinish'); }
  if(l && (l.scrollWidth>l.clientWidth+1 || p.scrollWidth>p.clientWidth+1)) p.classList.add('rx-vb-off'); // 標签の省略（あなたの…）も字母だけ（B）も出さない：旧 011 E-7 甲・12-04 E7 甲を換える
  if(p && over()) band.classList.add('rx-vb-tight'); // 320・最後の題（全問の結果を見る）・複選の札「正答：A、C」：钮の左右 16→10px（両課の正答は最多 2 つ、これで入る）
  if(!over()) return; // 「あなたの答え：わからない」の帯（清单 305：402 幅でも最後の題の钮が画面の外へ出て、頁が横に動いた）：①钮の字を短く ②左右を詰める ③「あなたの答え：」は読み上げだけに。入る幅では何も変えない
  if(b && b.textContent===t('rxFinish')){ b.textContent=t('finish'); b.__fin=true; if(!over()) return; }
  band.classList.add('rx-vb-tight'); if(over()) band.classList.add('rx-vb-nl'); }
window.addEventListener('resize',function(){ if(document.querySelector('#view .rx-run .rx-vb-p, #view .rx-run .rx-vb-v')) rxVbFit(); });
function rxInDaily(ids){ const can=RX.dailyCan(App.rx.ix); return (ids||[]).some(can); } // この学習項目のどれかが「今日のおさらい」に出るか。記録しても出ないもの（○× に出せる文が無い・誤文の無い回・練習しないカード）がある：S4 12-26
function rxItemGaps(it){ // その題で「間違えた」「わからない」「自信がない」と記録した学習項目＝「今日のおさらい」に戻るもの（清单 122・173）。選択式は押した誤肢と正解の肢（rxQEvents）だけ。答えていない題（白紙で提出・時間切れ）は、その題の項目を全部「間違えた」と残すので全部
  const st=it.st, ix=App.rx.ix; if(!st || !st.done || (st.ok && !st.unsure)) return [];
  const ids=(it.q && !st.blank && !st.timeout)?rxQEvents(it.q,st.picked||[],!!st.unsure,it.q.type,RX.judge(it.q,st.picked||[])).filter(function(e){ return !e.ok || e.unsure; }).map(function(e){ return e.props[0]; }):(it.props||[]);
  return ids.filter(function(x,i){ return ix.props[x] && ids.indexOf(x)===i; }); }
/* 答えた後に「「今日のおさらい」に入れました」と書くか：不正解・わからない・自信がない、どれでも同じ（清单 174）。おさらいに出る項目が無い題と、今日のおさらいの最中（もう中にいる）は書かない */
function rxDailyIn(it){ const R=App.rxRun; if(!R || R.kind==='daily') return false; const g=rxItemGaps(it); if(it.st.fixed || R.review!=null){ const q=rxQueue().list; return g.some(function(p){ return q.indexOf(p)>=0; }); } return rxInDaily(g); } // st.fixed＝あとで解き直して正解した題を結果から見直しているとき：もう明日へ移った項目に「入れました」と書かない（S6 12-27）
function rxDailySay(it){ const st=it.st; return t(st.ok && st.unsure && st.self!=='part'?'rxDailyUn':'rxDailyDk'); } // 正解なのに入るのは「自信がない」を選んだから：理由も同じ一行に（S6 12-27）
function rxDkBand(say){ // say＝帯の下に見える行（題の文の正誤・「入れました」）：読み上げは帯一つで続けて // ○× 読者テスト 11-18（17/18：「わからない」を押したことが読めなかった）：帯の左は押した钮の字「わからない」
  return el('div',{class:'rx-verdict-band',role:'status'},[ el('span',{class:'rx-vb-v dk'},[ el('span',{class:'rx-vb-dl',text:t('rxYourAns')+'：'}), t('rxDontKnow') ]), rxBandSay(say,'。') ].filter(Boolean)); } // 11-21 重測でも「わからない」が钮に読まれた（S6）→「あなたの答え：」を付ける。钮（次へ）は帯の右端（.rx-srx+.btn）
function rxBandSay(xs,sep){ xs=(xs||[]).filter(Boolean); return xs.length?el('span',{class:'rx-srx',text:(sep||'：')+xs.join(' ')}):null; } // sep：「わからない」の帯は「あなたの答え：わからない」で終わるので「。」でつなぐ（冒号が二つ続いて読まれた：S6 12-27）
function rxDailyNote(it){ return el('p',{class:'rx-dk-note jp','aria-hidden':'true',text:rxDailySay(it)}); }
function rxVerdictBand(it,q){ // 帳簿 阶段 3（A′・Q-055）：題文の直下の帯＝判定｜あなたの選択：A（複数は「、」）｜正解が視口外なら「正解：X」札（rxOkChip が足す）｜「次へ」（rxRunFoot が足す）。読み上げは role=status
  const say=rxDailyIn(it)?[rxDailySay(it)]:null; if(it.st.dontKnow) return rxDkBand(say);
  const st=it.st, letters=st.picked.map(function(oi){ return rxOptMk(st.order.indexOf(oi),q); }).filter(Boolean).join('、');
  const kids=[ el('span',{class:'rx-vb-v '+(st.ok?'ok':'no'),text:st.ok?t('rxRight'):t('rxMissed')}) ];
  if(letters) kids.push(el('span',{class:'rx-vb-p'},[ el('span',{class:'rx-vb-pl',text:t('optPicked')}), el('span',{class:'rx-vb-pc',text:'：'}), el('span',{class:'rx-vb-pk',text:letters}) ])); // 011 E-7：狭い幅では「あなたの選択」だけを省略し、字母は必ず全部見せる（320 で「あなたの…」になり自分の選択が読めなかった：010 #33）。textContent は元の一句のまま
  if(say) kids.push(rxBandSay(say));
  return el('div',{class:'rx-verdict-band',role:'status'},kids);
}
function rxVerdict(ok,dk,say){ return el('div',{class:'rx-verdict jp '+(dk?'dk':ok?'ok':'no'),role:'status'},[ el('span',{text:dk?t('rxYourAns')+'：'+t('rxDontKnow'):ok?t('rxRight'):t('rxMissed')}), rxBandSay(say,dk?'。':'：') ].filter(Boolean)); } // 選択肢つき小問・訂正の判定（操作条に移る）。dk＝「わからない」：記録は誤答のまま、表示は中性（U-90）
/* 選択肢の身分（旧課 runner と同じ標示・同じ鍵）：正解／自分で選んだ誤り／それ以外 */
function rxMarkOpt(btn,isAns,picked,neg){
  if(neg){ // 選錯句（S6 12-19 甲）：○× は「その文が正しいか」だけを表す（○× 練習と同じ意味）。答えの肢＝誤りの文は × と赤調＋見える札「選ぶのはこれ」、ほかの肢＝正しい文は ○。選んで外れた正しい文は枠と「あなたの選択」だけで赤くしない
    if(isAns){ btn.classList.add('ok','rx-neg-ans'); btn.appendChild(el('span',{class:'lbl',text:t('rxNegAnsTag')})); const tx=btn.querySelector('.rx-opt-g > span:last-child'); if(tx) tx.insertBefore(el('span',{class:'rx-neg-tag','aria-hidden':'true',text:t('rxNegAnsTag')}),tx.firstChild); }
    else { btn.classList.add('rx-neg-t'); btn.appendChild(el('span',{class:'lbl',text:t(picked?'optPicked':'optNotAns')})); const tx=picked&&btn.querySelector('.rx-opt-g > span:last-child'); if(tx) tx.insertBefore(el('span',{class:'rx-pk-tag','aria-hidden':'true',text:t('optPicked')}),tx.firstChild); } // 選んだ正しい文：○ のまま枠と見える札「あなたの選択」（帯の「あなたの選択：C」は狭い幅で一句ごと収まるので、肢の上に必ず出す。S6 12-20）。読み上げは .lbl の一度だけ
    return; }
  if(isAns){ btn.classList.add('ok'); btn.appendChild(el('span',{class:'lbl',text:t('rxAnsTag')})); } // 新課の「正しい答え」の札は ○× と同じ一語（rxAnsTag：S6 11-18、旧課の optAns は動かさない）
  else if(picked){ btn.classList.add('no'); btn.appendChild(el('span',{class:'lbl',text:t('optPicked')})); }
  else { btn.classList.add('dim'); btn.appendChild(el('span',{class:'lbl',text:t('optNotAns')})); }
}
/* 答える前の共通部品：「わからない」と「自信なし」（extra＝同じ行に並べる追加の控件） */
function rxAnswerAids(it,onDontKnow,extra){
  const note=App.rxRun && rxInDaily(it.sure||it.props)?el('p',{class:'rx-unsure-note jp',text:t('rxUnsureNote')}):null; /* どう答えても記録する学習項目（選択式は正肢のもの：it.sure）が「今日のおさらい」に出ない題では言わない */ if(note) note.classList.toggle('off',!it.st.unsure); // 新課の練習：「自信がない」を入れたときだけ、何が起きるかを一行（S6 12-04 甲(3)）。勾選框のすぐ上に、場所を初めから空けて置く：入れた瞬間に肢が上へ跳ねず（清单 176）、勾選框が画面の一番下にあっても一句がまるごと見えて、頁も動かない（清单 234。下に置いて送っていたら、続けて押した指が別の肢に当たった）
  const unsure=el('button',{class:'rx-unsure jp','aria-pressed':String(!!it.st.unsure),text:t('rxUnsure'),onclick:rxW(function(){
    it.st.unsure=!it.st.unsure; unsure.setAttribute('aria-pressed',String(it.st.unsure)); unsure.classList.toggle('on',it.st.unsure); if(note) note.classList.toggle('off',!it.st.unsure); })});
  if(it.st.unsure) unsure.classList.add('on');
  const row=el('div',{class:'rx-aids'},[ unsure, el('button',{class:'btn ghost sm jp rx-dk',text:t('rxDontKnow'),onclick:rxW(onDontKnow)}) ].concat(extra||[])); // 「ここで終えて結果を見る」は題頭へ（答え方の钮と分ける：S6 12-04 甲(3)）。旧：ここに「ここでやめる」：旧課の runner（answerFirst）もこの部品を使うが rxQuitRun は App.rxRun が無いと何もしない（4.3.0 補丁 F-02）。 途中でやめる出口（S8 persona 第二批：固定 20 題に途中の出口が無く、上の「戻る」しか無い）。各題は答えた時点で記録済み（rxRecord）なので確認は出さない
  if(!note) return row; const fr=document.createDocumentFragment(); fr.appendChild(note); fr.appendChild(row); return fr; // 呼び手はどれも appendChild（旧課の runner には一行は付かない）
}
function rxQuitRun(){ const R=App.rxRun; if(!R) return; if(!R.items.some(function(it){ return it.st.done; })){ rxClearTimer(); if(!R.parent && !R.back) App.rxRun=null; goBack(); return; } if(R.parent) goBack(); else rxRunEnd(); } // ここまでの分で結果へ（未回答は数えない）。一題も答えていなければ、0 点の結果は出さずに来た所へ（S6 12-27）
/* キーボード（臨床 runner と同じ流儀）：○=O/1 ×=X/2・選択肢 1〜9・わからない 0/D・自信なし U・訂正 ⌘Enter・次へ Enter/→。
 * 入力欄・変換中・浮層の上では奪わない。焦点の当たったボタンの Enter／Space はブラウザに任せる（二重に進まない）。 */
function rxOnKey(e){
  if(!App.rxRun || !document.querySelector('.rx-run-b')) return;
  if(e.defaultPrevented || e.isComposing || e.keyCode===229) return;
  if(typeof overlayOpen==='function' && overlayOpen()) return;
  const k=e.key, tg=(e.target&&e.target.tagName||'').toLowerCase();
  const q=function(s){ return document.querySelector('.rx-run '+s); }, qa=function(s){ return document.querySelectorAll('.rx-run '+s); };
  const press=function(b){ if(b && !b.disabled){ window.__rxKeyGesture=e.isTrusted; try{ b.click(); }finally{ window.__rxKeyGesture=false; } e.preventDefault(); } }; // 只読の説明はキー操作でも出す（U-25）
  if((e.metaKey||e.ctrlKey) && k==='Enter'){ press(q('.rx-check')); return; }
  if(tg==='textarea'||tg==='input'||tg==='select'||(e.target&&e.target.isContentEditable)) return;
  if(e.metaKey||e.ctrlKey||e.altKey) return;
  if(k==='Enter' && tg==='button' && e.target.closest && e.target.closest('.rx-run .opts .opt')){ const R0=App.rxRun, it0=R0.items[R0.pos]; if(it0 && !it0.st.done && q('.rx-ans-go')){ press(q('.rx-ans-go')); return; } } // 複選で選び終わったら、焦点が肢の上でも Enter は「答え合わせ」（肢を外さない：CR1206-3 #04。マウスで選ぶと描き直しのあと焦点は押した肢に戻る）
  if((k==='Enter'||k===' ') && (tg==='button'||tg==='a')) return;
  const R=App.rxRun, it=R.items[R.pos]; if(!it) return;
  if(R.blind && !R.graded){ if(k==='ArrowRight'){ press(q('.rx-bl-next')); return; } if(k==='ArrowLeft'){ press(q('.rx-bl-prev')); return; } } // 期末模試：数字＝選ぶだけ（提出しない）、←→＝前後の題
  if(!it.st.done && k==='Enter' && q('.rx-ans-go')){ press(q('.rx-ans-go')); return; } // 複選：選び終わったら Enter で「答え合わせ」
  if(it.st.done){ if(k==='Enter'||k==='ArrowRight') press(q('.rx-verdict-band .btn')||q('.rx-run-f .btn')); return; }
  const kl=k.toLowerCase(), n=/^[1-9]$/.test(k)?parseInt(k,10):0;
  if(kl==='u'){ press(q('.rx-unsure')); return; }
  if(k==='0'||kl==='d'){ press(q('.rx-dk')); return; }
  if(q('.rx-tf-o')){ if(kl==='o'||k==='1') press(q('.rx-tf-o')); else if(kl==='x'||k==='2') press(q('.rx-tf-x')); return; }
  if(n && q('.rx-segs')){ press(qa('.rx-seg')[n-1]); return; }
  if(n && q('.opts')){ press(qa('.opts .opt')[n-1]); return; }
  if(n && q('.rx-self')){ press(qa('.rx-self button')[n-1]); }
}
document.addEventListener('keydown',rxOnKey);
function rxRedo(items){ // 間違えた題を解き直す：この一轮の結果はそのまま下に残し、作答だけ白紙にして上に重ねる
  const R=App.rxRun; if(!R || !canWrite()) return; const saved=items.map(function(it){ return {it:it,st:it.st}; }); items.forEach(rxResetItem);
  rxTopDraw(function(){ rxRun(R.titleKey,items,R.lecId,{from:R.from,parent:R,saved:saved}); }); }
function rxRedoClose(){ // 解き直しから結果へ戻った（最後まで・途中で終えた・「戻る」のどれでも）：元の作答に戻し、今度は正解した題に印を付ける（累計：何度解き直しても一行）
  const R=App.rxRun, P=R&&R.parent; if(!P) return;
  R.saved.forEach(function(x){ const n=x.it.st; if(n && n.done){ P.redone=true; if(n.ok) x.st.fixed=true; } x.it.st=x.st; }); App.rxRun=P; }
function rxItemLec(it){ const ix=App.rx.ix, L=it.q&&ix.lectures.filter(function(l){ return (l.questions||[]).indexOf(it.q)>=0 || String(it.q.id||'').indexOf(l.id+'-')===0; })[0], e=ix.props[(it.props||[])[0]]; return L?L.id:(e?e.lec:null); } // その題の回（いくつもの回をまぜた練習の結果で、回ごとに分ける）
function rxGapLec(L,tag,cls){ return el(tag,{class:'rx-gap-lec rx-bwd jp'+(cls||'')},[ t('rxKaiN').replace('{n}',L.kai)+'　', el('wbr') ].concat(rxPhraseKids(L.title||'',true))); } // 「第8回　回名」の一行。折り所は題文と同じ（「検査・診｜断」「消化｜器」と語の途中で折れた：清单 271）
function rxCaseLec(it){ // いくつもの回をまぜた一轮で、題の字に「症例1」のような番号つきの例があれば、どの回のものかを題のすぐ上に一行（清单 271）：同じ「症例1」が何回にもあり、知っている人でも答えられなかった。ほかの題には書かない（回名だけで話題が分かってしまう）
  const R=App.rxRun; if(!R || R.lecId!=null || !/症例[0-9０-９]/.test(it.q?[it.q.stem].concat((it.q.options||[]).map(function(o){ return o.text; })).join('\n'):it.say||'')) return document.createDocumentFragment();
  const L=App.rx.ix.lecById[rxItemLec(it)]; return L?rxGapLec(L,'p',' rx-kai-l'):document.createDocumentFragment(); }
function rxReviewGo(i){ const R=App.rxRun; if(!R) return; R.review=i; rxTopDraw(rxReview); }
function rxQBlock(x,tag){ // 結果の一題分（S6 12-27）：「3 問目・不正解」｜「問題を見る」→（選択式だけ題文の頭を一行）→ その題の見直したい学習項目。○× の題文は半分が誤りの文なので並べない
  const ix=App.rx.ix, it=x.it, st=it.st, no=!st.dontKnow && !st.blank && !st.timeout && !st.ok, v=st.dontKnow?t('rxDontKnow'):(st.blank||st.timeout)?t('examOvTodo'):st.self&&st.self!=='good'?t(st.self==='part'?'rxSelfPart':'rxSelfBad'):no?t('rxQbNo'):t('rxUnsure'); // 自分で付けた印（訂正ドリル）は、押した字のまま（清单 238）
  const parts=t('rxQbN').replace('{n}',x.i+1).split('{v}'), hid='rxQb'+x.i;
  const box=el('div',{class:'rx-qb','data-i':String(x.i)},[ el('div',{class:'rx-qb-h'},[ el(tag,{class:'rx-qb-t jp',id:hid},[ el('span',{text:parts[0]}), el('span',{class:no?'no':'un',text:v}), st.fixed?el('span',{class:'fx',text:t('rxQbFixed')}):null, parts[1]?el('span',{text:parts[1]}):null ].filter(Boolean)),
    el('button',{class:'rx-qb-go jp',id:hid+'g','aria-labelledby':hid+' '+hid+'g',text:t('rxQbGo'),onclick:function(){ rxReviewGo(x.i); }}) ]) ]);
  if(it.q){ box.appendChild(el('p',{class:'rx-qb-s jp',text:snippet(it.q.stem||'',[],48)})); const oks=(it.q.options||[]).filter(function(o){ return o.correct; });
    if(oks.length) box.appendChild(el('div',{class:'rx-qb-a jp'},[ el('span',{class:'rx-qb-al',text:t('rxQbAns')}), el('div',{},oks.map(function(o){ return el('p',{text:String(o.text||'')}); })) ])); } // 正解の選択肢：下の学習項目がそのまま正解とは限らない（清单 268）
  x.ids.forEach(function(pid){ const p=ix.props[pid].prop, card=rxHomeOf(pid), hide=rxExamPending(pid), kk=(typeof rxExamK==='function')?rxExamK(p):null; // 学習項目は全文の行：考試行を露す（S6 12-06：要点・練習と同じく「比較」の钮は付けない）。本拠のカードへ（練習の根拠と同じ：S6 12-04）。途中で終えて、まだ答えていない題も同じ項目を使うときは字を出さずリンクだけ（練習の解説と同じ：rxWhyProps）
    box.appendChild(el('div',{class:'rx-gap'},[ hide?null:rxPropLine(p,{noTriple:true}), kk && !hide?(kk.differs?rxKimBox(p,false,{}):rxTriExamLine(p)):null,
      card?el('button',{class:'rx-tri-go jp',onclick:function(){ rxGoWhy(card,pid); }},rxSeeCardKids(card)):null ].filter(Boolean))); });
  return box; }
function rxFirstOk(R){ // この一轮に、今日はじめて自信を持って正解して、明日また出る項目があるか（あれば点数の下に一行：清单 238）
  const td=rxToday(), ps=(lsGet(nk('rx:sched'),null)||{}).props||{}, can=RX.dailyCan(App.rx.ix);
  return R.items.some(function(it){ return it.st.done && (it.props||[]).some(function(p){ const s=ps[p]; return !!s && !s.mastered && s.streak===1 && s.lastOkDay===td && can(p); }); }); }
function rxRunEnd(){ // 結果：一轮に一枚。解き直し・「問題を見る」はこの上に積み、戻るとここへ（清单 173）
  App._rxVb=null; rxPickBarSet(null); rxRedoClose(); const up=App.rxRun&&App.rxRun.back, own=up && (viewStack[viewStack.length-1]||{}).key==='rx-redo'; if(up && !own){ rxClearTimer(); App.rxRun=up; } // own：上に積んだ一轮の結果。そこから戻ってきたら、下の結果の一轮に
  const R=App.rxRun, ix=App.rx.ix; if(!R){ goHome(); return; }
  registerFrame(rxRunEnd,own?'rx-redo':'rx-run');
  rxClearTimer(); R.review=null; R.pos=R.items.length; // 結果に「いまの題」は無い：途中で終えた題も「まだ答えていない題」として数える（rxExamPending・見直しも同じ。続きから解くときは押した所で置き直す）
  const daily=R.kind==='daily', done=R.items.filter(function(it){ return it.st.done; }), part=done.filter(function(it){ return it.st.self==='part'; }).length, ok=done.filter(function(it){ return it.st.ok; }).length-part, left=(daily||R.blind)?0:R.items.length-done.length;
  const miss=done.filter(function(it){ return !it.st.ok; }), wrong=miss.filter(function(it){ return !it.st.fixed; });
  const kids=[ sectionHead(t(R.titleKey),function(){ if(!R.back) App.rxRun=null; goBack(); }),
    R.timedOut?el('p',{class:'rx-hint jp',text:t('rxTimeUp')}):null,
    el('p',{class:'rx-score jp',text:t(left?'rxScoreLeft':'rxScore').replace('{n}',ok).replace('{m}',done.length)}),
    part?el('p',{class:'rx-res-n jp',text:t('rxSelfPart')+'　'+tf('rxQCount',{n:part})}):null, // 「一部書けた」は正解に数えず、別に
    left?el('p',{class:'rx-res-n jp',text:tf('rxResDone',{a:R.items.length,b:done.length})}):null,
    R.redone?el('p',{class:'rx-res-n rx-res-redo jp',text:tf('rxResRedo',{a:miss.length,b:miss.length-wrong.length})}):null,
    rxFirstOk(R)?rxSay('p','rx-hint rx-res-first jp','rxResFirst'):null ].filter(Boolean);
  if(!daily){ // 次の一歩（U-47）：途中で終えたなら続き／間違えた題だけ解き直す／全問正解ならもう一轮・回のページへ。今日のおさらいは「次の一轮」だけ
    const acts=el('div',{class:'rx-res-acts'}), btn=function(attrs){ attrs.class='btn'+(acts.firstChild?' ghost':''); acts.appendChild(el('button',attrs)); }; // 塗りの钮は先頭の一つだけ
    if(left) btn({'data-res-cont':'1',text:tf('rxResCont',{n:left}),onclick:rxW(function(){ R.pos=R.items.map(function(it){ return !!it.st.done; }).indexOf(false); rxStep=true; rxTopDraw(rxRunRender); })});
    if(wrong.length) btn({'data-res-redo':'1',text:tf('rxRetryWrong',{n:wrong.length}),onclick:function(){ rxRedo(wrong); }});
    if(R.remake && ((!wrong.length && !left) || R.next!=null)) btn({'data-res-next':'1',text:R.next?tf('rxNextRound',{n:R.next}):t('again'),onclick:function(){ rxRun(R.titleKey,R.remake(),R.lecId,{remake:R.remake,from:R.from,next:R.next}); }}); // 全範囲は一轮に一部しか出ないので、間違えた題があっても次の一轮へ進める（S6 12-24）
    const src=R.remake?(R.lecId?ix.lecById[R.lecId]:ix.lectures):null; if(src && rxModesFor(src).filter(function(m){ return !m.locked; }).length>1) btn({'data-res-other':'1',text:t('rxOtherPrac'),onclick:function(){ rxModeSheet(src,{from:R.from}); }}); // 種類を替えて続ける入口（清单 238）。来た所は引き継ぐ
    if(R.lecId || R.from==='home'){ btn({'data-res-back':R.from||'lec',text:t(R.from==='home'?'rxGoHome':'rxBackToLec'),onclick:function(){ App.rxRun=null; goBack(); }}); acts.lastChild.className='btn ghost'; } // 首页から直接始めた練習（期末模試＝lecId なし も）は goBack で首页に戻るので文言も「ホームへ戻る」（Q-074・CR433-36）
    if(acts.firstChild) kids.push(acts);
  }
  if(daily){ // U-89: 一轮（20 件）で今日の分が終わったとは限らない。いまの予定で数え直して、残りがあれば次の一轮へ
    const rest=rxQueue().list.length;
    if(rest) kids.push(el('div',{class:'rx-left'},[ el('p',{class:'rx-hint jp',text:tf('rxReviewLeft',{n:rest})}),
      el('button',{class:'btn rx-review-more',text:t('rxReviewMore'),onclick:function(){ rxReviewRun(R.back); }}) /* 012 第15批 K-33：動作の言葉に */ ]));
    else kids.push(el('div',{class:'rx-left rx-review-done'},[ el('p',{class:'rx-hint jp',text:t('rxReviewDone')}), // 残りが無い：分数の一行だけで画面が空だった（S8 persona 第二批）→ 終わった一言と次の一歩（ホームへ）
      el('button',{class:'btn rx-go-home',text:t('rxGoHome'),onclick:function(){ App.rxRun=null; goHome(); }}) ]));
  }
  if(R.blind && R.graded){ // 期末模試：一題ずつの結果（題号の順）。押すとその題の判定と解説へ
    kids.push(el('h2',{class:'rx-bh jp',text:t('examOverview')}));
    kids.push(el('div',{class:'rx-bl-res'},R.items.map(function(it,i){ const st=it.st;
      return el('button',{class:'srow rx-bl-row','data-i':String(i),onclick:function(){ rxReviewGo(i); }},[
        el('span',{class:'rx-bl-n mono',text:String(i+1)}),
        el('span',{class:'rx-vb-v '+(st.ok?'ok':'no'),text:st.ok?t('rxRight'):st.blank?t('examOvTodo'):t('rxMissed')}),
        el('span',{class:'sr-m jp',text:snippet(it.q.stem||'',[],48)}) ]); })));
  }
  const rows=R.items.map(function(it,i){ return {it:it,i:i,ids:rxItemGaps(it)}; }).filter(function(x){ return x.it.st.done && (!x.it.st.ok || x.it.st.unsure); });
  if(rows.length){ // 見直したい学習項目：題ごとの塊（どの題で・なぜ出ているのかが分からなかった：清单 173）
    kids.push(el('h2',{class:'rx-bh jp',text:t('rxShaky')}));
    const all=[]; rows.forEach(function(x){ x.ids.forEach(function(p){ if(all.indexOf(p)<0) all.push(p); }); });
    if(!daily && all.length){ const q=rxQueue().list; if(all.every(function(p){ return q.indexOf(p)>=0; })) kids.push(el('button',{class:'rx-res-in rx-tri-go jp',text:t(all.length>1?'rxResInAll':'rxResInOne'),onclick:function(){ rxTopDraw(function(){ rxReviewRun(R); }); }})); } // 下に並ぶ項目がいま全部「今日のおさらい」に入っているときだけ（解き直して正解した項目は明日へ移る・出せない項目もある：S6 12-27）
    const mixed=R.lecId==null; let cur=null; if(mixed){ const at={}; ix.lectures.forEach(function(L,i){ at[L.id]=i; }); rows.forEach(function(x){ x.lec=rxItemLec(x.it); x.k=x.lec in at?at[x.lec]:1e6; }); rows.sort(function(a,b){ return a.k-b.k || a.i-b.i; }); } // いくつもの回をまぜた練習（全範囲・今日のおさらい・期末の模擬試験）：回の順に並べ、回が変わる所に回の名を小さく一行（S6 12-24）
    rows.forEach(function(x){ const L=mixed&&x.lec!==cur?ix.lecById[cur=x.lec]:null;
      if(L) kids.push(rxGapLec(L,'h3'));
      kids.push(rxQBlock(x,mixed?'h4':'h3')); });
  }
  setView(el('div',{class:'rx-run rbody'},kids));
}

/* 文の中の誤り箇所を強調（wrong が文の部分文字列のとき） */
function rxWrongSpansOf(v){ // 錯処の区間：wrong（出題時に改変した所）＋wrong_alt（対調型のもう一方：直しても正しい文になる所。S3 が逐条標注、Q-031(a)）。RX.wrongSpans（s1/q031）が無い底では wrong だけ
  if(!v) return [];
  if(typeof RX!=='undefined' && typeof RX.wrongSpans==='function') return RX.wrongSpans(v);
  const t=v.text||'', w=v.wrong||'', i=w?t.indexOf(w):-1; return i>=0?[{s:i,e:i+w.length,kind:'wrong'}]:[];
}
function rxMarkNode(kind,pair,text,noLabel){ // noLabel：同じ区間が選んだ片段の境で割れた 2 片目以降（札は区間の先頭だけ：CR433-38b 必修 1） // 一つの印：見た目は wrong も alt も同じ（S6 12-04 U16。以前は実線／点線）。読み上げには見えない短い札を先に（WCAG 1.3.1：CR433-38 必修 6・快審第五十一批）：一箇所だけ＝「誤りの箇所、」、二箇所並ぶ（対調型）＝実線「下で直してある方」／点線「下では直していない方」（下の「正しくは」は実線の方を直す）
  const key=pair?(kind==='alt'?'rxMarkAltSr':'rxMarkWrongPairSr'):'rxMarkWrongSr';
  return el('mark',{class:'rx-wrong'+(kind==='alt'?' rx-wrong-alt':'')},(noLabel?[]:[ el('span',{class:'rx-srx',text:t(key)}) ]).concat([ rxTxt(text) ]));
}
function rxMarkSpans(text,spans){ // 複数の区間に印：wrong は従来の mark.rx-wrong、alt は mark.rx-wrong.rx-wrong-alt（見た目は同じ、読み上げの札だけ違う）。重なりは wrong 優先（先に並べて後ろを飛ばす）
  const ss=(Array.isArray(spans)?spans:[]).filter(function(x){ return x && x.s>=0 && x.e>x.s && x.e<=text.length; }).sort(function(a,b){ return (a.s-b.s) || ((a.kind==='wrong'?0:1)-(b.kind==='wrong'?0:1)); });
  if(!ss.length) return el('span',{class:'jp',text:text});
  const out=el('span',{class:'jp'}), pair=ss.some(function(x){ return x.kind==='alt'; }); let pos=0;
  ss.forEach(function(x){ if(x.s<pos) return; if(x.s>pos) out.appendChild(rxTxt(text.slice(pos,x.s))); out.appendChild(rxMarkNode(x.kind,pair,text.slice(x.s,x.e))); pos=x.e; });
  if(pos<text.length) out.appendChild(rxTxt(text.slice(pos)));
  return out;
}
function rxMarkWrong2(text,spans,a,b){ // 選んだ片段 [a,b) を淡い枠で、その中の錯処（wrong／alt の区間）を mark で：片段（助詞・句読点で切った選べる単位）と錯処（改変した語）が一致しないことを見せる（S8 persona・Codex 両方が指摘）。判定は従来どおり「重なれば正」。第二引数は区間の配列（文字列は受けない：CR433-38 必修 7）
  const ss=(Array.isArray(spans)?spans:[]).filter(function(x){ return x && x.s>=0 && x.e>x.s && x.e<=text.length; }).sort(function(p,q){ return (p.s-q.s) || ((p.kind==='wrong'?0:1)-(q.kind==='wrong'?0:1)); });
  if(!ss.length || a==null || b==null || a>=b) return rxMarkSpans(text,ss);
  const pts=[0,a,b,text.length].concat(ss.reduce(function(acc,x){ return acc.concat([x.s,x.e]); },[])).filter(function(x,i,arr){ return x>=0 && x<=text.length && arr.indexOf(x)===i; }).sort(function(x,y){ return x-y; });
  const spanAt=function(x,y){ return ss.filter(function(q){ return x>=q.s && y<=q.e; })[0]||null; }, pair=ss.some(function(q){ return q.kind==='alt'; });
  const top=[], pick=el('span',{class:'rx-seg-pick'});
  for(let i=0;i+1<pts.length;i++){ const x=pts[i], y=pts[i+1]; if(y<=x) continue; const piece=text.slice(x,y), sp=spanAt(x,y);
    const n=sp?rxMarkNode(sp.kind,pair,piece,x!==sp.s):rxTxt(piece); // 一つの区間が片段の境で割れても読み上げの札は先頭の小片だけ（二度読まれていた：CR433-38b 必修 1）
    if(x>=a && y<=b) pick.appendChild(n); else { if(x>=b && pick.childNodes.length && top.indexOf(pick)<0) top.push(pick); top.push(n); } }
  if(pick.childNodes.length && top.indexOf(pick)<0) top.push(pick);
  return el('span',{class:'jp'},top);
}
function rxSeeCardText(card){ const c=App.rx.ix.cards[card], ti=c&&c.card&&c.card.title; return ti?tf('rxSeeCardN',{c:ti}):t('rxSeeCard'); } // 根拠の行き先をカード名で（読整屏第 10 条：「根拠」が何か分からない）。名前が無ければ従来の一句
function rxSeeCardKids(card){ // 「」ごとのカード名で一塊、決まり文句で一塊：折るのは二つの間で、カード名が一行に入らないときだけ名の中で折る（清单 102：名の終わりの一、二字だけが次の行に落ちていた）。文は rxSeeCardText と同じ一句
  const c=App.rx.ix.cards[card], ti=c&&c.card&&c.card.title; if(!ti) return [t('rxSeeCard')];
  const s=String(t('rxSeeCardN')), i=s.indexOf('{c}'); if(i<0) return [rxSeeCardText(card)];
  const a=s.slice(0,i), b=s.slice(i+3), o=/[「『]$/.test(a)?1:0, c2=/^[」』]/.test(b)?1:0, nb=function(x){ return x?el('span',{class:'rx-nb',text:x}):null; };
  let nt=a.slice(a.length-o)+ti+b.slice(0,c2); const tl=b.length>c2?null:/[^\s、。，・：「」『』（）][、。，・：][^\s、。，・：「」『』（）]{1,2}[」』]?$/.exec(nt); if(tl) nt=nt.slice(0,tl.index); // 名で終わる言い方（中国語）：最後の「、」の後ろが二字以下なら、前の一段と一緒に折る（「意欲」」だけが次の行に落ちた：头一批の精神第1回）
  const nm=nt.split(/(（[^（）]{1,10}）(?:[ぁ-ん]{1,3}[」』]?$|[」』])?|[A-Za-z0-9]+[〜～][A-Za-z0-9]+)/).filter(Boolean).map(function(x,k,v){ return v.length>1 && /^（[^（）]{1,10}）[ぁ-ん]{0,3}[」』]?$|^[A-Za-z0-9]+[〜～][A-Za-z0-9]+$/.test(x)?[nb(x)]:rxPhraseKids(x,true); }).concat(tl?[(/[、。，・：」』）]$/.test(nt)?[el('wbr')]:[]).concat(nb(tl[0]))]:[]).reduce(function(o,x){ return o.concat(x); },[]); // 名の中で折るときも、短い「（…）」と「A〜D」は割らない（WebKit は keep-all でも「（」の直後で折る）。「」」「、」は行の頭に来ない（rxKinsoku：清单 136）
  if(a.length===o && nm[0] && nm[0].nodeName==='WBR') nm.shift(); // 文の一番初めに折り所を置かない：名が一行に入らないと、一字目の前で折れて空の一行ができた（Chromium 320）
  if(b.length===c2) for(let k=nm.length-1,n=0;k>=0 && n<4;k--){ if(nm[k] && nm[k].nodeName==='WBR') nm.splice(k,1); else n+=(typeof nm[k]==='string'?nm[k]:nm[k].textContent).length; } // 名で終わる言い方では、終わりの一、二字だけを次の行に置かない（「蜂の／巣」」）
  return [nb(a.slice(0,a.length-o)), a.length>o?el('wbr'):null, el('span',{class:'rx-nm'},nm), nb(b.slice(c2))].filter(Boolean); } // 決まり文句の後ろに折り所を書いておく：WebKit は keep-all だと「「」の手前で折らず、終わりの一字を割った
function rxItemPropIds(it){ // その題が使う命題（変種は元の命題へ）＝答えたあとに画面に出る命題：○×・訂正・症状/表は it.props、選択題は各肢の prop・variant と、解説を支える why_props（清单 75 ①：後の題の解説になる命題を先に見せない）
  const ix=App.rx.ix, out=(it&&it.props||[]).slice(); const q=it&&it.q;
  if(q) (q.options||[]).forEach(function(o){ if(!o) return; if(o.prop) out.push(o.prop); (o.why_props||[]).forEach(function(p){ out.push(p); }); const ve=o.variant && ix.variants[o.variant]; if(ve) out.push(ve.prop); });
  return out; }
function rxExamPending(propId){ // この回の演習で、まだ答えていない別の題が同じ命題（変種を含む）を使っている：答後の考試行（両側の答え方）を出すとその題の答えが見える（CR4333-9 #1）
  const R=App.rxRun; if(!R || !R.items) return false;
  const cur=R.items[R.pos], left=function(it){ return it!==cur && !(it.st && it.st.done) && rxItemPropIds(it).indexOf(propId)>=0; }; return R.items.some(left) || !!(R.parent && R.parent.items.some(left)) || !!(R.back && R.back.items.some(left)); } // 解き直し中は、この一轮の残りと、元の一轮の残り（続きから解く題）の両方
function rxWrongCardLink(ix,o){ // 誤肢：この肢が書き換えた学習項目（変種の元の命題、無ければ肢の命題）の本拠のカードへのリンクだけ。カードが無ければ出さない
  if(!o) return null; const ve=o.variant&&ix.variants[o.variant], pid=(ve&&ve.prop)||o.prop; if(!pid || !ix.props[pid]) return null;
  const card=rxHomeOf(pid); if(!card || !ix.cards[card]) return null;
  return el('div',{class:'rx-wcl'},[ el('button',{class:'rx-tri-go jp',onclick:function(){ rxGoWhy(card,pid); }},rxSeeCardKids(card)) ]); }
function rxBasisGroup(ix,propId,shown,whyIds){ // 正肢の解説の根拠（清单 104）：上の解説がその学習項目の文そのものなら、「「…」のカードで確かめる」だけを解説のすぐ下に → 小見出し「根拠となる学習項目」一つ → 学習項目（どれも同じ形：rxPropRef）。文が一つも無ければ見出しは出さない。根拠と同じ命題は why_props から外す（S6 12-04 复选与截断设计单 v1 乙 a′）
  const ev=rxEvidence(propId,shown,true), row=!!ev&&ev.classList.contains('rx-ev-p'), had={}; if(ev){ const c=rxHomeOf(propId); if(c) had[c]=1; }
  const wp=rxWhyProps(ix,(whyIds||[]).filter(function(id){ return id!==propId; }),had,shown);
  if(!ev && !wp) return null;
  const wh=wp&&wp.querySelector('.rx-why-props-h'); if(wh) wh.remove();
  const h=(row||wh)?el('div',{class:'rx-why-props-h jp',text:t('rxWhyProps')}):null;
  return el('div',{class:'rx-basis-g'},[ row?null:ev, h, row?ev:null, wp ].filter(Boolean)); }
function rxEvidence(propId,shown,bare){ // 根拠：学習項目を一条（rxPropRef：★・全文・考試行・「カードで見る」。返回で作答現場へ）、その上に小見出し。shown＝すでに画面に出ている文（陳述・「正しくは」）：同じ文なら繰り返さず、カード名入りのリンクだけ（Codex 評判 2/2：解説が題文を逐字で繰り返す）。bare＝小見出しは呼び手が出す
  const e=App.rx.ix.props[propId]; if(!e) return null;
  const card=rxHomeOf(propId); // 本拠のカード（↗・検索と同じ一枚：S6 12-04。以前は回の順で最初に挂かるカード＝表に落ちることがあった）
  const dup=rxSaid(e.prop,shown); // S6 12-04（S2 処理単第 42 条）：「正しくは」が命題の整句＋理由の一文のとき、根拠で同じ一文を繰り返さない
  const kk=(typeof rxExamK==='function' && !rxExamPending(propId))?rxExamK(e.prop):null, kx=kk?(kk.differs?rxKimBox(e.prop,false,{}):rxTriExamLine(e.prop)):null; if(kx) kx.classList.add('rx-ev-x'); // 期末照講義：考試行の整組（S6・S2 11-21：練習の ○ の文は標準側が多く、期末の答え方はここでしか学べない）
  if(dup){ if(!card && !kx) return null; // 本文が題文と同じでカードも無いときも、考試行があればそれだけは出す（CR4333-9 #3）
    return el('div',{class:'rx-ev'},[ kx, card?el('button',{class:'rx-tri-go jp',onclick:function(){ rxGoWhy(card,propId); }},rxSeeCardKids(card)):null ].filter(Boolean)); } // 小見出しは出さない：項目の無い見出しになる（S6 12-04 U6：p092-v1 はリンクだけ）。行定位：滚動も焦点もその命題の行へ（CR433-38 必修 2）
  const row=rxPropRef(e.prop,kx); row.querySelector('.rx-pt').classList.add('rx-ev-t');
  return el('div',{class:'rx-ev rx-ev-p'},[ bare?null:el('div',{class:'rx-why-props-h rx-ev-lb jp',text:t('rxBasis')}), row ].filter(Boolean));
}

/* ---------- 命題○× ---------- */
function rxBuildTF(Lc){ // Lc＝一つの回または回の配列。一轮 N＝min(上限, 命題数) 句。誤句の数 K は Bin(N,½)（毎轮ばらつく；全条に誤文のある回は従来と同じ分布）。
  // 出す順（rxDrawOrder）に並べた列の先頭から、誤文のある項目を K 条誤句に、残りの枠は他の項目を正句に（一轮に同じ項目は一度）。誤文のある項目が K に足りなければある分だけ誤句に、残りは正句。
  // 従来は全項目から 20 条を均一に引き、誤文のある項目だけ半分の確率で誤句にしていたので、誤文の少ない回は誤句が 1〜4 句しか出ず ○ だけで八九割取れた（S6 12-06）
  const Ls=Array.isArray(Lc)?Lc.filter(function(L){ return !RX.qnone(L) && !RX.nowrong(L); }):[Lc];
  const ps=rxDrawOrder(Ls.reduce(function(a,L){ return a.concat(RX.practiceProps(L)); },[])), N=Math.min(RX_CAP.tf,ps.length); // no_practice のカードの命題は正句にも誤句にも出さない（S1 設計 v1）
  // 期末と国試で答えの違う命題（RX.examSplit）は正句に出さず、誤文だけ（S2・S6 12-23：命題の文は片方の試験の答えなので、もう片方のとおりに答えると誤答になる）。正句が足りないときはその誤文で埋め、一轮の句数は N のまま
  const wv=RX.wrongOnes, rec=rxSchedProps(), done=function(p){ return !!rec[p.id]; };
  let K=0; for(let i=0;i<N;i++){ if(App.rng()<0.5) K++; }
  const pick=ps.filter(function(p){ return wv(p).length; }).slice(0,K), used={}; pick.forEach(function(p){ used[p.id]=1; });
  const rest=ps.filter(function(p){ return !used[p.id] && !RX.examSplit(p); }), need=N-pick.length;
  // 誤文を作れる項目は半分も無く、先に一巡する。そのままだと誤句は答えたことのある項目、正句は初めての項目に分かれ、「見覚えがあれば ×」で八割近く当たる。誤句に答えた項目が混じる割合の半分だけ、正句にも答えた項目を入れる（設計単 79・80 三-2）
  const old=rest.filter(done), fresh=rest.filter(function(p){ return !done(p); }), o=pick.length?Math.min(old.length,Math.round(need*pick.filter(done).length/pick.length/2)):0;
  const tru=old.slice(0,o).concat(fresh.slice(0,need-o)); if(tru.length<need) old.slice(o,o+need-tru.length).forEach(function(p){ tru.push(p); });
  if(tru.length<need) ps.filter(function(p){ return !used[p.id] && RX.examSplit(p); }).slice(0,need-tru.length).forEach(function(p){ pick.push(p); }); // 誤文も無いものは practiceProps に無い
  return rxShuffle(pick.map(function(p){ const vs=wv(p); return rxTFItem(p,vs[Math.floor(App.rng()*vs.length)]); }).concat(tru.map(function(p){ return rxTFItem(p,null); })));
}
/* 文を句読点と主な助詞の後ろで区切る（誤り箇所を選ばせる単位。区切り方は誤り位置に依存しない） */
function rxSegments(text){ // 正規表現の後読みは旧 Safari で構文エラーになるため使わない
  const PUNCT='、。，,・（）「」『』', PART='はがをにでともへや', out=[]; let cur='';
  for(let i=0;i<text.length;i++){
    const ch=text[i], nx=text[i+1]||''; cur+=ch;
    const kanjiOrKata=/[一-鿿゠-ヿ]/.test(nx);
    if(PUNCT.indexOf(ch)>=0 || (PART.indexOf(ch)>=0 && kanjiOrKata && cur.length>1)){ out.push(cur); cur=''; }
  }
  if(cur) out.push(cur);
  return out.filter(function(x){ return x.trim(); });
}
function rxTfSay(st,truth){ // 答えた後の一文（快审第一百一十三批 14〜18）：正解・わからない＝この文に誤りがあるか無いか。不正解＝自分が何と答えたかも同じ文の中で。「不正解：この文は正しい」のように短い語を並べると、どちらの話か逆に読まれた（読整屏 11-18）
  const fact=t(truth?'rxTfTrue':'rxTfFalse'); if(st.dontKnow || st.ok) return fact;
  if(st.say===truth) return t('rxTfPartWhy'); // 誤りの文に × は合っていて、選んだ部分が違う（F6）
  return tf(truth?'rxTfSaidFalse':'rxTfSaidTrue',{a:t(truth?'rxSayFalse':'rxSayTrue')}); }
function rxTFItem(p,v){
  const it={kind:'tf',props:[p.id],say:v?v.text:p.text,truth:!v,st:{}}; // truth＝app が出題時に導いた真偽（変種を出せば誤り）。契約（R05）は課程データから独立に導いた真偽と突き合わせる（CR433-22）
  it.render=function(box,after){
    const text=v?v.text:p.text, st=it.st, truth=!v; // finish（函数声明会提升）里要用 truth，必须先于任何调用声明
    box.appendChild(rxCaseLec(it)); box.appendChild(rxTie(el('p',{class:'rx-stmt jp',text:text})));
    if(!st.done && !st.pickWhere){
      box.appendChild(el('div',{class:'rx-verdict-band rx-vb-empty','aria-hidden':'true'})); // ○× 答後も選択式と同じ A′（判定帯は題文の下）：答える前から同じ高さの空位（S6 11-18・読整屏第 10 条）
      box.appendChild(el('div',{class:'rx-tf'},[
        el('button',{class:'opt jp rx-tf-o',text:t('rxSayTrue'),onclick:rxW(function(){ finish(true,null); })}),
        el('button',{class:'opt jp rx-tf-x',text:t('rxSayFalse'),onclick:rxW(function(){ if(v && !RX.wrongSpans(v).some(function(x){ return x.kind==='wrong'; })){ try{ console.warn('rx: 誤り箇所（wrong）が誤述文に無い変体。× の時点で判分する', v.id); }catch(e){} finish(false,null); return; } // 卡口（CR433-37c）：選べる誤り箇所が無い変体は段を出さず、× の時点で真偽だけで判分・記録する（学生が押しても反応しない段に閉じ込めない）
          if(v){ st.pickWhere=true; box.innerHTML=''; it.render(box,after); rxGuard(box); } else finish(false,null); })})
      ]));
      box.appendChild(rxSay('p','rx-tf-hint jp','rxTfHint')); // 「×」のあとに誤り箇所を選ぶ一手があることを先に言う（S8 persona：予告が無いと×を避ける）。正しい文でも出す：出る・出ないが文の真偽で決まると答えが漏れる（QR31 で総指揮が指摘）
      box.appendChild(rxAnswerAids(it,function(){ st.dontKnow=true; finish(null,null); }));
      return;
    }
    if(!st.done && st.pickWhere){ // ×と答えた：誤り箇所を選ぶ（まだ記録しない：わからない・自信なし・○×の選び直しもここで）
      box.appendChild(el('p',{class:'rx-hint jp',text:t('rxWhere')}));
      box.appendChild(el('div',{class:'rx-segs'},rxSegments(text).map(function(seg,i){
        return el('button',{class:'rx-seg jp',text:seg,onclick:rxW(function(){ finish(false,i); })}); })));
      box.appendChild(rxAnswerAids(it,function(){ st.dontKnow=true; finish(null,null); },[
        el('button',{class:'btn ghost sm jp rx-repick',text:t('rxRepick'),onclick:rxW(function(){ st.pickWhere=false; box.innerHTML=''; it.render(box,after); rxGuard(box); })}) ]));
      return;
    }
    // 揭示
    box.innerHTML=''; box.appendChild(rxCaseLec(it));
    const segR=(v && st.segIdx!=null)?(function(){ const segs=rxSegments(text); let at=0; for(let i=0;i<st.segIdx && i<segs.length;i++) at+=segs[i].length; return segs[st.segIdx]?[at,at+segs[st.segIdx].length]:null; })():null;
    const spans=rxWrongSpansOf(v); // Q-031(a)：wrong と wrong_alt の両方に印（同じ見た目）
    box.appendChild(rxTie(el('p',{class:'rx-stmt jp'},[ v?(segR?rxMarkWrong2(text,spans,segR[0],segR[1]):rxMarkSpans(text,spans)):el('span',{class:'jp',text:text}) ])));
    // 判定帯は「正解」「不正解」だけ、その下に一文：この文は正しいか・自分は何と答えたか（清单 19・21・25・175、S6 12-27）。○× の钮は答えたら画かない（灰色のまま残すとまだ押せるように見え、「正解」と「正答」が並んで読めなかった）
    const say=rxTfSay(st,truth), daily=rxDailyIn(it), spoken=[say, daily?rxDailySay(it):null];
    box.appendChild(st.dontKnow?rxDkBand(spoken):el('div',{class:'rx-verdict-band',role:'status'},[ el('span',{class:'rx-vb-v '+(st.ok?'ok':'no'),text:st.ok?t('rxRight'):t('rxMissed')}), rxBandSay(spoken) ]));
    box.appendChild(App.lang==='zh'?el('p',{class:'rx-tf-say jp','aria-hidden':'true',text:say}):el('p',{class:'rx-tf-say jp rx-bwd','aria-hidden':'true'},rxPhraseKids(say))); if(daily) box.appendChild(rxDailyNote(it));
    if(v && st.hit==='alt') box.appendChild(el('p',{class:'rx-alt-note jp',role:'note',text:t('rxAltHit')})); // もう一方（wrong_alt）を選んで正解：そこを直しても正しい文になる、と一言（Q-031(a)）
    if(v){ // 解説（正しくは・根拠）は判定の一文のすぐ下から
      box.appendChild(rxTie(el('div',{class:'rx-var-c jp'},[ el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), rxTxt(v.correct||'') ])));
      // 篡改型の名（間違えやすい点：…）は出さない：内部の分類を学生面に出さない（11-22 定・S6 12-04）
    }
    const ev=rxEvidence(p.id,[text, v&&v.correct]); if(ev) box.appendChild(ev);
    function finish(sayTrue,segIdx){ // sayTrue: true=○, false=×, null=わからない
      if(!canWrite()) return; // 判分の直前にもう一度（CR-01）
      st.say=(typeof sayTrue==='boolean')?sayTrue:null; // 自分の答え（判定の一文に出す）
      let ok=false, hit=null;
      if(sayTrue===true) ok=truth;
      else if(sayTrue===false){
        if(truth) ok=false;
        else if(segIdx==null) ok=true; // 誤述文に × で、誤り箇所を選ばずに判分（× ボタンの卡口から来る：wrong が誤述文に無い変体。CR433-37c）
        else { const sp=RX.wrongSpans(v); // 出題側 rxBuildTF・rxReviewRun の v.text && v.wrong の絞り込みが第二の防線
               const segs=rxSegments(text); let at=0; for(let i=0;i<segIdx;i++) at+=segs[i].length;
               const s1=at+segs[segIdx].length; // 所選の段が錯処（wrong・対調型のもう一方 wrong_alt）のどれかに重なれば正（Q-031(a)）。wrong が先に並ぶので両方に重なれば wrong
               hit=sp.filter(function(x){ return at<x.e && s1>x.s; })[0]||null;
               ok=!!hit; }
      }
      st.hit=hit?hit.kind:null; st.hitSpan=hit?[hit.s,hit.e]:null; // 表示用（S6：alt なら両方に印）。毎回置き直す：記録に失敗して答え直しても前の値を残さない
      if(!rxRecord({mode:'tf',props:[p.id],ok:ok,unsure:!!st.unsure,tamper:v?v.tamper:null,concepts:p.concepts||[]})){ st.dontKnow=false; rxNotSaved(); return; } // 保存できなければ待答のまま（CR-07）
      st.done=true; st.ok=ok; st.pickWhere=false; st.segIdx=(sayTrue===false && segIdx!=null)?segIdx:null;
      box.innerHTML=''; it.render(box,after); after();
    }
  };
  return it;
}

/* ---------- 選択（本番形・実力判定）・国試形 ---------- */
// 選択肢の字母（表示順 k＝0 から A・B・…）。肢の数の上限は 9（数字キー 1〜9 と course_kit の数据规格が保証）。以前は 'ABCDEF' の表で、7 肢目からが空になっていた（精神第5回小テストが 8 肢）
function rxPickBand(it,q,submit,box){ // 複選の答える前の帯（S6 12-04 复选设计单 v1 甲(2)）：選んだ数で字が変わる。満ちたら右に「答え合わせ」（判定後の「次へ」と同じ場所・同じ 44px）。帯の高さは答える前後で同じ（A′）
  const st=it.st, n=q.select||1, k=st.picked.length, full=k>=n, flash=st.full && Date.now()-st.full<1500;
  const msg=flash?tf('rxPickMax',{n:n}):(k===0?t('rxPickN').replace('{n}',n):(full?tf('rxPickedAll',{n:n}):tf('rxPickLeft',{k:n-k})));
  const hint=el('span',{class:'rx-hint rx-vb-hint jp',role:'status',text:msg});
  if(flash) setTimeout(function(){ if(hint.isConnected && st.full && Date.now()-st.full>=1450){ st.full=0; hint.textContent=tf(full?'rxPickedAll':'rxPickLeft',full?{n:n}:{k:n-k}); } },1500); // 1.5 秒で元の字へ
  const kids=[hint]; if(full) kids.push(el('button',{class:'btn rx-ans-go jp',text:t('rxCheckAns'),onclick:rxW(function(){ submit(); })}));
  const bar=el('div',{class:'rx-verdict-band rx-vb-pick rx-vb-pickbar'+(full?' rx-vb-full':'')},kids); // 判定前の帯は画面の下端に固定（S6 12-06：選ぶ間ずっと見え、「答え合わせ」に指が届く。判定後の固定行の下端版と同じ場所・同じ 44px＋--sab）
  rxPickBarSet(bar,box);
  return el('div',{class:'rx-verdict-band rx-vb-empty rx-vb-hold','aria-hidden':'true'}); } // 流れの中の帯の場所は空けておく（高さ同じ：判定後の結果はここに出る、肢は動かない）
let rxPickBarNow=null; // いちばん新しい帯（無ければ null）
function rxPickBarSet(bar,box,again){ if(!again) rxPickBarNow=bar; else if(rxPickBarNow!==bar) return; /* 一コマ待つあいだに別の帯に替わった・外された：古い帯は付けない（新しい帯を消してしまう） */ [].forEach.call(document.querySelectorAll('.rx-vb-pickbar'),function(b){ if(b!==bar) b.remove(); }); const run=bar?(box.isConnected?box.closest('.rx-run'):null):document.querySelector('#view .rx-run');
  if(bar && !run){ if(!again) requestAnimationFrame(function(){ rxPickBarSet(bar,box,true); }); return; } // 初めて描くときは題の箱がまだ画面に無い：一コマ後、その箱のある .rx-run に付ける（画面にある .rx-run を探すと、二題目からは差し替わる前の題に付いて一緒に消えた：清单 91）
  if(run) run.classList.toggle('rx-picking',!!bar); if(bar && run && bar.parentNode!==run) run.appendChild(bar); } // 判定前の帯は一本だけ。null で外す（判定後・題の切替・練習の終わり）
function rxOptMk(k,q){ if(q && q.type==='kokushi') return (k>=0 && k<9)?String(k+1):''; return (k>=0 && k<26)?String.fromCharCode(65+k):''; } // 国試形は 1〜5（事例の人物 A・B・C と取り違えない・国家試験の選択肢も数字：S6 12-04）
function rxQItem(q){
  const it={kind:'q',q:q,props:[],sure:q.options.filter(function(o){ return o.correct && o.prop; }).map(function(o){ return o.prop; }),st:{order:RX.shuffledOrder(q.options.length,App.rng),picked:[]}}; // sure：どう答えても記録する学習項目＝正肢のもの（rxQEvents）
  q.options.forEach(function(o){ if(o.prop && it.props.indexOf(o.prop)<0) it.props.push(o.prop); });
  it.render=function(box,after){
    const st=it.st, ix=App.rx.ix; box.appendChild(rxCaseLec(it));
    RX.questionParts(q).forEach(function(part){ // 国試事例題＝事例→設問→選択肢
      if(part==='case') box.appendChild(rxTie(el('div',{class:'rx-case jp',text:q.case})));
      if(part==='stem'){ box.appendChild(el('p',{class:'rx-stem jp'},rxPhraseKids(q.stem||'',true)));
        if(st.done) rxPickBarSet(null); // 判定後は下端の判定前の帯を外す（結果は流れの帯に：S6 12-06 甲）
        box.appendChild(st.done?rxVerdictBand(it,q):((q.select||1)>1?rxPickBand(it,q,submit,box):el('div',{class:'rx-verdict-band rx-vb-empty','aria-hidden':'true'}))); // 011 E-6：選ぶ数の提示（「2 つ選んでください」）は答える前の空位の中に置く（別の一行にすると答えたあと肢の上に 47px 空く：010 #26） // 帳簿 阶段 3（Q-055 A′）：判定の帯は題文の直下。答える前から同じ高さの空位を置く＝題文・肢は動かない
        if(st.done && !st.picked.length && rxDailyIn(it)) box.appendChild(rxDailyNote(it)); } // 題文の組の中で一度だけ（組ごとに回る繰り返しの中にあり、事例のある題では三行出ていた：清单 90）
      if(part==='options'){
        const wrap=el('div',{class:'opts'+((q.select||1)>1 && !st.done?' rx-multi':'')+(q.polarity==='negative' && st.done?' rx-neg':'')}); // rx-neg：選錯句の答えた後（○× は文の正誤：S6 12-19 甲） // rx-multi：複選は選択中を期末模試と同じ見た目に（二重枠＋字母を塗る：S6 12-04 复选设计单 v1 甲(1)）
        st.order.forEach(function(oi,k){
          const o=q.options[oi];
          const picked=st.picked.indexOf(oi)>=0;
          const btn=el('button',{class:'opt jp'+(picked?' on':''),'aria-pressed':String(picked),'data-oi':String(oi)},[
            el('span',{class:'rx-opt-g'},[ el('span',{class:'mk',text:rxOptMk(k,q)}), rxTie(el('span',{text:o.text})) ]) ]); // 011 E-4・E-2：格子は内側の span に持たせる（button 自身を grid にすると WebKit は狭い幅で行の高さを取って肢の下に一行空き、Chromium は本文の列を 36px 狭く取って右に空条が出ていた）
          if(st.done){
            btn.disabled=true;
            rxMarkOpt(btn,!!o.correct,picked,q.polarity==='negative');
          } else btn.addEventListener('click',rxW(function(){ // 選ぶ数は題の select を超えない（CR-16：保存失敗のあと別の肢を押すと旧い肢と一緒に提出していた）
            const lim=q.select||1;
            if(lim===1) st.picked=[oi]; // 単選：押した肢に置き換えて提出（同じ肢をもう一度＝出し直し）
            else { const i=st.picked.indexOf(oi); if(i>=0) st.picked.splice(i,1); else if(st.picked.length<lim) st.picked.push(oi); else { st.full=Date.now(); } } // 複選：押すと選ぶ・もう一度で外す。満ちていれば何も入れ替えない（帯に「選べるのは n つまで」：S6 12-04 甲(2)。以前は最も古い選択を黙って挤り出していた）
            if(lim===1){ submit(); return; } // 単選は押した時点で判定（従来どおり）
            const had=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.opt'); box.innerHTML=''; it.render(box,after); // 複選は「答え合わせ」を押すまで判定しない（S6 12-04 甲(2)）
            if(had){ const nb=box.querySelector('.opts .opt[data-oi="'+oi+'"]'); if(nb) nb.focus({preventScroll:true}); } // 描き直しても焦点は押した肢に（鍵盤で続けて選べる）
          }));
          wrap.appendChild(btn);
        });
        box.appendChild(wrap);
      }
    });
    if(!st.done){
      box.appendChild(rxAnswerAids(it,function(){ st.picked=[]; st.dontKnow=true; submit(); }));
      return;
    }
    // 解説（理由・誤りの箇所・正しくは・改変の型・根拠）は押した肢の行の直下へ（A′：別の一覧で肢を繰り返さない）。押した肢より下の肢は解説の分だけ下がる（位移口径：題頭・押した肢とその上は 0）
    const wrap=box.querySelector('.opts'); // 解説を出す肢＝押した肢。間違えたとき・「わからない」のときは正解の肢も（CR432-1）
    const showOi=st.order.filter(function(oi){ return st.picked.indexOf(oi)>=0 || (!!q.options[oi].correct && !st.ok); });
    const mkDet=function(oi,k,head){ // 一肢の解説（自動で出す肢も、「ほかの肢の解説」で開く肢も同じ中身：Q-089 の根拠は正肢だけ）
      const f=RX.optionFeedback(ix,q,oi);
      const negA=q.polarity==='negative' && f.correct, nv=negA?ix.variants[(q.options[oi]||{}).variant]:null, nvv=nv?nv.variant:null; // 選錯句の答え＝誤りの文（S6 12-19 甲）：誤りの箇所・「正しくは」を誤肢と同じに。正しくは＝変体の correct、無ければ変体の元の命題の全文、それも無ければ「この文は誤り」だけ（字を作らない）
      const nfix=negA?((nvv&&nvv.correct)||((nv&&ix.props[nv.prop])?ix.props[nv.prop].prop.text:null)):null, nwrong=(negA && nvv && nvv.wrong && f.text.indexOf(nvv.wrong)>=0)?nvv.wrong:null;
      const bare=function(x){ return String(x||'').trim().replace(/。$/,''); }, why0=(f.correct && !negA)?((q.options[oi]||{}).why||null):null, why=(why0 && bare(why0)!==bare(f.text))?why0:null; // 理由が肢の文そのもの：すぐ上に同じ文があるので出さない（清单 123）
      const said=[f.text, why, negA?nfix:f.fix].filter(Boolean), wps=(f.propId && f.correct)?[]:((q.options[oi]||{}).why_props||[]), wpSaid=wps.filter(function(id){ return ix.props[id] && rxSaid(ix.props[id].prop,said); }); // 誤肢で、理由の中にもう書いてある学習項目：文は繰り返さず、リンクだけ理由の下に
      const wrongLink=(!f.correct)?rxWrongCardLink(ix,q.options[oi]):null, wv=ix.variants[(q.options[oi]||{}).variant], wHome={}; if(wrongLink) wHome[rxHomeOf((wv&&wv.prop)||(q.options[oi]||{}).prop)]=1;
      const ve=(!f.correct && f.wrong)?ix.variants[(q.options[oi]||{}).variant]:null, wsp0=ve?rxWrongSpansOf({text:f.text, wrong:f.wrong, wrong_alt:ve.variant.wrong_alt}):(nwrong?rxWrongSpansOf({text:f.text, wrong:nwrong, wrong_alt:nvv.wrong_alt}):[]); // 区間は肢の文で量る（wrong は肢の文に在ることを optionFeedback が確かめている）
      const wsp=q.type==='kokushi'?wsp0.map(function(x){ return Object.assign({},x,{kind:'wrong'}); }):wsp0; // 国試形の誤肢：下に「正しくは」が無いので、二つの印とも読み上げは「誤りの箇所、」（S6 12-06：「下で直してある方」が対応しない。新しい字は足さない）
      return el('div',{class:'rx-opt-d '+(q.polarity==='negative'?(f.correct?'no rx-neg-ad':'rx-neg-td'):(f.correct?'ok':'no')),'data-oi':String(oi)},[ // 選錯句：解説の地も文の正誤に合わせる（答え＝誤りの文は赤調、正しい文は地色のまま：S6 12-19 甲）
        head?el('div',{class:'rx-opt-dh jp',text:((f.correct && !negA)?tf('rxOptHeadOk',{mk:rxOptMk(k,q)}):tf('rxOptHeadMk',{mk:rxOptMk(k,q)}))}):null, // 押した肢より上の肢の解説（押した肢の解説の後ろに回す）：どの肢のかを頭に（正肢は「正解（A）の解説」。選錯句の答え＝誤りの文は「A の解説」：「正解」と書くと下の誤りの文が正しいように読める。S6 12-23・CR1220-2 F01）
        wsp.length?rxTie(el('div',{class:'rx-opt-w jp'},[ rxMarkSpans(f.text,wsp) ])):null, // 誤りの箇所に印（行の本文は動かさない）。対調型は wrong_alt にも（○× と同じ rxWrongSpansOf：S6 12-06 b）
        why?rxTie(el('div',{class:'rx-why jp',text:why})):null,
        rxWhyProps(ix,wps.filter(function(id){ return wpSaid.indexOf(id)<0; })), // 根拠になる命題（why_props）の短い参照（CX1-F04・4.3.3 #2）。正肢は下の根拠と一組にまとめる（rxBasisGroup）
        negA?(nfix?rxTie(el('div',{class:'rx-var-c jp'},[ el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), rxTxt(nfix) ])):el('div',{class:'rx-var-c rx-neg-false jp',text:t('rxNegFalse')})):
        f.fix?rxTie(el('div',{class:'rx-var-c jp'},[ q.type==='kokushi'?null:el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), rxTxt(f.fix) ].filter(Boolean))):null, // 国試形の誤肢に続くのは理由で、訂正した文ではない：「正しくは」を付けない（S6 12-04）
        null, // 篡改型の名は出さない（S6 12-04：内部の分類）
        rxWhyProps(ix,wpSaid,wHome,said),
        wrongLink, // 誤肢にも「「{c}」のカードで確かめる」だけ（命題の全文は出さない：Q-089。S6 12-04、R3 #55）
        (f.propId && f.correct)?rxBasisGroup(ix,f.propId,said,(q.options[oi]||{}).why_props):null // 根拠（S6 12-04 U5 a′：why_props と根拠を小見出し一つの一組に。同じ命題は一度だけ）（命題全文＋カードへ）は正肢だけ。誤肢に出すと、その命題全文が同じ回の他の題の答えを明かす（Q-089：S5 の答後表示の実測で泄底 16 対）。誤肢には 正しくは・誤りの印・篡改・why_props の引用が残る
      ].filter(Boolean));
    };
    const btnOf=function(oi){ return wrap&&wrap.querySelector('.opt[data-oi="'+oi+'"]'); };
    const last=st.picked.length?st.picked[st.picked.length-1]:null, kLast=(last===null || (q.select||1)>=2)?-1:st.order.indexOf(last); // A′（単選）：最後に押した肢とそれより上は動かさない。複選は「答え合わせ」で判定するので、どの肢の解説もその肢の直下・頭なし（S6 12-06）
    let after0=null; // 最後に押した肢の解説（上の肢の解説はその後ろへ）
    st.order.forEach(function(oi,k){ if(showOi.indexOf(oi)<0 || (kLast>=0 && k<kLast)) return; const b=btnOf(oi), d=mkDet(oi,k,false); if(!b || !d.childNodes.length) return; b.insertAdjacentElement('afterend',d); if(oi===last) after0=d; }); // 自分の肢の真下（12-04 読者 12：遠くにまとめない）
    let tail=after0||btnOf(last);
    st.order.forEach(function(oi,k){ if(showOi.indexOf(oi)<0 || !(kLast>=0 && k<kLast) || !tail) return; const d=mkDet(oi,k,true); if(!d.childNodes.length) return; tail.insertAdjacentElement('afterend',d); tail=d; }); // 上の肢（答え違いの正肢・複選の先の一肢）は押した肢の解説の後ろに、肢の記号つきで
    if(st.picked.length && rxDailyIn(it)){ // 「「今日のおさらい」に入れました」（清单 174）：押した肢があるときは、その肢の解説の終わりに。帯の下に置くと押した肢が一行分下がる（押した肢は動かさない）。複選は最初に解説の出る肢に
      let d=(kLast>=0)?after0:wrap.querySelector('.rx-opt-d'); if(!d){ const b=btnOf(last); if(b){ d=el('div',{class:'rx-opt-d '+(b.classList.contains('ok')?'ok':'no')}); b.insertAdjacentElement('afterend',d); } } if(d) d.appendChild(rxDailyNote(it)); }
    const rest=st.order.filter(function(oi){ return showOi.indexOf(oi)<0; });
    if(rest.length && wrap){ // 残りの肢：末尾の一つの钮でまとめて開く（逐肢の钮は押した肢より上に高さを足すので A′ に反する）
      const tog=el('button',{class:'rx-more-opts jp','aria-expanded':'false',text:tf('rxMoreOpts',{n:rest.length})});
      tog.addEventListener('click',function(){ const open=tog.getAttribute('aria-expanded')==='true', y0=tog.getBoundingClientRect().top; let first=null;
        if(open) wrap.querySelectorAll('.rx-opt-d.rx-more').forEach(function(d){ d.remove(); });
        else rest.forEach(function(oi){ const k=st.order.indexOf(oi), b=btnOf(oi), d=mkDet(oi,k,false); if(!b || !d.childNodes.length) return; d.classList.add('rx-more'); b.insertAdjacentElement('afterend',d); if(!first) first=b; });
        tog.setAttribute('aria-expanded',String(!open)); tog.textContent=open?tf('rxMoreOpts',{n:rest.length}):t('rxMoreOptsClose');
        const rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches, tb=rxTopEl(), vb=box.querySelector(':scope > .rx-verdict-band'), top=(tb?tb.getBoundingClientRect().bottom:0)+(vb?vb.getBoundingClientRect().height:0)+8; // 上に貼り付いた判定帯（滚動後の固定行）の下まで：iPhone 実機で開いた肢の頭が帯の下に隠れていた（12-04 模擬器）
        tog.focus({preventScroll:true}); // 焦点は钮に（先に置く：iOS では平滑滚動のあとに焦点を移すと滚動が途中で止まった）
        const want=function(){ return first?first.getBoundingClientRect().top-top:0; };
        if(!open && first){ const d0=want(); if(d0<0 || first.getBoundingClientRect().top>innerHeight-80){ window.scrollBy({top:d0,behavior:rm?'auto':'smooth'}); // 開いた：いちばん上の開いた肢を、上に貼り付く判定帯の下へ（WebKit は滚動锚定が無い：S6 12-04）
            setTimeout(function(){ const d1=want(); if(Math.abs(d1)>2) window.scrollBy({top:d1,behavior:'auto'}); },rm?0:500); } } // 平滑滚動が途中で切れたとき（iPhone 模擬器 12-04）の補正
        else if(open){ const d=tog.getBoundingClientRect().top-y0; if(Math.abs(d)>1) window.scrollBy({top:d,behavior:'auto'}); } }); // 閉じた：钮を押した位置に戻す
      wrap.appendChild(tog); }
    function submit(){
      const o0=box.querySelector('.opts'); st.optsY=o0?Math.round(o0.getBoundingClientRect().top+scrollY):null; // 答える前の選択肢の位置（文書座標）
      const multi=(q.select||1)>=2, pre=multi?{bandB:rxVisBandBottom(box), tops:{}}:null; // 複選：判定前の各肢の画面上の位置と、見えている帯の下端（判定後に最初の解説へ寄せるか決める：S6 12-06）
      if(pre) [].forEach.call(box.querySelectorAll('.opts .opt'),function(b){ pre.tops[b.getAttribute('data-oi')]=b.getBoundingClientRect().top; });
      if(!canWrite()) return; // 判分の直前にもう一度（CR-01）
      const judged=RX.judge(q,st.picked), evs=rxQEvents(q,st.picked,!!st.unsure,q.type,judged);
      if(evs.length && !rxRecord(evs)){ st.picked=[]; st.dontKnow=false; rxNotSaved(); box.innerHTML=''; it.render(box,after); return; } // 一題の全命題を一つの事務で。保存できなければ待答に戻す：選択も外す（N-D：残った選択に次の選択が足されて誤判定していた）
      st.done=true; st.ok=judged;
      box.innerHTML=''; it.render(box,after); after();
      if(pre) rxMultiLand(box,pre);
    }
  };
  return it;
}

/* 一題の作答 → 記録の事件（命題ごと）：正肢の命題は判定どおり、選んだ誤肢の命題は誤り。一題で同じ命題は一度だけ（複選の正肢二つが同じ命題に挂かる題で seen が二つ進んでいた）。
 * rxQItem（その場で判定）と期末模試の一括採点（rxBlindGrade）で共用 */
function rxQEvents(q,picked,unsure,mode,judged){
  const ix=App.rx.ix, props=[];
  q.options.forEach(function(o){ if(o.correct && o.prop) props.push({p:o.prop,ok:judged}); });
  picked.forEach(function(oi){ const o=q.options[oi]; if(o && !o.correct && o.prop) props.push({p:o.prop,ok:false}); });
  const one={}; props.forEach(function(x){ if(one[x.p]) one[x.p].ok=one[x.p].ok && x.ok; else one[x.p]=x; });
  return Object.keys(one).map(function(k){ return one[k]; }).map(function(x){ const pe=ix.props[x.p]; const o=q.options.filter(function(y){ return y.prop===x.p; })[0];
    const ve=o&&o.variant&&ix.variants[o.variant];
    return {mode:mode,props:[x.p],ok:x.ok,unsure:unsure,tamper:(!x.ok&&ve)?ve.variant.tamper:null,concepts:pe?pe.prop.concepts||[]:[]}; });
}

/* ---------- 期末の模擬試験：整場盲答（4.3.3 #11・FX1-06。行為規格は S1_4.3.3_計画 #11、総指揮 10-19 定 ②） ----------
 * 答えている間：判定・解説を出さない。選び直せる・前後に移れる・上の題号の並び（回答済み・未回答・自信がない）から跳べる。
 * 「採点する」→ 確認（未回答の数）→ 一度に判定。記録は一つの写入単元（rxSchedRecord に配列で渡す＝quotaAdmitted の一単元、mode＝'mock'）。未回答は不正解（時間切れと同じ）。
 * 時間切れ＝その時点の解答で自動提出。書き手でなくなった（(c)）＝全部捨てて何も記録しない（rxInterrupt）。提出の記録が書けなければ答えている状態に留まる（時間切れなら tuFail）。
 * 進度は保存しない：アプリの中で離れるときは確かめる（rxBlindGuard：見出しの戻る・ブランド・ブラウザの戻る・課の切替・talk の移動）。 */
function rxBlindActive(){ const R=App.rxRun; return !!(R && R.blind && !R.graded && !R.interrupted && !R.tuFail && App.course && App.course.id===R.cid); }
function rxBlindAsk(){ // 離れてよいか（Promise<boolean>）。期末模試の最中でなければすぐ true。やめると決まったら模試を捨てる（計時も止める）
  if(!rxBlindActive()) return Promise.resolve(true);
  const R=App.rxRun;
  return askConfirm(t('rxModeMock'),t('rxMockLeaveQ'),t('rxMockLeaveOk'),true,t('rxMockLeaveNo')).then(function(ok){
    if(ok && !(App.rxRun===R && rxBlindActive())) return false; // 確かめている間に交卷（時間切れ）した・別の模試になった：結果を消さない、ここに留まる（CR433-9 必修 3）
    if(ok){ rxClearTimer(); App.rxRun=null;
      const root=document.getElementById('modalRoot'); if(root) [].slice.call(root.children).forEach(function(m){ if(m.classList.contains('closing')) m.remove(); }); } // 閉じかけの確認框を先に外す：goBack は #modalRoot に子があると「浮層を閉じる」だけで画面を戻さない（PS29：ブラウザの戻る・見出しの戻るで残っていた）
    return ok; });
}
function rxBlindGuard(go){ if(!rxBlindActive()){ go(); return; } rxBlindAsk().then(function(ok){ if(ok) go(); }); } // 模試の最中でなければ同期で（ふつうの練習の戻る・ブランドが一拍遅れない：CR433-9 必修 6）
function rxBlindAnswered(it){ return it.st.picked.length>=((it.q&&it.q.select)||1); } // 複選は選び切ってはじめて回答済み：足りなければ題号条・交卷の確認・判定のどれでも未回答（#27(b)：逐題の練習は選び切るまで提出できない＝原模試と同じ）
function rxBlindPaint(R,it){ // 選んだ印と題号の並びだけ塗り替える（作り直すと押したボタンが消えて画面がずれる：旧課の模試 O-17 と同じ）
  document.querySelectorAll('.rx-blind .opts .opt').forEach(function(b){ const on=it.st.picked.indexOf(+b.getAttribute('data-oi'))>=0; b.classList.toggle('on',on); b.setAttribute('aria-pressed',String(on)); });
  const chips=document.querySelectorAll('.rx-blind .examstrip .echip');
  R.items.forEach(function(x,i){ const c=chips[i]; if(!c) return; c.className='echip'+(i===R.pos?' cur':'')+(rxBlindAnswered(x)?' done':'')+(x.st.unsure?' is-unc':''); if(i===R.pos) c.setAttribute('aria-current','true'); else c.removeAttribute('aria-current');
    c.setAttribute('aria-label',tf('rxBlChipAria',{n:i+1,state:t(rxBlindAnswered(x)?'examOvDone':'examOvTodo')+(x.st.unsure?t('rxBlChipSep')+t('examUncertain'):'')})); }); // aria-current：今の題。aria-label：題号と状態（「第3問：回答済み・自信がない」：#27(a)・快审第四十五批）
}
function rxBlindGo(R,i){ if(R.graded || App.rxRun!==R || i<0 || i>=R.items.length || i===R.pos) return; R.pos=i; rxStep=true; rxTopDraw(rxRunRender); } // 交卷後は動かない（開いたままの確認框の題号から作答に戻らない：CR433-9 必修 3）
function rxBlindRender(R,step){
  const it=R.items[R.pos], q=it.q, st=it.st;
  const body=el('div',{class:'rx-run-b',tabindex:'-1'}); body.appendChild(rxCaseLec(it));
  RX.questionParts(q).forEach(function(part){
    if(part==='case') body.appendChild(rxTie(el('div',{class:'rx-case jp',text:q.case})));
    if(part==='stem') body.appendChild(el('p',{class:'rx-stem jp'},rxPhraseKids(q.stem||'',true)));
    if(part==='options'){
      const wrap=el('div',{class:'opts'});
      st.order.forEach(function(oi,k){
        const on=st.picked.indexOf(oi)>=0;
        const btn=el('button',{class:'opt jp'+(on?' on':''),'aria-pressed':String(on),'data-oi':String(oi)},[ el('span',{class:'rx-opt-g'},[ el('span',{class:'mk',text:rxOptMk(k)}), rxTie(el('span',{text:q.options[oi].text})) ]) ]); // 011 E-4：上の rxQItem と同じ内側の格子
        btn.addEventListener('click',rxW(function(){
          const lim=q.select||1;
          if(lim===1) st.picked=(st.picked[0]===oi)?[]:[oi]; // 単選：押した肢に置き換え。同じ肢をもう一度＝取り消し（未回答に戻せる）
          else { const i=st.picked.indexOf(oi); if(i>=0) st.picked.splice(i,1); else { st.picked.push(oi); while(st.picked.length>lim) st.picked.shift(); } } // 複選：満ちていれば最も古い選択と入れ替える
          rxBlindPaint(R,it);
        }));
        wrap.appendChild(btn);
      });
      body.appendChild(wrap);
    }
  });
  if((q.select||1)>1) body.insertBefore(el('p',{class:'rx-hint jp',text:t('rxPickN').replace('{n}',q.select)}),body.lastChild);
  const unsure=el('button',{class:'rx-unsure jp'+(st.unsure?' on':''),'aria-pressed':String(!!st.unsure),text:t('rxUnsure'),onclick:rxW(function(){
    st.unsure=!st.unsure; unsure.classList.toggle('on',st.unsure); unsure.setAttribute('aria-pressed',String(st.unsure)); rxBlindPaint(R,it); })});
  body.appendChild(el('div',{class:'rx-aids'},[unsure]));
  let timer=null;
  if(R.deadline){
    timer=el('span',{class:'rx-timer mono','aria-live':'off',text:rxTimeLeftText(R)});
    rxClearTimer();
    App.rxTimer=setInterval(function(){ if(App.rxRun!==R || !App.course || App.course.id!==R.cid){ rxClearTimer(); return; }
      if(Date.now()>=R.deadline){ rxTimeUp(); return; } timer.textContent=rxTimeLeftText(R); },500);
  }
  const strip=el('div',{class:'examstrip'},R.items.map(function(x,i){ return el('button',{class:'echip',type:'button',text:String(i+1),onclick:function(){ rxBlindGo(R,i); }}); }));
  const last=R.pos>=R.items.length-1;
  const prev=el('button',{class:'btn ghost rx-bl-prev',text:t('prev'),onclick:function(){ rxBlindGo(R,R.pos-1); }}); if(R.pos<=0) prev.disabled=true;
  const next=el('button',{class:'btn rx-bl-next'+(last?' ghost':''),text:t('next'),onclick:function(){ rxBlindGo(R,R.pos+1); }}); if(last) next.disabled=true;
  const submit=el('button',{class:'btn rx-bl-submit'+(last?'':' ghost'),text:t('examSubmit'),onclick:function(){ rxBlindCheck(R); }}); // 最後の題でだけ「採点する」が主ボタン（旧課の模試と同じ）
  App._rxVb=null;
  const nav=el('div',{class:'examnav rx-bl-nav'},[prev,next,submit]);
  setView(el('div',{class:'rx-run rx-q rx-blind rbody'+(step?' qstep-next':'')},[
    sectionHead(t(R.titleKey),function(){ rxBlindGuard(goBack); }),
    el('div',{class:'qnum'},[ timer, el('span',{class:'prog',text:(R.pos+1)+' / '+R.items.length}) ].filter(Boolean)),
    strip, body, nav ]));
  rxBlindPaint(R,it);
  const cur=strip.querySelector('.echip.cur'); if(cur){ try{ cur.scrollIntoView({inline:'center',block:'nearest'}); }catch(e){} } // 題を移ったら今の題号を条の中へ（S6 版式：scroll-snap は利用者の滚动にしか効かない）
  rxFootWatch(nav); rxFootStuck(); // 下の三つのボタンの吸底（.stuck）判定：練習の操作条と同じ哨兵＋IntersectionObserver
}
function rxBlindCheck(R){ // 提出前の確認（旧課の模試と同じ部品・文言）：未回答と「自信がない」の題号（押すとその題へ）
  if(R.graded || App.rxRun!==R) return;
  const unans=[], unc=[];
  R.items.forEach(function(it,i){ if(!rxBlindAnswered(it)) unans.push(i+1); if(it.st.unsure) unc.push(i+1); });
  const body=[];
  if(!unans.length && !unc.length) body.push(el('p',{class:'jp',text:t('examAllDone')}));
  const mk=function(label,arr,warn){ if(!arr.length) return; body.push(el('div',{class:'chkline'+(warn?' warn':'')},[ el('div',{class:'cl-l jp',text:label}),
    el('div',{class:'cl-n'},arr.map(function(n){ return el('button',{class:'sc-q mono',type:'button',text:String(n),onclick:function(){ closeModal(); rxBlindGo(R,n-1); }}); })) ])); };
  mk(t('examOvTodo'),unans,true); mk(t('examUncList'),unc,false);
  if(unans.length) body.push(el('p',{class:'jp warn',style:'margin-top:10px',text:t('examWillWrong')}));
  body.push(el('div',{class:'row',style:'margin-top:14px;gap:10px'},[
    el('button',{class:'btn rx-bl-do',text:t('examDoSubmit'),onclick:function(){ closeModal(); rxBlindGrade(R,false); }}),
    el('button',{class:'btn ghost',text:t('back'),onclick:closeModal}) ]));
  openModal(modalShell(t('examSubmitTitle'),body));
}
function rxBlindCloseAsk(){ // 開いていた確認框（提出前・離れる）を閉じる：時間切れで判定した・書けずに「もう一度保存する」へ移った後に、古い確認で模試を動かさせない（CR433-9 必修 3・CR433-16）。更新後の確認門は closeModal が閉じない
  try{ const mr=document.getElementById('modalRoot'); if(mr && mr.querySelector(':scope > .modal:not(.closing)')) closeModal(); }catch(e){}
}
function rxBlindGrade(R,auto){ // 一度に判定し、一つの写入単元で記録する。auto＝時間切れ
  if(App.rxRun!==R || R.graded || R.interrupted) return;
  if(!App.course || App.course.id!==R.cid){ rxClearTimer(); return; } // 別の課へ移った（CR-23）
  if(auto){ if(!fenceOk()){ rxClearTimer(); R.tuFail=true; rxBlindCloseAsk(); rxRunRender(); return; } } // 書けない：計時を止め「もう一度保存する」へ（自動では試し直さない：WLR1 合并裁定 三-9）
  else if(!canWrite()) return;
  const evs=[], res=R.items.map(function(it,i){ const q=it.q, st=it.st;
    if(!rxBlindAnswered(it)){ (it.props||[]).forEach(function(pid){ evs.push({mode:'mock',props:[pid],ok:false,unsure:false,seq:i}); }); return false; } // 未回答＝時間切れと同じ扱い（mode 'mock'）
    const judged=RX.judge(q,st.picked); rxQEvents(q,st.picked,!!st.unsure,q.type,judged).forEach(function(e){ e.seq=i; evs.push(e); }); return judged; }); // 答えた題の mode は題型（原模試と同じ：CR433-9 必修 5）
  if(evs.length && !rxRecord(evs)){ // 何も残っていない（rxSchedRecord が戻した）：答えている状態に留まる
    if(auto){ rxClearTimer(); rxBlindCloseAsk(); if(typeof rxDataNewer==='function' && rxDataNewer()){ R.newer=true; rxRunRender(); return; } R.tuFail=true; pulseWriterBanner(); rxRunRender(); } else rxNotSaved(); // 先の版の記録：押し直しは出さない（CR433-10）
    return;
  }
  rxClearTimer();
  R.items.forEach(function(it,i){ const st=it.st; st.done=true; st.ok=res[i]; if(!rxBlindAnswered(it)){ st.blank=true; if(auto) st.timeout=true; } });
  R.graded=true; R.timedOut=!!auto; R.tuFail=false; R.review=null; R.pos=R.items.length;
  rxBlindCloseAsk(); // 交卷後にこの模試を変えさせない（CR433-9 必修 3）
  rxRunRender();
}
function rxReview(){ // 結果から「問題を見る」：一題ずつ、答えた後の描き方（帳簿 A′：判定の帯・押した肢の下の解説・根拠）で。結果の上に積む別の画面：「戻る」で結果の元の行へ（清单 173。以前は期末模試だけ）
  const R=App.rxRun; if(!R || R.review==null || !R.items[R.review]){ goHome(); return; } registerFrame(rxReview,'rx-rev');
  const i=R.review, it=R.items[i], can=R.items.map(function(x,j){ return x.st.done?j:-1; }).filter(function(j){ return j>=0; }), at=can.indexOf(i); App._rxVb=null; // 途中で終えた一轮では、答えた題だけを行き来する
  const body=el('div',{class:'rx-run-b',tabindex:'-1'});
  it.render(body,function(){});
  const go=function(k){ if(can[k]!=null) rxReviewGo(can[k]); };
  const prev=el('button',{class:'btn ghost rx-bl-prev',text:t('prev'),onclick:function(){ go(at-1); }}); if(at<=0) prev.disabled=true;
  const next=el('button',{class:'btn rx-bl-next',text:t('next'),onclick:function(){ go(at+1); }}); if(at>=can.length-1) next.disabled=true;
  setView(el('div',{class:'rx-run rx-q rx-answered rx-blind-rv rbody'},[
    sectionHead(t(R.titleKey),function(){ goBack(); }),
    el('div',{class:'qnum'},[ el('span',{class:'prog',text:(i+1)+' / '+R.items.length}) ]),
    body, el('div',{class:'examnav'},[prev,next]) ]));
  if(it.kind==='q') requestAnimationFrame(function(){ if(App.rxRun===R && R.review===i && body.isConnected && !body.querySelector('.rx-verdict-band .rx-ok-chip')) rxOkChip(body,null); }); // 正解の肢が視口の外なら判定帯に「正解：X」札（練習と同じ rxOkChip。見直しに吸底の操作条は無いので foot＝null）。量るのは布局と回顶（呼び手の scrollTo(0,0)）のあと。題を移れば body ごと作り直すので札は重ならない（積压 二-17・T13）
}

/* ---------- 訂正ドリル ---------- */
function rxFixItem(p,v){
  const it={kind:'fix',props:[p.id],say:v.text,st:{text:''}};
  it.render=function(box,after){
    const st=it.st;
    box.appendChild(rxCaseLec(it)); box.appendChild(el('div',{class:'rx-fix-l jp',text:t('rxWrongStmt')}));
    const ta=el('textarea',{class:'answer jp',placeholder:t('rxWriteFix')}); ta.value=st.text||'';
    ta.addEventListener('input',function(){ st.text=ta.value; });
    if(!st.revealed){
      box.appendChild(rxTie(el('p',{class:'rx-stmt jp',text:v.text})));
      box.appendChild(rxSay('p','rx-hint rx-fix-how jp','rxFixHow')); // 何を書くか・誰が判定するかを、書く前に（清单 267）
      box.appendChild(ta);
      if(!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches)) requestAnimationFrame(function(){ if(ta.isConnected && !st.revealed) try{ ta.focus({preventScroll:true}); }catch(_){} }); // すぐ書き始められるように（U-60）。触屏はキーボードが文を隠すので出さない
      box.appendChild(el('button',{class:'btn rx-check',text:t('rxCheck'),onclick:rxW(function(){ st.revealed=true; box.innerHTML=''; it.render(box,after); rxGuard(box);
        const g=box.querySelector('.rx-self button'); if(g) try{ g.focus({preventScroll:true}); }catch(_){} })})); // 揭示後は自評の組へ焦点（textarea が消えて BODY に落ちていた：复查 U-12）
      box.appendChild(rxAnswerAids(it,function(){ st.revealed=true; st.dontKnow=true; box.innerHTML=''; it.render(box,after); }));
      return;
    }
    box.appendChild(rxTie(el('p',{class:'rx-stmt jp'},[ rxMarkSpans(v.text,rxWrongSpansOf(v)) ]))); // 誤った文は一度だけ（誤りの箇所に印、対調型は両方：Q-031(a)。U-60：上下に二度出ていた）
    const cmp=el('div',{class:'rx-fix-cmp'}); // 自分の答え｜正しくは を並べて見比べる（宽い画面は左右、狭い画面は上下）
    if(st.text) cmp.appendChild(el('div',{class:'rx-mine jp'},[ el('span',{class:'rx-var-lb',text:t('yourAns')}), rxTxt(st.text) ]));
    cmp.appendChild(rxTie(el('div',{class:'rx-var-c jp'},[ el('span',{class:'rx-var-lb',text:t('rxCorrectIs')}), rxTxt(v.correct||'') ])));
    box.appendChild(cmp);
    // 篡改型の名（間違えやすい点：…）は出さない：内部の分類を学生面に出さない（11-22 定・S6 12-04）
    const ev=rxEvidence(p.id,[v.text, v.correct, st.text]); if(ev) box.appendChild(ev);
    if(st.done){ box.appendChild(st.dontKnow?rxVerdict(false,true,rxDailyIn(it)?[rxDailySay(it)]:null):el('div',{class:'rx-verdict jp '+(st.ok?'ok':'no'),role:'status'},[ el('span',{text:t(st.self==='good'?'rxSelfGood':st.self==='part'?'rxSelfPart':'rxSelfBad')}), rxBandSay(rxDailyIn(it)?[rxDailySay(it)]:null) ].filter(Boolean))); if(rxDailyIn(it)) box.appendChild(rxDailyNote(it)); return; }
    if(st.dontKnow){ rate('bad'); return; }
    box.appendChild(el('p',{class:'rx-hint rx-fix-how jp'},rxNameKids(t('rxSelfHow'))));
    box.appendChild(el('div',{class:'rx-self'},['good','part','bad'].map(function(k){
      return el('button',{class:'btn ghost sm jp',text:t(k==='good'?'rxSelfGood':k==='part'?'rxSelfPart':'rxSelfBad'),onclick:rxW(function(){ rate(k); })}); })));
    function rate(k){
      if(!canWrite()) return; // 記録の直前にもう一度（CR-01）
      const okk=(k!=='bad'), uns=!!st.unsure||k==='part';
      if(!rxRecord({mode:'fix',props:[p.id],ok:okk,unsure:uns,tamper:okk?null:v.tamper,concepts:p.concepts||[]})){ // 保存できなければ自評前のまま（CR-07）
        if(st.dontKnow){ st.dontKnow=false; st.revealed=false; box.innerHTML=''; it.render(box,after); } rxNotSaved(); return; }
      st.self=k; st.done=true; st.ok=okk; if(k==='part') st.unsure=true;
      box.innerHTML=''; it.render(box,after); after();
    }
  };
  return it;
}

/* ---------- 選択肢つき小問（症状→疾患・人物年代グリッド）共通 ---------- */
function rxPickItem(spec){ // spec: {prompt, lines[], options[], answer, props[], record}
  const it={kind:spec.kind,props:spec.props,still:true,st:{order:RX.shuffledOrder(spec.options.length,App.rng)}}; // still：答えたあとも答える前の配置のまま（肢を動かさない：清单 225）
  it.render=function(box,after){
    const st=it.st;
    box.appendChild(el('p',{class:'rx-stem jp'},rxPhraseKids(spec.prompt||'',true)));
    if(spec.lines && spec.lines.length) box.appendChild(el('ul',{class:'rx-lines jp'},spec.lines.map(function(x){ return el('li',{text:x}); })));
    const wrap=el('div',{class:'opts rx-opts-near'});
    st.order.forEach(function(oi,k){
      const btn=el('button',{class:'opt jp'+(st.done&&oi===st.picked?' on':'')},[ el('span',{class:'rx-opt-g'},[ el('span',{class:'mk',text:rxOptMk(k)}), rxTie(el('span',{text:spec.options[oi]})) ]) ]); // 011 E-8：選択式と同じ字母の一格（答えた後の目に見える標は字母の横の ○× だけ：.lbl は読み上げ専用。字母が無いと底色だけになり、本文も 38px の字母の列に押し込まれていた：010 #34）
      if(st.done){ btn.disabled=true; rxMarkOpt(btn,oi===spec.answer,oi===st.picked); }
      else btn.addEventListener('click',rxW(function(){ st.picked=oi; done(); }));
      wrap.appendChild(btn);
    });
    box.appendChild(wrap);
    if(!st.done){ box.appendChild(rxAnswerAids(it,function(){ st.picked=-1; st.dontKnow=true; done(); })); return; }
    const daily=rxDailyIn(it); box.appendChild(rxVerdict(st.ok,st.dontKnow,daily?[rxDailySay(it)]:null)); if(daily) box.appendChild(rxDailyNote(it));
    spec.props.map(function(pid){ return rxEvidence(pid); }).filter(Boolean).forEach(function(ev,i){ if(i){ const lb=ev.querySelector('.rx-ev-lb'); if(lb) lb.remove(); } box.appendChild(ev); }); // 小見出しは一つ（清单 104）
    if(!spec.props.length && spec.card && App.rx.ix.cards[spec.card]) box.appendChild(el('div',{class:'rx-ev'},[ el('button',{class:'rx-tri-go jp',onclick:function(){ renderRxLecture(App.rx.ix.cards[spec.card].lec); rxGoCard(spec.card,null,{hold:true}); }},rxSeeCardKids(spec.card)) ])); // 根拠にできる学習項目が無い：その表のカードへ
    function done(){
      if(!canWrite()) return; // 判分の直前にもう一度（CR-01）
      const okk=(st.picked===spec.answer);
      const evs=spec.props.map(function(pid){ const pe=App.rx.ix.props[pid];
        return {mode:spec.kind,props:[pid],ok:okk,unsure:!!st.unsure,tamper:null,concepts:pe?pe.prop.concepts||[]:[]}; });
      if(evs.length && !rxRecord(evs)){ st.picked=undefined; st.dontKnow=false; rxNotSaved(); box.innerHTML=''; it.render(box,after); return; } // 一題の全命題を一つの事務で。保存できなければ待答のまま（CR-07・CR-10）
      st.done=true; st.ok=okk;
      box.innerHTML=''; it.render(box,after); after();
    }
  };
  return it;
}
function rxSympProps(c){ // 症状を述べている学習項目：データの symptom_props。無いカードは典型症状の欄、それも無ければカード全体の先頭から
  const sp=(c.symptom_props||[]).filter(function(pid){ return App.rx.ix.props[pid]; }); if(sp.length) return sp.slice(0,3);
  const f=(c.fields||[]).filter(function(x){ return /症状/.test(x.label||''); })[0];
  const ps=((f&&f.props)||[]).filter(function(pid){ return App.rx.ix.props[pid]; });
  return (ps.length?ps:RX.cardProps(c).filter(function(pid){ return App.rx.ix.props[pid]; })).slice(0,3);
}
function rxSymName(c){ return c.symptom_name||c.title; } // 選択肢と問いに出す病名：カードの題が文（「朝、手がこわばる46歳の男性」）のときは symptom_name
function rxBuildSym(cards){
  const pool=rxCourseCards('body').filter(function(c){ return (c.symptoms||[]).length; });
  const items=[];
  cards.forEach(function(c){
    const others=rxShuffle(pool.filter(function(x){ return x.id!==c.id; })).slice(0,3);
    const opts=[c].concat(others);
    // 逆向き（病名→症状）は各選択肢の条目数をそろえる：n＝min(3, 本題 4 枚の最少条目数)。条目の少ないカードの正答だけ短いと、中身を見なくても選べる。
    // 対象が 1 条しかないカードは順向きだけ（symptoms 修正の签发 97f9065）
    const n=Math.min(3,Math.min.apply(null,opts.map(function(x){ return x.symptoms.length; })));
    if(c.symptoms.length<2 || App.rng()<0.5) items.push(rxPickItem({kind:'sym',prompt:t('rxSymFwd'),lines:c.symptoms,options:opts.map(rxSymName),answer:0,props:rxSympProps(c)}));
    else items.push(rxPickItem({kind:'sym',prompt:t('rxSymRev').replace('{d}',rxSymName(c)),lines:[],options:opts.map(function(x){ return x.symptoms.slice(0,n).join('・'); }),answer:0,props:rxSympProps(c)}));
  });
  return rxShuffle(items);
}
function rxGridCols(c,ri){ // その行で空欄にできる列と選択肢（[正答, ほか 3 つまで]）。一列目（だれ・何の行か）は隠さない。列名に「生没年」のある列は出さない（二人の生没年だけを見分ける題になる）
  const cells=(c.rows[ri]&&c.rows[ri].cells)||[], S=function(x){ return String(x==null?'':x).replace(/\s+/g,''); }, out=[];
  for(let i=1;i<cells.length;i++){ if(!S(cells[i]) || /生没年/.test(c.cols[i]||'')) continue; if(cells.some(function(x,j){ return j!==i && S(x).indexOf(S(cells[i]))>=0; })) continue; const opts=[cells[i]]; // 同じ行のほかの格にもう書いてある答えは問わない
   
    rxShuffle(c.rows.map(function(r){ return r.cells&&r.cells[i]; })).forEach(function(x){ const v=S(x); if(v && opts.length<4 && !opts.some(function(o){ o=S(o); return o.indexOf(v)>=0 || v.indexOf(o)>=0; })) opts.push(x); }); // 片方がもう片方を含む二つは並べない（「18世紀」と「18世紀の終わり」はどちらも正しい：清单 109）
    if(opts.length>1) out.push({col:i,opts:opts}); }
  const wide=out.filter(function(x){ return x.opts.length>2; }); return wide.length?wide:out; // 三択以上になる列があればそちらから
}
function rxGridN(c){ return c.rows.filter(function(r,i){ return rxGridCols(c,i).length; }).length; } // 出せる行の数（入口の題数と出題で同じ数え方）
function rxGridProps(r,at){ // 答えの後に出し、記録する学習項目：この行だけに挂かるもの。二行以上に挂かるものは、どの行の根拠にもしない。一つも無い行は、データが名ざした別のカードの項目（grid_props）、それも無ければ表へのリンクだけ
  const own=(r.props||[]).filter(function(p){ return at[p]===1; });
  return (own.length?own:(r.grid_props||[]).filter(function(p){ return App.rx.ix.props[p]; })).slice(0,3);
}
function rxBuildGrid(cards){
  const items=[];
  cards.forEach(function(c){ const at={}; c.rows.forEach(function(r){ (r.props||[]).forEach(function(p){ at[p]=(at[p]||0)+1; }); });
    c.rows.forEach(function(r,ri){
      const cols=rxGridCols(c,ri); if(!cols.length) return; const k=cols[Math.floor(App.rng()*cols.length)];
      const shown=(r.cells||[]).map(function(x,i){ return (c.cols[i]||'')+'：'+(i===k.col?'＿＿':x); });
      items.push(rxPickItem({kind:'grid',card:c.id,prompt:t('rxGridQ').replace('{c}',c.cols[k.col]||''),lines:shown,options:k.opts,answer:0,props:rxGridProps(r,at)}));
    });
  });
  return rxShuffle(items); // 一轮の上限は呼ぶ側（rxModesFor）で切る
}
