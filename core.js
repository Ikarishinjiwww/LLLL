'use strict';
let EL_TEXT=null; // 字を入れる所の差し込み口（新課だけ：rx-views.js が入れる）。返り値が null なら従来どおり
function el(tag, attrs, kids){
  const n=document.createElement(tag);
  if(attrs) for(const k in attrs){
    if(k==='class') n.className=attrs[k];
    else if(k==='html') n.innerHTML=attrs[k];
    else if(k==='text'){ const x=EL_TEXT&&EL_TEXT(attrs[k],tag); if(x) n.replaceChildren(x); else n.textContent=attrs[k]; }
    else if(k.slice(0,2)==='on'&&typeof attrs[k]==='function') n.addEventListener(k.slice(2),attrs[k]);
    else if(attrs[k]!=null) n.setAttribute(k,attrs[k]);
  }
  if(kids) (Array.isArray(kids)?kids:[kids]).forEach(function(c){ if(c==null)return; n.appendChild(typeof c==='string'?((EL_TEXT&&EL_TEXT(c,tag))||document.createTextNode(c)):c); });
  return n;
}
let __svgUid=0;
function uniquifySvgIds(root){ // データ内の inline SVG は全図 id="t"/"d"/"ar" を共有 → 注入毎に一意化しないと後続図の accessible name が先頭図に化ける
  root.querySelectorAll('svg').forEach(function(svg){
    const map={};
    svg.querySelectorAll('[id]').forEach(function(nd){ const nu=nd.id+'-u'+(++__svgUid); map[nd.id]=nu; nd.id=nu; });
    if(!Object.keys(map).length) return;
    const els=[svg].concat(Array.prototype.slice.call(svg.querySelectorAll('*')));
    els.forEach(function(nd){
      Array.prototype.forEach.call(nd.attributes,function(at){
        let v=at.value;
        if(at.name==='aria-labelledby'||at.name==='aria-describedby')
          v=v.split(/\s+/).map(function(tk){ return map[tk]||tk; }).join(' ');
        if((at.name==='href'||at.name==='xlink:href') && v.charAt(0)==='#' && map[v.slice(1)]) v='#'+map[v.slice(1)];
        if(v.indexOf('url(#')>=0) v=v.replace(/url\(#([^)]+)\)/g,function(m0,id){ return map[id]?'url(#'+map[id]+')':m0; });
        if(v!==at.value) nd.setAttribute(at.name,v);
      });
    });
  });
  return root;
}
const FOCUSABLE='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const __inertStack=[]; // LIFO: {dis:[今回 inert にした], en:[今回 inert を解いた keep]} — modal と reviewX の重なりでも正しく巻き戻す
function setBackdropInert(on, keepEls){
  if(on){
    const keep=keepEls||[], dis=[], en=[];
    Array.prototype.forEach.call(document.body.children,function(c){
      if(c.tagName==='SCRIPT') return;
      if(keep.indexOf(c)>=0){ // 下層 record に inert にされた keep は復活させる (modal over reviewX)
        if(c.inert && __inertStack.some(function(r){ return r.dis.indexOf(c)>=0; })){
          c.inert=false; c.removeAttribute('aria-hidden'); en.push(c); }
        return;
      }
      if(c.inert) return; // 既に inert (閉じた reviewX / nav-leave 層) は他所有 — 触らない
      c.inert=true; c.setAttribute('aria-hidden','true'); dis.push(c);
    });
    __inertStack.push({dis:dis,en:en});
  }else{
    const r=__inertStack.pop(); if(!r) return;
    r.dis.forEach(function(c){ c.inert=false; c.removeAttribute('aria-hidden'); });
    r.en.forEach(function(c){ c.inert=true; c.setAttribute('aria-hidden','true'); });
  }
}
function trapFocus(container){ // Tab / Shift+Tab を container 内で循環 (背景は inert なので実質保険の二重壁)
  container.addEventListener('keydown',function(e){
    if(e.key!=='Tab') return;
    const f=Array.prototype.filter.call(container.querySelectorAll(FOCUSABLE),
      function(x){ return x.getClientRects().length>0; });
    if(!f.length){ e.preventDefault(); return; }
    const a=document.activeElement;
    if(e.shiftKey){ if(a===f[0]||!container.contains(a)||a.getAttribute('tabindex')==='-1'){ f[f.length-1].focus(); e.preventDefault(); } }
    else if(a===f[f.length-1]){ f[0].focus(); e.preventDefault(); }
  });
}
const view=()=>document.getElementById('view');
let currentView=null; // closure replayed on language change (keeps you on the same screen)
/* ---------- view history stack (返回到正确层级, 修掉详情页一律回首页的潜伏 bug) ---------- */
let viewStack=[]; // [{key, render}]  栈顶 = 当前屏; currentView 是栈顶 render 的别名
let navGen=0; // 导航代次：压栈・返回・重置栈时 +1；同 key 就地重绘（语言切换・获书写权后的重绘）不算。等待中的动作据此作废（X12b-01）
let frameSeq=0; // 画面を描いた回数（registerFrame ごとに +1。同 key の就地重绘も数える）：離れる確認の後に行き先が描かれたか（examLeaveSettle：CR433-40 必修 3）
let navDir='none'; // 一次性方向信号 (供 setView 给页面套入场动画): 'fwd' 压栈前进 / 'back' goBack·goHome 后退 / 'none' 就地重绘
let viewSwapFade=false; // 一次性: 语言切换走就地重绘 (navDir='none'), 由 setLang 置 true, setView 给新内容套一次柔和淡入后复位
let qStep='none';  // 一次性题间步进信号 (供 renderRunner 给 .rbody 套轻量转场): 'next' / 'prev' / 'none'
let navSkipLeave=false; // 一次性：次の setView で旧画面を離場層として残さない（新画面の入場だけ）。回ページ→練習：1500 節点の旧画面を fixed にして残すと、新画面の強制布局と二層の描画で INP が約 120ms 増える（V-06 系・進練習 272→152 の実測）
let keepScroll=false; // 一次性: 就地揭示(练习选项/记述答え合わせ)保位。由 answerChoice/记述揭示置 true; setView 见此则不 scrollTo(0,0), 停在原地展开揭示 → 修「滚动后点选项」顶栏闪(吸顶态被 scrollTo 强拉触发位置重算) + 不跳回顶部
let courseSwapping=false; // 一次性: コース切替中は横滑りナビを止め、専用ヴェール転場に委ねる(setView が見る)
function registerFrame(render,key){
  try{ if(!document.getElementById('buddyFloat')) buddyInit(); }catch(e){} // 浮動入口の自愈(消失バグ対策) // renderX 调用: 同 key 就地替换栈顶(语言重放/同屏重绘不增长栈), 异 key 压栈
  const top=viewStack[viewStack.length-1];
  const samekey=!!(top && top.key===key);
  if(!samekey && navDir!=='back') navDir='fwd'; // 异 key = 前进; goBack/goHome 已置 'back' 时不覆盖
  if(samekey){ top.render=render; }
  else { if(top){ if(typeof rxLeave==='function') rxLeave(); navStampTop(); } viewStack.push({key:key, render:render}); navGen++; }
  frameSeq++;
  if(typeof swOnFrame==='function') swOnFrame(key); // 离线：新版提示只在首页（安全点）出
  currentView=render;
}
function navLecPage(key,set){ // 回の頁が今何頁目か（窄幅の翻頁）。set があれば戻す：同じ回の別の頁へ跳んでから戻ると、跳んだ先の頁が開いていた（清单 95）
  const k=String(key||''); if(k.indexOf('rx-lec:')!==0) return null; const id=k.slice(7), P=App.rxPage||(App.rxPage={}); if(set!=null) P[id]=set; return P[id]==null?null:P[id]; }
function navRxState(key){ return (String(key||'').indexOf('rx-lec:')===0 && typeof rxFrameState==='function')?rxFrameState(String(key).slice(7)):null; } // 新課の回の頁：頁・読んでいた行・開いていた要点などの一組（rx-views.js）。戻る・再読み込みで同じ画面へ
function baseHome(){ // 把栈重置成单一 home 帧(不绘制), 供会话/结果在其上压栈, 之后返回回首页
  viewStack=[{key:'home', render:renderHome}]; currentView=renderHome; navGen++;
}
function viewFocusIndex(){ const v=view(), a=document.activeElement; if(!v||!a||!v.contains(a)) return null; const i=viewFocusables(v).indexOf(a); return i>=0?i:null; }
function viewFocusables(v){ return Array.prototype.filter.call(v.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex]:not([tabindex="-1"])'),function(x){ return !x.disabled && x.getClientRects().length>0 && !x.closest('.rx-cont'); }); } // .rx-cont（「前に読んでいたところ」の行）は戻ったときには出ないので数えない
function restoreFrame(f){ // 戻った画面を、離れたときの位置と焦点へ（描き終わってから）
  if(!f || f.noRestore || (f.y==null && f.fi==null)) return;
  const y=f.y, fi=f.fi;
  requestAnimationFrame(function(){ if(y!=null) window.scrollTo(0,y);
    if(fi!=null){ const v=view(), e=v&&viewFocusables(v)[fi]; if(e){ try{ e.focus({preventScroll:true}); }catch(_){} } }
    if(y==null) return;
    let n=0, last=window.scrollY; // 画像などが後から高さを持つと、先に戻した位置は短いページに押し込まれている：伸びるあいだ少しだけ追い直す（利用者が動かしたらやめる）
    const tick=function(){ if(++n>12 || window.scrollY!==last || Math.abs(window.scrollY-y)<2) return; window.scrollTo(0,y); last=window.scrollY; setTimeout(tick,120); };
    setTimeout(tick,120); });
}
function goHomeTop(){ goHome(true); } // 左上の標志と「…」の「ホーム」：いちばん上から。「戻る」で帰ったときは、離れた位置のまま（清单 265）
function goHome(top){ // 显式回首页: どの経路(字標/読物戻る/其他)でも離脱手続きを必ず通す — 字標帰宅で data-mode が exam 滞留し浮動入口が永久消失した実機バグの根治
  if(typeof rxLeave==='function') rxLeave();
  try{ if(App.session){ examDropClean(); pauseSessionClock(App.session); clearCareTimer(); clearRunnerTimer(); App.session=null; App.readerReturn=null; } }catch(e){}
  try{ if(App.rxRun){ if(typeof rxClearTimer==='function') rxClearTimer(); App.rxRun=null; } }catch(e){} // 新課の練習も離れる：限時の再試行が首页・別の課で走り続けていた（CR-23） // 捨てる前に定稿済み模試の残り記録を消し直す（X17b-01）
  const h=(viewStack[0]&&viewStack[0].key==='home')?viewStack[0]:null; // 首页に戻るときも、首页で離れた位置へ（回タイル→練習→ホーム）
  navDir='back'; viewStack=[]; renderHome(); if(top===true) window.scrollTo(0,0); else restoreFrame(h); }
/* ---------- 路由（第二批 A'・U-38）：ブラウザ／OS の「戻る」で一段戻る（サイトから出ない）。深い画面にいるあいだ（または対話框が開いているあいだ）だけ、
 * 履歴に見張りを一つ置き、popstate で画面の「戻る」を代行する。画面の場所は hash（再読み込みで戻れる画面だけ）、題名は画面名＋課名。
 * 画面の積み方（viewStack）・書き手・札・交接は変えない ---------- */
const NAV_BASE_TITLE=document.title;
let navPopPending=false, navPopThen=null, navScrollT=0, navReady=false;
try{ if('scrollRestoration' in history) history.scrollRestoration='manual'; }catch(e){}
function navRoute(key){ // 再読み込みで戻せる画面の hash。演習中・結果・模試などは課の首页
  if(!App.course) return '';
  const c='#/'+App.course.id, k=key||'';
  if(k.indexOf('rx-lec:')===0) return c+'/lec/'+encodeURIComponent(k.slice(7));
  if(k==='reader' && App.reader) return c+'/reader/'+App.reader.kai+'/'+App.reader.sec;
  if(k==='readerIndex') return c+'/reader';
  if(k.indexOf('rx-concept:')===0) return c+'/rx-concept/'+encodeURIComponent(k.slice(11));
  if(k.indexOf('concept:')===0) return c+'/concept/'+encodeURIComponent(k.slice(8));
  if(k==='flashcards') return c+'/cards';
  if(k==='rx-search') return c+'/search'+(App.rxSearchQ?'/'+encodeURIComponent(App.rxSearchQ):''); // 新課の検索（S1：rx-search.js、語は App.rxSearchQ）
  if(k==='search') return c+'/search'+(App._searchQ?'/'+encodeURIComponent(App._searchQ):''); // 旧課の検索（4.3.3 #3・FX1-08：panels.js renderSearch、語は App._searchQ）。新課と同じ形の網址
  return c;
}
function navRestorable(key){ return key==='home' || navRoute(key)!==(App.course?'#/'+App.course.id:''); }
function navTitle(){ // 題名＝画面の見出し・課名・品牌（既存の画面名だけを使う）
  const v=view(), h=v&&v.querySelector('h1, .sechd h2, h2'), course=App.course?(L(App.course.title)||''):'';
  const name=h?h.textContent.replace(/\s+/g,' ').trim():'';
  return (name && name!==course ? name+' · ' : '')+(course?course+' – ':'')+NAV_BASE_TITLE;
}
function navOver(){ // いま画面にかぶさっている物のうち、いちばん上を閉じる手。無ければ null。「戻る」はまずこれを閉じ、下の頁と位置は動かさない（清单 273：拡大した図・「…」・課の一覧を知らず、かぶさったまま下の頁が戻っていた）。閉じかけの対話框は数えない。読本の「Aa」も数えない（戻ればその節ごと離れる）
  const id=function(x){ return document.getElementById(x); }, r=id('modalRoot'), bc=id('buddyChat');
  if(id('viewer')) return closeViewer;
  if(id('tbMenu')) return function(){ closeTbMenu(lastByKey); }; // 鍵盤で戻ったときだけ、焦点を押したボタンへ
  if(id('cpop')) return function(){ closeCoursePop(lastByKey); };
  if(r && r.querySelector(':scope > .modal:not(.closing)')) return function(){ closeModal(); };
  return bc && bc.classList.contains('on') && typeof closeBuddyChat==='function' ? closeBuddyChat : null; }
function navDeep(){ return viewStack.length>1 || !!navOver(); } // かぶさっている物があれば首页でも見張りを置く（CR-06）
let navLaterT=0; function navLater(){ if(!navLaterT) navLaterT=setTimeout(function(){ navLaterT=0; navSync(); },0); } // 「…」・課の一覧を閉じた後：項目の行き先（画面・対話框）が開いてから履歴を合わせる。先に合わせると、首页では見張りを外してすぐ積み直すことになる
function navSync(){
  if(!App.course || !navReady) return;
  const top=viewStack[viewStack.length-1]; if(!top) return;
  try{ document.title=navTitle(); }catch(e){}
  if(navPopPending) return;
  const h=location.pathname+location.search+navRoute(top.key), st=history.state||{};
  try{
    if(navDeep() && !st.rxNav){ history.replaceState({rxBase:1}, '', location.pathname+location.search+navRoute('home')); history.pushState({rxNav:1}, '', h); }
    else if(!navDeep() && st.rxNav){ navPopPending=true; history.back(); } // 首页に戻った：見張りを外す（次の「戻る」はふつうにサイトを離れる）
    else if(location.pathname+location.search+location.hash!==h) history.replaceState(st, '', h);
  }catch(e){}
}
function navBack(){ // 「戻る」の代行：かぶさっている物を閉じる → 演習・模試は各画面の戻り方（後始末つき）→ それ以外は一段戻る
  const over=navOver(); if(over){ over(); navSync(); navStamp(); return; } // navStamp：積み直した見張りにも、読んでいる位置を書いておく（すぐ読み込み直しても同じ所）
  const top=viewStack[viewStack.length-1], k=top&&top.key;
  if(App.session && (k==='runner'||k==='examGrading'||k==='result')){ const r=App.readerReturn; leaveGuard(function(){ if(k==='runner' && r && typeof backToReaderAt==='function') backToReaderAt(r); else exitToHome(); navSync(); }); return; } // r＝確かめる前の戻る先（確かめて終えると examLeave が App.readerReturn を消す：CR433-40 必修 1） // 模試は保存されて首页から続けられる。作答中・採点中は確かめてから（#26：B-024）。やめなければ見張りは呼び手の navSync が戻す
  if(App.rxRun && k==='rx-run'){ // 解き直し（rx-redo）・見直し（rx-rev）は結果の上の別の画面：下の goBack で結果へ（清单 173）
    const leave=function(){ if(typeof rxClearTimer==='function') rxClearTimer(); App.rxRun=null; goBack(); navSync(); };
    leaveGuard(leave); return; } // 期末模試の最中は確かめてから（4.3.3 #11：やめなければ見張りは navSync が戻す）
  if(viewStack.length>1) goBack();
}
window.addEventListener('popstate',function(e){
  if(navPopPending){ navPopPending=false; navSync(); const go=navPopThen; navPopThen=null; if(go) setTimeout(go,30); return; }
  if(!navReady) return;
  if(e.state===null && navHashGo()) return; // 開いているあいだに別の画面の網址を押した（しおり・メモのリンク）
  const st=e.state||{};
  if(st.rxNav){ if(!navDeep()){ navDir='fwd'; navOpenHash(st); } navSync(); return; } // 「進む」で見張りに戻った：深い画面ならそのまま、首页にいたら hash の画面を開き直す（以前は navSync が「浅い」と見て弾き返し、進むが効かなかった：S8 V-05）
  navBack(); navSync();
});
window.addEventListener('scroll',function(){ // 位置を履歴に覚える（再読み込みで戻る）。Safari の replaceState 回数制限に掛からないよう間引く
  if(!navReady || navScrollT) return;
  navScrollT=setTimeout(function(){ navScrollT=0; navStamp(); },700);
},{passive:true});
function navStamp(){ // 今の画面と位置を履歴に記す（滚りの 0.7 秒後と、後ろへ回る前＝session.js onVisibility：iPhone は後ろにあるあいだに頁を読み込み直す）
  const top=viewStack[viewStack.length-1]; if(!navReady || !top || !navRestorable(top.key) || navPopPending) return;
  try{ history.replaceState(Object.assign({},history.state||{},{y:Math.round(window.scrollY),yk:top.key,rx:navRxState(top.key)}), ''); }catch(e){} }
function navHashGo(){ // 清单 101・112：以前は「戻る」が押されたと数えて一画面戻っていた。押した網址の画面を今の画面の上に開く（「戻る」で元の画面へ）。知らない網址なら動かず、網址だけ元へ
  const top=viewStack[viewStack.length-1], h=location.hash||'', m=/^#\/([^/]+)(?:\/(.*))?$/.exec(h); if(!top) return false;
  if(h===navRoute(top.key)){ if(!navRestorable(top.key)) return false; try{ history.replaceState(navDeep()?{rxNav:1}:{},''); }catch(e){} navStamp(); return true; } // いま開いている画面の網址：そのまま。ブラウザは履歴を足さず、その段の記録だけ消すので書き直す（以前は「戻る」が押されたと数えて首页へ出ていた）
  navPopPending=true; // ブラウザが足した一段を外す：見張りの上に積み直す（下の history.back）
  let cid=null; try{ cid=m&&decodeURIComponent(m[1]); }catch(e){} const meta=cid&&courseList().filter(function(c){ return c.id===cid; })[0]; if(!meta){ history.back(); return true; }
  const open=function(){ if(!m[2]){ goHome(); return; } navDir='fwd'; navOpenHash(null,h); }, far=function(){ navDir='fwd'; if(!navOpenHash(null,h)) renderHome(); }; // far：別の課。その課に無い画面なら首页（下に元の画面がある）
  let done=false; const go=function(){ if(done) return; done=true; navPopThen=null; closeViewer(); closeTbMenu(false); closeCoursePop(); if(document.querySelector('#modalRoot > .modal:not(.closing)')) closeModal(false,{noReturn:true});
    if(meta.id!==App.course.id){ navGoFar(meta,far,{name:true}); return; } // 別の課：概念ページから移るのと同じ道。「戻る」で元の課の元の画面へ（S6 12-27）
    navLeaveFor(open); };
  navPopThen=go; history.back(); setTimeout(go,1000); // history.back() の popstate が済んでから描く：決まった 60ms だと Safari では先に描いてしまい、前の回の滚り位置が新しい頁に戻された（清单 250）。1 秒待っても来なければ描く
  return true; }
function navLeaveFor(open){ leaveGuard(function(){ const n=viewStack.length; if(App.rxRun){ if(typeof rxClearTimer==='function') rxClearTimer(); App.rxRun=null; while(viewStack.length>1 && /^rx-(run|redo|rev)$/.test(viewStack[viewStack.length-1].key)) viewStack.pop(); } navFolded=viewStack.length<n; try{ open(); }finally{ navFolded=false; } }); } // 今の画面の上に別の画面を開く前に：模試・練習の最中なら確かめ、新課の練習は畳む
var navFolded=false; // 練習を畳んだ直後：いま画面にあるのは練習で、いちばん上の段（練習を始める前の回）の位置はもう覚えてある。書き換えない
function navStampTop(){ const top=viewStack[viewStack.length-1]; if(top && !navFolded){ top.y=window.scrollY; top.fi=viewFocusIndex(); top.pg=navLecPage(top.key); top.rx=navRxState(top.key); } return top; } // 離れる画面の位置と焦点（回の頁なら何頁目かも：清单 95）を覚える：戻ったときに元の所へ（S6 U-40）
function navGoFar(meta,go,o){ // 別の課の画面へ。「戻る」で元の課の元の画面・元の位置へ、その下に積んであった画面もそのまま（清单 202：概念ページから別の課へ移ると、戻り先がその課の首页になり、概念ページは無くなっていた）。o.name＝戻るボタンに元の課の名前を書く、o.upd＝戻ったら更新内容を開き直す
  navLeaveFor(function(){ const from=App.course, q=App.rxSearchQ, oq=App._searchQ, rd=App.reader; if(typeof rxLeave==='function') rxLeave(); navStampTop(); const keep=viewStack.filter(function(f){ return navRestorable(f.key); }); // 練習・結果など、課を替えると続けられない画面は積まない
    enterCourse(meta,function(){ viewStack=[{key:'xback',noRestore:true,xname:o&&o.name?((from.title&&from.title.ja)||L(from.title)):null,render:function(){
        enterCourse(from,function(){ if(!keep.length) return; App.rxSearchQ=q; App._searchQ=oq; App.reader=rd; viewStack=keep; navGen++; navDir='back'; navShowTop(); if(o&&o.upd) openUpdates(o.upd); }); }}]; go(); }); }); }
function navOpenHash(st,h){ // st＝その履歴の状態。同じ回の画面の記録があれば、頁・行ごとその画面へ（長回 1） // hash が今の課の深い画面なら、その画面を描く（起動時の復元と「進む」で共用）。描いたら true
  const m=/^#\/([^/]+)(?:\/(.*))?$/.exec(h||location.hash||'');
  if(!(m && App.course && m[1]===App.course.id && m[2])) return false;
  const before=viewStack.length;
    const r=m[2].split('/'), dec=function(x){ try{ return decodeURIComponent(x); }catch(e){ return x; } };
    try{
      if(r[0]==='lec' && r[1] && isRxCourse() && App.rx.ix.lecById[dec(r[1])]){ const id=dec(r[1]), same=!!st && st.yk==='rx-lec:'+id; if(same && st.rx) rxReopen(id,st.rx); else if(same && st.y) renderRxLecture(id); else rxOpenLec(id); } // 記録の無い開き方（しおり・共有リンク）は一覧から開くのと同じ
      else if(r[0]==='reader' && App.manual && r[1]) renderReader(+r[1], +(r[2]||0));
      else if(r[0]==='reader' && App.manual) renderReaderIndex();
      else if(r[0]==='rx-concept' && r[1] && isRxCourse() && rxConceptLabel(dec(r[1]))) renderRxConcept(dec(r[1])); // 無い概念の網址で空の頁を開かない
      else if(r[0]==='concept' && r[1] && App.idx && App.idx.conceptMeta && App.idx.conceptMeta[dec(r[1])]) renderConcept(dec(r[1]),{from:'home'});
      else if(r[0]==='cards' && !isRxCourse()) renderFlashcards();
      else if(r[0]==='search' && isRxCourse() && typeof rxSearchOpen==='function') rxSearchOpen(r[1]?dec(r[1]):''); // 新課の検索（S1）
      else if(r[0]==='search' && !isRxCourse() && typeof renderSearch==='function') renderSearch(r[1]?dec(r[1]):'',{restore:true}); // 旧課の検索（4.3.3 #3）
    }catch(e){}
  return viewStack.length>before;
}
function navRestore(){ // 起動時：hash が今の課の画面なら、そこへ（位置も）
  navReady=true;
  const st=history.state||{}, held=bootHeld; bootHeld=false;
  if(navOpenHash(st)){
    const top=viewStack[viewStack.length-1];
    if(top && st.y && st.yk===top.key && !st.rx) restoreFrame({y:st.y});
    if(held && document.querySelector('#view > .boot-skel')){ viewStack=[]; renderHome(); } // 描いている途中で失敗した：待つ画面のまま止まらない
  } else if(held && App.course) renderHome(); // その画面はもう無い：描かずにおいた首页を描く
  navSync();
}
function goBack(){ // 返回上一级: 先关浮层(与 Esc 统一); 栈底 no-op; 否则 pop 并重绘目标屏
  const root=document.getElementById('modalRoot');
  if(root && root.querySelector(':scope > .modal:not(.closing)')){ closeModal(); return; } // 閉じかけは数えない：続けて二度「戻る」と、二度目が閉じかけの対話框に当たり、演習を終えた印だけ付いて画面が残っていた（清单 273）
  if(viewStack.length<=1) return;
  if(App.rxJump && typeof rxJumpBack==='function' && rxJumpBack()) return; // 同じ回の中で跳んで来た：まず跳ぶ前の行へ（清单 177）
  if(typeof rxLeave==='function') rxLeave();
  if(viewStack[viewStack.length-2].key==='xback'){ viewStack[viewStack.length-2].render(); return; } // 別の課から来た：課を替え終わるまでこの画面のまま（替えられなければ知らせだけが出て、もう一度押せる）
  navDir='back';
  viewStack.pop(); navGen++; const u=viewStack[viewStack.length-1].upd; navShowTop();
  if(u){ viewStack[viewStack.length-1].upd=null; openUpdates(u); } // 更新内容のカード名から来た：更新内容の元の所へ（清单 182）
}
function navShowTop(){ // 棧の一番上の画面を、離れたときのまま描き直す
  const top=viewStack[viewStack.length-1];
  currentView=top.render; if(top.pg!=null) navLecPage(top.key,top.pg); if(top.rx) rxFrameSet(top.rx);
  // 復元中（同期の作用域だけ）：読本の節首定位（readerAnchorSec）は譲る（CR432c-2）。2.5 秒の時間窓は使わない——後続の読本・跳節の錨合わせまで止めていた（CR432d-1）
  try{ App._navRestoring=true; if(typeof top.render==='function') top.render(); } finally { App._navRestoring=false; }
  if(top.rx && top.rx.a && rxAnchorTo(top.rx.a,true)) restoreFrame({fi:top.fi}); else restoreFrame(top); // 回の頁は行で合わせる（離れたときと頁の高さが違っても同じ行）
}
function setView(node,wide){ try{ if(App.reader && typeof readerFlush==='function' && document.querySelector('#view .rdr') && !(node&&node.classList&&node.classList.contains('rdr'))) readerFlush(); }catch(e){} // 読本から別の画面へ：読んでいた位置を同期で持久化してから描く（ホームへ・戻る・練習へ、どの経路でも：CR433-3 第 4 条）
  try{ setViewInner(node,wide); } finally { try{ navSync(); }catch(e){} try{ if(writerPreparing) prepUI(true); }catch(e){} } } // 描いたあとに履歴・題名を合わせる（U-38）。書き手の準備中は準備の UI を描き直す（main 4132a59）
function setViewInner(node,wide){
  const wrap=document.querySelector('.wrap'); if(wrap) wrap.classList.toggle('wide',!!wide); document.body.classList.toggle('wide-view',!!wide); document.body.classList.remove('reader-view','rx-lec-view','rx-wide'); App.tocOpen=null; // rx-lec-view・rx-wide（宽屏样张）＝新課回次页（顶栏の目次ボタンを出す）は renderRxLecture が setView の後で付ける
  const dir=navDir; navDir='none';
  try{ document.body.dataset.mode=(App.session&&App.session.mode==='exam')?'exam':'practice'; }catch(e){} // 模考降噪开关
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const v=view();
  v.style.position=''; v.style.zIndex=''; v.style.overflow=''; v.style.minHeight=''; // 防御性复位: 清掉旧版叠层方案可能遗留的内联样式
  const skipLeave=navSkipLeave; navSkipLeave=false;
  const directional = node && node.classList && (dir==='fwd'||dir==='back') && !reduce && !courseSwapping && !v.querySelector(':scope > .boot-skel'); // 開いて最初の画面は、待つあいだの枠と入れ替えるだけ（滑り込ませると、読んでいた行が動いて見える：清单 243）
  // 方向性+视差导航: 旧屏作离场层 fixed 钉住当前视觉位置(与滚动解耦)在上淡出, 新屏自方向滑入; 变暗走 ::after 遮罩(禁 filter:brightness)。reduced-motion / 就地重绘(语言切换/答题揭示)走 else 分支 = 同步原子替换(旧行为, 画面始终单层、无切换残留)。首帧/启动 old 为空 → 瞬时, 不做无来由滑入。
  if(directional){
    document.querySelectorAll('.nav-leave-fwd,.nav-leave-back').forEach(function(x){ try{ x.remove(); }catch(_){} }); // 快速连点: 先清残留离场层防堆叠
    const hadPrev=!!v.firstElementChild;
    const old=skipLeave?null:v.firstElementChild;
    if(old){
      const r=old.getBoundingClientRect();
      old.style.position='fixed'; old.style.top=r.top+'px'; old.style.left=r.left+'px';
      old.style.width=r.width+'px'; old.style.height=r.height+'px'; old.style.margin='0';
      old.classList.add(dir==='fwd'?'nav-leave-fwd':'nav-leave-back');
      old.setAttribute('aria-hidden','true'); old.inert=true; // 離場層は視覚演出専用 — 読み上げ木と Tab 順から即時除外(700ms の残置中に旧画面へ迷い込ませない)
      document.body.appendChild(old); // 移出 #view → 悬浮于内容之上(顶栏 z20 之下), 与 #view 清空解耦; fixed 故不随滚动跳位
      let od=false;
      const ocl=function(e){ if(e && e.target!==old) return; if(od) return; od=true; old.removeEventListener('animationend',ocl); try{ old.remove(); }catch(_){} };
      old.addEventListener('animationend',ocl);
      setTimeout(ocl, 700); // 兜底必清
    }
    v.innerHTML=''; v.appendChild(node); // old 已移走 → #view 清空后只挂新屏, 自然撑高 + 滚顶
    if(hadPrev){ // 有上一屏才给方向性入场 (首帧/启动为空 → 瞬时)；離場層を省いたときも入場は付ける
      node.classList.add(dir==='fwd'?'nav-enter-fwd':'nav-enter-back');
      let nd=false;
      const ncl=function(e){ if(e && e.target!==node) return; if(nd) return; nd=true; node.removeEventListener('animationend',ncl); try{ node.classList.remove('nav-enter-fwd'); node.classList.remove('nav-enter-back'); }catch(_){} };
      node.addEventListener('animationend',ncl);
      setTimeout(ncl, 700);
    }
  } else {
    v.innerHTML=''; v.appendChild(node); // 就地重绘 / reduced-motion: 同步原子替换 (旧行为, 单层无残留)
  }
  if(courseSwapping && !reduce){ // コース切替: ヴェールの下で差し替えた新画面を、ヴェールが引くのと同時に立ち上げる
    v.classList.remove('course-rise'); void v.offsetWidth; v.classList.add('course-rise','risen'); // risen：終わって course-rise を外すと、#view の元の動画（viewfade）がもう一度始まって薄くなっていた（清单 243）
    const cr=function(e){ if(e && e.target && e.target!==v) return; v.classList.remove('course-rise'); v.removeEventListener('animationend',cr); };
    v.addEventListener('animationend',cr); setTimeout(cr,600);
  }
  if(viewSwapFade && node && node.classList){ viewSwapFade=false; try{ node.querySelectorAll('.exblock').forEach(function(x){ x.classList.add('langslide'); }); }catch(_){} } // 语言切换: 全体フェード(.viewswap)は廃止 — 開始 .4 が ~3フレーム(~48ms)薄暗く留まり「空白閃」に見えた。innerHTML 差替は同期=空白フレーム無し → 瞬時原子入替 + 解说块(.exblock)のみ langSlide(問題文/選択肢は不動)
  if(dir==='fwd'||dir==='back') focusViewHead(node); // 本当の画面遷移だけ：焦点を新しい画面の見出しへ（BODY に落とさない・読み上げが新画面から始まる）
  if(keepScroll){ keepScroll=false; } else { window.scrollTo(0,0); } // 就地揭示(keepScroll)保位: 不滚顶 → 顶栏吸顶态不被强拉重算 → 不闪; 真导航/翻题 keepScroll=false → 仍滚顶
}
function focusViewHead(node){
  if(!node || !node.querySelector) return;
  const a=document.activeElement; if(a && a!==document.body && node.contains(a)) return; // 新画面の中にもう焦点があれば動かさない
  const h=node.querySelector('h1,h2'); if(!h) return;
  if(!h.hasAttribute('tabindex')) h.setAttribute('tabindex','-1');
  try{ h.focus({preventScroll:true}); }catch(e){}
}
function qtextNode(text,cls){ // 把题干里的【…】渲染成与正文分离的标签, 不改数据
  const wrap=el('div',{class:cls||'qtext jp'});
  const re=/【[^】]*】/g; let last=0,m;
  while((m=re.exec(text))!==null){
    if(m.index>last) wrap.appendChild(document.createTextNode(text.slice(last,m.index)));
    wrap.appendChild(el('span',{class:'qlabel',text:m[0]}));
    last=m.index+m[0].length;
  }
  if(last<text.length) wrap.appendChild(document.createTextNode(text.slice(last)));
  return wrap;
}
/* マーカー双色高亮: 术语上双色荧光底衬(粉=本课重点 q.concepts / 黄=你的弱项 weakness>0)。canonical 只读, 纯呈现; 无别名字段故按概念名子串匹配, prose 内逐字出现才命中 */
function qTerms(q){ if(!q||!q.concepts||!q.concepts.length) return null;
  const key=q.concepts.slice(); const w=(App.progress&&App.progress.weakness)||{};
  return { key:key, weak:key.filter(function(c){ return w[c]>0; }) }; }
function markTerms(text, terms){
  const frag=document.createDocumentFragment();
  const all=[].concat((terms&&terms.key)||[], (terms&&terms.weak)||[]), uniq=[];
  all.forEach(function(t){ if(t&&uniq.indexOf(t)<0) uniq.push(t); });
  if(!uniq.length){ frag.appendChild(document.createTextNode(text)); return frag; }
  uniq.sort(function(a,b){ return b.length-a.length; }); // 长术语优先, 防短匹配吃掉长
  const weakSet={}; ((terms&&terms.weak)||[]).forEach(function(t){ weakSet[t]=1; });
  const re=new RegExp('('+uniq.map(function(t){ return t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }).join('|')+')','g');
  let last=0,m;
  while((m=re.exec(text))!==null){
    if(m.index>last) frag.appendChild(document.createTextNode(text.slice(last,m.index)));
    frag.appendChild(el('mark',{class:'hl '+(weakSet[m[0]]?'hl-weak':'hl-key'),text:m[0]}));
    last=m.index+m[0].length; if(re.lastIndex===m.index) re.lastIndex++;
  }
  if(last<text.length) frag.appendChild(document.createTextNode(text.slice(last)));
  return frag;
}
function richExplain(text, terms){ // 把解说/模範解答里的 ［…］【…】小标题分段, 避免相邻两段粘在一起; terms 提供时给术语上双色マーカー
  const box=el('div',{class:'exsecs'});
  if(text==null) return box;
  const re=/【[^】]*】|［[^］]*］/g;
  const labels=[]; let m;
  while((m=re.exec(text))!==null) labels.push({i:m.index,s:m[0],e:m.index+m[0].length});
  if(!labels.length){ var _p=el('p',{class:'jp exsec'}); _p.appendChild(terms?markTerms(text,terms):document.createTextNode(text)); box.appendChild(_p); return box; }
  if(labels[0].i>0){ const lead=text.slice(0,labels[0].i).replace(/[\s\u3000]+$/,''); if(lead.trim()){ var _pl=el('p',{class:'jp exsec'}); _pl.appendChild(terms?markTerms(lead,terms):document.createTextNode(lead)); box.appendChild(_pl); } }
  labels.forEach(function(lab,k){
    const bodyEnd=(k+1<labels.length)?labels[k+1].i:text.length;
    const body=text.slice(lab.e,bodyEnd).replace(/^[\s\u3000]+/,'').replace(/[\s\u3000]+$/,'');
    const sec=el('p',{class:'jp exsec'},[ el('span',{class:'exseclabel',text:lab.s}) ]);
    if(body) sec.appendChild(terms?markTerms(body,terms):document.createTextNode(body));
    box.appendChild(sec);
  });
  return box;
}

/* ---------- storage (namespaced, schemaVersion, fail-safe) ---------- */
const PROGRESS_SCHEMA=1;
function nk(suffix){ return 'quiz:'+(App.course?App.course.id:'_')+':'+suffix; }
/* 旧課に新機能を課ごとに開くスイッチ（S1-d・course-manifest の features）。書いていない・true でないものは現行の動き。
 * 新課は契約で常に有効なので、この欄は読まない。 */
const FEATURE_KEYS=['answerFirst','spaced','optionMarks']; // printExport（旧課の印刷・書き出し）は 2026-10-15 に機能ごと下ろした
function feat(name){ const c=App.course; return !!(c && c.contract!==RX.CONTRACT && c.features && c.features[name]===true); }
/* 五態の厳格な読み（合成稿 v3.3「只有确实不存在才初始化」）：書く前に読む学習データの鍵は、無い（none）ときだけ初期値から作る。
 * 読めない（unreadable）・JSON が壊れている（corrupt）・形が分からない（unknown）ものは上書きしない（失敗即停）。ok＝形の検査 */
function lsRead5(key,ok){
  let raw; try{ raw=localStorage.getItem(key); }catch(e){ return {st:'unreadable'}; }
  if(raw==null) return {st:'none', v:null, raw:null};
  let v; try{ v=JSON.parse(raw); }catch(e){ return {st:'corrupt', raw:raw}; }
  return (ok && !ok(v)) ? {st:'unknown', raw:raw} : {st:'ok', v:v, raw:raw};
}
function lsObj(v){ return !!v && typeof v==='object' && !Array.isArray(v); }
let dataBadAt=0;
function dataBad(key){ // 読めない・壊れた学習データに書こうとした：書かずに未保存として知らせる（同じ画面で何度も出さない）
  if(writerOk) noteSave(key,false); pulseWriterBanner();
  if(Date.now()-dataBadAt>8000){ dataBadAt=Date.now(); try{ toast(t('dataUnreadable')); }catch(e){} }
  return false;
}
let progressBad=false; // 進度が読めない・壊れている（読み込み時）：空の進度を表示するが、書かない（上書きで消さない）
function lsGet(key,def){ try{ const v=localStorage.getItem(key); return v==null?def:JSON.parse(v); }catch(e){ return def; } }
/* 軟い容量の閘（合成稿 v3.3・補助）：この起源の localStorage の使用量（key＋value の文字数）を数え、学習データの鍵を「増やす」書き込みは見積もり容量の 90% を超えるなら止める（新しい作答の記録を止め、書き出し・整理を案内）。75% を超えたら一度だけ知らせる。
 * 減らす・同じ長さの書き込み、削除、戻し（lsSetRaw）、利用者が選んだ取り込みは止めない（整理・リセット・取り消し・復元の道を残す。取り込みは 4.2.0 と同じく実際の上限だけ：WLR3 必改 1）。保証ではなく可用性の補助：二つのタブがそれぞれ閘を通って合計で超えることはある */
let LS_CAP=2621440; // 見積もり容量（文字数）：5 MiB を UTF-16 で数えた値。各ブラウザの実際は S2 の R4b で確かめる
const lsSize={}; let lsUsed=0, lsUsedOk=false, quotaWarned=false, quotaNoticeAt=0, quotaHalt=false; // quotaHalt＝軟い閘で停記中（常駐の帯：WLR2 応修 5）
function lsScan(){ for(const k in lsSize) delete lsSize[k]; lsUsed=0; // 起動時・別のタブが全消去したとき：数え直す
  try{ for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k==null) continue; const v=localStorage.getItem(k)||''; lsSize[k]=k.length+v.length; lsUsed+=lsSize[k]; } lsUsedOk=true; }catch(e){ lsUsedOk=false; } quotaRecheck(); }
function quotaRecheck(){ if(quotaHalt && (!lsUsedOk || lsUsed<LS_CAP*0.9)){ quotaHalt=false; try{ renderWriterBanner(); }catch(e){} } } // 整理・削除で 90% を下回った：停記の帯を外す
function lsNote(k,v){ if(k==null) return; const n=(v==null)?0:(k.length+String(v).length); lsUsed+=n-(lsSize[k]||0); if(v==null) delete lsSize[k]; else lsSize[k]=n;  quotaRecheck(); }
function quotaRoom(key,s){ // 書いてよいか（副作用なし）。取り込みは入口で準入（quotaAdmitted）するので、ここを通らない（WLR3 必改 1）
  if(!lsUsedOk || !isCourseKey(key)) return true;
  const grow=key.length+s.length-(lsSize[key]||0);
  return grow<=0 || lsUsed+grow<=LS_CAP*0.9; }
let quotaAdmit=0; // 作答単元の入口（quotaStopped）で 90% 未満と確かめて準入した単元の中：鍵ごとの閘で半笔に割らない（WLR2 必修 2・口径一.5。4.2.0 は同じ条件で全部書く）。取り込みは入口で無条件に準入（WLR3 必改 1）
function quotaAdmitted(fn,self,args){ quotaAdmit++; try{ return fn.apply(self,args); }finally{ quotaAdmit--; } } // 入口の関数を「準入済み」で入り直す（入口で一度だけ包む）
function quotaGate(key,s){ // true＝書いてよい
  if(quotaAdmit>0 || quotaRoom(key,s)) return true;
  quotaHalt=true; if(writerOk) noteSave(key,false); renderWriterBanner(); pulseWriterBanner(); // 停記の常駐の帯（WLR2 応修 5）
  if(Date.now()-quotaNoticeAt>8000){ quotaNoticeAt=Date.now(); try{ toast(t('quotaStop')); }catch(e){} }
  return false; }
function quotaStopped(){ // 作答単元の入口（WLR1 WL-08）：見積もり容量の 90% 以上なら新しい作答を記録しない（書き込みが伸びるかどうかに依らない：日志の截尾などで伸びない作答も止める）。止めたら未保存の帯と案内
  if(!lsUsedOk || lsUsed<LS_CAP*0.9) return false;
  if(!quotaHalt){ quotaHalt=true; renderWriterBanner(); } pulseWriterBanner(); if(Date.now()-quotaNoticeAt>8000){ quotaNoticeAt=Date.now(); try{ toast(t('quotaStop')); }catch(e){} } // 書き手でも常駐の帯で停記を知らせる（閃くだけ・8 秒に一度の知らせでは足りない：WLR2 応修 5・原則 2）
  return true; }
function quotaWarn(){ if(!quotaWarned && lsUsedOk && lsUsed>LS_CAP*0.75){ quotaWarned=true; try{ toast(t('quotaWarn')); }catch(e){} } }
function lsSet(key,val){ if(!writeAllowed(key)){ if(writerOk) noteSave(key,false); return false; } const s=JSON.stringify(val); if(!quotaGate(key,s)) return false; try{ localStorage.setItem(key,s); lsNote(key,s); noteSave(key,true); if(isCourseKey(key)) quotaWarn(); return true; }catch(e){ noteSave(key,false); return false; } }
function lsDel(key){ if(!writeAllowed(key)){ if(writerOk) noteSave(key,false); return false; } try{ localStorage.removeItem(key); lsNote(key,null); noteSave(key,true); return true; }catch(e){ noteSave(key,false); return false; } }
function lsSetRaw(key,raw){ if(!writeAllowed(key)){ if(writerOk) noteSave(key,false); return false; } try{ localStorage.setItem(key,raw); lsNote(key,raw); noteSave(key,true); return true; }catch(e){ noteSave(key,false); return false; } } // 戻し・取り消しは容量の閘を通さない（閘で止めると戻せなくなる） // 退避しておいた生の文字列を書き戻す（取り込みの巻き戻し・取り消し）

/* ---------- 単一書き手：同じ課を複数のタブで開いたとき、記録を書けるのは「書き手」の文書一つだけ ----------
 * 排他は Web Locks（課ごとのロック）で取る。開いた順に待ち行列へ並び、先頭が書き手。ほかのタブは読むだけで、
 * 上部の帯の「こちらで続ける」で書き手に譲ってもらう（強奪はしない：合成稿 v3.3 決定 2＝B）。書き手が閉じれば次のタブが自動で引き継ぐ。
 * 書き手になる経路はすべて becomeWriter() を通り、必ず手元の記憶を捨ててストレージから読み直してから書く。
 * さらに書き込みのたびに同期的にフェンス札（writer 鍵の owner）を確かめ、通知が届く前に古い書き手が書く窓を狭める。
 * Web Locks の無い環境（安全でない文脈・古い Safari）では、最後に名乗った文書が書き手（フェンス札だけで排他）。
 * 札が読めない・書けないときは「保存できない」状態として書き込みを許さない。
 * 書き手は pagehide でロックを返す（握ったまま離れると WebKit で次の文書の読み込みが止まる）。そのとき札に leaving とタブ印を残し、
 * 同じタブ（再読み込みで戻ってくる本人）以外は少しのあいだ譲る。
 * 「こちらで続ける」は協調的な引き継ぎ：BroadcastChannel で書き手に頼み、書き手は未保存を書き切って書くのをやめ、札に引き継ぎ先を
 * 書いてからロックを返す。頼んだ側は待ち行列から順にロックを受け取り、読み直してから書く。返事がなければ（凍結など）強奪せず、約 3 秒で頼みを作廃して「そのタブに戻るか閉じて」と知らせる（合成稿 v3.3）。取得後は一律 400 ms 待ってから読み直す。
 * 知らせには送り手・代（札の n＝書き手になるたびに増える）・頼みの印を付ける。届く順は送り手ごとにしか揃わないので、新旧は受け取った時刻ではなく
 * 代で決める：その後に新しい書き手が決まった引き継ぎ・頼み・知らせは済んだものとして無視する（遅れて届いた古い知らせで、済んだ引き継ぎを巻き戻さない）。
 * 札そのものも遅れて届くことがある（WebKit ではタブをまたぐ localStorage の書き込みの届く順がロックの順とずれ、前の書き手が交出前に書いた札が
 * 次の書き手の札を上書きする）。ロックを持つ書き手は、自分より古い代の札を見たら遅れた書き込みとみなして札を書き直す（同じ代・新しい代なら本当に奪われた）。 */
const DOC_ID=Math.random().toString(36).slice(2)+Date.now().toString(36); // 文書ごとに一意（タブを複製しても別の ID）
const DOC_BORN=Date.now(), HANDOFF_GRACE=4000, HANDOFF_TIMEOUT=1500, LOCK_RETRY_MAX=3;
const HANDOFF_REQ_TTL=3000; // 合成稿 v3.3：「譲って」は時刻つき、約 3 秒で作廃（凍った書き手が目を覚まして、もう待つのをやめた頼みに譲らない）。頼んだ側もこの時間で見張りをやめる
const WRITER_SETTLE_MS=400, RO_BANNER_DELAY=1000; // 合成稿 v3.2〜3.3：取得写锁后一律等满 400 ms 再读数据・开写（跨标签传播实测 5〜41 ms，留约 10 倍）。只読の帯はその上（約 1 秒）待ってから出す（開くたびに閃かせない）
let noLocks=false; // Web Locks が無い：安全に書き手を一つに決められないので只読（合成稿 v3.3 四）
let writerPreparing=false, prepTimer=null, prepNoticeAt=0; // 準備中＝ロックは取ったが 400 ms 待っている間（只読の画面の道は通らない）
let lockSettled=false; // いま持っているロックについて、授けられてから 400 ms を待ち終えた（WLR1 WL-01：書き手になる入口はすべてこれが前提）
let PREV_TAB_TOKEN=null; // このタブで前の文書が使っていた印（同じタブで整頁遷移して戻った：導航型 navigate。V-09）。札の leaving がこの印なら、ロックを得た今は「このタブの前の文書が去った」と分かる
let TAB_TOKEN=(function(){ // 再読み込みをまたいで同じタブだと分かる印（複製・新規タブは別の印；複製が reload と報告されても起動時の名乗りで替える）
  let nav=''; try{ const e=performance.getEntriesByType('navigation')[0]; nav=e?e.type:''; }catch(e){}
  try{ PREV_TAB_TOKEN=sessionStorage.getItem('quiz:tabLeft'); sessionStorage.removeItem('quiz:tabLeft'); }catch(e){} // 前の文書が去るときに残した印だけを認め、一度読んだら消す。複製タブは元のタブが開いている間の sessionStorage を写すので、この印を持たない（WLR2 応修 6：複写された quiz:tab を前の文書と見なしていた）
  try{ let tk=sessionStorage.getItem('quiz:tab'); if(!tk || nav!=='reload'){ tk=DOC_ID; sessionStorage.setItem('quiz:tab',tk); } return tk; }catch(e){ return DOC_ID; }
})();
const WRITER_BC=(function(){ try{ return (typeof BroadcastChannel==='function')?new BroadcastChannel('reviewx-writer'):null; }catch(e){ return null; } })();
let unsavedKeys={}; // 書き手なのに書けなかった本課の鍵（札が読めない・保存先に書き込めない）。残っている間は書き手のまま「保存できません」の帯を出す。その鍵の次の書き込みが通れば消える（X15d-01：保存の失敗と書き手かどうかは別のこと）
function hasUnsaved(key){ return key ? !!unsavedKeys[key] : Object.keys(unsavedKeys).length>0; }
function noteSave(key,ok){ if(!isCourseKey(key)) return; const before=hasUnsaved(); if(ok) delete unsavedKeys[key]; else unsavedKeys[key]=1; if(before!==hasUnsaved()) renderWriterBanner(); } // 只読のタブが書かないのは数えない（呼ぶ側で書き手のときだけ）
let replacingData=false; // 取り込み・取り消し・全消去のあとの再読み込み：離页で記憶の古い値を書き戻さない
function dataReplaced(){ replacingData=true; clearUnsaved(); try{ if(App.session){ pauseSessionClock(App.session); App.session=null; } if(App.rxRun){ if(typeof rxClearTimer==='function') rxClearTimer(); App.rxRun=null; } }catch(e){} } // 記憶の会話も終える：visibilitychange・blur が pagehide より先に来ても古い模試を書かない（WLR1 合并裁定 三-7）。新課の限時の練習も止める：再読み込みまでに到点して置き換えたデータへ時間切れを書かない（WLR2 応修 7・WLR-B 四、軽重置と同じ） // 取り込み・取り消し・全消去で存档を置き換えた（続けて再読み込みする）：この文書は離页で記憶の古い値を書き戻さない（合成稿 v3.3「替换数据后不写回」）
function onPageHide(){ if(!replacingData){ try{ if(typeof readerFlush==='function') readerFlush(); if(typeof rxLeave==='function') rxLeave(); }catch(e){} if(writerOk && hasUnsaved(nk('progress'))) saveProgress(); if(App.session && App.session.mode==='exam' && writerOk) persistExam(); } leaveWriter(); navGen++; } // 閉じる・移る直前（pagehide）：4.2.0 と同じく書けずにいた進度と模試を書く
function clearUnsaved(){ const had=hasUnsaved(); unsavedKeys={}; if(had) renderWriterBanner(); } // 記憶を捨てて読み直したとき
function forgetUnsaved(key){ if(!unsavedKeys[key]) return; delete unsavedKeys[key]; if(!hasUnsaved()) renderWriterBanner(); } // 書けなかった操作そのものが取りやめになった：待つものが無いので印を外す（「書けた」ではない：X15e-01）
let handoffReq=null; // 自分が出した「譲って」：{cid, id, superseded}（他の頼み手に先を越されたら、その書き手が決まってから頼み直す）
let writerGen=0, reqSeq=0; // writerGen＝自分が書き手になったときの代
const courseGen={}; // 課ごとに持つ：known＝これまでに知ったいちばん新しい代（札・知らせから）、hint＝BroadcastChannel で受けた知らせ（{kind:'handoff',to,gen,at}／{kind:'leaving',tab,gen,at}：札の伝わりが遅いエンジンでも譲れるように）
function cg(){ const k=App.course?App.course.id:''; return courseGen[k]||(courseGen[k]={known:0,hint:null}); } // 代は課ごとに数える（切課しても、ほかの課の代・知らせが混ざらない）
function noteGen(n){ const s=cg(); if(typeof n==='number' && n>s.known) s.known=n; }
let brokenReq=false; // 保存の故障で認領に失敗したとき、そこで終えた頼みがあった（押した意図）。譲るときに頼みとして登記し直す（CR433-39c 必修 1）
let writerOk=false, storageBroken=false, lockRetrying=false, lockAbort=null, lockRelease=null, lockCourse=null, bannerTimer=null, yieldTimer=null, retryTimer=null, handoffTimer=null, lockFailures=0;
function writerKey(){ return nk('writer'); }
function readFence(){ try{ const f=JSON.parse(localStorage.getItem(writerKey())||'null'); if(f) noteGen(f.n); return f; }catch(e){ return undefined; } } // undefined＝読めない
function fenceLost(){ return fenceState()==='lost'; } // 札が読めて、ほかの文書の名になっている（読めない・書き直しを確かめられないのは保存の故障で、失権ではない：X15-02・X15b-02）
function ownsFence(){ const f=readFence(); return !!(f && f.owner===DOC_ID); }
function claimFence(){ // フェンス札を自分の名で書き、読み戻して確かめる。失敗＝保存できない
  try{ const f=readFence(); if(f===undefined) return false;
    const n=Math.max((f&&f.n)||0,cg().known)+1; // 札の伝わりが遅くても、知らせで知った代より小さい代を名乗らない
    localStorage.setItem(writerKey(),JSON.stringify({owner:DOC_ID,n:n,ver:APP_VERSION,lp:LOCK_PROTO})); // ver＝この書き手の版（ver の無い札＝4.2.0 以前の書き手：更新後の確認門）
    if(!ownsFence()) return false;
    writerGen=n; noteGen(n); return true; }catch(e){ return false; }
}
function staleFence(f){ // 札が、自分より古い代の書き手の遅れて届いた書き込み（引き継ぎ・離脱の印など）で上書きされた。WebKit ではタブをまたぐ書き込みの届く順がロックの順とずれる
  if(fenceGone(f)) return true; // 札そのものが無い：同じ代で書き直す
  return !!(writerOk && lockRelease && f && f.owner!==DOC_ID && typeof f.n==='number' && f.n<writerGen);
}
function fenceGone(f){ // 札が丸ごと消えた（清单 290）。iPhone の Safari は、7 日のあいだ一度も押されていないサイトの保存を、開いて 5 秒ほどで全部消す。ほかの文書が取ったのではない：取った文書なら自分の札を残すし、この課のロックもこちらには無い。ロックをこの課で持つ書き手だけが当てはまる（持たない文書は、札が無くても自分からは名乗らない）
  return f===null && !!(writerOk && lockRelease && App.course && lockCourse===App.course.id);
}
function fenceState(){ // 札を一度だけ読んで決める（X15b-02）：'mine'＝自分（古い代の遅れた札は書き直し、読み戻して確かめた）・'lost'＝別の文書（同じ代か新しい代＝本当に奪われた）・'broken'＝読めない／書き直しを確かめられない（保存の故障で、失権ではない）
  const f=readFence();
  if(f===undefined) return 'broken';
  if(f && f.owner===DOC_ID) return 'mine';
  if(!staleFence(f)) return 'lost';
  try{ localStorage.setItem(writerKey(),JSON.stringify({owner:DOC_ID,n:writerGen,ver:APP_VERSION,lp:LOCK_PROTO})); }catch(e){ return 'broken'; } // ロックを持つ書き手が札を書き直す
  const g=readFence();
  if(g===undefined) return 'broken';
  return (g && g.owner===DOC_ID)?'mine':'lost';
}
function fenceMine(){ return fenceState()==='mine'; } // 札が自分のものか（札の持ち主を確かめる所はすべて fenceState を通す）
function confirmWriter(){ // この書き込みを通してよいか。札が別の文書のもの（lost）なら只読へ。読めない・書き直しを確かめられない（broken）は一時的な保存の故障：この一回だけ通さず、書き手のまま次の書き込みで確かめ直す（只読・ロック保持・戻る道なし、の組み合わせを作らない：X15c-01）
  const st=fenceState(); if(st==='mine') return true;
  if(st==='lost' && writerOk) setWriter(false);
  return false;
}
function holdsWriter(){ // いまこの文書が書き手か（札まで確かめる）。違えば只読に切り替えて帯を光らせる
  if(writerOk && confirmWriter()) return true; // 古い代の遅れた書き込みなら書き手のまま札を戻す。同じ代・新しい代の別の文書なら本当に奪われた（通知より先に気づいた）：只読へ
  pulseWriterBanner(); return false;
}
function isCourseKey(key){ // この課の名前空間の鍵（札を除く）
  return !!App.course && typeof key==='string' && key.indexOf('quiz:'+App.course.id+':')===0 && key!==writerKey();
}
function writeAllowed(key){ // この課の名前空間（札を除く）へ書けるのは、札を持つ書き手だけ
  if(!isCourseKey(key)) return true;
  return holdsWriter();
}
function yieldDelay(){ // ロックを受け取ったが譲るべきときの残り時間：引き継ぎ先が別の文書／離れた書き手が別のタブ
  const f=readFence(); if(f && f.owner===DOC_ID && !f.handoffTo) return 0; // 自分の卡で引き継ぎ先が無い（bfcache から戻った・自分の leaving 卡）：待たない。自分が譲った卡（handoffTo あり）は「まだ自分のもの」ではない（#25 改①）
  const now=Date.now(), s=cg(), h=(s.hint && s.hint.gen>=s.known)?s.hint:null; // h＝札より先に届く知らせ（エンジンによっては札の伝わりが遅い）。その後に書き手が決まった知らせは済んでいる
  let hand=null; // いちばん新しい「引き継ぎ先」：札と知らせのうち代の新しいほう（古い札の引き継ぎ先に惑わされない）
  if(f && f.handoffTo) hand={to:f.handoffTo,gen:f.n||0,at:f.at||0,own:f.owner===DOC_ID};
  if(h && h.kind==='handoff' && (!hand || h.gen>=hand.gen)) hand={to:h.to,gen:h.gen,at:h.at,own:false}; // hint は自分からは来ない（文書ごとに BC は一つ、BC は送り手に返らない）。この前提が崩れると交出方が旁観者の段に落ちる
  if(hand){ if(hand.to===DOC_ID) return 0; // 受方：待たない
    const k=(hand.own && hand.gen>=s.known)?2:3; // 交接の途中（#25 改②）：今の交出方（自分の卡で代が既知の最新以上）は at＋3 s、それ以外の旁観者は at＋4.5 s。受方が認領しないまま閉じたら交出方が先に戻る（R2b）
    return Math.max(0,hand.at+HANDOFF_TIMEOUT*k-now); } // 限界（DS433b 最終設計説明 第二節「已知局限」と同じ定義）：計時器が 1 s を超えて遅れると旁観者が先になりうる。旁観者が受锁後 400 ms のうちに handing も交出卡も受け取らなければ割り込みうる（卡と二つの BC が揃って遅れる形に限らない：handing(B→A) が落ち、卡が 0.4〜3 s 遅れる形も）
  let wait=0;
  const sameTab=function(tk){ return tk===TAB_TOKEN || (!!PREV_TAB_TOKEN && tk===PREV_TAB_TOKEN); }; // 同じタブの前の文書（再読み込み・整頁遷移で戻った：V-09）
  if(f && f.leaving && !(f.tab ? sameTab(f.tab) : f.leaving<DOC_BORN)) wait=Math.max(wait,f.leaving+HANDOFF_GRACE-now); // 同じタブの再読み込み・整頁遷移は待たない（ロックはもう得ている＝前の文書は去った。あとは一律 400 ms：合成稿 v3.3）。タブ印のない旧形式の札は生まれた時刻で見る
  if(h && h.kind==='leaving' && !sameTab(h.tab)) wait=Math.max(wait,h.at+HANDOFF_GRACE-now);
  return Math.max(0,wait);
}
function becomeWriter(){ // 書き手になる唯一の入口
  if(navigator.locks && navigator.locks.request && !(lockSettled && lockRelease)) return false; // 同じ授锁で 400 ms を待ち終えていなければ、認領も読み直しもしない（合成稿 v3.3 口径一.6）
  const hadExam=!!(App.session && App.session.mode==='exam');
  const claimed=claimFence(); // 先に札を取ってから読み直す（読んだ後・札を取る前に古い書き手が書いた分を取りこぼさない）
  if(!claimed){ storageBroken=true; setWriter(false); brokenReq=brokenReq||!!handoffReq; if(handoffTimer){ clearTimeout(handoffTimer); handoffTimer=null; } handoffReq=null; return false; } // 接管できなかった：会話・記憶は消さない（CR-21：消してから戻っていた）。自分の頼みは終える（ロックはここにある：見張りが 3 s 後に「書き手の標籤へ」と誤って知らせないように。知らせは保存の故障の帯：CR433-39b 一.1）
  const lost=(typeof lostNow==='function')?lostNow():null; // 読み直すと消える「保存できなかったもの」（告知と复制だけ：合成稿 v3.3 四。同じ処理の最後に見せ、持ち越さない）
  if(hadExam) App.session=null; // 試験は古い記憶を捨て、ストレージ側の状態から開き直す
  loadProgress(); clearUnsaved(); // 記憶を捨てて読み直した：書けずにいた記録はもう無い
  storageBroken=false; lockRetrying=false; brokenReq=false;
  if(handoffTimer){ clearTimeout(handoffTimer); handoffTimer=null; }
  const req=handoffReq?handoffReq.id:null;
  handoffReq=null; cg().hint=null;
  bcPost({t:'claimed',course:App.course.id,from:DOC_ID,gen:writerGen,req:req}); // 書き手が決まった：先を越された頼み手はこの書き手に頼み直す
  setWriter(true);
  if(pendingMigration) backupOldProgress(pendingMigration); // 迁移待ち：保存が始まる前に旧データを退避
  reconcileExam(); // 旧形式の試験記録の整理（書き手になってから）
  if(hadExam){ if(readExam()) resumeExam(); else goHome(); }
  else if(!(typeof rxStill==='function' && rxStill())) rerenderCurrent(); // 新課の回の頁・首页は、変わった所だけ（清单 243）
  if(lost) showLostDrafts(lost);
  return true;
}
/* 更新後の確認門（合成稿 v3.3・#39 設計説明 v4）：版が変わって最初の起動では書き込みを閉じ、「ほかに開いている reviewX のタブを再読み込みするか閉じて」と確かめてから開く（旧版のタブと交互に書かない）。
 * 第 0 步：lp を持ち LOCK_PROTO と違う札があり、quiz:ackLp が LOCK_PROTO でなければ、版に関わらず出す。次に版の規則：確かめた版（quiz:ackVer）が今の版以上（ackCovers：verCmp≥0）なら出さない。
 * そうでなく、旧い版の書き手の札（isOldCard：ver が今の版より古い〔verCmp<0〕・読めない、lp も ver も無い）が残っていれば出す：旧版がこの端末で書き手だった＝更新後。初めて使う端末では出さない。
 * どのタブで確かめても、確認で ack（quiz:ackVer）を書いたときは、その storage 事件で同じ版のほかのタブも開く。ack が既に自分以上で書かなかったとき・書けなかったときは開かない（#39 設計説明 v4 第二節 6）。新版のコードは旧版のページを閉じられない：これが門にできる上限 */
const ACK_KEY='quiz:ackVer', ACK_LP_KEY='quiz:ackLp';
/* LOCK_PROTO＝写锁の協議の代号（#39）。札（quiz:<課>:writer）に lp として書く。札の意味や鍵の名を変えたら 1 増やす。将来の版への約束：
 * quiz:ackLp を読み、lp:1 の札（lp の無い札も）を「協議が違う」と見なし、確認钮と門の無い出口で自分の lp を ackLp に書く（先に読み、等しければ書かない）。
 * 守らないと「協議が切り替わるたびに一度だけ門」が成り立たない（S1 #39 設計説明 v4 第二節 2） */
const LOCK_PROTO=1;
const VER_RE=/^\d+(\.\d+){2,}$/; // 版の形：三段以上の数字（4.3.3・4.3.0.2）。'9'・'4.3'・'4.3.3-rc1'・数字・null は不正（発布検査 ver_monotonic.py と同じ口径）
function verCmp(a,b){ if(!(typeof a==='string' && VER_RE.test(a) && typeof b==='string' && VER_RE.test(b))) throw new TypeError('verCmp: bad version'); // 段ごとに数値で比べ、足りない段は 0（4.3.3＝4.3.3.0）
  const x=a.split('.').map(Number), y=b.split('.').map(Number); for(let i=0;i<Math.max(x.length,y.length);i++){ const d=(x[i]||0)-(y[i]||0); if(d) return d<0?-1:1; } return 0; }
function appVerOk(){ return typeof APP_VERSION==='string' && VER_RE.test(APP_VERSION); }
function ackCovers(v){ if(!appVerOk()) return v===APP_VERSION; return typeof v==='string' && VER_RE.test(v) && verCmp(v,APP_VERSION)>=0; } // 確かめた版が自分以上（回滾先は新しい版の確認を引き継ぐ）
function isOldCard(f){ // 旧い版の書き手の札か
  if(!f) return false;                           // 札が無い（null）・偽値：4.3.2 の !!f と同じく旧卡としない
  if(typeof f!=='object') return true;           // 真値の非対象（5・'x'・true）：旧卡として門を出す（in で抛ると起動が止まる：DS433c-c 必修 1）
  if(('lp' in f) && !('ver' in f)) return false; // lp があって ver の鍵が無い：第 0 步が lp で判じる。ver の鍵があって値が不正なら下の坏値へ（必修 2）
  if(!appVerOk()) return f.ver!==APP_VERSION;
  return !(typeof f.ver==='string' && VER_RE.test(f.ver)) || verCmp(f.ver,APP_VERSION)<0; }
function lpMismatch(f){ return !!f && typeof f==='object' && ('lp' in f) && f.lp!==LOCK_PROTO; } // 協議の違う札（lp の無い札・非対象は版の規則へ）
function ackLpMark(){ return lsGet(ACK_LP_KEY,null)===LOCK_PROTO || lsSet(ACK_LP_KEY,LOCK_PROTO); } // 先に読み、等しければ書かない。戻り値＝書いた後に自分の協議になっているか
function writerCards(){ return Object.keys(lsSize).filter(function(k){ return /^quiz:.+:writer$/.test(k); }).map(function(k){ return lsGet(k,null); }); }
let updateGateOn=false;
function updateGateInit(){ // 起動時（lsScan の後、最初の requestWriter の前）
  const cards=lsUsedOk?writerCards():null;
  if(lsUsedOk && cards.some(lpMismatch) && lsGet(ACK_LP_KEY,null)!==LOCK_PROTO){ updateGateOn=true; return; } // 第 0 步：協議の違う札があり、この協議をまだ確かめていない（版に関わらず門）
  if(ackCovers(lsGet(ACK_KEY,null))){ if(lsUsedOk) ackLpMark(); return; } // 早退（門の無い出口一）：第 0 步を通った＝協議の違う札が無いか ackLp が既に自分。鍵を数えられないときは lp を見ていないので書かない
  if(!lsUsedOk){ try{ localStorage.getItem(ACK_KEY); }catch(e){ return; } updateGateOn=true; return; } // 鍵を数えられなかった：旧版の跡が無いと確かめられないので門を出す（確かめずに ack を書かない：WLR1 合并裁定 三-8）。ただし保存そのものが使えない（触るだけで例外）なら門は出さない：旧版も書けない。理由は「保存できません」の帯が知らせる（S2 B-009：更新の門を出すと原因を取り違える）
  if(!cards.some(isOldCard)){ if(!ackCovers(lsGet(ACK_KEY,null))) lsSet(ACK_KEY,APP_VERSION); ackLpMark(); return; } // 旧い版の書き手の跡が無い（初めて使う・同じ版・回滚先）：門は要らない（門の無い出口二）。ack は自分以上なら書き下げない
  updateGateOn=true;
}
function showUpdateGate(oldHolder){ // oldHolder＝並んでいる間に、ロックを持つのが旧版（札に ver が無い）と分かった：確かめても開かず、閉じるだけ（そのタブが閉じればロックが回ってくる）
  if(document.querySelector('#modalRoot [data-update-gate]')) return;
  openModal(modalShell(t('updateGateTitle'),[ el('div',{'data-update-gate':'1'},[ el('p',{class:'jp',text:t('updateGateBody')}),
    el('div',{class:'row',style:'margin-top:14px;gap:10px'},[ el('button',{class:'btn',text:t('updateGateOk'),onclick:function(){ if(oldHolder) closeModal(true); else { const okLp=ackLpMark(), okAck=ackCovers(lsGet(ACK_KEY,null)) || lsSet(ACK_KEY,APP_VERSION); if(!(okLp && okAck)) toast(t('updateGateAckFail')); openUpdateGate(); } }}) ]) ]) ],{noClose:true})); // 門は × を描かない（押しても閉じない＝closeModal が門を拒むのに見えていると、固まったと思われる：S8 模擬器冒烟 10-25）。oldHolder は確認ではない：ack も ackLp も書かない。どちらかが書けなければ一度だけ知らせ、この標籤は開く（DS433c-c 必修 3） // 門はこのボタンでしか閉じない（外側の押下・Esc・戻るでは閉じない：三-8）。確かめた版が書けなくても、このタブは開けて知らせる
}
function openUpdateGate(){ if(!updateGateOn) return; updateGateOn=false; if(document.querySelector('#modalRoot [data-update-gate]')) closeModal(true); if(App.course) requestWriter(); if(typeof swUpgBar==='function') swUpgBar(); } // 門が開いたら、首页なら升版後の条（門＞条の順）
function requestWriter(){ // ロックの待ち行列に並ぶ（強奪はしない：合成稿 v3.3 決定 2＝B）
  if(!App.course) return;
  if(updateGateOn){ if(!writerOk) setWriter(false); showUpdateGate(false); return; } // 更新後の確認がまだ：書き込みは閉じたまま
  const cid=App.course.id;
  if(!(navigator.locks && navigator.locks.request)){ noLocks=true; setWriter(false); return; } // Web Locks が無い：只読にして知らせる（以前は「最後に名乗った文書が書き手」）
  if(yieldTimer){ clearTimeout(yieldTimer); yieldTimer=null; }
  if(retryTimer){ clearTimeout(retryTimer); retryTimer=null; }
  if(lockAbort){ try{ lockAbort.abort(); }catch(e){} lockAbort=null; }
  const ac=new AbortController(); lockAbort=ac;
  if(!writerOk) setWriter(false); // 待っている間は読むだけ（すぐ取れれば帯は出ない）
  let granted=false, lost=false, req;
  try{ req=navigator.locks.request('reviewx-writer:'+cid, {signal:ac.signal}, function(){
    granted=true; lockFailures=0;
    if(!App.course || App.course.id!==cid) return; // 課を離れた後に届いた
    if(lockAbort===ac) lockAbort=null;
    return new Promise(function(res){ // ロックを持ったまま一度タスクを譲ってから決める：先に届いている知らせ（引き継ぎ先）を読み込んでから（WebKit では順が逆になりうる）
      setTimeout(function(){
        if(lost || !App.course || App.course.id!==cid){ res(); return; } // その間に奪われた／課を離れた
        const wait=yieldDelay();
        if(wait){ res(); yieldFor(cid,wait); return; } // ロックはすぐ返して待つ
        lockCourse=cid; lockRelease=res; lockSettled=false; // 課を離れるまで持ち続ける。この授锁の 400 ms はまだ
        writerPreparing=true; prepUI(true);
        prepTimer=setTimeout(function(){ prepTimer=null; writerPreparing=false; prepUI(false);
          if(lost || !App.course || App.course.id!==cid || lockRelease!==res) return; // 待つ間に奪われた・課を離れた・返した
          lockSettled=true; if(writerOk) return; claimOrYield(); },WRITER_SETTLE_MS); // もう書き手なら名乗り直さない（二度目の becomeWriter で代が二つ進み、模試が開き直されるのを防ぐ：WLR1 合并裁定 一-1①） // 排队で来ても、すぐ取れても、札や知らせに何が見えても、取得後は一律 400 ms 待ってから読み直して書き始める（N-S2-03：前の書き手の最後の一笔を読み落とさない）
      },0);
    });
  }); }catch(e){ req=Promise.reject(e); }
  req.catch(function(err){ // 持っていたロックを（4.2.0 以前の版のタブに）steal された／自分で取りやめた／取れずに拒まれた
    lost=true;
    if(lockCourse===cid){ lockCourse=null; lockRelease=null; lockSettled=false; }
    if(!App.course || App.course.id!==cid || ac.signal.aborted) return;
    if(writerOk) setWriter(false);
    if(granted){ requestWriter(false); return; } // steal された：待ち行列へ並び直す（引き継いだタブが閉じれば自動で戻る）
    lockFailed(cid);
  });
}
function yieldFor(cid,wait){ yieldTimer=setTimeout(function(){ yieldTimer=null; if(App.course && App.course.id===cid) requestWriter(false); },wait+50); } // 譲って待つ：期限が来たら並び直す
function claimOrYield(){ // 持ったロックの 400 ms が明けた：認領の直前にもう一度、譲るべきか確かめる（#25 改③：400 ms の間に届いた交出卡・知らせ・leaving を使う）。0 なら書き手に、そうでなければロックを返して待つ。授锁後の待ち明け（requestWriter）と保存の故障からの名乗り直し（takeOverWriter）が共用する
  const cid=lockCourse, wait=yieldDelay();
  if(!wait) return becomeWriter();
  const r=lockRelease; lockRelease=null; lockCourse=null; lockSettled=false; if(r) r();
  yieldFor(cid,wait); return false; // 次に受け取ったときも 400 ms を待ち直す（requestWriter の授锁の道）
}
function lockFailed(cid){ // ロック API に拒まれた（SecurityError など）：間を置いて数回だけやり直し、だめなら「保存できない」に落とす
  lockFailures++; lockRetrying=true; // やり直しの間も「保存できない」と出す（別のタブのせいではない）
  if(lockFailures>LOCK_RETRY_MAX){ storageBroken=true; setWriter(false); return; } // 無限には繰り返さない（再読み込みでやり直せる）
  setWriter(false);
  retryTimer=setTimeout(function(){ retryTimer=null; if(App.course && App.course.id===cid) requestWriter(false); },500*Math.pow(2,lockFailures-1));
}
function releaseWriter(){ // 課を離れる：ロックを返し、待ちも取りやめる
  brokenReq=false;
  if(writerOk && typeof rxInterrupt==='function') rxInterrupt(); // 離页・切課で書き手を手放す：限時の練習は中断（往返キャッシュから戻って自動で記録しない：総指揮 (c)）
  if(yieldTimer){ clearTimeout(yieldTimer); yieldTimer=null; }
  if(retryTimer){ clearTimeout(retryTimer); retryTimer=null; }
  if(handoffTimer){ clearTimeout(handoffTimer); handoffTimer=null; }
  if(prepTimer){ clearTimeout(prepTimer); prepTimer=null; } if(writerPreparing) prepUI(false); writerPreparing=false; lockSettled=false;
  handoffReq=null; writerGen=0; unsavedKeys={};
  lockFailures=0; lockRetrying=false;
  if(lockAbort){ try{ lockAbort.abort(); }catch(e){} lockAbort=null; }
  if(lockRelease){ const r=lockRelease; lockRelease=null; lockCourse=null; r(); }
  writerOk=false;
}
function leaveWriter(){ // pagehide：札に leaving とタブ印を残してからロックを返す（bfcache から戻れば pageshow で並び直す）
  try{ sessionStorage.setItem('quiz:tabLeft',TAB_TOKEN); }catch(e){} // このタブで次に生まれる文書にだけ「前の文書はこの印」と渡す（WLR2 応修 6）
  if(writerOk){
    try{ if(fenceMine()) localStorage.setItem(writerKey(),JSON.stringify({owner:DOC_ID,n:writerGen,ver:APP_VERSION,lp:LOCK_PROTO,leaving:Date.now(),tab:TAB_TOKEN})); }catch(e){} // 代は自分が確かめた代（読み直した札の n を写さない：X15b-01）
    try{ if(WRITER_BC && App.course) WRITER_BC.postMessage({t:'leaving',course:App.course.id,from:DOC_ID,gen:writerGen,tab:TAB_TOKEN}); }catch(e){}
  }
  releaseWriter();
}
function onWriterKeyChanged(){ // 別の文書が札を書いた（steal の通知より先に届くこともある）
  if(writerOk) confirmWriter(); // 古い代の遅れた書き込みなら札を戻して書き手のまま
  const f=readFence();
  if(f && !f.leaving && !f.handoffTo && f.owner!==DOC_ID){ // 他の文書の普通の卡（引き継ぎ先も離脱の印も無い）
    const hn=cg().hint; if(hn && typeof f.n==='number' && f.n<=hn.gen) return; // 知らせより新しくない卡（同じ代の認領卡が遅れて届いた）：その代の後の交接を覚えた hint を消さない（#25 改⑦。消すと割り込む）。この return は下の早めの並び直しも飛ばす（hint が残る限り受锁しても譲るので、並び直しは yieldTimer の期限か新しい代の卡に任せてよい：害なし）
    cg().hint=null; // 引き継ぎ・再読み込みは済んだ
    if(yieldTimer) requestWriter(false); // 戻ってきた本人／引き継ぎ先が取った：その後ろに並ぶ
  }
  else if(f && f.owner!==DOC_ID && f.handoffTo===DOC_ID && (f.n||0)>=cg().known && yieldTimer) requestWriter(false); // 卡で「自分に譲る」と知った受方（handing が落ちた・遅れた）：すぐ並び直す。最新の代の卡だけ（#25 改④b）
  if(f && f.owner!==DOC_ID && ((f.handoffTo && f.handoffTo!==DOC_ID) || f.leaving) && !writerOk && storageBroken && lockSettled && lockRelease && yieldDelay()) brokenYield(false); // 保存の故障でロックを持ったまま、ほかの標籤あての交出卡・離脱の札を見た：自分から譲る（CR433-39b 一.3・CR433-39c 必修 2：handing・leaving の知らせの道と同じ）
}
function bcPost(m){ try{ if(WRITER_BC) WRITER_BC.postMessage(m); return !!WRITER_BC; }catch(e){ return false; } }
function handOff(to,req){ // 協調的に譲る：未保存を書き切る→（書けたら）引き継ぎを告げる→札に引き継ぎ先→書くのをやめる→ロックを返す→後ろに並び直す
  if(!writerOk || !lockRelease || !App.course) return;
  if(fenceLost()){ setWriter(false); return; } // もう書き手でない（失権の知らせがまだ届いていない）：断らずに退く。頼みには今の書き手が応える
  const cid=App.course.id;
  const flush=function(){ let ok=true; // 譲る前に書けずにいたものを書き切る：練習の進度（書けなかったときだけ：X15d-02）と模試（記述の下書き・時計）
    if(hasUnsaved(nk('progress')) && !progressBad) ok=(saveProgress()!==false) && ok; // 読めない進度（progressBad）は書かない＝書き切るものも無い：交接を断らない（S2 v5 P3 活性。データは変えない）
    if(App.session && App.session.mode==='exam' && examStoreOk()) ok=(persistExam()!==false) && ok; // 読めない模試の記録には書かない＝書き切るものも無い：交接を断らない（WLR2 応修 8、progressBad と同じ。記憶の模試は譲った先には渡らない：口径二.2 と同類として登記）
    return ok; };
  let saved=true;
  try{ saved=flush(); }catch(e){ saved=false; }
  if(!saved && !fenceLost()){ try{ saved=flush(); }catch(e){ saved=false; } } // 一時的な故障なら一度だけ書き直す（有界）：直ればそのまま引き継ぐ（X15c-01）
  if(!saved){
    if(fenceLost()){ if(writerOk) setWriter(false); return; } // 書く間に札が移っていた：保存の故障ではないので断りは出さない
    // 書き手のまま書きかけを残せない：譲らない（ロックも札もそのまま、書きかけはこのタブに残る）。頼んだ側には断り、こちらにも知らせる
    bcPost({t:'refused',course:cid,from:DOC_ID,gen:writerGen,to:to,req:req});
    toast(t('handoffSaveFailed'));
    return;
  }
  bcPost({t:'handing',course:cid,from:DOC_ID,gen:writerGen,to:to,req:req}); // 書き手は生きていて、この相手に譲る（ほかの頼み手は強奪せず待つ）
  try{ const f=readFence(); if(f && f.owner===DOC_ID) localStorage.setItem(writerKey(),JSON.stringify({owner:DOC_ID,n:writerGen,ver:APP_VERSION,lp:LOCK_PROTO,handoffTo:to,at:Date.now()})); }catch(e){}
  setWriter(false);
  const r=lockRelease; lockRelease=null; lockCourse=null; lockSettled=false; r();
  requestWriter(false); // 引き継いだタブが閉じれば自動で戻る
}
function armHandoffTimer(ms,giveUp){ // 頼んだあとの見張り：giveUp＝返事が無ければ頼みを終えて知らせる（強奪はしない：合成稿 v3.3）；そうでなければ頼み直す
  if(handoffTimer) clearTimeout(handoffTimer);
  const cid=handoffReq&&handoffReq.cid;
  handoffTimer=setTimeout(function(){ handoffTimer=null;
    if(writerPreparing && handoffReq && App.course && App.course.id===cid){ armHandoffTimer(WRITER_SETTLE_MS,giveUp); return; } // 準備中に期限が来た：結末は準備明けに持ち越す（譲れば提示か頼み直し、書き手になれば becomeWriter が片づける：#25 改⑥）
    if(writerOk){ handoffReq=null; return; } // 書き手になった：頼みはもう要らない（残すと交出後の claimed で頼み直してしまう：H2 の兜底）
    if(!handoffReq || !App.course || App.course.id!==cid) return;
    if(giveUp){ handoffReq=null; noReplyNotice(); } // 頼みはここで終える。待ち行列には並んだまま（相手が閉じればロックが回ってくる）。帯の「こちらで続ける」から頼み直せる
    else sendHandoff();
  },ms);
}
function noReplyNotice(){ // 書き手のタブが応えない（iOS の背景で凍っている等）：強奪せず、只読のまま「そのタブに戻るか閉じて」と知らせる（合成稿 v3.3 決定 2＝B）
  pulseWriterBanner(); toast(t('writerNoReply')); }
function sendHandoff(){ // 「譲って」を出す（時刻つき：約 3 秒で作廃。書き手が応えなければ強奪せず知らせる）
  if(!handoffReq) return;
  handoffReq.superseded=false;
  readFence(); // 今の代を確かめてから頼む（頼みの代が古すぎると、済んだ頼みとして無視される）
  if(!bcPost({t:'handoff',course:handoffReq.cid,from:DOC_ID,to:DOC_ID,gen:cg().known,req:handoffReq.id,at:Date.now()})){ handoffReq=null; noReplyNotice(); return; } // 知らせが送れない：強奪せず只読のまま
  armHandoffTimer(HANDOFF_REQ_TTL,true);
}
function onWriterMessage(e){ const m=(e && e.data)||{}; // 別のタブからの知らせ
  if(m.t==='tab-hello'){ if(m.tab===TAB_TOKEN && m.doc!==DOC_ID) bcPost({t:'tab-dup',tab:m.tab,to:m.doc}); return; } // 同じタブ印の文書が生まれた＝複製
  if(m.t==='tab-dup'){ if(m.to===DOC_ID && m.tab===TAB_TOKEN){ TAB_TOKEN=DOC_ID; PREV_TAB_TOKEN=null; try{ sessionStorage.setItem('quiz:tab',TAB_TOKEN); }catch(_){} } return; } // 複製タブと分かった：複写された「前の文書の印」も元のタブのもの。本タブの前の文書としては扱わない（V-09 の修正が V3-11b を壊していた）
  if(!App.course || m.course!==App.course.id) return;
  const gen=(typeof m.gen==='number')?m.gen:-1;
  if(m.t==='handoff'){ // 頼みに応えるのは書き手だけ（ほかのタブは頼みだけでは道を譲らない）
    if(typeof m.at==='number' && Date.now()-m.at>HANDOFF_REQ_TTL) return; // 作廃した頼み（凍っていて遅れて受け取った）：もう待っていない相手に譲らない
    if(writerOk && m.to!==DOC_ID && (gen>=writerGen-1 || fenceGone(readFence()))) handOff(m.to,m.req); // 頼んだ時点の代がいまの書き手かその一つ前。もっと古い頼みは、その後の書き手を経て済んでいる。札が消えている間は、頼む側が代を知りようがない（0 で頼んでくる）：代では断らない（清单 290）
  }
  else if(m.t==='handing'){ // 書き手が m.to に譲るところ
    if(writerOk){ if(m.to!==DOC_ID && m.from!==DOC_ID && gen===writerGen-1) handOff(m.to,m.req); return; } // 知らせより先にロックが回ってきて書き手になっていた（横取り）：本来の相手へ回す。回すのは自分の直前の代の引き継ぎだけ
    if(gen<cg().known) return; // その後に新しい書き手が決まっている：済んだ引き継ぎ
    noteGen(gen);
    cg().hint={kind:'handoff',to:m.to,gen:gen,at:Date.now()}; // 自分あても記録（古い札の別あての引き継ぎ先より新しい）
    if(m.to===DOC_ID && yieldTimer) requestWriter(false); // 受方なのに譲って待っている（先の交接で旁観者として退いた）：すぐ並び直す（#25 改④a）
    if(!writerOk && storageBroken && lockSettled && lockRelease && yieldDelay()) brokenYield(false); // 割り込んで受锁したが認領に失敗してロックを持ったまま：交接が進んでいると分かったら自分から譲る（CR433-39b 一.3。持ち続けると受方は只読のまま）
    if(handoffReq){
      if(m.to===DOC_ID) armHandoffTimer(HANDOFF_TIMEOUT*2,true); // 自分あて：ロックが回ってくるのを待つ（上限を過ぎたら知らせるだけ。並んだままなので回ってくれば書き手になる）
      else { handoffReq.superseded=true; armHandoffTimer(HANDOFF_TIMEOUT*2,false); } // 先を越された：新しい書き手が決まったら頼み直す
    }
  }
  else if(m.t==='claimed'){ // 新しい書き手が決まった：まだ待っているなら頼み直す（引き継ぎの最中に出した頼みは、まだ書き手でなかった相手に無視されうる）
    if(gen<cg().known) return; // 古い書き手の名乗り
    noteGen(gen);
    if(handoffReq && m.from!==DOC_ID) sendHandoff();
  }
  else if(m.t==='refused'){ if(m.to===DOC_ID && handoffReq && m.req===handoffReq.id && gen>=cg().known){ handoffReq=null; if(handoffTimer){ clearTimeout(handoffTimer); handoffTimer=null; } toast(t('handoffRefused')); } } // いまの頼みへの、いまの書き手からの断りだけ（その後に書き手が替わっていれば、新しい書き手への頼みは続ける）
  else if(m.t==='leaving'){ if(gen<cg().known) return; cg().hint={kind:'leaving',tab:m.tab,gen:gen,at:Date.now()};
    if(!writerOk && storageBroken && lockSettled && lockRelease && yieldDelay()) brokenYield(false); } // 離脱の知らせでも、保存の故障でロックを持ったままなら自分から譲る（戻ってくる文書に回す：CR433-39c 必修 2）
}
function brokenYield(press){ // 保存の故障でロックを持ったまま（storageBroken）の標籤：名乗り直すか、譲るべきなら譲る（#25 改③・CR433-39b 一.1〜3）。press＝「もう一度」を押した（頼みを続ける）
  claimOrYield(); if(writerOk) return false; if(lockRelease){ if(press) brokenReq=true; return false; } // 書き手になれた／まだ書けない（ロックは持ったまま。次の押下・次の知らせでまた試す）。押したのに書けなかった：その意図を brokenReq に残し、あとで知らせで譲るときに頼みとして続ける（CR433-39d 必修 1）
  storageBroken=false; lockRetrying=false; setWriter(false); renderWriterBanner(); // lockRetrying も降ろす：残ると帯が storageBlocked になり、接手钮ももう一度も出ない（CR433-39c 応修 10）。 譲った：保存の故障の帯（もう一度）ではなく「別のタブで開いています」（接手钮）を今すぐ（setWriter(false) の 1 s 遅れを待たない：CR433-39b 一.2）
  if(press || brokenReq){ brokenReq=false; if(WRITER_BC && !handoffReq){ handoffReq={cid:App.course.id,id:DOC_ID+':'+(++reqSeq),superseded:false}; sendHandoff(); } else if(!WRITER_BC) noReplyNotice(); } // 押した意図は頼みとして続ける（改⑤と同じ。既にある頼みはそのまま）。認領失敗で終えた頼み（brokenReq）も、知らせで自分から譲るときに続ける
  return true; }
function takeOverWriter(){ // 「こちらで続ける」：書き手のタブに譲ってもらう（強奪はしない：合成稿 v3.3 決定 2＝B）
  if(!navigator.locks || !navigator.locks.request){ noLocks=true; setWriter(false); return; } // Web Locks が無い：只読のまま
  if(!App.course) return;
  if(writerOk) return; // 書き手自身は頼まない：ロック要求も頼みも増やさない（残った頼みが、後で交出したあと新しい書き手から自分へ戻させる：CR433-39c 必修 6・H2）
  if(storageBroken && !prepTimer && lockSettled && lockRelease && lockCourse===App.course.id){ brokenYield(true); return; } // 一-1③：保存の故障で札が書けず、待ちの計時は走っておらず、ロックは持ったまま：押されたら名乗り直すか譲る。下の「見張り中」の守衛より前（CR433-39b 一.1：書けずにいる間の頼みの見張りが残っていても「もう一度」を吞まない）
  if(handoffReq && handoffTimer) return; // 頼んで返事を見張っている最中（見張りのない頼みは残っていてもやり直せる）
  if(updateGateOn){ showUpdateGate(false); return; } // 更新後の確認がまだ
  if(writerPreparing){ prepNotice(); /* BC が無くても準備中の知らせは出す（CR433-39 一.2） */ if(WRITER_BC && !handoffReq){ handoffReq={cid:App.course.id,id:DOC_ID+':'+(++reqSeq),superseded:false}; sendHandoff(); } return; } // 準備中（授锁后 400 ms の間）：認領も読み直しもしない。ただし待ち明けに譲ることがある（#25 改③）ので、押した意図は頼みとして登記する。ロックはもう持っているので二つ目は並ばない（#25 改⑤：WLR1 WL-01・一-1② の調整。ボタンは準備中も押せないまま）
  const f0=readFence(); if(f0 && f0.owner!==DOC_ID && !f0.ver && !f0.leaving && !f0.handoffTo){ showUpdateGate(true); return; } // ロックを持つのは旧版（札に ver が無い）：頼まず只読のまま、旧版のタブを閉じてもらう（合成稿 v3.3）
  if(!lockAbort) requestWriter(); // 待ち行列に並んでいること（書き手が返したロックを順に受け取る）
  if(!WRITER_BC){ noReplyNotice(); return; } // 頼む手段がない：強奪せず知らせる（相手が閉じればロックが回ってくる）
  handoffReq={cid:App.course.id,id:DOC_ID+':'+(++reqSeq),superseded:false};
  sendHandoff();
}
function fenceOk(){ // 書き手で、札が確かに別の文書のものになっていない（CR-07）。札が別の文書なら只読へ切り替える（confirmWriter と同じ道）。
  // 札が読めない・確かめられない（保存の故障）は止めない：従来どおり書きに行かせ、書くときの故障表示（帯「保存できません」・未保存の印）に任せる（V3-21・V3-22・V3-25）
  if(!writerOk) return false;
  if(fenceState()==='lost'){ setWriter(false); return false; }
  return true;
}
function canWrite(){ // 書く操作の前に：内存の印だけでなく札まで同期で確かめる（CR-07：失権の知らせより先に別の文書が札を取った窓で、判分だけ出て記録が捨てられていた）
  if(fenceOk()) return true;
  if(writerPreparing){ prepNotice(); return false; } // 準備中（取得写锁后的 400 ms）：作答は受け付けず判定も出さない。只読の説明は出さず「準備中」とだけ知らせる
  pulseWriterBanner(); if(typeof roNotice==='function') roNotice();
  return false;
} // 只読の側で書く操作を押した：帯を光らせ、説明と「こちらで続ける」を出す（U-25：画面の層だけ。書き手の判定は変えない）
function prepUI(on){ // 準備中の画面（合成稿 v3.3 実施注記・WLR1 WL-07）：記述欄は読み取り専用にして「準備中」と示す（前の 0.4 秒に打った字が黙って消えない）。開いている只読の説明は閉じる。帯の「こちらで続ける」は押せないようにする（一-1②）
  try{ document.body.classList.toggle('writer-prep',!!on);
    const tb=document.getElementById('writerTakeover'); if(tb) tb.disabled=!!on;
    document.querySelectorAll('textarea.answer, .rx-run textarea').forEach(function(ta){
      if(on){ if(!ta.readOnly){ ta.readOnly=true; ta.setAttribute('data-prep','1'); const n=el('div',{class:'prep-note jp',role:'status',text:t('writerPrepShort')}); ta.parentNode && ta.parentNode.insertBefore(n,ta); } }
      else if(ta.getAttribute('data-prep')){ ta.readOnly=false; ta.removeAttribute('data-prep'); } });
    if(!on) document.querySelectorAll('.prep-note').forEach(function(n){ n.remove(); });
    if(on && document.querySelector('#modalRoot .ro-notice') && typeof closeModal==='function') closeModal(); }catch(e){} }
function prepNotice(){ const ev=window.event; // 利用者の操作の最中だけ（脚本からの確認では出さない：roNotice と同じ）
  if(!((ev && ev.isTrusted) || window.__rxKeyGesture) || Date.now()-prepNoticeAt<600) return; prepNoticeAt=Date.now(); toast(t('writerPreparing')); }
let writerWaiters=[];
function whenWriter(ms){ // 書き手が決まるのを待つ（切課直後に書く操作を始める入口用：S4-014）。なれたら true、時間内になれなければ false
  if(writerOk) return Promise.resolve(true);
  return new Promise(function(res){
    const w={res:res, t:setTimeout(function(){ writerWaiters=writerWaiters.filter(function(x){ return x!==w; }); res(writerOk); },ms)};
    writerWaiters.push(w);
  });
}
let writerWas=false; // この文書で一度でも書き手だった（交接で失った側は、遅れて出る帯を待たずに只読の説明を出す：CR-01）。表示だけに使い、書き手の決め方には関わらない
function setWriter(on){
  const was=writerOk; writerOk=on; if(on) writerWas=true;
  if(was && !on && typeof rxInterrupt==='function') rxInterrupt(); // 書き手でなくなった：限時の練習は中断（総指揮 (c)）
  if(on && writerWaiters.length){ const ws=writerWaiters; writerWaiters=[]; ws.forEach(function(w){ clearTimeout(w.t); w.res(true); }); } // 解決は becomeWriter の描き直しの後（マイクロタスク）
  if(bannerTimer){ clearTimeout(bannerTimer); bannerTimer=null; }
  if(on || storageBroken || lockRetrying) renderWriterBanner();
  else { const fire=function(){ bannerTimer=null; if(writerOk) return; if(writerPreparing){ bannerTimer=setTimeout(fire,200); return; } renderWriterBanner(); }; bannerTimer=setTimeout(fire,RO_BANNER_DELAY); } // 再読み込み直後の待ちでは帯を出さない。準備中にかかったら飛ばして待ち終わりを見る（WLR1 合并裁定 三-5）
}
function writerBannerKey(){ // 帯の文の鍵（null＝帯を出さない）。書き手でも、書けずにいるもの（保存の故障）か軟い閘の停記があれば出す
  const unsaved=writerOk && hasUnsaved(), quota=writerOk && quotaHalt;
  if(writerOk && !unsaved && !quota) return null;
  if(quota) return 'quotaStopBar'; // 横幅は短い版（快審第三十五批：toast は quotaStop の全文）。 停記：容量の案内（「ブラウザの設定」の文ではない：WLR2 応修 5）
  const broken=storageBroken||lockRetrying||unsaved||noLocks;
  return noLocks?'writerNoLocks':broken?((typeof isRxCourse==='function' && isRxCourse())?'storageBlockedRx':'storageBlocked'):'writerLocked'; }
function renderWriterBanner(){
  let b=document.getElementById('writerBanner');
  const key=writerBannerKey(); // 書き手でも書けずにいるもの・停記があれば帯（接管ボタンは出さない）
  if(key===null){ if(b) b.remove(); document.body.classList.remove('writer-ro','ro-notice-open'); if(document.querySelector('#modalRoot .ro-notice') && typeof closeModal==='function') closeModal(); return; } // 帯が消えたら、帯を遮罩の上に出すための ro-notice-open も外す（恢復框が開いたままでも、空けた余白と高さの縮めを戻す：CC-06） // 書き手になった：只読の説明は閉じる（U-25・画面の層）
  if(b) b.remove();
  if(updateGateOn){ b=el('div',{class:'writerbar',id:'writerBanner',role:'status'},[ el('span',{class:'writerbar-t jp',text:t('updateGateTitle')}), el('button',{class:'btn sm',id:'updateGateOpen',text:t('updateGateOpen'),onclick:function(){ showUpdateGate(false); }}) ]); document.body.appendChild(b); document.body.classList.add('writer-ro'); syncWriterBarH(); return; } // 確認門が開いている間：帯も門の文に（「別のタブで開かれています」ではない：三-8）
  const kids=[ el('span',{class:'writerbar-t jp',text:t(key)}) ]; // 新課は保存できるまで解答を記録しない（CR-10）ので、その事実に合う文（N-E）。停記は quotaStop（WLR2 応修 5）
  if(key==='writerLocked') kids.push(el('button',{class:'btn sm',id:'writerTakeover',text:t('writerTakeOver'),onclick:takeOverWriter,disabled:writerPreparing?'disabled':null})); // 準備中は押せない（一-1②）
  else if(storageBroken && !writerOk && lockSettled && lockRelease) kids.push(el('button',{class:'btn sm',id:'writerRetry',text:t('writerRetry'),onclick:takeOverWriter})); // ロックは持っているが札が書けなかった：持ったまま名乗り直す入口（WLR1 合并裁定 二・Claude WL-08。以前は帯にボタンが無く、到れなかった）
  b=el('div',{class:'writerbar',id:'writerBanner',role:'status'},kids);
  document.body.appendChild(b);
  document.body.classList.add('writer-ro');
  syncWriterBarH();
}
function refreshWriterBanner(){ if(document.getElementById('writerBanner')) renderWriterBanner(); } // 言語切替で文言を差し替える
function syncWriterBarH(){ const b=document.getElementById('writerBanner'); if(b) document.documentElement.style.setProperty('--writerbar-h',b.offsetHeight+'px'); } // 折り返しで高さが変わっても本文が帯の下に隠れない
function pulseWriterBanner(){ const b=document.getElementById('writerBanner'); if(!b) return; b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }

function emptyProgress(){ return {schemaVersion:PROGRESS_SCHEMA, seen:{}, wrong:{}, weakness:{}, stats:{exams:0}, attempts:[], cardMarks:{}, hideLearned:false, weakOnly:false}; } // 単語帳 覚えた/苦手 マーク + 覚えたを隠す/苦手だけ(進捗として保存/移行)
function loadProgress(){ App.unsavedAns={}; // 読み直した：保存できずにいた作答の件数（告知用）も消える
  const r=lsRead5(nk('progress'),lsObj); progressBad=(r.st!=='none' && r.st!=='ok');
  if(r.st!=='ok'){ App.progress=emptyProgress(); return; } // 無い＝空から。読めない・壊れている＝空を表示するだけで書かない（五態の厳格な読み）
  const raw=r.v;
  if(raw.schemaVersion!==PROGRESS_SCHEMA){
    // 版本不匹配: 先让用户导出, 再迁移/重置, 绝不静默清空。
    // 弹窗可能被直接关掉, 之后的任何保存都会覆写原键 → 先把旧数据原样存进备份键（已有则不动）。
    pendingMigration=raw; App.progress=emptyProgress();
    if(writerOk) backupOldProgress(raw); // 書き手でなければ、書き手になった時点で（becomeWriter）
    queueMicrotask(showMigrationModal); return;
  }
  App.progress=C.normalizeProgress(Object.assign(emptyProgress(),raw),PROGRESS_SCHEMA); // 端末内のデータが壊れていても描画を止めない
}
function saveProgress(){ if(!App.course) return false; if(progressBad) return dataBad(nk('progress')); const ok=lsSet(nk('progress'),App.progress); if(ok) App.unsavedAns={}; return ok; } // 戻り値＝書けたか（譲る前の書き切りが確かめる）。進度は丸ごと書くので、書けたら前に書けずにいた作答も入っている
function backupOldProgress(raw){ // 迁移前备份：旧数据原样存进 progress.bak.v<旧版>（已有则不动）。只由書き手写
  const bak=nk('progress.bak.v'+(raw.schemaVersion==null?0:raw.schemaVersion));
  if(lsGet(bak,null)===null) lsSet(bak,raw);
}
/* 只删的整理入口（WLR1 WL-06）：持锁且等满 400 ms、但札写不进（越过配额后的 WebKit：写全拒、删除可过：G4b）。
 * 这时不是书写方，但锁在手里、别的新版标签不能写：允许重置删除本课的键，删完再名乗り一次（空出来就写得进札了） */
function lockedForCleanup(){ return !writerOk && !!App.course && lockSettled && !!lockRelease && lockCourse===App.course.id && storageBroken; }
function lsDelLocked(key){ if(writerOk) return lsDel(key); if(!lockedForCleanup() || !isCourseKey(key)) return false;
  try{ localStorage.removeItem(key); lsNote(key,null); return true; }catch(e){ return false; } }
function delProgressBackups(del){ // 迁移前备份 progress.bak.v* 的清理点：两档重置・完整导入成功后。del＝只删的整理入口から呼ぶとき lsDelLocked
  const pre=nk('progress.bak.'), keys=[];
  try{ for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k && k.indexOf(pre)===0) keys.push(k); } }catch(e){}
  keys.forEach(function(k){ (del||lsDel)(k); });
}
let pendingMigration=null;

