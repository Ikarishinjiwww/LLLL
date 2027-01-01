/* rx-search.js ― 新課（rx-content/1）の検索と、書き出しに添える AI 提示の材料（Q-026）。
 * 検索の対象：回（題・シラバス）・カード（題・欄の見出しと本文・病名・症状・表・図の説明・発展の段落）・
 *   本文（命題の文・要点の問い・試験の欄）・
 *   讲解块（ix.explain の本文。「カード」の組に出し、着地は「読む」）・用語表（回の glossary の用語・読み・意味・注意。RX_FLAGS.glossary が false なら入れない）。4.3.3 #1（FX1-07・HF1-02）
 * 対象にしない：誤述（わざと誤った文。当たると誤解を招く）・演習の問題・過去問（解錠後もメモリだけ）・文献。
 * 頁に出ない字は当てない（S6 11-22）：知識点の見出し（kps の label）と、「この回の要点」に無い命題の問い（recall）はどこにも画かないので入れない（清单 66）。図注（caption）は図の下に出るので入れる（清单 33）。
 * 照合は旧課の検索と同じ部品（panels.js の sNorm・sTerms・sFind・markNode・snippet）。
 * 着地は rxGoCard 経由で、命題が「いま画面のどこに出ているか」を DOM で探す：回のページの見せ方（命題を何度出すか・
 *   三欄を畳むか）に依存しない。 */

const RXS_CAP=40, RXS_CAP_GLOSS=5; // 一度に出す行数。用語の意味は一番上の組なので、最初は五行まで、「さらに表示」で残り全部（「がん」は 34 語に当たり、カードが何画面も下へ押された）

function rxSearchBarNode(){ // 新課ホームの検索の入口（本物の button：Tab/Enter/読み上げ名）
  return el('button',{type:'button',class:'searchbar rx-srchbar',onclick:function(){ rxSearchOpen(''); }},[
    el('span',{class:'svgwrap','aria-hidden':'true',html:NEW_ICONS.search}),
    el('span',{class:'sbph jp',text:t('rxSearchPh')})
  ]);
}

