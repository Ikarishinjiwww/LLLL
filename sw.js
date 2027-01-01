/* sw.js ― 离线缓存（Service Worker）。VERSION 与 index.html 的 APP_VERSION 同步改（publish 检查两者一致）：
 *   浏览器按 sw.js 的字节差异发现新版，所以版本必须写在本文件里，不能只放在注册 URL 上。
 * 切换规则：新版装好后停在 waiting，不自动 skipWaiting、不 clients.claim；只有页面发来 SKIP_WAITING
 *   （用户在安全点点了「更新」）才切换，且只由点的那个标签重新载入。本 SW 在任期间，导航一律先给本版的壳（刷新・重开都不绕过「更新」按钮），
 *   背后取网上的页面比版本，是别的版本就促发一次更新检查。
 * 打开过的课先用手机里的，不等网络（清单 208）。教材跟着 app 一起换新：同一个版本号，内容一定一样（发布检查保证），所以本版的数据・图直接给，背后也不再取
 *   ——再取回来的不是白下载，就是下一版的，会让旧版 app 配上新版教材。
 * 缓存按作用域与版本分开（rx-<作用域标记>-<版>-shell・-data）；只查・只清本作用域的缓存，查找时本版优先。
 *   旧版缓存不在激活时清：别的标签里的旧页面可能还要用；等到只剩一个窗口时的下一次导航，再清比本版旧的缓存。
 *   数据缓存（各课数据・看过的图・离线包）安装时照指纹清单从旧版带过来：和本版一样的原样带，不一样的当场取新的，取不到就带旧的、加记号（X-RX-Old）。
 *   带记号的，和只在别的版的缓存里找到的，都是「旧的」：先等网络，等不到才给。
 * 只处理本作用域内的同源 GET；跨源（Google Fonts 等）与 POST 不碰。同源的自托管字体（fonts/*.woff2、名带内容哈希）走 DATA：安装时按 fonts/noto-subset.css 的 url() 预取（不挡安装），
 *   以后 cache-first；继承旧版 DATA 时丢掉当前 CSS 不再引用的旧哈希字体。真题层只有密文（quiz.enc.json）会进缓存，明文只在页面内存。 */
'use strict';
const VERSION='4.3.3.7';
const SCOPE=self.registration.scope;
function scopeTag(path){ let h=5381; for(let i=0;i<path.length;i++) h=((h*33)^path.charCodeAt(i))>>>0; return h.toString(36); } // offline.js・tools/sw_unregister.js 同式
const PFX='rx-'+scopeTag(new URL(SCOPE).pathname)+'-';
const SHELL=PFX+VERSION+'-shell', DATA=PFX+VERSION+'-data';
const OWN=new RegExp('^'+PFX+'(.+)-(shell|data)$');
const LEGACY=/^rx-[0-9][0-9.]*-(shell|data)$/; // 作用域标记导入前的缓存名（rx-<版>-…）：同源其他部署也可能用，只动本作用域的项目
/* 壳的部件＝index.html 里带 ?v= 的本地引用（publish 检查两边一致；dev.js 除外） */
const PARTS=['styles.css','engine-core.js','i18n.js','core.js','session.js','manual-reader.js','panels.js','talk.js',
  'rx-core.js','rx-views.js','rx-practice.js','quiz-envelope.js','rx-vault.js','rx-export.js','rx-search.js','offline.js','fonts/faces.css','fonts/noto-subset.css'];