function applyLangButtons(){
  document.getElementById('langJa').classList.toggle('on',App.lang==='ja');
  document.getElementById('langZh').classList.toggle('on',App.lang==='zh');
  document.getElementById('langJa').setAttribute('aria-pressed',String(App.lang==='ja')); // 現在言語を class 装飾だけでなく状態としても晒す
  document.getElementById('langZh').setAttribute('aria-pressed',String(App.lang==='zh'));
  var lw=document.querySelector('.lang'); if(lw) lw.setAttribute('data-lang',App.lang); // thumb 滑动到当前语言
  document.documentElement.lang=App.lang==='zh'?'zh-Hans':App.lang; // 簡体字の字形を選ばせる（S6 U-93）
  document.body.setAttribute('data-print-note',t('printOff')); // ブラウザの印刷では内容を出さずこの一行だけ（styles.css の @media print）
}
function setLang(l){ const y=window.scrollY, an=document.querySelector('#view .rx-lecture[data-lec]') && typeof rxAnchor==='function' ? rxAnchor() : null; App.lang=l; lsSet('quiz:lang',l); applyLangButtons(); viewSwapFade=true; App.rxCont=null; rerenderCurrent(an); refreshChrome(); refreshWriterBanner(); if(!document.querySelector('#view .rx-lecture')) window.scrollTo(0,y); } // 回の頁は rerenderCurrent が行で合わせる
function refreshChrome(){
  try{ var _mf=document.getElementById('buddyFloat'); if(_mf) _mf.setAttribute('aria-label',t('chatOpen')); var _mx=document.querySelector('.mcX'); if(_mx) _mx.setAttribute('aria-label',t('back')); var _mchat=document.getElementById('buddyChat'); if(_mchat) _mchat.setAttribute('aria-label',t('chatOpen')); }catch(e){} // 入口/閉釦/ダイアログ名の読み上げ文案も言語に追随
  var hb=document.getElementById('helpBtn'); hb.title=t('helpTitle'); hb.setAttribute('aria-label',t('helpTitle'));
  var sb=document.getElementById('setBtn'); if(sb){ sb.title=t('setTitle'); sb.setAttribute('aria-label',t('setTitle')); }
  var bb=document.getElementById('brandBtn'); if(bb) bb.title=t('tbHome');
  var mb=document.getElementById('moreBtn'); if(mb){ mb.title=t('tbMore'); mb.setAttribute('aria-label',t('tbMore')); }
  var tc=document.getElementById('tocBtn'); if(tc){ tc.textContent=t('rdrToc'); tc.removeAttribute('title'); tc.removeAttribute('aria-label'); } // 新課回次页の目次：文字で「目次／目录」（図標だけでは目次と分からなかった：收尾第二轮 R-04）。可訪問名＝この文字
  var vb=document.getElementById('verBadge'); if(vb) vb.textContent='v'+APP_VERSION;
  /* brand は固定 wordmark のため course/lang での書き換えなし */
  /* courseBtn にラベルが一度も入っていなかった。2門目を足すと
   * courses.length>=2 で hide が外れ、空の 44px ボタンが topbar に現れる。 */
  var cb=document.getElementById('courseBtn');
  if(cb && App.course){
    var multi=((App.manifest&&App.manifest.courses)||[]).length>1;
    cb.innerHTML='';
    cb.appendChild(el('span',{class:'cbtn-t jp',text:courseShort(App.course)}));
    if(multi) cb.appendChild(el('span',{class:'cbtn-c',text:'▾'}));
    cb.title=t('courseSwitch'); cb.setAttribute('aria-label',t('courseSwitch'));
  }
}
/* 課の短縮名(topbar の chip 用。「神経心理学概論」は topbar には長い) */
function courseShort(c){
  if(!c) return '';
  var full=L(c.title)||'';
  return full.replace(/概論$|概论$/,'');
}
/* 課ごとの皮膚。--accent 3変数だけでは影・グロー・罫が臨床のピンクのまま残るため、
 * manifest の skin{} をまるごと :root に流し込む(未指定キーは既定=臨床の見た目)。 */