/* 検索の行を課の実データから組む。課と言語で覚えておく（概念名は将来ほかの言語が付いても L() で取る） */
function rxsCorpus(){
  const key=App.course.id+'|'+App.lang;
  if(App._rxsCorpus && App._rxsCorpusFor===key) return App._rxsCorpus;
  const ix=App.rx.ix, rows=[];
  const row=function(o,parts,alias){ o.parts=parts.filter(Boolean).map(String); o.alias=alias||[]; o.hay=o.parts.concat(o.alias.map(function(a){ return a[0]; })).join('\n'); rows.push(o); }; // alias：[データの字, 画面の字]。データの字でも当たるが、結果に出すのは画面の字（栏名の「発展：」→「講義以外の資料から：」：S6 12-24）
  ix.lectures.forEach(function(Lc){
    row({g:'lec',lec:Lc.id,kai:Lc.kai,title:tf('kaiN',{n:Lc.kai})+'　'+(Lc.title||''),name:Lc.title||''},[Lc.title,Lc.syllabus]);
    RX.orderOf(Lc).forEach(function(cid){
      const c=ix.cards[cid]&&ix.cards[cid].card; if(!c) return;
      const parts=[c.title], alias=[];
      (c.fields||[]).forEach(function(f){ if(f){ if(f.label && rxFLabel(f.label)!==(c.title||'')){ const sl=rxFLabel(f.label); parts.push(sl); if(sl!==f.label) alias.push([f.label,sl]); } parts.push(f.text); } }); // 栏名＝卡題の栏（回末の独立カードなど；比べるのは画面の字 rxFLabel：「覚える」の DUPT1 と同じ判法）は栏名を収めない：卡題は上で収めてあり、結果の説明行が見出しと同じ字になる（S6 12-18 甲：「覚える」も画かない）
      parts.push(c.names); if(typeof c.caption==='string') c.caption.split(/\r?\n/).forEach(function(x){ x=x.trim(); if(x && x!==(c.title||'').trim()) parts.push(x); }); // 図・写真の下の図注：一行ずつ（卡題と同じ字の行は収めない）
      (c.symptoms||[]).forEach(function(s){ parts.push(s); });
      (c.cols||[]).forEach(function(s){ parts.push(s); });
      (c.rows||[]).forEach(function(r){ ((r&&r.cells)||[]).forEach(function(s){ parts.push(s); }); });
      // 図の alt は収めない：読み上げ・図が出ないときの代わりの字で、頁には出ない（S6 12-18 B、11-22「頁に出ない字は当てない」と同じ）。図卡は卡題で当たる
      const notes=(c.cols&&c.rows)?rxNoteLines(c.note):[]; // 表の下の注も収める（別の書き方・別の呼び名がここにだけあることが多い）。一条一段。段落の側にある※も同じ扱い（小改清单 129）
      (c.blocks||[]).forEach(function(b){ if(b){ if(/^\s*※/.test(b.text||'')) notes.push.apply(notes,rxNoteLines(b.text)); else parts.push(b.text); } });
      notes.forEach(function(s){ parts.push(s); });
      row({g:'card',lec:Lc.id,kai:Lc.kai,card:cid,title:c.title||'',name:c.title||'',tbl:(c.cols||[]).length && (c.rows||[]).length?c:null,notes:notes},parts,alias); // tbl：表のカード（結果の下に出すのは当たったます目：rxsCell、または注の一条）
    });
    const inSum={}; rxSumItems(Lc).forEach(function(p){ inSum[p.id]=1; });
    (Lc.props||[]).forEach(function(p){
      const tr=p.triple||{}, rc=inSum[p.id]?(p.recall||''):'';
      const fc=rxHomeOf(p.id), fcard=fc&&ix.cards[fc]&&ix.cards[fc].card; // 結果の見出し＝本拠のカードの題（着地と同じ一枚：S6 12-04）
      const o={g:'prop',lec:Lc.id,kai:Lc.kai,prop:p.id,pcard:fc||null,title:(fcard&&fcard.title)||(Lc.title||''),text:p.text||'',recall:rc,
        tri:tr.exam||''}; // 「講義では」「標準的には」は検索しない（S6 11-22：頁に出ない字は当てない）。考試行は収める
      row(o,[p.text,rc,tr.exam]);
    });
  });
  ix.lectures.forEach(function(Lc){ // 讲解块（「読む」にだけ出る本文）：一块一行。見出しはカードの題、当たりの抜粋は块の本文から
    RX.orderOf(Lc).forEach(function(cid){ const c=ix.cards[cid]&&ix.cards[cid].card;
      ((ix.explain&&ix.explain[cid])||[]).forEach(function(b){ row({g:'explain',lec:Lc.id,kai:Lc.kai,card:cid,block:b.id,title:(c&&c.title)||'',name:(c&&c.title)||'',text:b.text},[b.text]); }); });
    if(RX_FLAGS.glossary!==false && typeof rxGlossRows==='function') rxGlossRows(Lc).forEach(function(g){ // 用語表（表と同じ開關・同じ行の取り方）
      row({g:'gloss',lec:Lc.id,kai:Lc.kai,term:g.term,title:g.term,name:g.term,yomi:g.yomi||'',mean:[g.gloss,g.note].filter(Boolean).map(String),seen:[g.term,g.gloss,g.note].filter(Boolean).join('\n')},[g.term,g.yomi,g.gloss,g.note]); });
  });
  const at={}, imp={}; let n=0; // カードの並び：回の順の何枚目か・カードの中で一番多い ★
  ix.lectures.forEach(function(Lc){ RX.orderOf(Lc).forEach(function(cid){ const c=ix.cards[cid]&&ix.cards[cid].card; if(!c || at[cid]!=null) return; at[cid]=++n; imp[cid]=Math.max.apply(null,[0].concat(RX.cardProps(c).map(function(p){ const e=ix.props[p]; return e?(e.prop.imp|0):0; }))); }); });
  rows.forEach(function(r,i){ const c=r.card||r.pcard, e=r.prop&&ix.props[r.prop]; r.no=c&&at[c]?at[c]:n+1+i; r.imp=c&&at[c]?imp[c]:(e?(e.prop.imp|0):0); });
  App._rxsCorpus=rows; App._rxsCorpusFor=key;
  return rows;
}
function rxsHit(r,terms){ return sRowHit(r,'hay',terms); }
function rxsCut(raw,from,at){ // 抜粋の始まり：語の途中から始めない（清单 27）。近い句読点・括弧の切れ目、無ければ字の種類が変わる所、それも無ければ当たった語から
  if(from<=8) return 0; const a=from-8; let k=-1; for(let i=a;i<=at;i++){ if(/[。、，．！？\n　]/.test(raw.charAt(i-1))||/[「『（(・]/.test(raw.charAt(i))){ k=i; break; } } if(k>=0) return k;
  const kd=function(c){ return /[\u3400-\u9FFF々]/.test(c)?1:/[ァ-ヶー]/.test(c)?2:/[ぁ-ゔ]/.test(c)?3:/[A-Za-z0-9]/.test(c)?4:0; }; for(let i=from;i<at;i++){ const p=kd(raw.charAt(i-1)), q=kd(raw.charAt(i)); if(p!==q && (p===3 || p===0) && q!==3) return i; } return at; }
function rxsCell(r,terms){ // 表のカード：当たったます目を「行の名前　列の名前：中身」で（清单 66③：カード名だけだと「この語は無い」と読まれた）。卡題で当たったとき・列名だけで当たったときは出さない
  const c=r.tbl; if(!c || sHit(r.title,terms)) return null; const flat=function(x){ return String(x==null?'':x).replace(/\s*\n\s*/g,' ').trim(); }; let one=null;
  for(let i=0;i<c.rows.length;i++){ const cells=(c.rows[i]&&c.rows[i].cells)||[]; for(let j=0;j<cells.length;j++){ const tx=flat(cells[j]); if(!tx) continue; const all=sHit(tx,terms); if(!all && (one || !terms.some(function(x){ return sHit(tx,[x]); }))) continue;
      const col=flat(c.cols[j]), v={pre:(j>0 && flat(cells[0])?flat(cells[0])+'　':'')+(col && col!=='項目'?col+'：':''),text:tx}; if(all) return v; one=v; } }
  return one && !(r.notes||[]).some(function(x){ return sHit(x,terms); })?one:null; } // 検索語がぜんぶ入った注があるなら、一部だけ当たったます目よりその注を出す（rxsSource）
function rxsExam(r,terms){ // 考試行に当たった命題：当たった行だけを、カードと同じ試験の名前（「期末試験：」「公認心理師試験：」）から始めて一行ずつ（清单 147：データの「国試：」のまま出て、頭が切れるとどちらの試験の答えか分からなかった）。「国試」と打っても当たるのは今までどおり（hay はデータの字）
  if(r.g!=='prop' || !r.tri || sHit(r.text,terms) || sHit(r.recall,terms) || !sHit(r.tri,terms)) return null;
  const rows=rxExamRows(r.tri), sg=rxExamSegs(r.tri), pick=function(f){ const a=rows.filter(f); return a.length?a:null; };
  if(rows.length!==sg.length) return rows; // 二つの試験の字が同じ：一行にまとまっている
  return pick(function(x){ return sHit(x.text,terms); }) || pick(function(x,i){ return sHit(sg[i],terms); }) || pick(function(x,i){ return terms.some(function(t){ return sHit(sg[i],[t]); }); }) || rows; }
function rxsScore(r,terms){ // 見出しが検索語そのもの → 見出しの頭 → 見出しに含む → 本文だけ
  if(r.g==='prop') return 0;
  const nm=sNorm(r.name||''), q=terms.join('');
  let s=0;
  if(sSameWord(r.name||'',q)) s+=100; // 片仮名の書き方の揺れも同じ見出しとみなす（清单 82）
  if(nm.indexOf(q)===0) s+=40;
  if(sHit(r.name||'',terms)) s+=25;
  return s-Math.min(nm.length,20)*0.2;
}
function rxsSource(r,terms){ // 結果の下の一行：当たった部分（命題なら文 → 問い。考試行は rxsExam）
  if(r.g==='prop'){ const c=[r.text,r.recall].find(function(x){ return x && sHit(x,terms); }); return c||r.text; }
  if(r.g==='explain') return r.text;
  if(r.g==='gloss' && terms.some(function(t){ return sHit(r.term,[t]); })) return r.mean[0]||''; // 語の名前に当たった：いつも意味から（補足の一文に同じ語があると、そちらが先に出ていた：清单 239）
  if(r.g==='gloss') return r.mean.find(function(x){ return sHit(x,terms); })||r.mean[0]||''; // 用語の行にはいつも意味を（清单 26、S6 12-24）：読みに当たると読みだけが出て、「がん」の先頭五行に意味が一つも無かった。読みは語の後ろに（rxsRow）
  if(r.g==='card' && r.tbl){ const nt=(r.notes||[]).find(function(x){ return sHit(x,terms); }); if(nt || sHit(r.title,terms)) return nt||''; // 列の名前だけで当たった表は、下に何も出ず、なぜ出てきたのか分からなかった（清单 150）：解説にその語があればその文、無ければ表の列の名前を並べて出す
    const ex=((App.rx.ix.explain&&App.rx.ix.explain[r.card])||[]).find(function(b){ return sHit(b.text,terms); }), cs=(r.tbl.cols||[]).map(function(x){ return String(x==null?'':x).replace(/\s*\n\s*/g,' ').trim(); }).filter(function(x){ return x && x!=='項目'; }); return ex?ex.text:terms.some(function(t){ return cs.some(function(x){ return sHit(x,[t]); }); })?cs.join('　'):''; } // 表のカード：平たくした表の字は読めない（S6 11-23）。当たったます目は rxsRow が rxsCell で出す。注に当たったときはその一条を出す（文なので読める）
  const p=r.parts.slice(1).find(function(x){ return sHit(x,terms); })||((r.alias||[]).find(function(a){ return sHit(a[0],terms); })||[])[1];
  return p||(r.g==='card'?'':r.parts.slice(1).join('　')); // カードが題だけで当たったときは下の行を出さない（欄名などを並べた字は読めない：S6 11-23 の表と同じ扱い）
}

/* 結果の分け方（清单 26・66④、S6 12-24）：用語の意味 → 回 → （概念の一覧へ行く一行）→ カード。語の名前が一つも当たらなければ、用語の意味はカードの後。 */
/* 読みで打った語（清单 269）：用語表の読みとまるごと同じなら、その語（漢字の形）でも回とカードを探す：「とうにょうびょう」で用語の行しか出ず、カードが無いように見えた。読みの同じ語が二つあれば（真菌・心筋）両方。
 * 戻り値＝探す語の組の並び。一つ目は打ったまま */
function rxsSets(terms){ const Y={}; rxsCorpus().forEach(function(r){ if(r.g!=='gloss' || !r.yomi) return; const y=sNorm(r.yomi); if(terms.indexOf(y)<0) return; const w=sNorm(r.term), a=Y[y]||(Y[y]=[]); if(w!==y && a.indexOf(w)<0) a.push(w); });
  let S=[[]]; terms.forEach(function(x){ const a=[x].concat(Y[x]||[]), n=[]; S.forEach(function(p){ a.forEach(function(w){ n.push(p.concat(w)); }); }); S=n.slice(0,24); }); return S; }
function rxsGroups(all,terms,own){ // own：行ごとの、当たった語の組（rxsSets）
  const by=function(k){ return function(a,b){ return k(b)-k(a) || a.no-b.no; }; }, sc=function(r){ return rxsScore(r,(own&&own.get(r))||terms); };
  const gl={}, gloss=[]; all.forEach(function(r){ if(r.g!=='gloss' || !terms.every(function(t){ return sHit(r.seen,[t]) || sNorm(r.yomi).indexOf(t)===0; })) return; const k=sNorm(r.term), e=gl[k]; if(!e){ gl[k]={r:r,at:[r.lec]}; gloss.push(gl[k]); return; } if(e.at.indexOf(r.lec)<0) e.at.push(r.lec); if(r.kai<e.r.kai) e.r=r; }); // 同じ語は一行だけ：意味は一番早い回のもの、右にほか何回にあるか。読みは頭からの一致だけ（「がん」で外眼筋麻痺＝がいがんきんまひ が出ていた）
  gloss.forEach(function(e){ e.r=rxsGlossHome(e.r,e.at); }); // どの回を出すか（清单 180）
  const seen={}; all.forEach(function(r){ if(r.g==='card') seen[r.card]=1; });
  let card=all.filter(function(r){ if(r.g==='card' || r.g==='prop') return true; if(r.g!=='explain' || seen[r.card]) return false; seen[r.card]=1; return true; }); // 讲解块はカードごとに一行（カード自体が当たっていればカードの行だけ）
  const best={}; card.forEach(function(r){ if(r.g!=='prop' || !r.pcard || seen[r.pcard]) return; const e=App.rx.ix.props[r.prop], imp=e?(e.prop.imp|0):0; if(!best[r.pcard] || imp>best[r.pcard].imp) best[r.pcard]={r:r,imp:imp}; });
  card=card.filter(function(r){ return r.g!=='prop' || !r.pcard || (!seen[r.pcard] && best[r.pcard].r===r); }); // 同じカードは一度だけ（S6 11-23）：カード（題・欄・讲解块）が当たっていればカードの行、無ければそのカードの命題の中で ★ の多い一行
  const G=gloss.map(function(e){ return Object.assign({},e.r,{also:e.at.length-(e.at.indexOf(e.r.lec)>=0?1:0)}); }).sort(by(sc)), nm=G.filter(function(r){ return rxsNamed(r,terms); }); // 語の名前（読みは頭から）に当たったものが先。意味の中で触れているだけの語は「さらに表示」の中（S6 12-24：「アルツハイマー型認知症」で「根治療法薬」が一番上に出ていた）
  return { gloss:nm.concat(G.filter(function(r){ return nm.indexOf(r)<0; })), named:nm.length, lec:all.filter(function(r){ return r.g==='lec'; }).sort(by(sc)),
    card:card.map(function(r){ return {r:r,s:Math.max(0,sc(r))}; }).sort(function(a,b){ return b.s-a.s || b.r.imp-a.r.imp || a.r.no-b.r.no; }).map(function(x){ return x.r; }) }; // カード：題に当たったもの（近い順）→ カードの中で一番多い ★ の順 → 回の順
}
function rxsNamed(r,terms){ return terms.every(function(t){ return sHit(r.term,[t]) || sNorm(r.yomi).indexOf(t)===0; }); }
/* 用語の行が連れて行く回（清单 180）：以前は一番早い回だったので、「ADHD」が一言触れただけの第12回へ行き、本題の第4回へは行かなかった。
 * 回名にその語がある回 → カード名に語のあるカードが一番多い回 → 一番早い回。同じ数なら、用語表にその語のある回、次に早い回。回名だけで、カード名にも用語表にも無い回は選ばない（着く所が無い）。
 * 意味の文は、選んだ回の用語表に語があればその回のもの、無ければ一番早い回のもの。カード名に語があれば、その最初のカードへ */
function rxsHasWord(s,w){ const z0=function(x){ return String(x||'').normalize('NFKC').toLowerCase(); }; s=z0(s); w=z0(w); for(let i=s.indexOf(w);w && i>=0;i=s.indexOf(w,i+1)){ const a=rxGwKind(w.charAt(0)), z=rxGwKind(w.charAt(w.length-1)); if(!(a && rxGwKind(s.charAt(i-1))===a) && !(z && rxGwKind(s.charAt(i+w.length))===z) && !(z==='k' && /[0-9]/.test(s.charAt(i+w.length)))) return true; } return false; } // 語として：「IQ」は「CIQ」に、「CT」は「CTZ」に、「症例」は「症例1：…」に当てない
function rxsGlossHome(r,at){
  const M=App.rx.glHome||(App.rx.glHome={}), k=sNorm(r.term); let h=M[k];
  if(h===undefined){ h=null; let best=null; App.rx.ix.lectures.forEach(function(Lc){
      const cs=RX.orderOf(Lc).filter(function(id){ const c=App.rx.ix.cards[id]&&App.rx.ix.cards[id].card; return c && !rxIsFig(c) && rxsHasWord(c.title||'',r.term); }), g=rxGlossRows(Lc).filter(function(x){ return sNorm(x.term)===k; })[0]||null, nm=rxsHasWord(Lc.title||'',r.term);
      if(!cs.length && !(nm && g)) return; const v=[nm?1:0,cs.length,g?1:0,-Lc.kai]; if(!best || v.reduce(function(d,x,i){ return d||x-best.v[i]; },0)>0) best={v:v,lec:Lc.id,kai:Lc.kai,card:cs[0]||null,g:g}; });
    h=M[k]=best; }
  if(!h) return r; const o=Object.assign({},r,{lec:h.lec,kai:h.kai,go:h.card});
  if(h.g){ o.yomi=h.g.yomi||''; o.mean=[h.g.gloss,h.g.note].filter(Boolean).map(String); } return o; }
/* 「この回の用語」の語 → 説明しているカード（清单 235）。語の出てくるカードの段・表の行・学習項目のうち、「…とは」と説明している所、用語表の意味といちばん重なる所を選ぶ。カードの名がその語なら、そのカードを先に */
function rxGlossTx(Lc){ const M=App.rx.glTx||(App.rx.glTx={}), z=function(x){ return String(x||'').normalize('NFKC').toLowerCase(); }, ix=App.rx.ix; if(M[Lc.id]) return M[Lc.id]; // カードの字をまとめて一つに（語が出てくるかだけを見る）
  const cell=function(x){ return x && typeof x==='object'?Object.keys(x).filter(function(k){ return !/^(?:id|props|kind|refs?|src)$/.test(k); }).map(function(k){ return cell(x[k]); }).join('\n'):typeof x==='string'?x:''; };
  return M[Lc.id]=RX.orderOf(Lc).filter(function(id){ return ix.cards[id] && !rxIsFig(ix.cards[id].card); }).map(function(id){ const c=ix.cards[id].card; return {id:id,s:z([c.title,cell(c.rows),cell(c.fields),cell(c.blocks),cell(c.note),((ix.explain&&ix.explain[id])||[]).map(function(b){ return b.text; }).join('\n'),RX.cardProps(c).map(function(p){ return ix.props[p]?ix.props[p].prop.text:''; }).join('\n')].join('\n'))}; }); }
function rxGlossAt(Lc){ const M=App.rx.glAt||(App.rx.glAt={}); if(M[Lc.id]) return M[Lc.id]; const T=rxGlossTx(Lc), F=RX.orderOf(Lc), o={}; rxGlossRows(Lc).forEach(function(g){ const w=g.term.normalize('NFKC').toLowerCase(); let h=T.filter(function(x){ return x.s.indexOf(w)>=0 && rxsHasWord(x.s,w); })[0]; h=h?h.id:(rxGlossMore(Lc,g)||{}).card; o[g.term]=h?F.indexOf(h):-1; }); return M[Lc.id]=o; } // {語：初めて出てくるのは何枚目か}。出てこない語は -1（押せない）
function rxGlossBest(Lc,g){ return rxGlossPick(Lc,g,rxsHasWord)||rxGlossMore(Lc,g); }
/* 語としては出てこない語の退路（清单 235、S6 01-01）。上から順に、当たった所で止める：① ほかの漢字とつながった形（「溶血性」＝「溶血性貧血」。「…群」は別の語なので除く） ② 「・」で並べた語・「名（別名）」は分けて ③ 答え方の比較（triple） ④ 図・写真のカードの名・説明・図の中の字 */
function rxGlossMore(Lc,g){ const M=App.rx.glMore||(App.rx.glMore={}), k=Lc.id+'\u0001'+g.term; if(k in M) return M[k]; const ix=App.rx.ix, z=function(x){ return String(x||'').normalize('NFKC').toLowerCase(); },
    inn=function(s,w){ s=z(s); w=z(w); for(let i=w?s.indexOf(w):-1;i>=0;i=s.indexOf(w,i+1)) if(s.charAt(i+w.length)!=='群') return true; return false; },
    pr=/^([^（]+)（([^）]+)）$/.exec(g.term), ps=pr?[pr[1],pr[2]]:g.term.split('・').filter(Boolean), sp=ps.length<2?null:pr?function(s){ return ps.some(function(p){ return inn(s,p); }); }:function(s){ return ps.every(function(p){ return inn(s,p); }); }, any=function(s){ return inn(s,g.term) || !!sp && sp(s); };
  let b=rxGlossPick(Lc,g,inn)||(sp?rxGlossPick(Lc,g,sp):null);
  if(!b) RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card, p=c&&RX.cardProps(c).filter(function(x){ const t=ix.props[x]&&ix.props[x].prop.triple; return !!t && any(Object.keys(t).map(function(y){ return t[y]; }).filter(function(y){ return typeof y==='string'; }).join('\n')); })[0]; if(!p) return false; b={s:.1,card:rxHomeOf(p)||id,block:null,prop:p}; return true; });
  if(!b) [function(c){ return c.title; },function(c){ return c.alt; },function(c){ return c.caption; }].some(function(f){ return RX.orderOf(Lc).some(function(id){ const c=ix.cards[id]&&ix.cards[id].card; if(!c || !rxIsFig(c) || !any(f(c))) return false; b={s:.1,card:id,block:null}; return true; }); });
  if(b) b.w=sp && !rxGlossPick(Lc,g,inn)?ps:[g.term]; return M[k]=b||null; }