/* 部件的 sha256（发布时由升版脚本写入，publish 检查逐件核对；平时是空的，不核）。CDN 每个文件各存 10 分钟：页面已是新的、脚本还是旧的时候装，会混成一版并一直留着 */
const SUMS={"styles.css":"366dc65bc241d94d89d4253ddab00d14bab83d25524a1a1af98b3098859959e0","engine-core.js":"06a53a888246fc8a48503c66a34bffda845bdea62a47818587fd90dd8c00d0a2","i18n.js":"e455fd8349086192a973adc2a5eb7359283f5e2ba8366a1dc8ad288274921934","core.js":"5441308d6c10e7d11628916abf19114b0d9d603fe4320629759217536686d67d","session.js":"0423fda8b500b6a278dafbf5a9a33f5db5c2d4697f05ac3afc0d04fffc76e97b","manual-reader.js":"595ce4398c16438f083e3b29636a67fabf8a0937bb76a567005c31f44883a0ff","panels.js":"4e9fa54d0963c4ee6bd2283ae090f1d333e048876bcd5807ec6ade3c8e927f12","talk.js":"d8967815ba782bb6bdcd7aae366713e22afdf7546ff765db47adfb4f272db90e","rx-core.js":"e8a9d67a8c66f069a82a379d1942c17ebb929f5b02a0025ee0cc616532566b8a","rx-views.js":"7f9e6635c15e9b2022898b9b591a9123fc97cfa19d1d67bd6da4543db14c88f8","rx-practice.js":"c49c8bf7d28063b1ddafd5567e066d0be6c08db2c0e6e80c63fa468d19f38a38","quiz-envelope.js":"238d9b771d0ef0ff1cde36a7d3bd87a73569aa794e2685e7a1ac637efd29ec04","rx-vault.js":"021ed9f960a61275214c7d355fc0d0eae23a05bc8596c35abe591c40b8ad483d","rx-export.js":"18fb70eb23aa89d6f45e22e8953589888f05c70f319c8ba6d30e5f12dd3e0751","rx-search.js":"7b8329895fb1d59cff3779d2c51e98b572a2c49835b5a4f61f3ea5103830956e","offline.js":"5107599f49475ec33241ae90bb115b91e243c9e5eee070e48ead80dadb47ddc5","fonts/faces.css":"9a0580d7147f54184de29cd8ff110f3a6325b3d8107a706fefa98ce00ce64f6a","fonts/noto-subset.css":"b7247f1fd32e453e1206c5b9b4a4d6edbd5d2bf1e41dbaaa4fee7292b20d6d30"};
const STATIC=['manifest.webmanifest','apple-touch-icon.png','favicon-16.png','favicon-32.png',
  'icon-192.png','icon-512.png','icon-192-maskable.png','icon-512-maskable.png'];
const NET_WAIT=5000;    // 手里有旧的时，等网络的上限（毫秒）：同一次打开总共只等这么久（SPENT）
const SHELL_WAIT=20000; // 取壳的单件上限：安装时超时＝本次安装失败，下次检查再装。背后比版本・安装时取数据和图的单件上限也用它
const FILL_WAIT=60000;  // 安装时取数据和图，总共的上限：到点还没取完的先带旧的（有记号），更新条不因为图多就迟迟不出来
const AGAIN=900000;     // 装完满 15 分钟以后的第一次打开，再对一次指纹（checkAgain）
const WARM_WAIT=8000;   // 安装时取图标・字体的单件上限：超时只是少缓存一件，不挡安装
const OLD='X-RX-Old';   // 「旧的」的记号（回应头）：从旧版带来、没能换成本版的
const DIST='rx-dist-manifest/1'; // 新课目录里 dist-manifest.json（每个文件的 sha256）的格式
const FILLED=new URL('__rx-filled',SCOPE).href; // 壳缓存里的一条记录：{t:装完的时刻, ok:再对过了没有}。页面不会要这个地址
const LOCAL=new URL(SCOPE).pathname==='/' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(SCOPE).hostname); // 本机根作用域的预览：JSON 照旧先取网上的、自绘图背后更新（同版换数据也看得到）