/* 深色（第二批 U-43 样张）：各課の皮膚の色相から深色の値を引擎側で作る（app/courses/** と manifest は触らない）。
 * --accent-ink は浅色では「白文字の下地」と「強調の文字色」を兼ねるが、深色では明暗が逆になるので、実心ボタンの地は --cta-bg に分ける。
 * 文字色・ボタン地・補助文字は実測の対比度（4.6:1 以上）になるまで明度を動かす。設定の「自動／ライト／ダーク」は文案送审後（今は自動＝系統に従う）。 */
/* 読みの布局（総指揮 10-18 臨時方案 3）：画面の幅で切り替える。≥1024＝電脑：回（旧課は一回ぶんの読本）を一頁に鋪開、翻頁なし；
 * 未満＝手機・iPad 縦：旧課読本と同じく塊ごとに翻頁。新課回頁は窄幅でカード境界の規則で分塊（rx-views rxPages）。 */
const READ_WIDE_Q='(min-width:1024px)';
function readWide(){ return !!(window.matchMedia && window.matchMedia(READ_WIDE_Q).matches); }
(function(){ if(!window.matchMedia) return; var mq=window.matchMedia(READ_WIDE_Q), f=function(){ // 境界をまたいだら開いている読みの画面を描き直す（位置はカード・節の錨で保つ）
    try{ if(App.reader && document.querySelector('#view .rdr') && typeof readerRelayout==='function'){ readerRelayout(); } // 読本：内存の錨で置き直す（CR432-7：持久化の lastRead は読まない）
      else if(App.rxTocLec && document.querySelector('#view .rx-lecture') && typeof rxRelayout==='function'){ rxRelayout(); } }catch(e){} };
  if(mq.addEventListener) mq.addEventListener('change',f); else if(mq.addListener) mq.addListener(f); })();