function rxGlossPick(Lc,g,has){ const ix=App.rx.ix, w=g.term, e=w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), B=[], mean=g.gloss; for(let i=0;i<mean.length-1;i++){ const b=mean.substr(i,2); if(/[^ぁ-ん]/.test(b) && !/[、。「」（）・\s]/.test(b) && B.indexOf(b)<0) B.push(b); }
  const cov=function(s){ return B.length?B.filter(function(b){ return s.indexOf(b)>=0; }).length/B.length:0; }, nm='[」』]?(?:（[^）]*）)?[」』]?', df=new RegExp('(?:(?:^|[。、「」『』（）・\\s])'+e+nm+'(?:とは|は|をいう)|'+e+nm+'(?:という|と呼|のこと))'), hd=new RegExp('^'+e+'(?:（[^）]*）)?(?:とは|$)'); let best=null;
  const put=function(s,card,b){ if(!best || s>best.s+1e-9) best={s:s,card:card,block:b||null}; };
  rxGlossTx(Lc).forEach(function(x){ if(!has(x.s,w)) return; const c=ix.cards[x.id].card, tt=c.title||'', nt=has(tt,w)?(hd.test(tt)?1.4:tt.indexOf(w)===0?.7:.45):0; put(nt?nt+.1:.05,x.id);
    ((ix.explain&&ix.explain[x.id])||[]).forEach(function(b){ const ss=String(b.text||'').replace(/。/g,'。\u0001').split('\u0001'); let m=0; ss.forEach(function(z,i){ if(has(z,w)) m=Math.max(m,.2+(df.test(z)?.5:0)+cov(z+(ss[i+1]||''))); }); if(m) put(m+nt,x.id,b.id); });
    (c.rows||[]).forEach(function(r){ const cs=(r.cells||[r.label]).map(function(y){ return String(y==null?'':y); }), s=cs.join('　'); if(has(s,w)) put((has(cs[0],w)?.6:.15)+cov(s)+nt,x.id); });
    RX.cardProps(c).forEach(function(p){ const s=ix.props[p]?String(ix.props[p].prop.text||''):''; if(has(s,w)) put(.1+(df.test(s)?.4:0)+cov(s)+nt,x.id); }); });
  return best; }
