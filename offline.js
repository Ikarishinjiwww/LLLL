/* offline.js ― 离线（Service Worker）的页面侧：注册・新版提示（只在安全点）・离线状态提示・每课离线包・设置区块。
 * 新版就绪：只在安全点（首页・读本・回页・概念页）出不打扰的提示，用户点了才切换，且只重新载入点的这个标签；模试・练习中途绝不刷新。
 * 别的标签被切到新 SW 后继续用已载入的旧版，到安全点时提示「重新载入」，不自动刷新。 */
'use strict';

const SW={ ok:('serviceWorker' in navigator) && window.isSecureContext, reg:null, waiting:null, mine:false, reloadOnly:false, frame:'' };

function swInit(){
  window.addEventListener('online',swNetChip); window.addEventListener('offline',swNetChip); swNetChip();
  if(!SW.ok) return;
  let went=false;
  const go=function(){
    if(went) return; went=true;
    navigator.serviceWorker.register('sw.js').then(function(reg){
      SW.reg=reg;
      if(reg.waiting && navigator.serviceWorker.controller) swSetWaiting(reg.waiting);
      reg.addEventListener('updatefound',function(){ swWatch(reg.installing); });
      if(reg.installing) swWatch(reg.installing);
    }).catch(function(){}); // 注册失败＝在线照常，只是没有离线
    if(navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({type:'rx-sweep'});
  };
  if(document.readyState==='complete') go(); else { window.addEventListener('load',go); setTimeout(go,10000); } // load は外の書体の返事も待つ：返事が来ないままだと、いつまでも離線の用意が始まらない（清单 203）
  navigator.serviceWorker.addEventListener('controllerchange',function(){
    if(SW.mine && swSafeNow()){ location.reload(); return; } // 点了「更新」的这个标签。按下以后切换可能要等几秒（新版在搬教材和图）：人已经开始做题就不重载，和别的标签一样回到安全点再提示（S4 CR1218-2 3.1）
    SW.mine=false; SW.waiting=null; SW.reloadOnly=true; swPrompt(); // 别的标签：继续用旧版，到首页时提示重新载入
  });
  window.addEventListener('pageshow',function(e){ if(e.persisted) swSync(); }); // bfcache から戻った：凍結中の切り替えを拾う
  document.addEventListener('visibilitychange',function(){ // 长开着的主屏幕形态也能发现新版（至多 30 分钟一次）
    if(document.visibilityState==='visible') swSync(); // 回前台のたびに登録の実状と突き合わせる（通信なし）
    if(document.visibilityState!=='visible' || !SW.reg || navigator.onLine===false) return;
    const now=Date.now(); if(now-(SW.checked||0)<30*60*1000) return;
    SW.checked=now; SW.reg.update().catch(function(){});
  });
}
const SW_WATCHED=(typeof WeakSet!=='undefined')?new WeakSet():null; // 同じ worker に statechange を二度掛けない（swSync が installing を拾うたびに掛けると、一度の変化で二度動く）
function swWatch(w){
  if(!w) return;
  if(SW_WATCHED){ if(SW_WATCHED.has(w)) return; SW_WATCHED.add(w); }
  w.addEventListener('statechange',function(){
    if(w.state==='installed' && navigator.serviceWorker.controller) swSetWaiting(w);
    if(w.state==='activated' && !navigator.serviceWorker.controller) swSync(); // 不受控のページ（新しい来源で初めて開き、再読み込みしないまま）：新版は waiting を経ずに換わる。本ページより新しければ「再読み込み」（S4 12-18 が 8232 を桌面 WebKit で再現）。初回の取り付けは同じ版なので出ない
    if(w.state==='redundant' && SW.waiting===w){ SW.waiting=(SW.reg&&SW.reg.waiting)||null; swPrompt(); }
  });
}
function swSetWaiting(w){ SW.waiting=w; SW.reloadOnly=false; swPrompt(); } // 新しい waiting が来たら「再読み込みだけ」より優先
/* 事件に頼らない突き合わせ：登録上の waiting・active と本ページの版を比べる（回前台・bfcache 復帰）。
 * iOS は後台のページを凍結し、その間に新版が waiting→active まで済むと、このページには statechange・controllerchange が届かないことがある
 * （4.3.3.4 冒烟 8232：条が出ず、設定の確認は「見つかりませんでした」、再読み込みで新版）。届かなくても、ここで waiting なら「更新する」、
 * active が本ページより新しければ「再読み込み」の条を安全点で出す（押す＝swApply：waiting が無いので再読み込み）。本ページ以下の版・同じ版・版の読めない応答では何もしない */
function swSync(){ // 戻り値（Promise）：true＝新版がある（waiting か、本ページより新しい active）／false＝無い／null＝確かめられない（登録・active が無い・版が読めない・答えない）
  const reg=SW.reg; if(!reg) return Promise.resolve(null);
  if(reg.installing) swWatch(reg.installing); // 凍結中に updatefound を取りこぼし、戻った時にまだ装っている新版：以後の状態の変化を追う（S4 CR1218-2 1.2）
  const old=SW.waiting; if(old && old!==reg.waiting && old.state!=='installed'){ SW.waiting=null; if(old.state!=='redundant') SW.reloadOnly=true; swPrompt(); } // 凍結中にほかのタブが先に切り替えていた：残っている waiting はもう待っていない。ボタンは「更新する」でなく「再読み込み」（S4 CR1218-2 4.1）
  if(reg.waiting && navigator.serviceWorker.controller && SW.waiting!==reg.waiting){ swSetWaiting(reg.waiting); return Promise.resolve(true); }
  if(SW.waiting || SW.reloadOnly) return Promise.resolve(true);
  return swActiveVer(reg).then(function(v){
    if(!swVerOk(v)) return null;
    let newer=false; try{ newer=verCmp(v,APP_VERSION)>0; }catch(_){ return null; }
    if(newer && !SW.waiting && !SW.reloadOnly){ SW.reloadOnly=true; swPrompt(); }
    return newer || !!(SW.waiting || SW.reloadOnly);
  });
}
function swActiveVer(reg){ // 登録の active の版（rx-version）。無い・答えない（1.5 秒）・送れないときは null
  return new Promise(function(res){
    const a=reg&&reg.active; if(!a || typeof MessageChannel==='undefined'){ res(null); return; }
    let ch; try{ ch=new MessageChannel(); }catch(_){ res(null); return; } // 構築で投げても拒否を残さない（S4 CR1218-2 4.2）
    const tm=setTimeout(function(){ res(null); },1500);
    ch.port1.onmessage=function(e){ clearTimeout(tm); res((e.data&&e.data.version)||null); };
    try{ a.postMessage({type:'rx-version'},[ch.port2]); }catch(_){ clearTimeout(tm); res(null); }
  });
}

/* registerFrame 每次渲染时告知当前画面；新版提示只在安全点出（4.3.3 #9・F9-2：原来只有首页）。
 * 安全点＝只读的画面：首页・旧课读本（含目次）・新课的回页・概念页（新旧）。按下＝重新载入，这些画面都能经网址（navRoute）或 lastRead 回到原处。
 * 练习・模试・结果・检索（输入中）不出：重新载入会丢掉正在做的事 */
const SW_SAFE=/^(home|reader|readerIndex|rx-lec:.+|concept:.+|rx-concept:.+)$/;
function swSafeNow(){ // 画面の積み重ね（viewStack）が全部安全点のときだけ：練習・模試の途中から解説の概念ページへ来た等、下に会話が残っていれば出さない（CR433-5：押すと重載で会話が消える）
  const st=(typeof viewStack!=='undefined' && viewStack.length)?viewStack:[];
  return SW_SAFE.test(SW.frame||'') && st.every(function(f){ return SW_SAFE.test((f&&f.key)||''); }); // いま知らされた画面と積み重ねの両方：registerFrame で知らせと積むのがどちらが先でも同じ（CR433-11）
}
function swOnFrame(key){ SW.frame=key; swPrompt(); swUpgBar(); if(SW.pack && SW.pack.done) SW.pack=null; swPackBar(); swNetChip(); } // 出栈（goBack）も描き直しで registerFrame→ここを通る
function swPrompt(){
  const old=document.getElementById('swUpd'); if(old) old.remove();
  if(!(SW.waiting||SW.reloadOnly) || !swSafeNow()) return;
  document.body.appendChild(el('div',{id:'swUpd',class:'sw-upd',role:'status'},[
    el('span',{class:'jp',text:t('swReady')}),
    el('button',{class:'btn sm jp',text:SW.reloadOnly?t('swReload'):t('swUpdate'),onclick:swApply}) ]));
  const ug=document.getElementById('swUpg'); if(ug) ug.remove(); // 升版後の条も更新の条に譲る（SW.upg は残す：更新の条が消えた次の首页で出る）
  const pk=document.getElementById('swPack'); if(pk) pk.remove(); // 重存条が先に出ていても更新の一枚だけにする（swPackBar の逆方向：Codex 11-17 P1）。SW.pack は残し、更新条が消えた次の安全点で画き直す
}
function swApply(){ // 押した時点の登録上の waiting を使う（他タブが途中版へ上げた後に最新版が来ていても一回で最新へ）
  const w=(SW.reg&&SW.reg.waiting)||null;
  if(!w){ location.reload(); return; }
  SW.mine=true; w.postMessage({type:'SKIP_WAITING'}); // controllerchange で本タブだけ再読み込み
}

/* 离线状态：顶栏一枚小标签（不弹窗） */
function swNetChip(){
  let c=document.getElementById('offChip');
  if(navigator.onLine!==false){ if(c) c.remove(); return; }
  if(!c){ c=el('div',{id:'offChip',class:'off-chip jp',role:'status'}); const r=document.querySelector('.topbar'); if(r) r.appendChild(c); } // 顶栏の行には入れず、その下の細い帯に（狭い画面で語切替を押し出さない：S6 U-04）
  c.textContent=t('swOffline');
}

/* ---------- 每课离线包：本课数据＋图 ----------
 * 资源清单一律从「要保存（或已保存）的那份数据快照」推导，完整性按同一清单在同一个缓存里核对（不拿页面内存里的旧数据推清单）。 */
function swScopeTag(path){ let h=5381; for(let i=0;i<path.length;i++) h=((h*33)^path.charCodeAt(i))>>>0; return h.toString(36); } // 与 sw.js 同式
function swDataCache(){ // 控制本页的 SW 的数据缓存名（更新过渡期可能与本页版本不同）；没有控制者时按同一规则推算
  return new Promise(function(res){
    const scope=(SW.reg&&SW.reg.scope)||new URL('.',location.href).href;
    const fallback='rx-'+swScopeTag(new URL(scope).pathname)+'-'+APP_VERSION+'-data';
    const c=navigator.serviceWorker&&navigator.serviceWorker.controller; if(!c){ res(fallback); return; }
    const ch=new MessageChannel(), tm=setTimeout(function(){ res(fallback); },1500);
    ch.port1.onmessage=function(e){ clearTimeout(tm); res((e.data&&e.data.data)||fallback); };
    c.postMessage({type:'rx-version'},[ch.port2]);
  });
}
function swCoreNames(meta){ return meta.contract===RX.CONTRACT?['course.json','content.json']:['questions.json','concepts.json','manual.json']; }
function swBase(meta){ return meta.dir.replace(/\/$/,'')+'/'; }
/* 数据快照（{文件名: 解析后的 JSON}）→ 该课离线所需的全部 URL（核心数据＋图） */
function swPackList(meta,snap){
  const base=swBase(meta), urls=swCoreNames(meta).map(function(n){ return base+n; }), seen={};
  if(meta.contract===RX.CONTRACT){
    const ct=snap['content.json']||{};
    (ct.lectures||[]).forEach(function(Lc){ (Lc.cards||[]).forEach(function(c){ if(c && c.kind==='figure' && c.svg) urls.push(base+'figures/'+c.svg); }); });
    (ct.images||[]).forEach(function(im){ if(im && im.file) urls.push(base+'images/'+im.file); });
  } else {
    const walk=function(x){ // 旧课：数据里出现的本课相对图路径（figs/・pages/ 等）
      if(typeof x==='string'){ if(/^[^\/\s?#]+\/[^\/\s?#]+\.(png|jpe?g|webp|gif|svg)$/i.test(x) && !seen[x]){ seen[x]=1; urls.push(base+x); } } // 文件名は ASCII に限らない（「前半」「後半」など：B-058）
      else if(Array.isArray(x)) x.forEach(walk);
      else if(x && typeof x==='object') Object.keys(x).forEach(function(k){ walk(x[k]); });
    };
    swCoreNames(meta).forEach(function(n){ walk(snap[n]); });
  }
  return urls.filter(function(u,i){ return urls.indexOf(u)===i; });
}
const SW_OLD='X-RX-Old'; // sw.js 的记号：从旧版带来、没能换成这一版的。算「缺」（清单 208）
async function swHas(cache,u){ const r=await cache.match(u); return !!r && !r.headers.has(SW_OLD); }
/* 已保存的状态：读缓存里那份快照推清单，再在同一个缓存里逐件核对。带记号的算缺；fp 里连同是哪几件、哪一版：清单没变，也按每一版提示一次 */
async function swPackStatus(meta){
  if(!window.caches) return null;
  const name=await swDataCache(), cache=await caches.open(name), base=swBase(meta), snap={}, old=[];
  for(const n of swCoreNames(meta)){
    const r=await cache.match(base+n); if(!r) return { have:0, total:1, complete:false };
    try{ snap[n]=await r.json(); }catch(e){ return { have:0, total:1, complete:false }; }
  }
  const list=swPackList(meta,snap); let have=0;
  for(const u of list){ const r=await cache.match(u); if(!r) continue; if(r.headers.has(SW_OLD)) old.push('old '+u); else have++; }
  return { have:have, total:list.length, complete:have===list.length, fp:swPackFp(old.length?list.concat(old,name):list) }; // fp＝这份清单的指纹（重存提示用）
}
/* 保存：先取核心数据（这就是要保存的快照）→ 由它推清单 → 存快照・取图 → 按同一清单核对 */
async function swSavePack(meta,onProgress){
  if(!window.caches) throw new Error('nocache');
  try{ if(navigator.storage && navigator.storage.persist) await navigator.storage.persist(); }catch(e){}
  const cache=await caches.open(await swDataCache()), base=swBase(meta), snap={};
  const grab=async function(u,need){ // 这一版的已经在手里就不再取；没有的、带记号的，向网上要（reload：不管有没有旧的，都先等网络）。拿回来还是旧的＝没取到，不写
    if(await swHas(cache,u)) return need?cache.match(u):null;
    const r=await fetch(u,{cache:'reload'}); if(!r.ok){ if(need) throw new Error(u+' '+r.status); return null; }
    if(/\.json$/i.test(u)) await r.clone().json(); else if(!/^image\//i.test(r.headers.get('content-type')||'')) return null; // 要登录的 wifi 回的 200 网页，不存
    if(!r.headers.has(SW_OLD)) await cache.put(u,need?r.clone():r); return need?r:null; }; // QuotaExceededError はそのまま上へ
  let late=false; for(const n of swCoreNames(meta)){ const r=await grab(base+n,true); if(r.headers.has(SW_OLD)) late=true; snap[n]=await r.json(); } // late＝核心数据还是旧的：清单也是旧的，不能算存齐
  const list=swPackList(meta,snap);
  let done=0;
  const one=async function(u){
    try{ await grab(u); }
    catch(e){ if(e && e.name==='QuotaExceededError') throw e; }
    done++; if(onProgress) onProgress(done,list.length);
  };
  const queue=list.filter(function(u){ return swCoreNames(meta).every(function(n){ return u!==base+n; }); });
  done=list.length-queue.length;
  const worker=async function(){ while(queue.length) await one(queue.shift()); };
  await Promise.all([worker(),worker(),worker(),worker()]);
  if(meta.contract===RX.CONTRACT){ // 真题层（密文）：有就一起存，没有不算缺
    try{ await grab(base+'quiz.enc.json'); }catch(e){ if(e && e.name==='QuotaExceededError') throw e; }
  }
  let have=0;
  for(const u of list){ if(await swHas(cache,u)) have++; }
  const fp=swPackFp(list);
  const all=have===list.length && !late; if(all) swPackMark(meta.id,'saved',fp); // 保存完整＝「用户保存过这课」（重存提示的判据）
  return { have:have, total:list.length, complete:all, fp:fp };
}

/* ---------- 重存提示（积压 二-8）：保存过离线包的课，课程新增内容后离线包缺新文件 → 打开该课时提示一次 ----------
 * 「保存过」不能用缓存里有没有东西判断：SW 安装时预热各课核心数据，看过的图也进同一个数据缓存。所以在保存完整时记下来。
 * 记录＝全局键 quiz:offlinePack ＝ {课程ID:{saved:保存完整时的清单指纹, nudged:已提示过的清单指纹}}。
 * 不在课程命名空间（这是本机缓存的事，不是学习数据）：不受单写者守卫（只读标签保存离线包也记）、不进导出、不随两档重置清掉。
 * 写前先读、相同不写；多标签同时写不同的课可能丢一方的记录，结局只是少提示一次或多提示一次。 */
const SW_PACK_KEY='quiz:offlinePack'; // 整个源共用（同一源下另一路径的部署也读同一张表：那边的 saved 只会让这边多提示一次）
function swPackFp(list){ return swScopeTag(list.slice().sort().join('\n')); }
function swPackMarks(){ const m=lsGet(SW_PACK_KEY,null); return (m && typeof m==='object' && !Array.isArray(m))?m:{}; }
function swPackMark(cid,field,fp){ // true＝记录里已是这个值（本来就是或写进去了）；写不进去（配额满・存储不可用）＝false
  try{ const all=swPackMarks(), cur=(all[cid] && typeof all[cid]==='object')?all[cid]:{};
    if(cur[field]===fp) return true;
    all[cid]=Object.assign({},cur); all[cid][field]=fp; return lsSet(SW_PACK_KEY,all)===true; }catch(e){ return false; }
}
/* 课程载入完成时调用（core.js loadCourse・rx-views.js loadRxCourse 各一行）。等页面这次取的课程数据进了缓存再核对（SW 在回应之后才写缓存）。
 * 从没保存过（没有 saved 记录：不按缓存推测，总指挥 11-17）・离线・已完整・这份清单提示过的都不出。SW.packSeq／packCid／packBusy＝判定的进度（回归用来确认判定跑完）。
 * 判定出提示后记在 SW.pack（{meta, fp, marked, say, busy, done}）；提示条和更新提示一样只在安全点画（swSafeNow），随 swOnFrame 重画：
 * 练习・模试里不出，回到首页再出，换语言也跟着换。nudged 在第一次真画出来时才写（同一份清单只提示一次；没画出来就刷新・切课的，下次还会提示）。
 * 保存进度与结果只写进按钮所属的那份提示（P），切到别的课不会写到别的课的提示条上；保存完成后，下一次换画面就收起。 */
const SW_PACK_WAIT=1200;
function swPackNudge(meta){
  const seq=SW.packSeq=(SW.packSeq||0)+1; SW.packCid=meta?meta.id:null; SW.packBusy=true; SW.pack=null; swPackBar();
  const done=function(){ if(SW.packSeq===seq) SW.packBusy=false; };
  if(!meta || !SW.ok || !window.caches){ done(); return; }
  setTimeout(function(){ swPackCheck(meta,seq).catch(function(){}).then(done); },SW_PACK_WAIT);
}
async function swPackCheck(meta,seq){
  const live=function(){ return SW.packSeq===seq && App.course===meta && navigator.onLine!==false; }; // 等待中切了课・断了网就作罢
  if(!live()) return;
  const mark=swPackMarks()[meta.id]||{};
  if(!mark.saved) return;                    // 没有「保存过」的记录就不提示，也不按缓存推测（总指挥 11-17 取代 11-16 的推测：看过图的新设备也会被当成存过，真机上对第一次来的学生说了「新しい内容が増えました」）。本版之前存过的设备由更新情報的一句告知
  const s=await swPackStatus(meta);
  if(!s || !live() || s.complete) return;    // 完整的不提示
  const fp=s.fp||'';                          // 核心数据都不在缓存里（被浏览器清掉）也算一份清单
  if(mark.nudged===fp) return;               // 这份清单提示过
  SW.pack={ meta:meta, fp:fp, marked:false, say:null, busy:false, done:false };
  swPackBar();
}
function swPackText(){ const y=SW.pack&&SW.pack.say; return y?t(y.k).replace('{n}',y.n).replace('{m}',y.m):t('swPackNudge'); }
function swPackSay(P,k,n,m){ if(!P || SW.pack!==P) return; P.say={k:k,n:n,m:m}; const x=document.querySelector('#swPack .sw-pack-msg'); if(x) x.textContent=swPackText(); }
function swPackBar(){ // 提示条（与更新提示同形）；按「もう一度保存」＝ swSavePack，进度与结果沿用设置里的文案
  const old=document.getElementById('swPack'); if(old) old.remove();
  const P=SW.pack;
  if(!P || App.course!==P.meta || !swSafeNow()) return;
  if(SW.upg && SW.frame==='home') return; // 首页では升版後の条が先（S6 11-17：#39 门＞更新条＞升版後の条＞甲）。首页以外では升版の条は出ないので甲は照常出す（S6 11-21・CR4333-8 #1：首页で按さないと重存の提示が出ないままだった）。首页に戻ると swUpgBar が甲を一旦外し、按したら swUpgSeen が甲を戻す（P は残す）
  if(document.getElementById('swUpd')) return; // 更新の提示条と同時に出さない（S6 11-16）：先に更新して読み直し、新しい版の清单で判定し直す（先に保存すると旧版の清单を存して更新後また欠ける）。提示条が消えた次の安全点で画く
  if(!P.marked){
    if((swPackMarks()[P.meta.id]||{}).nudged===P.fp){ SW.pack=null; return; } // 判定と描画の間に別のタブが同じ清单を提示済み（Codex 11-17 P2）：こちらは出さない
    if(!swPackMark(P.meta.id,'nudged',P.fp)){ SW.pack=null; return; } P.marked=true; } // 记不下「提示过」就不出：否则每次打开都出（宁可少提示）
  const msg=el('span',{class:'jp sw-pack-msg',text:swPackText()});
  const close=el('button',{class:'btn ghost sm jp',text:t('close'),onclick:function(){ SW.pack=null; swPackBar(); }});
  const save=el('button',{class:'btn sm jp',text:t('swPackNow'),onclick:async function(){
    if(P.busy) return; P.busy=true; save.disabled=true;
    try{
      const r=await swSavePack(P.meta,function(n,m){ swPackSay(P,'swSaving',n,m); }); // saved 由 swSavePack 按 P.meta 记
      swPackSay(P,r.complete?'swSaved':'swSaveFail'); if(r.complete) P.done=true;
    }catch(e){ swPackSay(P,(e && e.name==='QuotaExceededError')?'swQuota':'swSaveFail'); }
    P.busy=false; swPackBar();
  }});
  if(P.busy) save.disabled=true;
  document.body.appendChild(el('div',{id:'swPack',class:'sw-upd sw-pack',role:'status'},P.done?[msg,close]:[msg,save,close]));
}

/* ---------- 升版后的一次性提示条（前端计划 011 十一；总指挥 11-17 定做、S6 规格） ----------
 * 全局键 quiz:lastVer＝这台设备「看过」的最后版本（版本字串）。不在课程命名空间：导出・导入・两档重置都不碰，写它也不要写锁。
 * 启动时判一次（boot：lsScan 之后、写任何学习数据之前）：
 *   键是版本字串、比 APP_VERSION 旧 → 升版；没有键（或不是版本字串）而本机有课程键（quiz:<课>:…）→ 从还没有本键的旧版升上来；
 *   没有键也没有课程键＝全新设备 → 当场写键、不出条；键 ≥ APP_VERSION（同版・回滚）→ 什么都不做（与 ackVer 同样只升）。
 *   键是版本字串时只看键（数不清别的键也照判：键本身就说明这台设备看过旧版）；没有可用的键而数不清键（lsUsedOk 为假）・存储读不了 → 不判、不写、不出（宁可少一次。CR4333-8 #3）。
 * 条只在首页出（新旧课的首页，frame＝home），同时只出一条：#39 确认门 ＞ 新版待更新的条（#swUpd）＞ 本条（#swUpg）＞ 离线重存（#swPack，甲）。
 * 写键＝按「更新内容を見る」或「閉じる」时、或从設定打开更新内容时（openUpdates）；画出来不写（S6 11-17）。写不进去也收起本次，下次启动再出。
 * 别的标签按掉（storage 事件里 lastVer 已到本版）：本标签也收起。 */
const SW_LASTVER_KEY='quiz:lastVer';
function swVerOk(v){ return typeof v==='string' && typeof VER_RE!=='undefined' && VER_RE.test(v); }
function swUpgInit(){
  SW.upg=null;
  if(typeof appVerOk!=='function' || !appVerOk()) return;
  const v=lsGet(SW_LASTVER_KEY,null);
  if(swVerOk(v)){ if(verCmp(v,APP_VERSION)<0) SW.upg={v:APP_VERSION}; return; }
  if(!lsUsedOk) return;
  if(Object.keys(lsSize).some(function(k){ return /^quiz:[^:]+:/.test(k); })) SW.upg={v:APP_VERSION}; // 课程键＝有学习数据（札も含む：旧版で開いたことのある端末）
  else lsSet(SW_LASTVER_KEY,APP_VERSION); // 全新设备
}
function swUpgSeen(){ // 看过：记下本版，条收起，甲可以出
  if(!SW.upg) return;
  SW.upg=null;
  const cur=lsGet(SW_LASTVER_KEY,null); if(!(swVerOk(cur) && verCmp(cur,APP_VERSION)>=0)) lsSet(SW_LASTVER_KEY,APP_VERSION); // 只往大写（CR4333-8 #4）：新版的标签已写了更新的版本时，旧版标签按掉不写回旧版
  swUpgBar(); swPackBar();
}
function swUpgGateOn(){ if(typeof updateGateOn!=='undefined' && updateGateOn) return true; const g=document.querySelector('#modalRoot [data-update-gate]'); return !!g && !g.closest('.closing'); } // 关门动画中的门（closeModal 加 .closing、animationend 或 500ms 后才移除）不算（CR4333-8 #2：openUpdateGate 末尾的 swUpgBar 被它挡住）
function swUpgBar(){
  const old=document.getElementById('swUpg'); if(old) old.remove();
  if(!SW.upg || SW.frame!=='home' || !swSafeNow() || swUpgGateOn() || document.getElementById('swUpd')) return;
  const pk=document.getElementById('swPack'); if(pk) pk.remove();
  const msg=el('span',{class:'jp sw-pack-msg',text:t('swUpdated').replace('{v}',SW.upg.v)});
  const see=el('button',{class:'btn sm jp',text:t('swSeeUpdates'),onclick:function(){ swUpgSeen(); openUpdates(); }});
  const close=el('button',{class:'btn ghost sm jp',text:t('close'),onclick:swUpgSeen});
  document.body.appendChild(el('div',{id:'swUpg',class:'sw-upd sw-pack sw-upg',role:'status'},[msg,see,close])); // 形は重存の条と同じ（窄屏で折り返す・左揃え）
}
window.addEventListener('storage',function(e){
  if(e.storageArea!==localStorage || e.key!==SW_LASTVER_KEY || !SW.upg) return;
  let v=null; try{ v=JSON.parse(e.newValue); }catch(_){}
  if(swVerOk(v) && verCmp(v,APP_VERSION)>=0){ SW.upg=null; swUpgBar(); swPackBar(); }
});

/* ---------- 设置区块 ---------- */
function swSettingsBlock(){
  const kids=[ el('div',{class:'setlbl jp',text:t('swTitle')}) ];
  if(!SW.ok || !window.caches){ kids.push(el('div',{class:'sethelp jp',text:t('swNoSupport')})); return el('div',{class:'setblk'},kids); }
  const meta=App.course, msg=el('div',{class:'sethelp jp',role:'status','aria-live':'polite'});
  kids.push(el('div',{class:'sethelp jp',text:t('swLead')}), msg);
  const save=el('button',{class:'btn ghost sm jp',text:t('swSavePack'),onclick:async function(){
    save.disabled=true;
    try{
      const r=await swSavePack(meta,function(n,m){ msg.textContent=t('swSaving').replace('{n}',n).replace('{m}',m); });
      msg.textContent=r.complete?t('swSaved'):t('swSaveFail'); if(r.complete) save.textContent=t('swSavedBtn');
    }catch(e){ msg.textContent=(e && e.name==='QuotaExceededError')?t('swQuota'):t('swSaveFail'); }
    save.disabled=false;
  }});
  const check=el('button',{class:'btn ghost sm jp',text:t('swCheck'),onclick:async function(){ const no=check.__no=(check.__no||0)+1;
    if(!SW.reg){ msg.textContent=t('swCheckFail'); return; }
    check.disabled=true;
    try{
      await SW.reg.update();
      const w=SW.reg.installing||SW.reg.waiting;
      const r=await swSync(); // 一律に突き合わせる：装っている新版を追い始め、installing・waiting が無くても本ページより新しい active を拾う（不受控のページ：S4 12-18・CR1218-2 1.2）
      msg.textContent=(w || r===true)?t('swFound'):(r===false?t('swLatest'):t('swCheckFail')); // 版が確かめられないときは「最新」と言わない（CR1218-2 1.3）
      if(w && w===SW.reg.installing) w.addEventListener('statechange',function(){ if(w.state==='redundant' && check.__no===no) msg.textContent=t('swCheckFail'); }); // もう一度押した後の結果は書き換えない（CR1218-2 4.3）
    }catch(e){ const r=await swSync(); msg.textContent=(r===true)?t('swFound'):t('swCheckFail'); } // update() が失敗しても（オフライン）、手元に来ている新版は拾う（CR1218-2 1.4）
    check.disabled=false;
  }});
  kids.push(el('div',{class:'row'},[save,check]));
  if(meta) swPackStatus(meta).then(function(s){ if(s && !msg.textContent) msg.textContent=s.complete?t('swSaved'):t('swNotSaved'); if(s&&s.complete) save.textContent=t('swSavedBtn'); }).catch(function(){}); // 保存済みならボタンもそう言う（S6 U-71）
  return el('div',{class:'setblk'},kids);
}