var darkKeys=window.__skin0?window.__skin0.d:[], skinKeys=window.__skin0?window.__skin0.l:[]; // __skin0＝頭の一行（index.html）が先に流した分 // skinKeys＝前の課の皮膚で :root に流した鍵。課を替えるとき外してから次の皮膚を流す（持っていない鍵が前の課の値のまま残らないように）
function themeDark(){ var p=lsGet('quiz:theme','auto'); if(p==='dark') return true; if(p==='light') return false; return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }
function hexRgb(h){ h=String(h||'').trim().replace('#',''); if(h.length===3) h=h.split('').map(function(c){ return c+c; }).join(''); var n=parseInt(h,16); return [n>>16&255,n>>8&255,n&255]; }
function rgbHsl(c){ var r=c[0]/255,g=c[1]/255,b=c[2]/255, mx=Math.max(r,g,b), mn=Math.min(r,g,b), l=(mx+mn)/2, h=0, s=0;
  if(mx!==mn){ var d=mx-mn; s=l>.5?d/(2-mx-mn):d/(mx+mn); h=mx===r?((g-b)/d+(g<b?6:0)):mx===g?((b-r)/d+2):((r-g)/d+4); h/=6; } return [h,s,l]; }
function hslHex(h,s,l){ var f=function(n){ var k=(n+h*12)%12, a=s*Math.min(l,1-l); var v=l-a*Math.max(-1,Math.min(k-3,9-k,1)); return ('0'+Math.round(v*255).toString(16)).slice(-2); }; return '#'+f(0)+f(8)+f(4); }
function relLum(hex){ return hexRgb(hex).map(function(v){ v/=255; return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4); }).reduce(function(a,v,i){ return a+v*[.2126,.7152,.0722][i]; },0); }
function contrastOf(a,b){ var x=relLum(a), y=relLum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }
function darkPalette(skin){
  var hs=rgbHsl(hexRgb(skin['--accent-ink']||'#9A5F7D')), H=hs[0], S=Math.min(hs[1],.42);
  var c=function(l,s){ return hslHex(H,s==null?.13:s,l); };
  var P={'--paper':c(.105,.12),'--card':c(.15,.12),'--card2':c(.13,.12),'--ink':c(.91,.16),'--faint':c(.46,.08),
    '--line':c(.24,.11),'--line2':c(.19,.11),'--track':c(.30,.11),'--hair':c(.32,.14),'--sep':c(.44,.10),
    '--accent':hslHex(H,S,.62),'--accent-wash':hslHex(H,Math.min(S,.28),.22),'--accent-deep':hslHex(H,S,.70),'--accent-deeper':hslHex(H,S,.76),
    '--ref-wash':hslHex(H,Math.min(S,.24),.20),'--theme':c(.105,.12),
    '--ok':'#7DB590','--ok-wash':'#1D2C23','--ok-line':'#2E4838','--ok-deep':'#9BD4AE',
    '--no':'#DE8A75','--no-wash':'#311F1A','--no-line':'#553027','--no-deep':'#F3AA96',
    '--fig-ink':'#4A3B44','--glow-rgb':'0,0,0','--glass-line':'rgba(255,255,255,.07)'};
  var L=.72; while(contrastOf(hslHex(H,S,L),P['--card'])<4.6 && L<.94) L+=.02; P['--accent-ink']=hslHex(H,S,L); // 強調の文字色（カード地で 4.6:1）
  var L2=.44; while(contrastOf('#FFFFFF',hslHex(H,S,L2))<4.6 && L2>.18) L2-=.02; P['--cta-bg']=hslHex(H,S,L2); // 実心ボタンの地（白文字で 4.6:1）
  P['--cta-fg']='#FFFFFF'; P['--cta-ring']='transparent'; P['--star']=P['--accent-deep']; P['--seg-on']=P['--cta-bg']; // 選択態の地も深色では CTA と同じ // 皮膚が浅色用に持つ字色・縁・★色は深色へ持ち込まない：深色の実心ボタンは白字、★は明るい accent-deep
  var L5=.76; while(contrastOf(hslHex(H,S,L5),P['--card'])<4.6 && L5<.94) L5+=.02; P['--accent-deeper']=hslHex(H,S,L5); // 数字（進捗・正答率）の色：カード地で 4.6:1（薄荷・米白の深色で 4.09／4.25 だった：S2 10-18）
  var L3=.66; while((contrastOf(c(L3,.10),P['--card'])<4.6 || contrastOf(c(L3,.10),P['--paper'])<4.6 || contrastOf(c(L3,.10),P['--accent-wash'])<5.0) && L3<.9) L3+=.02; P['--soft']=c(L3,.10); // 補助の字（11.5〜12.5px）は帯の上でも 5.0:1
  var pr=hexRgb(P['--paper']); P['--glass']='rgba('+pr[0]+','+pr[1]+','+pr[2]+',.82)';
  var L4=.2; while(contrastOf(hslHex(H,Math.min(S,.3),L4),P['--card'])<1.6 && L4<.5) L4+=.01; P['--modal-edge']=hslHex(H,Math.min(S,.3),L4); // 弹窗の縁：課の色相の低明度（パネルと約 1.6:1・境界だけ。光る輪郭にしない）
  return P;
}
function applyTheme(skin){
  var root=document.documentElement, dark=themeDark();
  root.setAttribute('data-theme',dark?'dark':'light');
  if(!dark) return;
  var P=darkPalette(skin||{}); Object.keys(P).forEach(function(k){ root.style.setProperty(k,P[k]); darkKeys.push(k); });
  var tc=document.querySelector('meta[name="theme-color"]'); if(tc) tc.setAttribute('content',P['--paper']);
}
function bootTheme(){ // 課がまだ無いうち（待つ画面・開けなかった画面）も、深色の字と面をそろえる：課の皮膚が来るまで明るい側の値のままだと、暗い地に白いカード・読めない見出しになる
  darkKeys.forEach(function(k){ document.documentElement.style.removeProperty(k); }); darkKeys=[]; applyTheme(window.__skin0?window.__skin0.skin:{}); // 前に開いた課の色が残してあれば、その深色（清单 217）
}
if(window.matchMedia){ try{ window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',function(){ if(App.course) applySkin(App.course); else bootTheme(); }); }catch(e){} }
function applySkin(meta){
  var root=document.documentElement;
  var skin=(meta&&meta.skin)||{};
  darkKeys.forEach(function(k){ root.style.removeProperty(k); }); darkKeys=[]; // 前回の深色値を外してから皮膚を流す
  skinKeys.forEach(function(k){ root.style.removeProperty(k); }); var L=lightSkin(skin); skinKeys=Object.keys(L);
  skinKeys.forEach(function(k){ root.style.setProperty(k,L[k]); });
  var tc=document.querySelector('meta[name="theme-color"]');
  if(tc && skin['--theme']) tc.setAttribute('content',skin['--theme']);
  applyTheme(skin);
  root.setAttribute('data-course',(meta&&meta.id)||'');
  root.setAttribute('data-shape',(meta&&meta.shape)||'exam');
  if(meta&&meta.id) skinSave(meta.id,L);
  barTint();
}
function barTint(){ // iPhone の Safari と主屏の app は、頁の色が替わっても状態欄と下の帯の色を取り直さない（指で少し送るまで前の色：清单 217・89）。画面の上下の端に頁の色の細い帯を一瞬置くと取り直す。すぐ外すので見えない
  if(!document.body || !(window.matchMedia && matchMedia('(pointer:coarse)').matches)) return; var c=getComputedStyle(document.documentElement).getPropertyValue('--paper');
  ['top','bottom'].forEach(function(e){ var o=document.createElement('div'); o.setAttribute('aria-hidden','true'); o.style.cssText='position:fixed;'+e+':0;left:0;right:0;height:6px;z-index:9999;pointer-events:none;background:'+c; document.body.appendChild(o); setTimeout(function(){ o.remove(); },300); }); }
function lightSkin(skin){ // 顶栏の半透明の地（--glass）は、その課の頁の色から（清单 248）：樣式表の桃色のままだと、米色・緑の頁の一番上で顶栏だけ桃色に見えた。深色は darkPalette が同じように計算する
  var L={}; Object.keys(skin).forEach(function(k){ L[k]=skin[k]; }); if(L['--paper'] && !L['--glass']){ var p=hexRgb(L['--paper']); L['--glass']='rgba('+p[0]+','+p[1]+','+p[2]+',.74)'; } return L; }
function skinSave(id,L){ // 次に開くとき、樣式より先にこの課の色で描くため（index.html の頭の一行。清单 217・89）。端末ごとの控えで、学習の記録ではない
  var S=lsGet('quiz:skins',null), v={l:L,d:darkPalette(L)}; if(!S || typeof S!=='object' || Array.isArray(S)) S={}; if(JSON.stringify(S[id])===JSON.stringify(v)) return; S[id]=v; lsSet('quiz:skins',S); }

/* 「教材を読み込めませんでした」の画面で「再読み込み」を押して来たときだけ、手元の写しを使わずに網から取る（sw.js は cache:'reload' ならそうする）：壊れた写しが手元に残っても、押せば直る（清单 208） */
let refetch=false; try{ refetch=sessionStorage.getItem('quiz:refetch')==='1'; sessionStorage.removeItem('quiz:refetch'); }catch(e){}
function refetchReload(){ try{ sessionStorage.setItem('quiz:refetch','1'); }catch(e){} location.reload(); }
async function fetchJSON(url){
  const res=await fetch(url,{cache:refetch?'reload':'no-store'});
  if(!res.ok) throw new Error('HTTP '+res.status+' @ '+url);
  return res.json();
}
/* データ束縛核対用――テキストで取り、UTF-8 バイト指紋(md5)を添えて parse する。
 * boundTo の md5 は生成側(Python)がファイルバイトで実測した値なので、同じバイト列で照合する。 */
const SUPPORTED_MANUAL_SCHEMAS=['manual-0.2','manual-0.3'];
async function fetchJSONv(url){
  const res=await fetch(url,{cache:refetch?'reload':'no-store'});
  if(!res.ok) throw new Error('HTTP '+res.status+' @ '+url);
  const text=await res.text();
  return { data: JSON.parse(text), md5: C.md5Hex(text) };
}

async function boot(){
  App.dev=/[?&]dev=1/.test(location.search);
  App.lang=lsGet('quiz:lang','ja'); applyLangButtons();
  App.rng=C.makeProdRng();
  lsScan(); quotaWarn(); // 容量の閘：起動時に使用量を数える
  updateGateInit(); // 更新後の確認門（最初の requestWriter の前）
  if(typeof swUpgInit==='function') swUpgInit(); // 升版後の一度きりの条：学習データを書く前に判定（offline.js）
  if(typeof installErrorBoundary==='function') installErrorBoundary(); // dev 部件（?dev=1）だけが持つ
  document.addEventListener('keydown',onKey);
  if(typeof noteFocusKey==='function'){ document.addEventListener('keydown',noteFocusKey,true); document.addEventListener('pointerdown',noteFocusPointer,true); } // 焦点を動かしたのが Tab か指か（B-041：Enter をボタンへ任せるのは Tab で来たときだけ）
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('storage',function(e){ if(e.storageArea===localStorage){ if(e.key==null) lsScan(); else lsNote(e.key,e.newValue); if(e.key===ACK_KEY && e.newValue===JSON.stringify(APP_VERSION)) openUpdateGate(); } if(App.course && e.key===writerKey()) onWriterKeyChanged(); }); // 別のタブの書き込みも使用量に入れる（容量の閘）
  if(WRITER_BC){ WRITER_BC.addEventListener('message',onWriterMessage); bcPost({t:'tab-hello',tab:TAB_TOKEN,doc:DOC_ID}); } // 起動時に名乗る（複製タブなら印を替えてもらう）
  window.addEventListener('resize',syncWriterBarH);
  window.addEventListener('blur',function(){ if(App.session && App.session.mode==='exam' && writerOk) persistExam(); }); // 別の窓へ移る：並べた窓で引き継がれても記述の入力が残る
  window.addEventListener('pagehide',onPageHide); // 閉じる・移る直前に記述の入力も残す。navGen＋1＝待っている書く操作を無効に（往返キャッシュから戻っても発火させない：X12c-01）
  window.addEventListener('pageshow',function(e){ if(e.persisted){ try{ sessionStorage.removeItem('quiz:tabLeft'); }catch(_){} } if(e.persisted && App.course) requestWriter(false); }); // 往返キャッシュから戻った＝この文書は去っていない：去る印を取り消す（WLR2 応修 6）
  wireChrome();
  (function(){ // V-07（S8 persona 首批）：吸顶の半透明栏から本文が透けて叠字。B＝スクロール後は実色（body.tb-scrolled）。Q-051 で B に確定、A（不透明度 .92）は撤去
    var upd=function(){ document.body.classList.toggle('tb-scrolled', window.scrollY>4); };
    window.addEventListener('scroll',upd,{passive:true}); upd();
  })();
  bootTheme(); bootWait();
  try{
    App.manifest=await fetchJSON('course-manifest.json');
  }catch(e){ return renderLoadError('course-manifest.json',e); }
  const lastId=lsGet('quiz:lastCourse',null);
  const courses=App.manifest.courses||[];
  const hm=/^#\/([^/]+)(\/[^/])?/.exec(location.hash||''), hashId=hm?(function(x){ try{ return decodeURIComponent(x); }catch(e){ return null; } })(hm[1]):null, byHash=courses.find(c=>c.id===hashId); // 課の下に画面がある hash は先に見る。#/課 だけの首页は lastCourse に従う（首页は失う画面がなく、「lastCourse を替えて再読み込み」で新しく開くのと同じに扱う）。lastCourse が無いとき（Safari が保存を消したあとの再読み込み・はじめての端末で開いた網址）は #/課 も見る：見ないと一つ目の課が開いていた（清单 293）
  const pick=(hm&&hm[2]&&byHash)||courses.find(c=>c.id===lastId)||byHash||courses[0]; // hash の課（manifest にあるものだけ）を先に：別のタブが課を替えると、再読み込みで元の課の画面を失っていた。書き手は課ごとなので、その課の札を取りに行くだけ（CR-03・S4 観察 2：別の課の深い画面の栞も開ける）
  if(!pick) return renderLoadError('course-manifest.json',new Error('no courses'));
  document.getElementById('courseBtn').classList.toggle('hide',courses.length<2);
  if(await loadCourse(pick)) refetch=false;
  navRestore(); // 再読み込み：hash の画面と位置へ（U-38）
}

let bootHeld=false; // 起動時、画面のある網址から開く：首页は描かずに棧の底にだけ置き、navRestore がその画面を最初に描く（清单 243：首页が一瞬出てから回の頁に替わっていた）
function bootHome(){ const m=/^#\/([^/]+)\/[^/]/.exec(location.hash||''); if(!navReady && m && App.course && m[1]===App.course.id){ bootHeld=true; baseHome(); } else renderHome(); }
let loadSeq=0; // 課の読み込み要求の通し番号。追い越された古い要求の結果は捨てる
async function loadCourse(meta){
  if(meta && meta.contract===RX.CONTRACT) return loadRxCourse(meta); // 新课契约：rx-views.js
  /* 先に三件を取って検証し、全部そろってから一度に切り替える。途中で失敗したら何も変えない
   * （以前は先に課の身分と lastCourse を書き換えていたため、失敗すると前の課の題と新しい課の進捗が混ざった）。 */
  const seq=++loadSeq;
  const hadCourse=!!(App.course&&App.idx);
  let qv,cv,manRes;
  try{
    qv=await fetchJSONv(meta.dir+'/questions.json');
    cv=await fetchJSONv(meta.dir+'/concepts.json');
    manRes=await loadManual(meta,qv.md5,cv.md5); // 手册は「無い」は許すが「合わない」は止める
  }catch(e){
    if(seq!==loadSeq) return false;
    if(hadCourse){ toast(navigator.onLine===false?t('swCourseOff'):t('courseLoadFailToast').replace('{course}',L(meta.title))); return false; } // 元の課・元の画面のまま（lastCourse も不変）：オフラインならその旨、そうでなければ開けなかった課の名前
    renderLoadError(meta.dir+'/questions.json',e); return false;
  }
  if(seq!==loadSeq) return false;
  if(manRes && manRes.fatal){ if(hadCourse){ toast(t('loadErr')); return false; } renderBindError(manRes); return false; }
  const validation=C.validateContent(qv.data,cv.data);
  if(validation.fatal){ if(hadCourse){ toast(t('loadErr')); return false; } App.validation=validation; renderRefuse(); return false; }
  examDropClean(); // 前の課の定稿済み模試の残り記録は、ロックを返す前に消し直す（X17b-01）
  releaseWriter(); // 前の課のロックを返す
  App.course=meta; lsSet('quiz:lastCourse',meta.id);
  try{ if(App.rxRun && App.rxRun.cid!==meta.id){ if(typeof rxClearTimer==='function') rxClearTimer(); App.rxRun=null; } }catch(e){} // 切課が成った：前の課の練習を打ち切る（CR-23）。失敗したら元の練習と計時はそのまま（CR-33）
  applySkin(meta);
  viewStack=[]; App.session=null; App.reader=null; App.readerReturn=null; // 前の課のフレーム/セッション/リーダー位置を断つ
  resetBuddy(); // talk 窓も課ごとの相棒。開いたまま切り替えると前の課の手が残る
  refreshChrome();
  App.questions=qv.data; App.concepts=cv.data;
  App.manual=manRes?manRes.manual:null;
  App.validation=validation;
  App.idx=C.buildIndices(App.questions,App.concepts); App.errView=null;
  loadProgress();
  reconcileExam();
  bootHome();
  requestWriter(false); // 書き手の待ち行列へ。空いていればすぐ書き手になる（becomeWriter が読み直す）
  showImportSkipped();
  if(typeof swPackNudge==='function') swPackNudge(meta); // 離線包：保存したことのある課が新しい内容で欠けていれば一度だけ再保存を促す（offline.js）
  return true;
}
async function loadManual(meta,qMd5,cMd5){ // 存在すれば厳格核対、缺失は null(course を止めない)
  let mv;
  try{ mv=await fetchJSONv(meta.dir+'/manual.json'); }
  catch(e){ return null; } // 404/網路失敗＝手册なし(増強層は任意)
  const man=mv.data;
  if(!(man && man.boundTo && Array.isArray(man.units) && man.units.length))
    return { fatal:true, why:'struct' };
  if(SUPPORTED_MANUAL_SCHEMAS.indexOf(man.schemaVersion)<0)
    return { fatal:true, why:'schema', v:man.schemaVersion };
  if(man.boundTo.questionsMd5!==qMd5 || man.boundTo.conceptsMd5!==cMd5)
    return { fatal:true, why:'md5', q:[man.boundTo.questionsMd5,qMd5], c:[man.boundTo.conceptsMd5,cMd5] };
  return { manual:man };
}
function bindDetail(res){ // 明細は表示時に組む（説明句は i18n、ファイル名・欄名・版・md5・OK は機械値のまま）
  if(res.why==='struct') return 'manual: '+t('bindDetStruct')+'（boundTo/units）';
  if(res.why==='schema') return 'manual: '+tf('bindDetSchema',{v:String(res.v),list:SUPPORTED_MANUAL_SCHEMAS.join(' / ')});
  const md=function(x){ return x[0]===x[1]?'OK':tf('bindDetMd5',{want:String(x[0]),got:String(x[1])}); }; // 欠落・null も機械値としてそのまま出す（占位符を漏らさない：X14-02）
  return 'questions: '+md(res.q)+'\n'+'concepts:  '+md(res.c);
}

/* 起動のときに教材を開けなかった画面（清单 206）。どれも「何が起きたか・いま何をするか」の順で言い、記録のある端末なら「記録は残っている」を添え、ファイル名やエラーは畳んだ中にだけ置く */
function stopHasRec(){ try{ if(!localStorage.length) return false; }catch(e){ return false; } return typeof hasLearningData==='function' && hasLearningData(); } // 読めない端末では「残っている」と言わない
function bootStop(title,body,detail,hint){
  const other=((App.manifest&&App.manifest.courses)||[]).length>1;
  setView(el('div',{class:'card boot-stop'},[
    el('div',{class:'sechd'},[el('h2',{class:'jp',text:title})]),
    el('p',{class:'jp',text:body}),
    stopHasRec()? el('p',{class:'jp',text:t('stopKept')}) : null, // 記録のある端末だけ：初めての人に言っても「何の記録」になる（S6 12-27）
    hint? el('div',{class:'hint jp',html:hint.replace(/\n/g,'<br>')}) : null,
    el('div',{class:'row'},[ // 行き止まりにしない：再読み込みと課の切り替え
      el('button',{class:'btn',text:t('bindErrReload'),onclick:refetchReload}),
      other? el('button',{class:'btn ghost',text:t('loadPickCourse'),onclick:function(){ openCourseSwitch(); }}) : null,
      (App.dev && typeof openDev==='function')? el('button',{class:'btn sm',onclick:openDev,text:'DEV'}) : null
    ].filter(Boolean)),
    el('details',{class:'rx-basis'},[ el('summary',{class:'jp',text:t('stopDetail')}), el('pre',{class:'mono',text:detail}) ])
  ].filter(Boolean)));
}
function renderBindError(res){ // 束縛不一致は静かに続行しない（可操作エラー）
  App.errView=function(){ renderBindError(res); }; // 課がまだ無い（App.idx なし）ときの描き直し先：言語切替で文言と明細も切り替える（X14-01）
  bootStop(t('bindErrTitle'),t('bindErrBody'),bindDetail(res));
}
function netFailed(err){ // 通信の失敗か（fetch・本文の途中切れは TypeError、サーバーの 5xx、離線キャッシュの 503）。それ以外（無いファイル・壊れた JSON・検証落ち）は教材の側
  return navigator.onLine===false || err instanceof TypeError || /^HTTP (429|5\d\d)\b/.test(String(err&&err.message||''));
}
function renderLoadError(file,err){
  App.errView=function(){ renderLoadError(file,err); };
  const net=netFailed(err);
  bootStop(t(net?'netErrTitle':'bindErrTitle'),t(net?'netErrBody':'bindErrBody'),file+'\n'+String(err&&err.message||err),location.protocol==='file:'?t('localFileHint'):null);
}
function renderRefuse(){
  App.errView=renderRefuse;
  const es=App.validation.errors||[];
  bootStop(t('refuseTitle'),t('refuse'),'errors: '+es.length+es.slice(0,5).map(function(e){ return '\n'+(typeof e==='string'?e:JSON.stringify(e)); }).join(''));
}
/* 教材がなかなか届かないとき（清单 206 ②）：灰色の枠だけで待たせない。2.5 秒で一文、12 秒で「再読み込み」。枠の中に重ねて置くので、出るときも届いて替わるときも版面は動かない */
function bootWait(){
  let step=0;
  const draw=function(){
    const s=document.querySelector('#view .boot-skel'), p=s&&s.querySelector('.boot-msg'); if(!p || !step) return;
    p.textContent=t(step<2?'bootWait':'bootSlow'); p.classList.add('on');
    let b=s.querySelector('.btn'); if(step<2) return;
    if(!b){ b=el('button',{class:'btn ghost',onclick:function(){ location.reload(); }}); s.appendChild(b); }
    b.textContent=t('bindErrReload');
  };
  App.errView=draw; // 待つ間の言語切替（課が開くか、失敗の画面になれば置き換わる）
  [2500,12000].forEach(function(ms,i){ setTimeout(function(){ step=i+1; draw(); },ms); });
}