function rxGlossGo(Lc,term){ const g=rxGlossRows(Lc).filter(function(x){ return x.term===term; })[0], b=g&&rxGlossBest(Lc,g); if(!b) return; rxJumpMark(Lc,b.card,true); if(App.rxJump && App.rxJump.lec===Lc.id){ App.rxJump.st.f=term; App.rxJump.st.g=true; } // 戻ったら、押した語の行へ
  const a={lec:Lc.id,card:b.card,block:b.block,terms:sTerms((b.w||[term]).join(' '))}; if(b.block) rxsLandExplain(a); else rxSearchLand(b.prop?{lec:Lc.id,prop:b.prop,inTriple:true,terms:a.terms}:a); }
function rxsConcept(raw){ // 検索語がそのまま概念の名前（「・」「（」で分けた一つでもよい）なら、その学習項目の一覧。二件までなら「カード」の組で足りるので出さない
  const flat=function(x){ return String(x).replace(/[\s　]+/g,''); }, q=sNorm(flat(raw)), cs=App.rx.content.concepts||{}; let best=null; if(!q) return null;
  Object.keys(cs).forEach(function(g){ const nm=L(cs[g])||''; if(!nm) return; let k=sSameWord(flat(nm),q)?0:-1;
    if(k<0){ k=flat(nm).replace(/([ァ-ヶー])・(?=[ァ-ヶー])/g,'$1\u0001').split(/[（）()、／\/・]/).findIndex(function(x){ return x && sSameWord(x.replace(/\u0001/g,'・'),q); }); if(k<0) return; k+=1; } // 片仮名どうしの間の「・」は一語の中（ロールシャッハ・テスト）：分けない
    const N=rxConceptN(g), n=N.n; if(n>=3 && (!best || k<best.k || (k===best.k && n>best.n))) best={g:g,name:nm,k:k,n:n,m:N.m}; });
  return best;
}
function rxsTailKids(s){ const m=/^([\s\S]+)(（[^（）]*）)$/.exec(s); return m?rxPhraseKids(m[1],true).concat([ el('wbr'), el('span',{class:'rx-nb',text:m[2]}) ]):rxPhraseKids(s,true); } // 件数の括弧は中で折らない（「（2コースで｜18 件）」）
function rxsConceptRow(c){ /* 件数はほかの課の分まで数えてから（届く前は数なしの一行：清单 224） */ return el('button',{class:'srow srow-con','data-g':'concept','data-concept':c.g,onclick:function(){ renderRxConcept(c.g); }},[ el('span',{class:'sr-m jp'},[ el('span',{class:'rx-bwd'},rxsTailKids(tf(!rxOthersKnown()?'rxSrCon0':c.m>1?'rxSrCon2':'rxSrCon',{x:c.name,n:c.n,m:c.m}))) ]) ]); }