function versionOf(html){ const m=/APP_VERSION\s*=\s*'([^']+)'/.exec(html); return m?m[1]:null; }
function verCmp(a,b){ // 'x.y.z' 逐段数值比较
  const x=String(a).split('.'), y=String(b).split('.');
  for(let i=0;i<Math.max(x.length,y.length);i++){ const d=(parseInt(x[i],10)||0)-(parseInt(y[i],10)||0); if(d) return d; }
  return 0;
}
function wait(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
function offline(){ return new Response('offline',{status:503,statusText:'offline',headers:{'Content-Type':'text/plain'}}); }
/* fn(signal) 的全过程（取响应・读响应体・写缓存）限时；超时即中止请求并 reject */
function timed(ms,fn){
  const ac=(typeof AbortController==='function')?new AbortController():null;
  let tm;
  return Promise.race([
    Promise.resolve().then(function(){ return fn(ac?ac.signal:undefined); }),
    new Promise(function(_,rej){ tm=setTimeout(function(){ if(ac) ac.abort(); rej(new Error('timeout')); },ms); })
  ]).finally(function(){ clearTimeout(tm); });
}
const JSON_RE=/\.json$/i, PIC_RE=/\.(svg|png|jpe?g|webp|gif)$/i;
function sound(url,res){ // 体读完、是要的那种东西，才 resolve；读到一半断的・要登录的 wifi 回的 200 网页，reject。读的是副本，res 照样能用
  if(PIC_RE.test(new URL(url,SCOPE).pathname)) return /^image\//i.test(res.headers.get('content-type')||'') ? res.clone().arrayBuffer() : Promise.reject(new Error('not an image'));
  return res.clone().text().then(function(t){ JSON.parse(t); });
}
function put(name,req,res){ return caches.open(name).then(function(c){ return c.put(req,res); }).catch(function(){}); } // 配额不足等：不影响本次响应
/* 本作用域的缓存（本版优先，其余按版本从新到旧）；不在别的作用域的缓存里找 */
async function ownCaches(){
  const out=[];
  (await caches.keys()).forEach(function(k){ const m=OWN.exec(k); if(m) out.push({name:k,ver:m[1],kind:m[2]}); });
  return out.sort(function(a,b){ return ((b.ver===VERSION)-(a.ver===VERSION)) || verCmp(b.ver,a.ver) || (a.kind==='data'?-1:1); });
}
async function findOwn(req){ // {res, own}：own＝这一版的（在本版的缓存里、不带记号）
  for(const x of await ownCaches()){ const r=await (await caches.open(x.name)).match(req); if(r) return {res:r, own:x.ver===VERSION && !r.headers.has(OLD)}; }
  return null;
}
async function matchOwn(req){ const h=await findOwn(req); return h?h.res:null; }
async function ownShell(){ return (await caches.has(SHELL)) ? (await caches.open(SHELL)).match(SCOPE) : null; }
async function stamp(res,on){ // 用原来的正文和头重做一份，加上（on）或去掉记号。体已是解压后的，两个长度・编码头不能照抄
  const h=new Headers(res.headers); h.delete('content-encoding'); h.delete('content-length'); if(on) h.set(OLD,'1'); else h.delete(OLD);
  return new Response(await res.arrayBuffer(),{status:res.status,statusText:res.statusText,headers:h});
}
async function sha256(res){ // 用副本算；res 照样能用
  const d=new Uint8Array(await crypto.subtle.digest('SHA-256',await res.clone().arrayBuffer())); let s=''; d.forEach(function(b){ s+=(b<16?'0':'')+b.toString(16); }); return s;
}

/* 安装时备齐数据和图（清单 208）。先取课程清单和各新课的指纹清单，再逐件看旧版缓存里的东西：
 *   指纹清单里没有这个文件 → 不带（撤下的，包括真题层）；一样 → 原样带、不带记号；不一样 → 先带旧的、加记号，再去取新的，对上指纹才换掉。
 *   指纹清单取不到 → 这门课的旧东西全部加记号；课程清单取不到 → 各课的东西全部加记号。旧两门课没有指纹清单、数据已冻结：照原样带。字体：只带当前 CSS 还引用的。
 * 各课的核心数据（无图）没有的也取一遍：首次访问时页面还不受 SW 控制，断网后也能开各课首页。
 * 先取 JSON 再取图，同时最多 6 件；什么取不到都不挡安装。 */
async function lists(get){ // 课程清单和各新课的指纹清单。课程清单取不到就 reject；哪一门课的指纹清单取不到，那一门的 sums＝null
  const x=await get(new URL('course-manifest.json',SCOPE).href,async function(r){ const j=await r.clone().json(); if(!Array.isArray(j.courses)) throw new Error('manifest'); return {res:r,list:j.courses}; });
  x.cs=x.list.filter(function(c){ return c && c.dir; }).map(function(c){ return {rx:c.contract==='rx-content/1', base:new URL(c.dir.replace(/\/$/,'')+'/',SCOPE).href, sums:null}; });
  await Promise.all(x.cs.map(function(c){ return c.rx?get(c.base+'dist-manifest.json',async function(r){ const j=await r.json(); if(j.schema===DIST && j.files && typeof j.files==='object') c.sums=j.files; }).catch(function(){}):null; }));
  return x;
}
function sumOf(c,u){ let n=u.slice(c.base.length); try{ n=decodeURIComponent(n); }catch(_){} return Object.prototype.hasOwnProperty.call(c.sums,n)?c.sums[n]:null; }
async function fill(data,fonts){
  const end=Date.now()+FILL_WAIT, get=function(u,fn){ return timed(Math.max(1,Math.min(SHELL_WAIT,end-Date.now())),async function(signal){
    const r=await fetch(u,{cache:'no-store',signal:signal}); if(!r.ok) throw new Error(u+' '+r.status); return fn(r); }); };
  const root=new URL('course-manifest.json',SCOPE).href, courses=new URL('courses/',SCOPE).href; let list=null;
  let cs=[]; try{ const x=await lists(get); list=x.list; cs=x.cs; await data.put(root,x.res); }catch(_){}
  const want=new Map(), seen=new Set(); // want＝要取的：绝对地址 → 指纹（没有指纹可比＝null，只看能不能解析）。seen＝这次已经看过的（几版里都有的，以新的一版为准）
  const has=async function(u){ const r=await data.match(u); return !!r && !r.headers.has(OLD); }; // 有、而且不带记号。上次装到一半断掉留下的带记号的几件，不算有
  const carry=async function(name,onlyScope){
    const old=await caches.open(name);
    for(const req of await old.keys()){
      const u=req.url; if(onlyScope && u.indexOf(SCOPE)!==0) continue;
      if(seen.has(u) || await has(req)) continue; seen.add(u);
      const res=await old.match(req); if(!res) continue;
      let out=res;
      if(/\.woff2(\?|$)/i.test(u)){ if(fonts.size && !fonts.has(u)) continue; } // 当前 CSS 不再引用的旧哈希字体不带（否则每换一次子集就多带 1.3MB 到以后所有版本）；CSS 取不到、一览是空的就不筛
      else{
        const c=cs.filter(function(x){ return u.indexOf(x.base)===0; })[0];
        if(c && c.rx && c.sums){
          const sum=sumOf(c,u); if(!sum){ if(name===DATA) await data.delete(req); continue; } // 上次装到一半留下的，也一样撤下
          const same=(await sha256(res))===sum; if(!same) want.set(u,sum);
          if(!same || res.headers.has(OLD)) out=await stamp(res,!same);
        }else if(c && !c.rx){ if(res.headers.has(OLD)) out=await stamp(res,false); }
        else if(list && !c && u.indexOf(courses)===0){ if(name===DATA) await data.delete(req); continue; } // 整门课撤下了
        else out=await stamp(res,true);
      }
      await data.put(req,out).catch(function(){});
    }
  };
  for(const x of await ownCaches()){ if(x.kind==='data') await carry(x.name,false); } // 本版的排第一：上次装到一半留下的，带记号的那几件照样重新对、重新取
  for(const k of await caches.keys()){ if(LEGACY.test(k) && /-data$/.test(k)) await carry(k,true); } // 早期的无标记名：只带本作用域的
  for(const c of cs){ for(const n of c.rx?['course.json','content.json','quiz.enc.json']:['questions.json','concepts.json','manual.json']){
    const u=c.base+n; if(want.has(u)) continue; let sum=null;
    if(c.sums){ sum=sumOf(c,u); if(!sum) continue; if(await has(u)) continue; } // 已经对上指纹带过来了
    want.set(u,sum); } }
  const rank=function(u){ return !JSON_RE.test(u)?2:cs.some(function(c){ return c.rx && u.indexOf(c.base)===0; })?0:1; }, jobs=Array.from(want.keys()).sort(function(a,b){ return rank(a)-rank(b); }); // 新课的 JSON → 旧课的 JSON → 图
  const worker=async function(){ while(jobs.length && Date.now()<end){ const u=jobs.shift(), sum=want.get(u);
    await get(u,async function(r){ if(sum){ if((await sha256(r))!==sum) throw new Error('sum '+u); } else await sound(u,r); await data.put(u,r); }).catch(function(){}); } }; // 没有的（如未配布真题层）・超时的跳过
  await Promise.all([1,2,3,4,5,6].map(worker));
}
/* 装完再对一次。刚发布的头 10 分钟，网上可能还回旧文件（CDN 每个文件存 10 分钟，加 ?v= 绕不过去）：那时装的，旧的指纹清单配旧的教材也对得上，会被当成这一版的，以后又不再取。
 * 所以装完满 15 分钟以后的第一次打开，在背后重取两种清单，把两门新课的东西逐件再对：对不上的加记号（下次打开照「旧的」办）、对上的去掉记号、清单里没有的删掉。
 * 清单都取到、对完了才记「对过了」；没取到，下次打开再来。只在网上的页面确是这一版时做（onNavigate），免得拿下一版的清单来对。 */
async function filled(ok){ const c=await caches.open(SHELL), r=ok?await c.match(FILLED):null, t=r?(await r.json()).t:Date.now(); await c.put(FILLED,new Response(JSON.stringify({t:t,ok:!!ok}),{headers:{'Content-Type':'application/json'}})); }
let checking=false;
async function checkAgain(){
  if(checking) return; checking=true;
  try{
    const m=await (await caches.open(SHELL)).match(FILLED), rec=m?await m.json():null; if(!rec || rec.ok) return;
    const d=Date.now()-rec.t; if(d>=0 && d<AGAIN) return;
    const x=await lists(function(u,fn){ return timed(SHELL_WAIT,async function(signal){ const r=await fetch(u,{cache:'no-store',signal:signal}); if(!r.ok) throw new Error(u+' '+r.status); return fn(r); }); });
    const rx=x.cs.filter(function(c){ return c.rx; }); if(rx.some(function(c){ return !c.sums; })) return;
    const data=await caches.open(DATA); let bad=false; await inQ(new URL('course-manifest.json',SCOPE).href,function(u){ return data.put(u,x.res); });
    for(const req of await data.keys()){
      const c=rx.filter(function(k){ return req.url.indexOf(k.base)===0; })[0]; if(!c) continue; const sum=sumOf(c,req.url);
      await inQ(req.url,async function(){ // 和同一地址的写入排队：刚从网上写进来的一份不会被这里的旧份盖掉
        try{ if(!sum){ await data.delete(req); return; }
          const res=await data.match(req); if(!res) return; const same=(await sha256(res))===sum;
          if(same===res.headers.has(OLD)) await data.put(req,await stamp(res,!same)); }catch(_){ bad=true; } });
    }
    if(!bad) await filled(true);
  }finally{ checking=false; }
}

self.addEventListener('install',function(e){
  e.waitUntil((async function(){
    const shell=await caches.open(SHELL);
    await timed(SHELL_WAIT,async function(signal){
      const idx=await fetch(new Request(SCOPE,{cache:'reload'}),{signal:signal});
      if(!idx.ok) throw new Error('index '+idx.status);
      // 部署进行中（页面与 sw.js 不是同一版）就不装，下次检查再装：壳必须整版一致
      if(versionOf(await idx.clone().text())!==VERSION) throw new Error('version mismatch');
      await shell.put(SCOPE,idx);
    });
    await Promise.all(PARTS.map(function(p){
      const rq=new Request(p+'?v='+VERSION,{cache:'reload'});
      return timed(SHELL_WAIT,function(signal){ return fetch(rq,{signal:signal}).then(async function(r){ if(!r.ok) throw new Error(p+' '+r.status); if(SUMS[p] && (await sha256(r))!==SUMS[p]) throw new Error('sum '+p); return shell.put(rq,r); }); });
    }));
    await Promise.all(STATIC.map(function(p){
      const rq=new Request(p,{cache:'reload'});
      return timed(WARM_WAIT,function(signal){ return fetch(rq,{signal:signal}).then(function(r){ if(r.ok) return shell.put(rq,r); }); }).catch(function(){});
    }));
    const data=await caches.open(DATA);
    const fonts=await fontUrls(); // 自托管字体＝壳里 fonts/noto-subset.css の url()（唯一の真源；別の清単は持たない）
    const getFonts=function(){ return Promise.all(Array.from(fonts).map(function(u){ // 字体を安装時に先取り（S1 審閲建議 1：首访で未受控の頁が使った字体は DATA に入らない／子集の哈希が変わった直後に断網＝離線で 503 になる）。取れなくても安装は止めない
      return data.match(u).then(function(hit){ if(hit) return; const rq=new Request(u,{cache:'reload'});
        return timed(WARM_WAIT,function(signal){ return fetch(rq,{signal:signal}).then(function(r){ if(r.ok) return data.put(rq,r); }); }); }).catch(function(){}); })); };
    await fill(data,fonts).catch(function(){});
    await getFonts();
    await filled(false).catch(function(){});
  })());
});

async function fontUrls(){ // 自托管字体の一覧：壳部件 fonts/noto-subset.css の url(...)（.woff2・本作用域）を絶対 URL の Set で。CSS が無ければ空
  try{ const shell=await caches.open(SHELL); const r=await shell.match(new Request('fonts/noto-subset.css?v='+VERSION)); if(!r) return new Set();
    const css=await r.text(), base=new URL('fonts/noto-subset.css',SCOPE).href, out=new Set(), re=/url\(\s*['"]?([^'")]+)['"]?\s*\)/g; let m;
    while((m=re.exec(css))){ const u=new URL(m[1],base).href; if(/\.woff2(\?|$)/i.test(u) && u.indexOf(SCOPE)===0) out.add(u); }
    return out; }catch(_){ return new Set(); }
}

/* 只剩一个窗口时，清掉本作用域里比本版旧的缓存（多标签时留给还开着的旧页面）。
 * 只由页面载入完成后发来的 rx-sweep 触发：导航途中，正在替换的旧文档与新文档都可能不在 matchAll 里，会少算窗口。 */
async function sweep(){
  const wins=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(wins.length>1) return;
  await Promise.all((await ownCaches()).map(function(x){ return verCmp(x.ver,VERSION)<0 ? caches.delete(x.name) : null; }));
  for(const k of await caches.keys()){ // 无标记的旧名：删本作用域的项目，删空了才删整个缓存
    if(!LEGACY.test(k)) continue;
    const c=await caches.open(k), reqs=await c.keys();
    await Promise.all(reqs.filter(function(r){ return r.url.indexOf(SCOPE)===0; }).map(function(r){ return c.delete(r); }));
    if(!(await c.keys()).length) await caches.delete(k);
  }
}

self.addEventListener('message',function(e){
  const d=e.data||{};
  if(d.type==='SKIP_WAITING') self.skipWaiting();
  else if(d.type==='rx-version' && e.ports && e.ports[0]) e.ports[0].postMessage({version:VERSION,data:DATA,shell:SHELL});
  else if(d.type==='rx-sweep') e.waitUntil(sweep().catch(function(){})); // 旧版缓存清理的唯一触发点（页面载入完成后）
});

/* 导航。app 自己的地址（作用域根・index.html，带不带参数都算）且本版的壳在：马上给壳，背后取一次网上的页面比版本：同版＝更新壳，别的版＝促发更新检查；取不到就下次再来。
 * 其余（壳被浏览器清掉了・别的地址）：网络优先，但只接受与本版一致的页面（并更新缓存里的壳）。网上是别的版本 → 给本版的壳、促发更新检查；
 * 断网・超时・5xx → 本版的壳；4xx 照实返回。 */
async function onNavigate(e,rel){
  if(rel==='' || rel==='index.html'){
    const own=await ownShell();
    if(own){
      e.waitUntil(timed(SHELL_WAIT,async function(signal){
        const r=await fetch(SCOPE,{cache:'no-cache',signal:signal}); if(!r.ok) return false;
        if(versionOf(await r.clone().text())===VERSION){ await put(SHELL,SCOPE,r); return true; }
        await self.registration.update(); return false;
      }).then(function(same){ return same?checkAgain():null; }).catch(function(){}));
      return own;
    }
  }
  const net=fetch(e.request); net.catch(function(){}); let res=null;
  try{ res=await Promise.race([net,wait(NET_WAIT)]); }catch(_){}
  if(!res){
    const hit=await ownShell(); if(hit) return hit;
    try{ res=await net; }catch(_){ return offline(); }
  }
  if(res.ok){
    const v=versionOf(await res.clone().text());
    if(v===VERSION){ e.waitUntil(put(SHELL,SCOPE,res.clone()).catch(function(){})); return res; } // 旧版缓存的清理只在页面载入完成后的 rx-sweep 里做（导航途中窗口计数不可靠）
    const hit=await ownShell();
    if(hit){ e.waitUntil(self.registration.update().catch(function(){})); return hit; }
    return res; // 本版的壳不在了（被浏览器清掉）：只能用网上的
  }
  if(res.status>=500){ const hit=await ownShell(); if(hit) return hit; }
  return res;
}
/* 带 ?v= 的部件：缓存优先（本作用域各版，旧标签用得到）；只把本版的写进本版缓存 */
async function partFirst(req,ver){
  const hit=await matchOwn(req); if(hit) return hit;
  try{
    const res=await fetch(req);
    if(res.ok && ver===VERSION){ const p=req.url.slice(SCOPE.length).split('?')[0]; if(!SUMS[p] || (await sha256(res))===SUMS[p]) await put(SHELL,req,res.clone()); }
    return res;
  }catch(_){ return offline(); }
}
/* 数据（JSON）・自绘图・照片，同一条规则（清单 208）：
 *   这一版的 → 马上给，背后不取。旧的 → dataFirst：先等网络，等不到才给旧的，网上那份晚到也写进缓存、把旧的盖掉。没有 → 等网络，取到写进缓存。
 *   页面指明要网上的（cache:'reload'：教材读不出来时的「再読み込み」・补存离线包）→ 不管有没有记号，都走 dataFirst。
 *   本机根作用域的预览（LOCAL）：JSON 先取网上的；自绘图先给缓存、背后更新。
 * 写进缓存前先确认是要的那种东西（sound），坏的一份不会留到下次；404・410 不写也不删，照实返回。
 * 同一 URL 的先后：后发出的请求已经写过缓存，先发出的那份再晚到就不写（先发出的内容可能更旧：Codex 11-17 P1）。
 * Cache.put 读完响应体才提交，所以先读完体，读完的才排进同一 URL 的提交队列，在队里比番号・写入（头先到、体慢的旧份也盖不掉新份：Codex 11-17 二轮 F1）。
 * 体读不完（一直不结束・中途断开）的永远进不了队：堵不住后面的，也打不断队里的先后（Codex 11-17 三轮 N1・N2）。put 自己吞掉错误，所以队里的 promise 不会 reject。
 * 番号与队列只在本 SW 存活期间有效，足够覆盖 waitUntil 等待中的晚到 */
const DATA_SEQ=new Map(), DATA_Q=new Map(); let dataSeq=0; // URL → 已写进缓存的最新请求番号・该 URL 的提交队列（写完即删）
function dataPut(req,res,n,good){ // good＝sound(res)：体读完、是要的东西，才进提交的队
  const u=req.url;
  return good.then(function(){
    return inQ(u,function(){
      if(n<(DATA_SEQ.get(u)||0)) return null;
      DATA_SEQ.set(u,n); return put(DATA,req,res); });
  }).catch(function(){}); // 体が途中で切れた（ネット断）・頼んだ物でないものは書かない
}
function inQ(u,fn){ // 同一 URL 的写入一件一件来（失败也不打断后面的）
  const q=(DATA_Q.get(u)||Promise.resolve()).then(function(){ return fn(u); }).catch(function(){});
  DATA_Q.set(u,q); q.then(function(){ if(DATA_Q.get(u)===q) DATA_Q.delete(u); });
  return q;
}
function fromNet(e,req){ // 取网上的，好的写进缓存。res＝头到了就有（没有旧的可退时，页面自己读体）；whole＝体也读完、是要的东西才有
  const n=++dataSeq, res=fetch(req), whole=res.then(function(r){ if(!r.ok) return r; const good=sound(req.url,r); e.waitUntil(dataPut(req,r.clone(),n,good)); return good.then(function(){ return r; }); });
  e.waitUntil(whole.catch(function(){})); return {res:res,whole:whole};
}
/* 一次打开总共只等 NET_WAIT：同一页（clientId）有一件等满了，同时在等的和后面要的旧东西就直接给，网上那份照旧在背后取。取不到 clientId 的各等各的。
 * 「再読み込み」的几件 JSON 另算一笔（和平时等满的不相干，它们之间也只等一次）；补存离线包的图各等各的。只记最近 20 页 */
const SPENT=new Map();
function spentOf(e,req){
  const re=req.cache==='reload'; if(!e.clientId || (re && !JSON_RE.test(new URL(req.url).pathname))) return null;
  const k=e.clientId+(re?'#r':''); let x=SPENT.get(k);
  if(!x){ x={done:false}; x.all=new Promise(function(r){ x.go=function(){ x.done=true; r(); }; }); SPENT.set(k,x); if(SPENT.size>20) SPENT.delete(SPENT.keys().next().value); }
  return x;
}
async function dataFirst(e,req,old){ // old＝可以退回的一份
  const net=fromNet(e,req), sp=spentOf(e,req); if(sp && sp.done) return old;
  let res=null, tm; const full=new Promise(function(r){ tm=setTimeout(function(){ if(sp) sp.go(); r(null); },NET_WAIT); });
  try{ res=await Promise.race([net.whole,full].concat(sp?[sp.all]:[])); }
  catch(_){ return old; } // 断网・读到一半断了・不是要的东西
  finally{ clearTimeout(tm); } // 没等满就有了结果：不算「等满过」，这一页后面要的旧东西照样先等网络
  return (res && res.status<500) ? res : old; // 4xx 照实返回
}
async function dataReq(e,req,rel){
  const hit=await findOwn(req);
  if(hit && hit.own && req.cache!=='reload' && !(LOCAL && JSON_RE.test(rel))){ if(LOCAL && /\.svg$/i.test(rel)) fromNet(e,req); return hit.res; }
  if(hit) return dataFirst(e,req,hit.own||hit.res.headers.has(OLD)?hit.res:await stamp(hit.res,true)); // 别的版的缓存里找到的没有记号：补上，免得页面存离线包时当成这一版的
  try{ return await fromNet(e,req).res; }catch(_){ return offline(); }
}
/* 字体（fonts/*.woff2、名带内容哈希）：缓存里有就一直用；名字变了自然去取新的 */
async function fontFirst(e,req){
  const hit=await matchOwn(req); if(hit) return hit;
  try{ const r=await fetch(req); if(r.ok) e.waitUntil(put(DATA,req,r.clone())); return r; }catch(_){ return offline(); }
}

self.addEventListener('fetch',function(e){
  const req=e.request;
  if(req.method!=='GET') return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin || req.url.indexOf(SCOPE)!==0) return;
  const rel=url.pathname.slice(new URL(SCOPE).pathname.length);
  if(rel==='sw.js') return;
  if(req.mode==='navigate'){ e.respondWith(onNavigate(e,rel)); return; }
  if(url.searchParams.has('v')){ e.respondWith(partFirst(req,url.searchParams.get('v'))); return; }
  if(JSON_RE.test(rel) || PIC_RE.test(rel)){ e.respondWith(dataReq(e,req,rel)); return; }
  if(/\.woff2$/i.test(rel)){ e.respondWith(fontFirst(e,req)); return; }
  e.respondWith(matchOwn(req).then(function(hit){ return hit||fetch(req).catch(offline); }));
});
