/* rx-core.js ― 新课契约（rx-content/1）的纯逻辑：校验与降级・索引。无 DOM，可单测。
 * 数据形状见课程目录的数据规格（S3）；旧两课不经过本文件。 */
'use strict';
var RX = (function () {
  var CONTRACT = 'rx-content/1';

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function arr(v) { return Array.isArray(v) ? v : []; }

  /* 校验：致命错误＝无法呈现这门课（契约不符・课程不符・无回）；其余缺字段只降级并记诊断。 */
  function validate(course, content, expectId) {
    var fatal = [], diag = [];
    if (!isObj(course) || course.schema !== CONTRACT) fatal.push('course.json: schema ≠ ' + CONTRACT);
    if (!isObj(content) || content.schema !== CONTRACT) fatal.push('content.json: schema ≠ ' + CONTRACT);
    if (isObj(content) && expectId && content.course !== expectId) fatal.push('content.json: course「' + content.course + '」≠ ' + expectId);
    if (isObj(content) && !arr(content.lectures).length) fatal.push('content.json: lectures が空');
    if (!fatal.length) {
      arr(content.lectures).forEach(function (L) {
        if (!L || !L.id) { diag.push('lecture without id'); return; }
        if (!arr(L.props).length) diag.push(L.id + ': props なし');
        if (!arr(L.order).length) diag.push(L.id + ': order なし（cards の並びで代用）');
        if (!isObj(L.summary)) diag.push(L.id + ': summary なし');
      });
      // 任意：概念显示名 {g:slug:{ja}}・旧课映射 {g:slug:{旧课ID:概念名}}（跨课链接用；形不对只记诊断、用时跳过）
      if (content.concepts != null && !isObj(content.concepts)) diag.push('concepts: object でない');
      if (content.legacy != null && !isObj(content.legacy)) diag.push('legacy: object でない');
    }
    return { fatal: fatal, diag: diag };
  }

  /* 索引：命题・变体・卡片・题目・知识点按 id；命题→所在卡片（按 order 的出现顺序）。
   * 引用不到的 id 只记诊断，不抛错（降级）。 */
  function buildIndex(content) {
    var ix = { lectures: [], lecById: {}, props: {}, variants: {}, cards: {}, questions: {}, kps: {},
               propCards: {}, tamper: {}, refs: {}, explain: {}, diag: [] }; // explain＝カード id → 通った讲解块（「読む」・検索が読む。4.3.0 補丁 F-01：索引を作っていなかった）
    arr(content.tamper_types).forEach(function (t) { if (t && t.code) ix.tamper[t.code] = t.name || t.code; });
    arr(content.refs).forEach(function (r) { if (r && r.id) ix.refs[r.id] = r; });
    arr(content.lectures).forEach(function (L) {
      if (!L || !L.id) return;
      ix.lectures.push(L); ix.lecById[L.id] = L;
      arr(L.kps).forEach(function (k) { if (k && k.id) ix.kps[k.id] = k; });
      arr(L.props).forEach(function (p) {
        if (!p || !p.id) return;
        ix.props[p.id] = { prop: p, lec: L.id };
        arr(p.variants).forEach(function (v) {
          if (!v || !v.id) return;
          ix.variants[v.id] = { variant: v, prop: p.id };
          var vt = typeof v.text === 'string' ? v.text : '';
          if (typeof v.wrong !== 'string' || !v.wrong) ix.diag.push(v.id + ': wrong が無い'); // ○× の題にはならない（rxBuildTF・rxReviewRun が v.text && v.wrong で選ぶ：CR433-37 二.2）
          else if (vt.indexOf(v.wrong) < 0) ix.diag.push(v.id + ': wrong が誤述文にない'); // ○× の「誤り箇所」は判分も記録もしない（rxTFItem.finish の卡口：CR433-37b 一.1）
          else if (vt.indexOf(v.wrong, vt.indexOf(v.wrong) + 1) >= 0) ix.diag.push(v.id + ': wrong が誤述文に複数ある'); // 判分は最初の位置で行う（従来どおり）。位置が一つに決まらないことだけ記す（CR433-37b N5）
          if (v.wrong_alt === undefined) return; // 任意：对调型の另一側（Q-031(a)）。形が悪くても判分は wrong だけで続ける
          if (!Array.isArray(v.wrong_alt)) { ix.diag.push(v.id + ': wrong_alt が配列でない（' + typeOf(v.wrong_alt) + '）'); return; } // 明示の null も記す（CR433-37 二.3）
          v.wrong_alt.forEach(function (a, i) { var why = wrongAltWhy(v, a); if (why) ix.diag.push(v.id + ': wrong_alt[' + i + ']' + (typeof a === 'string' ? '「' + a + '」' : '（' + typeOf(a) + '）') + why); }); // 文字列でない要素は型だけ記す（任意の物に String() を呼ばない：{toString:0} で投げた。CR433-37 二.3）
        });
      });
      arr(L.cards).forEach(function (c) { if (c && c.id) ix.cards[c.id] = { card: c, lec: L.id }; });
      arr(L.questions).forEach(function (q) { if (q && q.id) ix.questions[q.id] = { q: q, lec: L.id }; });
    });
    Object.keys(ix.cards).forEach(function (cid) { indexExplain(ix, ix.cards[cid].card); }); // 讲解块は全部の回を建てた後に：命題の存否を、配列で後ろの回が定義する命題まで含めて判じる（HF1-07；逐回の中では後ろの回の命題が「ない」に見えた）
    ix.lectures.sort(function (a, b) { return (a.kai || 0) - (b.kai || 0); });
    ix.lectures.forEach(function (L) {
      orderOf(L).forEach(function (cid) {
        var c = ix.cards[cid] ? ix.cards[cid].card : null;
        if (!c) { ix.diag.push(L.id + ': order の ' + cid + ' がない'); return; }
        cardProps(c).forEach(function (pid) {
          if (!ix.props[pid]) { ix.diag.push(cid + ': 命題 ' + pid + ' がない'); return; }
          var list = ix.propCards[pid] || (ix.propCards[pid] = []);
          if (list.indexOf(cid) < 0) list.push(cid);
        });
      });
    });
    return ix;
  }

  /* 讲解块（カード級 explain：呈现修复方案 §4-1 の宽松校验）。
   * 跳过＝diag に記して表示しない：図・写真・発展のカードの块、explain が配列でないカード全体、text が空の块、
   * props が配列でない块、このカードに無い・存在しない命題を挂けた块。role が四値にない・hashes は、diag だけ記して照常表示（hashes は見ない）。
   * 残缺データは致命にしない（HF1-01・03）：kind・role・id・props の要素は own property／文字列として扱い、オブジェクトの toString に頼らない；
   * 収めるのは正規化した写し {id, role, text, props[, prereq][, after][, field]}（after＝データの after_table：true のときだけ。表のあるカードで、その段を表の後ろに描く。清单 188）（prereq は 4.3.3 #13：あるときだけ。描画側 rx-views が読むのはこれだけ）。 */
  var EXPLAIN_KINDS = { disease: 1, body: 1, topic: 1, contrast: 1, timeline: 1, drug: 1 }; // timeline・drug も表卡（第1〜3回の書き直しで、表の上に讲解を置く）。contrast：表卡も讲解块を持てる（S3・S2 11-21：主題卡＋同内容の表卡を一枚の表卡に並べ、表の上に二三句。図卡は不可のまま）。描画（rxCardRead）は kind を見ない＝讲解が表の上
  var EXPLAIN_ROLES = { '機序': 1, '症状のつながり': 1, '臨床の筋道': 1, '心理職': 1 };
  function own(map, key) { return typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key); }
  function strOf(x) { return typeof x === 'string' ? x : (typeof x === 'number' && isFinite(x)) ? String(x) : ''; }
  function indexExplain(ix, c) {
    if (c.explain == null) return;
    var cid = strOf(c.id);
    if (!Array.isArray(c.explain)) { ix.diag.push(cid + ': explain が配列でない'); return; }
    var kind = strOf(c.kind);
    if (!own(EXPLAIN_KINDS, kind)) { ix.diag.push(cid + ': ' + (kind || '?') + ' のカードに讲解块は掛けられない'); return; }
    var mine = cardProps(c), kept = [];
    c.explain.forEach(function (b, i) {
      var bid = (b && strOf(b.id)) || (cid + ' の讲解块 ' + (i + 1));
      if (!b || typeof b !== 'object' || typeof b.text !== 'string' || !b.text.trim()) { ix.diag.push(bid + ': 本文が無い'); return; }
      if (b.props != null && !Array.isArray(b.props)) { ix.diag.push(bid + ': props が配列でない'); return; }
      var props = arr(b.props).map(strOf);
      var bad = props.filter(function (pid) { return !pid || !own(ix.props, pid) || mine.indexOf(pid) < 0; });
      if (bad.length) { ix.diag.push(bid + ': 命題 ' + bad.map(function (x) { return x || '?'; }).join('・') + ' がこのカードに無い'); return; }
      var role = strOf(b.role);
      if (!own(EXPLAIN_ROLES, role)) ix.diag.push(bid + ': role「' + role + '」は四値にない');
      var o = { id: bid, role: role, text: b.text, props: props };
      if (b.prereq != null) { // 块级の先修（4.3.3 #13・S3 規格 v1・CR433-15）：命題 id の配列をそのまま透す。形の壊れたもの・無い命題は診断に記して外す（宽松：核心か・本拠の位置などは描く側 rxPrereqRow が判じる）
        if (!Array.isArray(b.prereq)) ix.diag.push(bid + ': prereq が配列でない');
        else { var pre = []; b.prereq.forEach(function (x) { var pid = strOf(x); if (!pid || !own(ix.props, pid)) { ix.diag.push(bid + ': prereq の命題 ' + (pid || '?') + ' が無い'); return; } if (pre.indexOf(pid) < 0) pre.push(pid); });
          if (pre.length > 3) ix.diag.push(bid + ': prereq が ' + pre.length + ' 個（札は最多 3：4 個目からは出ない）'); // 外さない（描く側が核心・位置で絞ってから 3 個に切る）。作者が気づけるように記すだけ（CR433-20）
          if (pre.length) o.prereq = pre; }
      }
      if (b.after_table === true) o.after = true;
      if (strOf(b.field)) o.field = strOf(b.field); // 「発展：…」の下に書かれた段：その欄の label（数据规格 §5.4、清单 251）。描く側が欄と突き合わせ、合わなければ印の無い段と同じ
      kept.push(o);
    });
    if (kept.length) ix.explain[cid] = kept;
  }

  function orderOf(L) {
    var o = arr(L.order);
    return o.length ? o : arr(L.cards).map(function (c) { return c && c.id; }).filter(Boolean);
  }

  /* 卡片里挂的全部命题（各 kind 的字段形状不同，统一取出，保持出现顺序、去重） */
  function cardProps(c) {
    var out = [];
    function add(list) { arr(list).forEach(function (p) { if (typeof p === 'string' && out.indexOf(p) < 0) out.push(p); }); }
    add(c.props);
    arr(c.fields).forEach(function (f) { add(f && f.props); });
    arr(c.rows).forEach(function (r) { add(r && r.props); });
    arr(c.blocks).forEach(function (b) { add(b && b.props); });
    add(c.answers);
    return out;
  }

  /* 表カードの「覚える」の一覧の順。解説のあるカード（稿から装ったもの）は c.props＝稿の★の順（手順の表で前後が入れ替わらない：S2 12-24）。
     解説の無い早い回のカードと、c.props が行の命題を覆っていないカードは、これまでどおり行の順 */
  function tableProps(c) {
    var out = [], own = arr(c.props);
    function add(list) { arr(list).forEach(function (p) { if (typeof p === 'string' && out.indexOf(p) < 0) out.push(p); }); }
    arr(c.rows).forEach(function (r) { add(r && r.props); });
    if (!arr(c.explain).length || !out.every(function (p) { return own.indexOf(p) >= 0; })) return out;
    return own.filter(function (p, i) { return out.indexOf(p) >= 0 && own.indexOf(p) === i; });
  }

  /* 命题首次出现的卡片（三栏只在这里展开，E-13）＝按 order 第一张挂着它的卡 */
  function firstCardOf(ix, pid) { var l = ix.propCards[pid]; return l && l.length ? l[0] : null; }

  /* ---------- 出题：选项乱序・判定・逐肢反馈 ---------- */

  /* 选项每次呈现都重新乱序（数据里正肢常在第 1 位）。返回原选项下标的排列。 */
  function shuffledOrder(n, rng) {
    var r = rng || Math.random, o = [];
    for (var i = 0; i < n; i++) o.push(i);
    for (var j = n - 1; j > 0; j--) { var k = Math.floor(r() * (j + 1)); var t = o[j]; o[j] = o[k]; o[k] = t; }
    return o;
  }

  function correctIdx(q) {
    var out = [];
    arr(q.options).forEach(function (o, i) { if (o && o.correct) out.push(i); });
    return out;
  }

  /* 判定只看原选项的 correct：选中的集合恰等于正解集合才算对（「2 つ選べ」两个都对才算对） */
  function judge(q, picked) {
    var want = correctIdx(q), got = arr(picked).slice().sort(function (a, b) { return a - b; });
    if (want.length !== got.length) return false;
    for (var i = 0; i < want.length; i++) if (want[i] !== got[i]) return false;
    return true;
  }

  /* 逐肢反馈：判定・誤りの箇所・正しくは・篡改型・根拠（命题全文与所在卡片）。全部由选项挂的命题／变体推出。
   * 正肢文可与命题文不同，反馈显示命题全文。术语型错误肢不挂变体，「正しくは」取 why。 */
  function optionFeedback(ix, q, i) {
    var o = arr(q.options)[i] || {};
    var pe = o.prop && ix.props[o.prop];
    var ve = o.variant && ix.variants[o.variant];
    var v = ve ? ve.variant : null;
    return {
      correct: !!o.correct,
      text: o.text || '',
      propId: pe ? pe.prop.id : null,
      propText: pe ? pe.prop.text : null,
      cardId: pe ? firstCardOf(ix, pe.prop.id) : null,
      wrong: (!o.correct && v && v.wrong && (o.text || '').indexOf(v.wrong) >= 0) ? v.wrong : null,
      fix: o.correct ? null : (v && v.correct) || o.why || null,
      tamper: (!o.correct && v && v.tamper) ? { code: v.tamper, name: ix.tamper[v.tamper] || v.tamper } : null
    };
  }

  /* 题目各部分的呈现顺序：国试事例题＝事例→設問→選択肢 */
  function questionParts(q) {
    var parts = [];
    if (q.case) parts.push('case');
    parts.push('stem');
    parts.push('options');
    return parts;
  }

  /* ---------- 命题级间隔复习（规范 §3.5） ----------
   * 答错，或答对但「自信なし」→ 当天再出（短间隔）；隔天以上的两次有把握答对＝掌握；
   * 掌握后间隔按 INTERVALS 逐级拉长（只在到期日及之后答对才升级）；错一次回落。答对一次不移出错题本。 */
  var INTERVALS = [1, 3, 7, 14, 30];
  function dayIndex(d) { d = d || new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); }
  function schedUpdate(prev, ok, unsure, today) {
    var s = { box: 0, due: today, streak: 0, lastOkDay: null, mastered: false, wrong: 0, unsure: 0, seen: 0 };
    if (isObj(prev)) Object.keys(s).forEach(function (k) { if (prev[k] !== undefined) s[k] = prev[k]; });
    s.seen++;
    if (!ok || unsure) {
      if (!ok) s.wrong++; else s.unsure++;
      s.box = 0; s.streak = 0; s.mastered = false; s.due = today;
      return s;
    }
    if (s.mastered) {
      if (today >= s.due) { s.box = Math.min(s.box + 1, INTERVALS.length - 1); s.due = today + INTERVALS[s.box]; s.lastOkDay = today; }
      return s;
    }
    if (s.lastOkDay === null || today - s.lastOkDay >= 1) { s.streak++; s.lastOkDay = today; }
    if (s.streak >= 2) { s.mastered = true; s.box = 0; s.due = today + INTERVALS[0]; }
    else s.due = today + 1;
    return s;
  }
  /* 误述的「错处」区间（Q-031(a)）：wrong（出题时改动的那一处）＋可选 wrong_alt（对调型的另一侧：改掉它句子也成立，S3 逐条标注）。
   * ○×「誤り箇所」所选的段与任一区间重叠即算对。合法＝字符串・非空・是误述文的子串・在误述文里只出现一次・不与 wrong 重叠（五条，CR433-37）；不合法的元素一律忽略，buildIndex 记诊断（宽松）。 */
  function typeOf(x) { return x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x; }
  function wrongAltWhy(v, a) {
    var t = (v && typeof v.text === 'string') ? v.text : '', w = (v && typeof v.wrong === 'string') ? v.wrong : '';
    if (typeof a !== 'string') return 'が文字列でない';
    if (!a) return 'が空';
    var a0 = t.indexOf(a); if (a0 < 0) return 'が誤述文にない';
    if (t.indexOf(a, a0 + 1) >= 0) return 'が誤述文に複数ある'; // 位置が一つに決まらない：どこを印すか・どの段を正とするかが曖昧になる（CR433-37 二.1：第五の条件）
    var w0 = w ? t.indexOf(w) : -1;
    if (w0 >= 0 && a0 < w0 + w.length && a0 + a.length > w0) return 'が wrong と重なる';
    return null;
  }
  function wrongSpans(v) {
    var t = (v && typeof v.text === 'string') ? v.text : '', w = (v && typeof v.wrong === 'string') ? v.wrong : '', out = [];
    var w0 = w ? t.indexOf(w) : -1;
    if (w0 >= 0) out.push({ s: w0, e: w0 + w.length, kind: 'wrong' });
    if (Array.isArray(v && v.wrong_alt)) v.wrong_alt.forEach(function (a) {
      if (wrongAltWhy(v, a)) return;
      var a0 = t.indexOf(a), a1 = a0 + a.length;
      if (out.some(function (x) { return x.s === a0 && x.e === a1; })) return;
      out.push({ s: a0, e: a1, kind: 'alt' });
    });
    return out;
  }
  function status(s) { return !s ? 'new' : (s.mastered ? 'mastered' : 'learning'); }

  /* 今日该复习的命题：到期（due≤today）且仍在索引中的（退役命题不进队列，状态保留）。
   * 期末前 14 天起冲刺排序：★★★ ＞ 真题陈述 ＞ 个人重点 ＞ 其余 ＞ 期末范围外；平时按到期日、再按重要度。
   * 期末范围外＝命题所在卡（firstCardOf）带 outside_final:true（標準の補い卡）：平时照常复习，冲刺中排到最后（总指挥 11-17；闸门保证这类命题不同时挂在范围内的卡上）。 */
  /* 回級の questions_none（本回は過去問のほかに演習なし：S6 011 第十三之四・総指揮 11-17）。真のときだけ（===true）。
   * その回の命題は掌握度に数えず（mastery）、今日の復習にも出さない（dueQueue：改錯の変体が無く ○× が全部「○」になる）。排程の記録は書いたまま触らない（鍵を外せば元どおり） */
  function qnone(L) { return !!L && L.questions_none === true; }
  /* 回の命題に使える誤文（変体の text と wrong が揃うもの：rxBuildTF・rxReviewRun と同じ判法）が一つも無い回（S6 12-06：両課第9・10回）。
   * ○× を作ると全部「○」になり ○ を押すだけで満点・覚えた が増えるので、questions_none と同じく ○× の入口を出さず（rxModesFor）・掌握度に数えず（mastery）・
   * 今日の復習に出さない（dueQueue）。排程の記録は書いたまま。誤文が補われれば元どおり。選択式・訂正などは各自のデータ条件のまま */
  function nowrong(L) {
    if (!L) return false;
    return !practiceProps(L).some(function (p) { return arr(p.variants).some(function (v) { return !!v && !!v.text && !!v.wrong; }); }); // 練習しない命題（no_practice のカード）は数えない：照常の命題に誤文が無ければ ○× は全部「○」
  }
  /* カード級 no_practice（S1 設計 v1・S2 12-18：精神第8回のアミティのカード＝番組は大意まで、出題しない）。真のときだけ（===true）。
   * そのカードに挂かる命題（cardProps：一枚でも挂かれば）は「練習しない」：内容から自動で作る練習（○×・訂正・今日の復習）に出さず、掌握度に数えない。
   * 症状→疾患・人物と年代はそのカード自身を使わない（rx-practice）。閘門 NP が照常のカード・作者の題に同じ命題を挂けさせない。排程の記録は書いたまま（印を外せば元どおり） */
  function noPractice(L) {
    var out = {};
    arr(L && L.cards).forEach(function (c) { if (c && c.no_practice === true) cardProps(c).forEach(function (pid) { out[pid] = 1; }); });
    return out;
  }
  /* 考試行（triple.exam）を試験ごとの段に分ける：改行の形は「期末：」「国試：」で始まる行だけが新しい段（段の中の改行は残す）。改行の無い古い形は「／」区切り。字串でなければ無い扱い */
  function examSegs(ex) {
    var s = typeof ex === 'string' ? ex : '', out = [];
    if (!s.trim()) return out;
    if (s.indexOf('\n') < 0) return s.split('／').filter(function (x) { return x.trim(); });
    s.split(/\r?\n/).forEach(function (l) { if (!l.trim()) return; if (!out.length || /^(期末|国試)：/.test(l)) out.push(l); else out[out.length - 1] += '\n' + l; });
    return out;
  }
  /* 期末と国試で答え方が違う命題（S2・S6 12-23）：考試行に両方の段があり、字が違う。命題の文はどちらか一方の側に立っているので、そのまま「○」に出すと、
   * もう一方のとおりに答えた学生が誤答になる（題にはどちらの試験かが出ない）。だから ○× に命題の文を出さない。誤文は両側で誤りなので出す。
   * exam_differs の印は使わない（早い回には付いていない）。字だけで決まるので、新しい回も自動で入る */
  function examSplit(p) {
    var k = null, m = null;
    examSegs(p && p.triple && p.triple.exam).forEach(function (sg) { var x = /^(期末|国試)：([\s\S]*)$/.exec(sg); if (!x) return; if (x[1] === '期末') { if (k === null) k = x[2].trim(); } else if (m === null) m = x[2].trim(); });
    return k !== null && m !== null && k !== m;
  }
  function wrongOnes(p) { return arr(p && p.variants).filter(function (v) { return !!v && !!v.text && !!v.wrong; }); } // ○× に使える誤文
  /* 練習に出せない命題（id→1）：no_practice のカードの命題と、○× に出せる文が一つも無い命題（examSplit で誤文も無い）。
   * どちらも ○×・今日の復習・掌握度から外す。作者の選択式の題には出てよい。排程の記録は書いたまま触らない */
  function unpracticed(L) {
    var out = noPractice(L);
    arr(L && L.props).forEach(function (p) { if (p && !out[p.id] && examSplit(p) && !wrongOnes(p).length) out[p.id] = 1; });
    return out;
  }
  function practiceProps(L) { var np = unpracticed(L); return arr(L && L.props).filter(function (p) { return !!p && !np[p.id]; }); } // 練習に出す命題（回の props の順）
  function uncounted(L) { return qnone(L) || nowrong(L); } // 照常の命題が一つも無い回も nowrong（誤文の有る照常命題が無い）で数えない
  /* 今日の復習に出る命題か（回・命題の側の条件だけ。期日は見ない）：dueQueue と、答えた後の「入れました」の一句（rx-practice.js rxInDaily）が同じ判断を使う */
  function dailyCan(ix) {
    var off = {}, npOf = {};
    return function (pid) {
      var pe = ix.props[pid], lid = pe && pe.lec; if (!pe) return false;
      if (!(lid in off)) { off[lid] = uncounted(ix.lecById[lid]); npOf[lid] = unpracticed(ix.lecById[lid]); } // 練習に出せない命題も出さない（no_practice のカード、○× に出せる文の無い命題）
      return !off[lid] && !npOf[lid][pid];
    };
  }
  function dueQueue(ix, sched, today, opt) {
    opt = opt || {};
    var props = (sched && sched.props) || {}, out = [], can = dailyCan(ix);
    Object.keys(props).forEach(function (pid) { var st = props[pid]; if (st && st.due <= today && can(pid)) out.push(pid); });
    var sprint = typeof opt.examDay === 'number' && opt.examDay - today <= 14 && opt.examDay >= today;
    var quiz = opt.quizStmts || {}, mine = opt.personal || {};
    function outside(pid) { var cid = firstCardOf(ix, pid), e = cid && ix.cards[cid]; return !!(e && e.card && e.card.outside_final === true); }
    function rank(pid) {
      if (!sprint) return 0;
      if (outside(pid)) return 4;
      if ((ix.props[pid].prop.imp | 0) >= 3) return 0;
      if (quiz[pid]) return 1;
      if (mine[pid]) return 2;
      return 3;
    }
    out.sort(function (a, b) {
      return rank(a) - rank(b) || props[a].due - props[b].due || (ix.props[b].prop.imp | 0) - (ix.props[a].prop.imp | 0) || (a < b ? -1 : 1);
    });
    return { list: out, sprint: sprint };
  }

  /* 每回掌握度：覚えた・学習中・未着手 */
  function mastery(L, sched) {
    var props = (sched && sched.props) || {}, m = { mastered: 0, learning: 0, new: 0 };
    if (uncounted(L)) return m; // 過去問のほかに演習の無い回・誤文が一つも無い回は数えない（総数 0：回格の徽標・「a / b 命題」・進度条を出さない）
    practiceProps(L).forEach(function (p) { if (p.id) m[status(props[p.id])]++; }); // 練習しない命題（no_practice のカード）は数えない
    return m;
  }

  /* 篡改型统计：最常中招的几个型（按答错次数） */
  function topTamper(stats, n) {
    var by = (stats && stats.byTamper) || {};
    return Object.keys(by).sort(function (a, b) { return by[b] - by[a] || (a < b ? -1 : 1); }).slice(0, n || 3)
      .map(function (k) { return { code: k, n: by[k] }; });
  }

  /* 「覚える」で答えを隠したとき、一つの文のどこを見せておくか（清单 169・170、S6 12-27）。
     問い（recall）のある項目は問いを上に出す。無ければ文の出だし（「扁桃体は、」）と句尾（「に関わる。」）を見せて、あいだだけを隠す（清单 232、S6 12-31：出だしだけでは、二つに一つは何を聞かれているのか分からなかった）。どちらも切り出せない文は、まるごと隠す（カードの題が手がかり）。 */
  function leadLen(s) { // 出だしの長さ（0＝切り出せない）。最初に出てくる主題の「は」まで（「、」が続けばそこまで）：長く見せると、前半に答えが入る（「交感神経の末端の多くからはノルアドレナリンが、」）。後ろが 6 字に足りなければ、出だしだけで答えが読めるので切らない
    s = String(s || ''); var i, h, nx, d = 0;
    for (i = 0; i < Math.min(s.length, 36); i++) {
      if (s[i] === '。') break;
      if ('（「『('.indexOf(s[i]) >= 0) d++; else if ('）」』)'.indexOf(s[i]) >= 0) d--;
      if (s[i] !== 'は' || d || !i) continue; // 括弧の中の「は」では切らない
      h = s.slice(0, i + 1); nx = s[i + 1] || '';
      if (nx === '、') { if (s.length - i - 2 >= 6) return i + 2; continue; }
      if (s.length - i - 1 < 6 || /[ぁ-ん。]/.test(nx)) continue; // 後ろがひらがな：「はっきり」「はず」など、語の中の「は」かもしれない
      if (/とは$/.test(h) ? !/[異違別限]/.test(nx) : /(?:[\u3400-\u9FFF々ァ-ヶーA-Za-z0-9０-９）」』] ?|の|から|まで|で|に)は$/.test(h)) return i + 1;
    }
    var m = /^([^。]{2,34}?(?:として|から|まで|と|も|に|で|が)、)/.exec(s); return m && s.length - m[1].length >= 8 ? m[1].length : 0; // そのほかの前半（「小脳が傷つくと、」）
  }
  function terms(s) { return String(s || '').match(/[一-龥々]{2,}|[ァ-ヶー]{3,}|[A-Za-z][A-Za-z0-9\-]{2,}|[0-9０-９][0-9０-９.,〜~]*[%％年歳人時間分回mgLkcm]*/g) || []; }
  /* 句尾をどこから見せるか（清单 232）：語の頭（助詞・「こと」「もの」など・読点や「・」のあと・送り仮名のあとの名詞）を後ろから順に見て、「何がどうなる」が分かる最初の所。「がある」「ことが多い」「である」だけなら一つ前へ。
     0＝見せない：隠す所が短い・句尾がもう答え（名前や数）を言ってしまう・切る所が見つからない */
  var T_FN = 'こと|もの|ため|よう|ほう|とき|ころ|ところ|うち|まま|わけ|はず|あと|まえ|なか|たび|ごと',
    T_HN = 'がん|うつ|めまい|けいれん|しびれ|ふるえ|むくみ|まひ|せき|たん|あざ|かぜ|かび|けが|やけど|いびき|こぶ|ひだ|ひも|いぼ|つば|まぶた|まばたき|あくび|ずれ|ゆがみ|つながり|かかわり|はたらき|ふるまい|やりとり|ふつう|それぞれ|いくつか|ひとり|たばこ|てんかん|りんぱ|これ|それ|どれ|ここ|そこ|どこ|だれ|なに|みな|ほか|ひと|子ども|くすり|たんぱく|ぜんそく|かゆみ|だるさ|つらさ|みぞ|くぼみ|ふくらみ|くびれ|しわ|つくり|もと|おなか|ひざ|ひじ|のど|あご|ほお|くも|さび|かたち|からだ|こころ|きっかけ|めやす|まとまり|こだわり|かたより|ばらつき|むら|とおり|まわり|となり|あいだ|はじめ|おわり|つぎ|かわり|手がかり|心がけ|しるし|まとめ',
    T_GN = 'もの|こと|場合|人|者|患者|例|病気|疾患|症状|状態|薬|薬剤|治療|治療法|療法|方法|検査|手術|処置|考え方|考え|働き|役割|特徴|性質|違い|差|関係|影響|効果|傾向|おそれ|危険|危険性|可能性|必要|目的|理由|原因|段階|時期|型|種類|分類|部分|場所|部位|器官|臓器|細胞|組織|物質|成分|行為|行動|反応|現象|能力|力|技能|仕事|職種|資格|制度|法律|基準|課題|問題|練習|意味|言葉|名前|用語|概念|理論|仮説|見方|立場|研究|数|量|割合|時間|期間|年齢|一つ|両方|すべて|全部|形|色|発疹|痛み|感じ|感覚|気持ち|変化|動き|波|骨|筋肉|神経|血管|場面|環境|習慣|ねらい|見通し|大切|重要|有効|可能|まれ|容易|困難|不明|複雑|さまざま|別|同じ|逆|主|中心|程度|くらい|ほど|説|図|表|線|点|面|層|膜|管|穴|袋|技法|手法|試み|取り組み|支援|援助|施設|機関|場|係|専門家|取組|原則|基本|中心|典型|例外|医師|学者|研究者|テスト|モデル|グループ|サイン|ホルモン|タンパク質|たんぱく質',
    T_P = /^(?:には|では|とは|へは|からは|までは|よりは|にも|でも|とも|へも|からも|までも|よりも|として|について|によって|により|による|に対して|にとって|において|など|から|まで|より|だけ|ほど|[をがにとでへもはやの])/,
    T_C = /[一-龥々〇ァ-ヶーA-Za-zα-ωΑ-Ω0-9０-９%％℃）」』〉》]/, T_X = /[一-龥々〇ァ-ヶA-Za-zα-ωΑ-Ω0-9０-９]/, T_K = /[一-龥々]/,
    T_ADV = /(?:特|更|既|主|常|共|単|仮|実|次第|徐々|非常|十分|急|急速|急激|同時|実際|一般|直接|自然|完全|頻繁|正確|簡単|容易|明らか|絶対|本当|確実|大幅|過度|[^目]的|密接|いう間|一度|一緒|別々|互い|正常|安全|自由|慎重|適切|丁寧|異常|極端|平均|詳細|早期|無理|順|直ち|一気|次々|楽|大切|盛ん|同様|別|新た|上手|下手|ほか|早め|多め|少なめ|高め|低め|先|後)$/,
    T_LIGHT = /(?:である|であった|ではない|ではなかった|でもある|でもない|とはいえない|だった|だ|という|といわれる|といわれている|とされる|とされている|とされた|とされてきた|と考えられている|と考えられる|と考えられてきた|と考えられた|といえる|がある|もある|はある|にある|がいる|もいる|がない|はない|もない|が多い|も多い|が少ない|も少ない|は少ない|になる|にもなる|もなる|となる|となった|になった|になっていく|になってきた|になっている|となっている|になっていた|にする|とする|とした|にした|をする|する|した|できる|がよい|もよい|とよい|ばよい|てよい|でよい|てもよい|ている|ていた|ていない|てある|てくる|ていく|なる|なった|ない|なかった|いる|ある|あった|よい|多い|される|された|されている|がみられる|もみられる|がみられた|が出る|も出る|が起こる|も起こる|てもらう|にすぎない|予定|など)$/,
    T_CLEAR = /^(?:に多い|に少ない|より多い|より少ない|と呼ばれる|とよばれる|と呼ぶ|とも呼ばれる|という|をいう|からなる|に分かれる|に分けられる|に分かれている|によって起こる|によっても起こる|が必要である|も必要である)$/,
    T_FNR = new RegExp('^(?:' + T_FN + ')'), T_NAME = new RegExp('(?:(?:' + T_FN + '|[^すまでがた]さ)|(?:^|[^ぁ-ん]|[をがにでともはのなるたいうくすつ])(?:' + T_HN + '))$'), T_GNR = new RegExp('^(?:' + T_GN + ')$'),
    T_FNE = new RegExp('[るたいなうのくすぬぶむつぐ](?:' + T_FN + ')$'),
    T_FE = new RegExp('^(?:' + T_FN + '|の|場合|例|傾向|おそれ|可能性|人|者|ほか|割|分|予定)?$'), T_FS = new RegExp('(^|[るたいなうの])(?:' + T_FN + '|場合|傾向|おそれ|可能性|予定)$');
  function tailP(b, i) { // i から助詞が始まるなら、その長さ（「こと」「よう」などのあとでは切らない：そちらを頭にする）
    var m = T_P.exec(b.slice(i)); if (!m) return 0; var p = m[0], r = b.slice(i + p.length), x = r.charAt(0), h = b.slice(0, i), c = h.slice(-1); if (!r || x === '、') return 0;
    if (T_FNE.test(h)) return 0;
    if (/(?:これ|それ|どれ|あれ|ここ|そこ)$/.test(h) && /^(?:まで|ほど|より|から|だけ|など)/.test(p)) return 0;
    if (!(T_C.test(c) || p === 'を' || T_NAME.test(h) || (/[一-龥々][いきぎちみびりえけげせねべめれ]$/.test(h) && p !== 'と' && p !== 'で'))) return 0;
    if (/(?:^|[ぁ-ん、])[気役身]$/.test(h) && /^[をがに]$/.test(p)) return 0; // 気をつける・役に立つ
    switch (p) {
      case 'が': return /^(?:い|け|かり|た[いくか])/.test(r) || (T_K.test(c) && /[るらりれろっいう]/.test(x)) ? 0 : 1;
      case 'に': return /^く[いくか]/.test(r) || T_ADV.test(h) ? 0 : 1;
      case 'で': return x === 'き' || /^[るてた]/.test(r) || /突然$/.test(h) ? 0 : 1;
      case 'も': return /[のつらとしっち]/.test(x) || /最$/.test(h) ? 0 : 1;
      case 'は': return /[ずっじ]/.test(x) || /(?:又|或|実)$/.test(h) ? 0 : 1;
      case 'へ': return /[っるこらりれ]/.test(x) ? 0 : 1;
      case 'と': return (/[すさしせそるらりれっろめん]/.test(x) && !/^(?:する|した|して|しな|され|さら)/.test(r)) || (/^(?:する|した|して|しな|され)/.test(r) && /落$/.test(h)) ? 0 : 1;
      case 'や': return /[かすめっむく]/.test(x) ? 0 : 1;
      case 'の': return x === 'く' || /(?:ほか|その他)$/.test(h) || (/[びばべぼみむめ]/.test(x) && /[伸延飲]$/.test(h)) ? 0 : 1; }
    return p.length; }
  function tailH(b, i) { // 送り仮名・助詞のあとの、名詞や動詞の頭か
    var h = b.slice(0, i), m = /[ぁ-ん]+$/.exec(h); if (!m || !/^[一-龥々〇ァ-ヶA-Za-zα-ωΑ-Ω0-9０-９（「『]/.test(b.slice(i))) return false;
    if (!/(?:[のなるたうくすつぬぶむぐてでにをはがもとや]|から|まで|より|など|ほど|だけ|らず|ない|しい|たい|すい|くい|きい|さい|よい|いい|ずつ|まり|たり)$/.test(h) || /(?:[一二三四五六七八九十数いくう]つ|子ども|[おご]|[そこあど]の)$/.test(h) || (/という$/.test(h) && b.charAt(i) === '間') || (/やる$/.test(h) && b.charAt(i) === '気') || (/ある$/.test(h) && b.substr(i, 2) === '程度')) return false;
    return true; }
  function tailClosed(t) { var d = 0, i; for (i = 0; i < t.length; i++) { if ('（「『〈《('.indexOf(t[i]) >= 0) d++; else if ('）」』〉》)'.indexOf(t[i]) >= 0 && --d < 0) return false; } return !d; }
  function tailSays(t) { // 句尾だけで「どうなる・何か」が分かるか
    if (T_CLEAR.test(t)) return true; var r = t.replace(T_P, ''), z;
    do { z = r; r = r.replace(T_LIGHT, ''); r = r.replace(/(が|も|は|に|を|の|で|[^こ]と)$/, function (m) { return m.length > 1 ? m[0] : ''; }); r = r.replace(T_FS, '$1'); } while (r !== z);
    return !(T_FE.test(r) || (!T_X.test(r) && r.length < 2)); }
  function tailCross(m, t) { // m＝隠す中ほど、t＝句尾。隠した中で「、」「。」のあとに別の主題（…は・では・には）が立つなら、見えている両端は別々の話で、続けて読むと逆のことになる（「プロラクチンは▒▒を縮ませる」）。句尾が「は」で始まるのも同じ
    if (/^(?:に|で)?は/.test(t)) return true; var i, d = 0, on = false, h, c;
    for (i = 0; i < m.length; i++) { c = m[i]; if ('（「『('.indexOf(c) >= 0) d++; else if ('）」』)'.indexOf(c) >= 0) d--; if (c === '、' || c === '。') { on = true; continue; }
      if (c !== 'は' || d > 0 || !on) continue; h = m.slice(0, i); if (/(?:また|あるい|もしく|ひいて|ときに|実|又|或)$/.test(h) || /^は(?:ず|じめ|じま|っき|たら|な[くいかけらし]|限ら|いえ|言え|ならな)/.test(m.slice(i) + t)) continue;
      if (/(?:[\u3400-\u9FFF々ァ-ヶーA-Za-z0-9０-９%％）」』]|の|から|まで|で|に|と|より|へ|ほう|こと|もの|とき|ころ|ため|うち|ほか|[るたいな]うち|さ|み|び|れ|ん|か|の多く|のほとんど|\s)$/.test(h)) return true; }
    return false; }
  function tailLen(s, n, title, min, loose) { // s＝一文（句点つき）、n＝見せている出だしの長さ → 句尾を何字見せるか。min＝それより長く、loose＝「がある」だけでもよい（同じカードに同じ見え方の文があるとき）
    s = String(s || ''); var b = s.replace(/。$/, ''), ls = b.lastIndexOf('。') + 1, lo = Math.max(n + 4, ls), see = b.slice(0, n) + (title || ''), ext = /(?:である|になる|がある|もある|にある|にする|とする|という|とされる|がない|はない|もない|もいる|がいる)$/.test(b), i, t, k, w, m, h;
    for (i = b.length - 1; i > lo; i--) { t = b.slice(i); h = b.slice(0, i); if (t.length > 24) return 0; if (!tailClosed(t)) continue;
      k = h.slice(-1) === '、' ? 3 : tailP(b, i) ? 1 : T_FNR.test(t) && /[るたいなうのくすぬぶむつぐ]$/.test(h) && !/^(?:よう[やす]|ためら|ものがた|もとも|うちわ|あとず|ことに|ころ[がぶ]|なかな|ところが)/.test(t) && !/(?:その|この|あの|どの)$/.test(h) ? 2 : h.slice(-1) === '・' || tailH(b, i) ? 4 : 0;
      if (/^\s|\s$/.test(t.charAt(0) + h.slice(-1))) continue; // 空白のわきで切ると、折り目が動く
      if (!k || (k === 4 && !ext) || (min && t.length < min)) continue; if (!loose && !tailSays(t)) { ext = true; continue; }
      if (/[0-9０-９]/.test(t.replace(/の[0-9０-９]つ/, ''))) return 0; // 数は、たいてい答え
      if (k === 4) { for (w = 1; w < 6 && i - w > lo; w++) if (tailP(b, i - w) === w) break; if (w < 6 && i - w > lo) continue; } // すぐ前が助詞なら、助詞から
      m = /^の?((?:[^ぁ-ん、]|の|がん|うつ|てんかん|めまい|けいれん|たんぱく)+)(である|であった|だった|になる|にもなる|となる|がある|もある|などがある|がみられる|もみられる|が出る|がいる|もいる|とされる|があるとされる)$/.exec(t); // 句尾が「名前や数＋である／がある」だけなら、それが答え
      if (m) { w = m[1].replace(/^.*の/, ''); 
        if (!T_GNR.test(w) && !/的$/.test(w) && see.indexOf(w) < 0) { // ありふれた名（薬・検査…）と、もう見えている名は、見せてよい。ほかは
          if (/^(?:が|もある|もみ|など|もい)/.test(m[2])) { if (!/[・、や]$/.test(h)) return 0; } // 並びの最後の一つだけ
          else if (/[るたいなの]$/.test(h + (t.charAt(0) === 'の' ? 'の' : '')) && !/(?:最も|いちばん|ほとんど|多い|の)は/.test(b.slice(0, n)) && n) { if (t.charAt(0) !== 'の') continue; } // 「〜で起こる副作用である」：何の仲間かは言ってよい
          else return 0; } }
      w = see + t; if (!terms(b.slice(n, i)).concat(b.slice(n, i).match(/[一-龥々]/g) || []).some(function (y) { return w.indexOf(y) < 0; })) return 0; // 隠した所に新しい語が無い
      return tailCross(n ? b.slice(n, i) : '', t) ? 0 : s.length - i; } // 出だしが無い文は、つながって読める相手が無いので句尾だけ残す
    return 0; }
  function hideCues(list, title) { // list＝一枚のカードの文 [{text, q, imp}]（画く順）→ [{q:問い} | {n:出だしの長さ, t:句尾の長さ} | {}]
    var out = list.map(function (x) { if (x.q) return { q: x.q }; var o = {}, n = leadLen(x.text), t; while (n && /\s/.test(x.text.charAt(n))) n++; t = tailLen(x.text, n, title); if (n) o.n = n; if (t) o.t = t; return o; });
    var head = function (i) { return out[i].n ? list[i].text.slice(0, out[i].n) : ''; }, foot = function (i) { return out[i].t ? list[i].text.slice(-out[i].t) : ''; };
    // 答えの語の半分以上が、同じカードの別の文の見えている所に出ていたら、そこは見せない（精神第4回「発達障害の主な4つは何か」の下に「ASD・ADHD・LD・DCDは、」が見えていた）。出だしは ★★★ の答えだけ、句尾は問いのある項目の答えも
    var leak = function (i, part, off) { var x = list[i], known = terms(out[i].q || head(i) + foot(i)).concat(terms(title)), key = {}, src = {}, hit = {}, n;
      terms(out[i].q ? x.text : x.text.slice(out[i].n | 0, x.text.length - (out[i].t | 0))).forEach(function (w) { if (known.indexOf(w) < 0) key[w] = 1; });
      list.forEach(function (y, j) { if (j !== i) terms(part(j)).forEach(function (w) { if (key[w]) { hit[w] = 1; src[j] = 1; } }); });
      n = Object.keys(key).length; if (n && Object.keys(hit).length * 2 >= n) Object.keys(src).forEach(off); };
    list.forEach(function (x, i) { if ((x.imp | 0) >= 3) leak(i, head, function (j) { delete out[j].n; }); });
    list.forEach(function (x, i) { if (out[i].q || (x.imp | 0) >= 3) leak(i, foot, function (j) { delete out[j].t; }); });
    list.forEach(function (x, i) { if ((x.imp | 0) >= 3) leak(i, function (j) { return head(j) + '\n' + foot(j); }, function (j) { delete out[j].t; }); }); // 出だしと句尾を合わせると半分になるとき
    // 隠すと同じに見える文が二つあれば、句尾をもう少し長く
    var seen = {}, key = function (i) { return head(i) + '\n' + foot(i); }, twin = function (i) { var j = seen[key(i)]; return j != null && j !== i && list[j].text !== list[i].text ? j : -1; };
    var wider = function (i) { var o = out[i], x = list[i].text, n = o.n | 0, a = n && (leadLen(x.slice(n)) || (/^[^。、]{1,24}?[」』][がはをにも]/.exec(x.slice(n)) || [''])[0].length); if (!a || x.length - n - a - (o.t | 0) < 5) return false; o.n = n + a; return true; }; // 句尾で分かれなければ、出だしを次の切れ目まで
    list.forEach(function (x, i) { if (out[i].q) return; var a, j, t0 = out[i].t, w;
      for (w = 0; w < 2 && twin(i) >= 0; w++) { a = tailLen(x.text, out[i].n | 0, title, (out[i].t | 0) + 1, true); if (!a) break; out[i].t = a; }
      if ((j = twin(i)) >= 0) { if (t0) out[i].t = t0; else delete out[i].t; if ((j = twin(i)) >= 0 && !wider(i) && wider(j)) seen[key(j)] = j; }
      seen[key(i)] = i; });
    return out;
  }

  return { CONTRACT: CONTRACT, validate: validate, buildIndex: buildIndex, orderOf: orderOf,
           INTERVALS: INTERVALS, dayIndex: dayIndex, schedUpdate: schedUpdate, status: status,
           dueQueue: dueQueue, dailyCan: dailyCan, mastery: mastery, qnone: qnone, nowrong: nowrong, noPractice: noPractice, practiceProps: practiceProps, examSegs: examSegs, leadLen: leadLen, tailLen: tailLen, hideCues: hideCues, examSplit: examSplit, wrongOnes: wrongOnes, topTamper: topTamper, wrongSpans: wrongSpans,
           cardProps: cardProps, tableProps: tableProps, firstCardOf: firstCardOf,
           shuffledOrder: shuffledOrder, correctIdx: correctIdx, judge: judge,
           optionFeedback: optionFeedback, questionParts: questionParts };
})();