function rxSearchOpen(q){
  registerFrame(function(){ rxSearchOpen(App.rxSearchQ||''); },'rx-search');
  App.rxSearchQ=q!=null?q:(App.rxSearchQ||'');
  const back=(navDir==='back'); // 戻ってきたときは入力欄に焦点を入れない（キーボードが結果を隠さない）
  const input=el('input',{class:'searchinput rx-srch jp',type:'search',enterkeyhint:'search',placeholder:t('rxSearchPh'),'aria-label':t('rxSearchPh')});
  input.value=App.rxSearchQ;
  const out=el('div',{class:'searchout'});
  const run=function(){
    App.rxSearchQ=input.value;
    const terms=sTerms(input.value);
    out.innerHTML='';
    if(!terms.length){ out.appendChild(el('div',{class:'gnone jp',text:sHasTooShort(input.value)?t('srTooShort'):t('rxSearchHint')})); return; }
    const sets=rxsSets(terms), own=new Map(), all=rxsCorpus().filter(function(r){ const k=(r.g==='gloss'?sets.slice(0,1):sets).filter(function(x){ return rxsHit(r,x); })[0]; if(k) own.set(r,k); return !!k; }), G=rxsGroups(all,terms,own), n=G.gloss.length+G.lec.length+G.card.length, con=rxsConcept(input.value)||sets.slice(1).map(function(x){ return rxsConcept(x.join(' ')); }).filter(Boolean)[0]||null;
    if(!n && !con){ out.appendChild(el('div',{class:'gnone jp',text:t('rxSearchNone')})); return; }
    if(n && terms.length>1) out.appendChild(el('div',{class:'srsum jp',text:t('srAllTerms').replace(/[（）]/g,'')})); // 件数は分け目ごとに書いてある。全部を足した数は、下のどの数とも合わず役に立たない（清单 239）
    const list1=function(k,sc){
      if(k==='card' && con) out.appendChild(rxsConceptRow(con));
      if(!sc.length) return;
      out.appendChild(el('div',{class:'srhd jp',style:out.querySelector('.srow')?'margin-top:12px':null},[ el('span',{text:t({gloss:'rxSrGloss',lec:'rxSrLec',card:'rxSrCard'}[k])}), el('span',{class:'srhd-n',text:tf('rxSrN',{n:sc.length})}) ]));
      let shown=0, more=null;
      const page=function(){ // RXS_CAP 件ずつ。組の見出しに総数を出しているので、残りは組尾の「さらに表示」で出す（黙って切らない：S6 009・総指挥 11-16）
        const batch=sc.slice(shown,shown+(k!=='gloss'?RXS_CAP:shown?sc.length:Math.min(G.named||RXS_CAP_GLOSS,RXS_CAP_GLOSS))), at=(more&&more.parentNode)?more:null; let first=null;
        batch.forEach(function(x){ const row=rxsRow(x,own.get(x)||terms); out.insertBefore(row,at); if(!first) first=row; });
        shown+=batch.length; return first; };
      page();
      if(shown<sc.length){
        more=el('button',{class:'btn ghost sm jp srmore','data-g':k,text:tf('srMore',{n:sc.length-shown}),onclick:function(){
          const first=page(); if(shown>=sc.length) more.remove(); else more.textContent=tf('srMore',{n:sc.length-shown});
          if(first) first.focus(); }}); // 焦点は新しく出た最初の行へ（ボタンが消えても行き場を失わない）
        out.appendChild(more);
      }
    };
    (G.named?['gloss','lec','card']:['lec','card','gloss']).forEach(function(k){ list1(k,G[k]); }); // 名前の当たった語が一つも無ければ、用語の組はカードの後
  };
  let composing=false, tmr=null, stmr=null; // 日本語入力の変換中は検索しない・打鍵ごとではなく少し待ってから（旧課と同じ）
  const sync=function(){ // 再読み込みで検索語ごと戻せるよう、画面の hash を追従。Safari は replaceState の回数に上限があるので、検索より長く待つ
    clearTimeout(stmr); stmr=setTimeout(function(){ if(typeof navSync==='function') navSync(); },500); };
  input.addEventListener('compositionstart',function(){ composing=true; });
  input.addEventListener('compositionend',function(){ composing=false; run(); sync(); });
  input.addEventListener('input',function(e){ if(composing||e.isComposing) return; clearTimeout(tmr); tmr=setTimeout(run,150); sync(); });
  const card=el('div',{class:'card'},[ el('div',{class:'searchrow'},[ svgNode(NEW_ICONS.search), input ]), out ]);
  setView(el('div',{class:'rx-search'},[ sectionHead(t('searchTitle')), card ]));
  run();
  // 焦点は空の検索を開いたときだけ（入口から来たとき）。語のある画面へ戻る・再読み込みで戻るときは入れない：
  // WebKit では焦点が後から先頭へ引き戻し、覚えていた位置を消していた。携帯ではキーボードが結果を隠す
  if(!back && !App.rxSearchQ){ try{ input.focus({preventScroll:true}); }catch(e){} }
}
function rxsRow(r,terms){ // 行の印は data-pid（data-prop は回のページの命題行の印なので使わない）
  const to=r.g==='gloss'?terms.map(function(x){ return !sHit(r.term,[x]) && sNorm(r.yomi).indexOf(x)===0?sNorm(r.term):x; }):terms; // 用語の行に読みで当たった：着いた所では、その語に色を付ける（読みの字はカードに無い）
  const b=el('button',{class:'srow','data-g':r.g,'data-lec':r.lec||null,'data-card':r.card||null,'data-pid':r.prop||null,'data-block':r.block||null,'data-term':r.g==='gloss'?r.term:null,
    onclick:function(){
      if(r.g==='lec'){ rxOpenLec(r.lec); return; }
      if(r.g==='explain'){ rxsLandExplain({lec:r.lec,card:r.card,block:r.block,terms:terms}); return; }
      if(r.g==='gloss' && r.go){ rxSearchLand({lec:r.lec,card:r.go,terms:to}); return; }
      if(r.g==='gloss'){ rxsLandGloss({lec:r.lec,term:r.term,terms:to}); return; }
      rxSearchLand({lec:r.lec,card:r.card,prop:r.prop,terms:terms,
        inTriple:r.g==='prop' && !sHit(r.text,terms) && !sHit(r.recall,terms) && sHit(r.tri,terms), inSum:r.g==='prop' && !sHit(r.text,terms) && sHit(r.recall,terms) && !sHit(r.tri,terms)});
    }});
  const main=el('span',{class:'sr-m'});
  const tm=el('span',{class:'sr-term jp'},rxPhraseKids(r.title||'',true)); rxsMarkAcross(tm,terms); main.appendChild(tm); // 折り所はカード名と同じ（清单 212）。色は折り所をまたいで付ける
  if(r.g==='gloss' && r.yomi && !sHit(r.term,terms) && terms.some(function(t){ return sNorm(r.yomi).indexOf(t)===0; })) tm.appendChild(el('span',{class:'sr-y'},[ document.createTextNode('（'), markNode(r.yomi,terms), document.createTextNode('）') ])); // 読みで当たった語だけ、読みを語の後ろに
  const ex=rxsExam(r,terms);
  if(ex) ex.forEach(function(x){ main.appendChild(el('small',{class:'jp'},[ x.label?document.createTextNode(x.label+'：'):null, markNode(snippet(String(x.text).replace(/\s*\n\s*/g,' ').trim(),terms,56,rxsCut),terms) ].filter(Boolean))); });
  else { const cell=r.g==='card'?rxsCell(r,terms):null, src=cell?cell.text:r.g==='lec'?(r.parts[1]||''):rxsSource(r,terms);
    if(src) main.appendChild(el('small',{class:'jp'},[ cell&&cell.pre?markNode(cell.pre,terms):null, markNode(snippet(src,terms,56,rxsCut),terms) ].filter(Boolean)));
  }
  if(r.also) main.appendChild(el('small',{class:'sr-k2 jp',text:tf('rxSrAlso',{n:r.also})})); // 意味の下（右に置くと 320 で意味が 140px まで狭まった：S6 12-24）
  b.appendChild(main);
  if(r.kai!=null && r.g!=='lec') b.appendChild(el('span',{class:'sr-k',text:tf('kaiN',{n:r.kai})}));
  return b;
}

/* 着地：a={lec, prop?, card?, inTriple?, terms?}。回のページをまだ出していなければ出し（戻るで検索へ）、
 * 命題が実際に出ている場所を DOM で探す（三欄に当たったなら三欄のある箇所を優先）。
 * 畳まれた details は開き、rxGoCard で着地・強調する（隠した答えは rxGoCard が着地のカードだけ開ける：CR-04）。
 * 検索語の色は、rxGoCard が実際に着いたカード（App.rxLand.card）に付ける。 */
function rxSearchLand(a){
  const ix=App.rx.ix, Lc=ix.lecById[a.lec]; if(!Lc) return;
  if(a.inSum && a.prop){ renderRxLecture(a.lec,null,{page:0}); const n=[].slice.call(document.querySelectorAll('#view #rx-sum '+rxsAttrSel('data-prop',a.prop))).pop(); if(n){ rxsLandSummary(n,a.terms); return; } } // 当たったのが「この回の要点」の問いだけ：その問いへ（カードにその字は無い）
  const top=viewStack[viewStack.length-1];
  const home=a.prop?rxHomeOf(a.prop):null; // 命題の着地は本拠のカード（練習の「カードで確かめる」・↗ と同じ一枚：S6 12-04）
  if(!top || top.key!=='rx-lec:'+a.lec || (home && !a.card && !document.getElementById('rxc-'+home))) renderRxLecture(a.lec, a.card||home); // 窄幅の翻頁：目標のカード（命題なら本拠）の頁を出す（PS18：1 頁目に落ちて行が無かった）
  const view=document.getElementById('view');
  let node=null, cardId=null;
  if(a.prop){
    const esc=(window.CSS&&CSS.escape)?CSS.escape:function(x){ return String(x).replace(/["\\]/g,'\\$&'); }; const sel='[data-prop="'+esc(a.prop)+'"]'; // 属性値は逸脱させる（#17⑥） // カードの中と要点だけを見る（切替の動きのあいだ、前の画面が #view に残っていることがある）
    const all=[].slice.call(view.querySelectorAll('[id^="rxc-"] '+sel+', #rx-sum '+sel));
    const inCard=all.filter(function(n){ return n.closest('[id^="rxc-"]'); });
    const withTri=inCard.filter(function(n){ const w=n.closest('.rx-prop-w'); return w && w.querySelector('.rx-tri,.rx-tri-tog'); }); // ux/render：三栏は「比較」（.rx-tri-tog）で開くまで DOM に無い
    const atHome=function(l){ return l.filter(function(n){ return home && n.closest('#rxc-'+home); }); }; // 「読む」では命題の行が挂かるカードごとに出る：本拠のカードの行を先に
    node=(a.inTriple && (atHome(withTri)[0] || withTri[0])) || atHome(inCard)[0] || inCard[0] || null;
    if(!node && all[0]){ rxsLandSummary(all[0],a.terms); return; } // 要点にしか出ない命題（CR-09）
  }
  if(node) cardId=node.closest('[id^="rxc-"]').id.slice(4);
  else if(a.card && ix.cards[a.card] && (!a.prop || document.getElementById('rxc-'+a.card))) cardId=a.card; // 同じ回の別の頁にあるカードなら、すぐ下でその頁を出す（手机で用語を押しても何も起きなかった）
  else if(a.prop) cardId=home;
  if(!cardId) return;
  if(!document.getElementById('rxc-'+cardId)){ renderRxLecture(a.lec,cardId); if(!document.getElementById('rxc-'+cardId)) return; // 回のページは出ているがカードは別の頁（翻頁）：その頁を出してから。無ければそこで止める
    if(a.prop){ const n2=[].slice.call(view.querySelectorAll('[id^="rxc-"] [data-prop="'+((window.CSS&&CSS.escape)?CSS.escape(a.prop):a.prop)+'"]')); const wt=n2.filter(function(n){ const w=n.closest('.rx-prop-w'); return w && w.querySelector('.rx-tri,.rx-tri-tog'); }); const hm=function(l){ return l.filter(function(n){ return home && n.closest('#rxc-'+home); }); }; node=(a.inTriple && (hm(wt)[0] || wt[0])) || hm(n2)[0] || n2[0] || node; } } // 描き直したら命題の節点を探し直す（高亮・三栏の展開のため）
  const cel=document.getElementById('rxc-'+cardId);
  for(let d=(node||cel).closest('details'); d; d=d.parentElement&&d.parentElement.closest('details')) d.open=true;
  if(node && a.inTriple){ const w=node.closest('.rx-prop-w'); if(w) w.querySelectorAll('details').forEach(function(d){ d.open=true; });
    const tog=(w && w.querySelector('.rx-tri-tog')) || (a.prop && document.querySelector('#rxc-'+cardId+' .rx-tri-tog[data-tog-for="'+((window.CSS&&CSS.escape)?CSS.escape(a.prop):a.prop)+'"]')); if(tog && tog.getAttribute('aria-expanded')!=='true' && tog.__set) tog.__set(true); } // 考試行の下の比較（S6 12-04）も同じく開く // 三栏に当たった：比較を開いて当たった語が見えるように（ux/render）
  // 命中の行を顶栏の下 1/3 に置き、強調は利用者が動くまで（最長約 3 秒）残す（C-N01）。隠した答えを開けるのは検索の着地だけ：reveal で明示する（N-B）
  rxGoCard(cardId,a.prop||null,a.prop?{anchor:'prop',hold:true,reveal:true}:{reveal:true});
  rxsMarkLanded(a.terms,cardId); if(!a.prop || a.inTriple) rxsSeeHit(a.lec,(App.rxLand&&App.rxLand.card)||cardId,!!a.prop,a.prop); // 比較の中で当たった：開いた比較は学習項目の行より上にあり、当たった語が画面の外だった
}
/* カードに着いたのに、当たった語がその画面に無い（長い表・畳みの中）：清单 179。カードの頭と最初の当たりが一緒に見えるなら頭のまま。見えなければ、当たりの行を画面の上から三分の一へ。合わせ続けるのは利用者が動かすまで（ほかの着地と同じ） */
function rxsSeeHit(lec,cardId,row,pid){ // row：カードの頭ではなく行に着いている。pid：その学習項目の比較（解説・表の下の考試行の下にも出る）と枠の中の当たりを先に（同じ語がカードの上のほうにもある）
  const card=function(){ return document.querySelector('#view .rx-lec-main #rxc-'+cardId); }, open=function(m){ for(let d=m.closest('details');d;d=d.parentElement&&d.parentElement.closest('details')) if(!d.open && !rxInSum(d,m)) return false; return m.getClientRects().length>0; },
    hit=function(){ const c=card(); if(!c) return null; const W=!pid?[]:[].filter.call(c.querySelectorAll('.rx-tri-tog'),function(n){ return n.getAttribute('data-tog-for')===pid; }).map(function(n){ return n.nextElementSibling; }).concat([].filter.call(c.querySelectorAll('[data-prop]'),function(n){ return n.getAttribute('data-prop')===pid; }).map(function(n){ return n.closest('.rx-prop-w'); })).filter(Boolean); return W.map(function(w){ return [].filter.call(w.querySelectorAll('mark'),open)[0]; }).filter(Boolean)[0]||[].filter.call(c.querySelectorAll('mark'),open)[0]||null; };
  const c=card(); if(!c) return; let m=hit(); if(!m){ m=c.querySelector('mark'); if(!m) return; for(let d=m.closest('details');d && c.contains(d);d=d.parentElement&&d.parentElement.closest('details')) d.open=true; if(!m.getClientRects().length) return; }
  const top=c.getBoundingClientRect().top, mr=m.getBoundingClientRect(); if(row?mr.top>=rxLine() && mr.bottom<=window.innerHeight-16:mr.bottom-top<=window.innerHeight-rxLine()-16) return;
  const place=rxPlacer(function(){ const x=hit(); return x?x.getBoundingClientRect().top-rxRowTarget():null; }); place(); rxAlignLanding(null,null,null,lec,place);
  rxFocusLanding(m.closest('tr,li,p')||c); }
/* 讲解块・用語表への着地（4.3.3 #1・HF1-02）：どちらも「読む」にだけ出る。表示が「覚える」なら臨時に「読む」（App.rxViewTmp：偏好 rx:view には書かない）。着地の高亮・保持・錨止めは命題への着地と同じ部品（rxGoCard の opts.row／rxAlignLanding） */
function rxsAttrSel(name,v){ return '['+name+'="'+String(v).replace(/["\\]/g,'\\$&')+'"]'; } // 値に引用符・逆斜線があっても壊れない属性選択子
function rxsReadView(Lc){ if(rxViewOf(Lc)!=='read') App.rxViewTmp={lec:Lc.id,view:'read'}; }
function rxsLandExplain(a){
  const ix=App.rx.ix, Lc=ix.lecById[a.lec]; if(!Lc || !ix.cards[a.card]) return;
  rxsReadView(Lc);
  const top=viewStack[viewStack.length-1], here=document.getElementById('rxc-'+a.card);
  if(!top || top.key!=='rx-lec:'+a.lec || !here || !here.classList.contains('rx-read')) renderRxLecture(a.lec,a.card); // 「覚える」で出ていた・別の頁：「読む」で描き直す（焦点のカードの頁へ）
  const sel=rxsAttrSel('data-explain',a.block);
  rxGoCard(a.card,null,{reveal:true,row:sel,hold:true});
  if(App.rxLand && App.rxLand.card===a.card) App.rxLand.terms=a.terms||null; // 描き直し（rxMarkLanding）でも検索語の色を付け直す
  const n=document.querySelector('#view #rxc-'+a.card+' '+sel);
  if(n && a.terms && a.terms.length) rxsMarkIn(n.closest('.rx-card')||n,a.terms); // 当たりの色は着いたカードの全部に：着いた段だけだと、同じ語に色のある所と無い所ができる（清单 239）
}
function rxsLandGloss(a){
  const ix=App.rx.ix, Lc=ix.lecById[a.lec]; if(!Lc) return;
  rxsReadView(Lc);
  renderRxLecture(Lc.id,null,{page:0}); // 用語表は 1 頁目（窄幅の翻頁）
  rxHoldAt(Lc.id,null); rxRetAt(Lc.id,null); // 検索から来た：読んだ所はまだ書き換えない（長回 3）
  const box=document.querySelector('#view #rx-gloss'); if(!box) return;
  rxDtOpen(box); App.rxGlossOpen=Lc.id; // 描き直しても開いたまま（rxGlossBlock）
  const sel=rxsAttrSel('data-gloss-term',a.term), r=box.querySelector(sel); if(!r) return;
  window.scrollBy(0,r.getBoundingClientRect().top-rxRowTarget());
  if(a.terms && a.terms.length) rxsMarkIn(r,a.terms);
  App.rxLand={card:null,gloss:a.term,lec:Lc.id,row:sel,terms:a.terms||null,until:Date.now()+3000,hold:true}; // 強調・保持・描き直しでの付け直しは命題の着地と同じ rxMarkLanding（利用者が動かした時点で until を今に：CR433-5）
  rxMarkLanding();
  if(typeof rxAlignLanding==='function') rxAlignLanding(null,sel,'rx-gloss',Lc.id); // 図の読み込みなどで版面が動いても、その行に合わせ直す（利用者が動かすまで）
  if(r && typeof rxFocusLanding==='function') rxFocusLanding(r); // #31：用語の着地にも焦点（h1 に残り、画面外に置き去りだった：S4 2026-10-25。範囲は #31 に含むと確定：CR433-38d）
}
function rxsHold(n){ // 行の強調を、利用者が動かすまで（最長約 3 秒）残す（命題・要点への着地と同じ振る舞い）
  n.classList.add('rx-hl');
  const evs=['wheel','touchstart','keydown','pointerdown'];
  let tm=0; const stop=function(){ clearTimeout(tm); evs.forEach(function(ev){ window.removeEventListener(ev,stop,{capture:true}); }); n.classList.remove('rx-hl'); };
  tm=setTimeout(stop,3000);
  evs.forEach(function(ev){ window.addEventListener(ev,stop,{passive:true,capture:true}); });
}
/* 検索語の色は rxGoCard が実際に着いた所に付ける：App.rxLand.card（無ければ呼んだカード）。 */
function rxsMarkLanded(terms,cardId){
  if(!terms || !terms.length) return;
  const L=App.rxLand;
  const landed=(L&&L.card)||cardId; if(landed) rxsMarkIn(document.getElementById('rxc-'+landed),terms);
}
/* 「この回の要点」にしか出ない命題への着地（CR-09）：畳まれた残り（.rx-sum-x）と隠れた答え（.hide）を、
 * ページ自身のボタンで開いてから（開閉の表示・aria と食い違わない）、行を顶栏の下約 1/3 に置き、
 * 強調は利用者が動かすまで（最長約 3 秒）残す：カードへの着地（rxGoCard の anchor・hold）と同じ振る舞い。 */
function rxsLandSummary(n,terms){
  const row=n.closest('.rx-sum-i'), box=n.closest('.rx-sum'); if(App.rxTocLec){ rxHoldAt(App.rxTocLec.id,null); rxRetAt(App.rxTocLec.id,null); rxRetDraw(); }
  if(row && row.classList.contains('rx-sum-x')){ const more=box&&box.querySelector('.rx-sum-more'); if(more) more.click(); else row.classList.remove('rx-sum-x'); }
  const ans=n.closest('.rx-sum-a'), q=row&&row.querySelector('.rx-sum-q');
  if(ans && ans.classList.contains('hide')){ if(q) q.click(); else ans.classList.remove('hide'); }
  if(q){ try{ q.focus({preventScroll:true}); }catch(e){} } // 「残りを表示」は焦点を別の行へ送る：着いた行の問いへ戻す
  window.scrollBy(0,n.getBoundingClientRect().top-rxRowTarget());
  if(terms && terms.length) rxsMarkIn(n,terms);
  rxsHold(n);
}
const RXS_UI='summary:not(.rx-bd-s),.rx-rel-lb,.rx-fig-ah,.rx-prq-l,.rx-of-tag,.rx-ui,.rx-sym>.rx-f-l'; // カードの中の界面の字（畳みの見出し・「概念を押すと…」・「この画像に関係する学習項目」・「先に確認」・印・「講義以外の資料から：」・「主な症状」：清单 163・195）：検索語の色を付けない。補足の栏の見出し（.rx-bd-s）は、題が稿の字なので付ける
const RXS_BTN='button:not(.rx-gl-go)'; // ボタンの字は界面の字なので色を付けない。用語表の語だけは、押せるが教材の字
function rxsMarkIn(root,terms){ // 着いたカードの中の検索語に色を付ける（次に描き直すまで）
  if(!root) return;
  root.querySelectorAll('.rx-card-hd h3').forEach(function(h){ rxLnOff(h); [].slice.call(h.querySelectorAll('wbr')).forEach(function(x){ x.remove(); }); [].slice.call(h.querySelectorAll('.rx-nb,.rx-kn,rx-t')).forEach(function(x){ x.replaceWith(document.createTextNode(x.textContent)); }); h.normalize(); }); // カード名は折り所で字が分かれている（rxPhraseKids）：つないでから当て、下で折り所を戻す
  [].map.call(root.querySelectorAll('.rx-gw,[data-rxtail],rx-w,.rx-cref'),function(x){ return x.closest(RX_TIE)||x.parentNode; }).concat([].slice.call(root.querySelectorAll('.rx-cb,th,rx-t,.rx-sym .rx-f-tx,.rx-f-l,.rx-bd-t,.rx-gl-term,.rx-gl-gloss,.rx-gl-note'))).filter(function(p,i,a){ return p && a.indexOf(p)===i && !p.closest(RXS_BTN+',svg,'+RXS_UI); }).forEach(function(p){ rxsMarkAcross(p,terms); }); // 点線の語（.rx-gw）・表のセルと栏名（rxTblTok）・割らない語のある文（EL_TEXT）は、字が分かれて入っている：続けて一つの文として当てる
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:function(n){
    return (n.nodeValue.trim() && !(n.parentNode&&n.parentNode.closest&&n.parentNode.closest('mark,'+RXS_BTN+',svg,style,script,'+RXS_UI))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }});
  const list=[]; while(w.nextNode()) list.push(w.currentNode);
  list.forEach(function(n){
    if(!terms.some(function(x){ return sHit(n.nodeValue,[x]); })) return; // 当たらない文字列は組み直さない
    const m=markNode(n.nodeValue,terms);
    if(!m.querySelector('mark')) return;
    const q=n.parentNode, box=/^T[DH]$/.test(q.tagName) || /grid|flex/.test(getComputedStyle(q).display), to=box?document.createElement('span'):document.createDocumentFragment(); while(m.firstChild) to.appendChild(m.firstChild); // 縦に積んだ表の一格は grid：字をばらのまま入れると、色の付いた字とその前後が別々の格になる（清单 163）。一つに包む
    q.replaceChild(to,n);
  });
  root.querySelectorAll('.rx-card-hd h3').forEach(function(h){ [].slice.call(h.childNodes).forEach(function(n){ if(n.nodeType===3) n.replaceWith.apply(n,rxPhraseKids(n.nodeValue,true).map(function(x){ return typeof x==='string'?rxTxt(x):x; })); }); }); rxLnFit([].slice.call(root.querySelectorAll('.rx-card-hd>h3')));
}

function rxsMarkAcross(p,terms){ // 一段の中が点線の語で幾つかの文字節点に分かれていても、当たりの範囲を段の字全体で求め、節点ごとに色を付ける（点線はそのまま残る）
  const m=markNode(p.textContent,terms), rg=[]; let o=0; [].forEach.call(m.childNodes,function(n){ const l=n.textContent.length; if(n.nodeName==='MARK') rg.push([o,o+l]); o+=l; }); if(!rg.length) return;
  const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT), list=[]; while(w.nextNode()) list.push(w.currentNode); o=0;
  list.forEach(function(n){ const s=n.nodeValue, a=o, z=o+s.length; o=z; const hit=rg.filter(function(r){ return r[0]<z && r[1]>a; }); if(!hit.length || n.parentNode.closest('mark,'+RXS_UI)) return;
    const f=document.createDocumentFragment(); let c=0; hit.forEach(function(r){ const i=Math.max(0,r[0]-a), j=Math.min(s.length,r[1]-a); if(i>c) f.appendChild(document.createTextNode(s.slice(c,i))); f.appendChild(el('mark',{class:'hl-hit'+(r[0]<a+i?' hl-a':'')+(r[1]>a+j?' hl-z':''),text:s.slice(i,j)})); c=j; }); // hl-a・hl-z：一つの語が折り所の部品（.rx-kn など）で分かれて入っているとき、つなぎ目に隙間を作らない（清单 270）
    if(c<s.length) f.appendChild(document.createTextNode(s.slice(c))); n.parentNode.replaceChild(f,n); }); }

/* 書き出しに添える AI 提示（新課）：まだ覚えていない命題のうち、間違えた・自信のなかったものから、回・カード・概念と、
 * よく引っかかる誤りの型を材料にする。旧課の progress.wrong は新課では空のままなので、そちらは使わない。 */
function rxExportAIPrompt(){
  const ix=App.rx.ix, ct=App.rx.content;
  const sc=lsGet(nk('rx:sched'),null), ps=(sc&&sc.props)||{};
  const miss=function(s){ return ((s&&s.wrong)|0)+((s&&s.unsure)|0); };
  const weak=Object.keys(ps).filter(function(pid){ const s=ps[pid]; return ix.props[pid] && s && !s.mastered && miss(s)>0; })
    .sort(function(a,b){ return miss(ps[b])-miss(ps[a]) || (a<b?-1:1); });
  const kaiSet={}, cards=[], cons=[];
  weak.forEach(function(pid){
    const e=ix.props[pid], Lc=ix.lecById[e.lec]; if(Lc) kaiSet[Lc.kai]=1;
    const cid=RX.firstCardOf(ix,pid), c=cid&&ix.cards[cid]&&ix.cards[cid].card;
    if(c && c.title && cards.indexOf(c.title)<0) cards.push(c.title);
    (e.prop.concepts||[]).forEach(function(g){ const nm=ct.concepts&&ct.concepts[g]&&L(ct.concepts[g]); if(nm && cons.indexOf(nm)<0) cons.push(nm); });
  });
  const kais=Object.keys(kaiSet).map(Number).sort(function(a,b){ return a-b; });
  // 篡改型（誤文の作り方の内部分類）は提示語にも書き出しにも入れない：学生が写すときに読み、AI もそのまま返しうる。答え違えた原句はすでに入っている（S6 12-04）
  const sep='、', subj=(App.course&&App.course.subject)?L(App.course.subject):L(App.course.title);
  const lines=[ t('aiExpRole').replace('{subject}',subj), '', t('aiExpTaskRx') ];
  if(weak.length){
    lines.push('', t('aiExpMaterialsRx'));
    lines.push('・'+t('aiExpKaiLabel')+'：'+kais.join(sep));
    const head=function(a,n){ return a.slice(0,n).join(sep)+(a.length>n?sep+tf('aiExpMore',{n:a.length-n}):''); }; // 先頭だけ渡す（間違いの多い順）。切ったことは黙らず「ほか n 件」と書く（S6 009 第5条・総指挥 11-16）
    if(cards.length) lines.push('・'+t('rxSrCard')+'：'+head(cards,20));
    if(cons.length) lines.push('・'+t('aiExpConceptLabel')+'：'+head(cons,40));
    lines.push('', t('aiExpUse'));
  } else lines.push('', t('aiExpCleanRx')); // 取材条件で見つからなかった（＝間違いが無い、とは言わない：快审第二十三批）
  return { prompt:lines.join('\n'), materials:{ kais:kais, cards:cards.slice(0,20), concepts:cons.slice(0,40) } };
}
