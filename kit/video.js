/* agent-wrapped story kit: turns an insights.json (docs/INSIGHTS.md) into a short Wrapped-style story.
   The same scenes drive two things:
     - the video: kit/video.mjs seeks the stage frame by frame in headless Chromium and encodes with ffmpeg;
     - the story player at the top of the page (AWV.player).
   Rules: no data, no names, no network. Nothing reads the wall clock while drawing: stage.seek(t) sets
   every moving property from t, so a frame looks the same whenever and wherever it is drawn.
   Scenes whose data is missing drop out, as the page sections do. Exposes window.AWV. */
(function (global) {
'use strict';
var NS = 'http://www.w3.org/2000/svg';
var FPS = 30, TR = 0.55, SW = 1080, SH = 1920, UID = 0;

/* ------------------------------------------------------------ small helpers */
function add(parent, tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function S(tag, attrs, parent) {
  var e = document.createElementNS(NS, tag);
  if (attrs) for (var k in attrs) { if (attrs[k] == null) continue; if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
  if (parent) parent.appendChild(e);
  return e;
}
function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function seg(t, a, d) { return clamp((t - a) / d); }
function eo(p) { return 1 - Math.pow(1 - p, 3); }
function eio(p) { return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
function back(p) { var c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }
function r2(v) { return Math.round(v * 100) / 100; }
function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] || 0; return s; }
function maxOf(a) { var m = 0; for (var i = 0; i < a.length; i++) if ((a[i] || 0) > m) m = a[i]; return m; }

var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// dates are 'YYYY-MM-DD' strings in the person's time zone; handled as UTC so nothing shifts
function dp(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
function dM(s) { var d = dp(s); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; }
function dW(s) { return WD[dp(s).getUTCDay()] + ' ' + dM(s); }
function dY(s) { return dM(s) + ' ' + dp(s).getUTCFullYear(); }
function addDays(s, n) { var d = dp(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function group(v, dec) { return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 }); }
function int(v) { return group(Math.round(v)); }
function usd(v) { return '$' + int(v); }
function short(v) {
  var a = Math.abs(v), s;
  if (a >= 1e9) s = (v / 1e9).toFixed(1) + 'B';
  else if (a >= 1e6) s = (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  else if (a >= 1e3) s = (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
  else s = String(Math.round(v * 10) / 10);
  return s.replace('.0', '');
}
function num1(v) { return Math.abs(v) >= 100 ? int(v) : group(v, 1); }
function ratioText(r) { return r == null ? null : r === 0 ? 'stopped' : r >= 1 ? (r >= 100 ? int(r) : group(r, 1)) + '×' : '÷' + group(1 / r, 1); }
// A display string with exactly one number in it can count up: "$14,681", "1,511", "4.2B", "41 s".
function parseNum(str) {
  var all = String(str).match(/\d[\d,]*(?:\.\d+)?/g);
  if (!all || all.length !== 1) return null;
  var m = all[0], at = str.indexOf(m), dot = m.indexOf('.');
  var o = { pre: str.slice(0, at), post: str.slice(at + m.length), n: parseFloat(m.replace(/,/g, '')), dec: dot < 0 ? 0 : m.length - dot - 1, comma: m.indexOf(',') >= 0 };
  return isFinite(o.n) ? o : null;
}
function fmtNum(o, v) { return o.pre + (o.comma ? group(v, o.dec) : v.toFixed(o.dec)) + o.post; }
// The largest font size (in em) at which a one-line element fits its parent.
function fit(el, maxEm) {
  el.style.fontSize = maxEm + 'em';
  var avail = el.parentNode.clientWidth, w = el.scrollWidth;
  if (avail && w > avail) el.style.fontSize = r2(maxEm * avail / w * 0.985) + 'em';
}
function hatchCss(c) { return 'repeating-linear-gradient(45deg,' + c + ' 0 .09em,transparent .09em .24em),color-mix(in oklab,' + c + ' 26%,transparent)'; }
function hatchSvg(svg, c) {
  var id = 'awvh' + (++UID);
  var defs = S('defs', null, svg);
  var p = S('pattern', { id: id, patternUnits: 'userSpaceOnUse', width: 7, height: 7, patternTransform: 'rotate(45)' }, defs);
  S('rect', { width: 7, height: 7, style: 'fill:' + c + ';opacity:.24' }, p);
  S('line', { x1: 1.5, y1: 0, x2: 1.5, y2: 7, style: 'stroke:' + c + ';stroke-width:2.4' }, p);
  return 'url(#' + id + ')';
}
function slotC(n) { return 'var(--s' + (n || 0) + ')'; }

/* ------------------------------------------------------------ data access */
function model(DATA) {
  var M = DATA.meta, D = DATA.daily || [], DER = DATA.derived || {}, T = DER.totals || {};
  var TOOLS = M.tools || [], TOK = TOOLS.filter(function (t) { return t.hasTokens; });
  var m = { DATA: DATA, M: M, D: D, N: D.length, DER: DER, T: T, TOOLS: TOOLS, TOK: TOK, BASE: DER.baseline || null, WIN: M.window };
  m.dates = D.map(function (r) { return r.date; });
  m.col = function (f) { return D.map(function (r) { return r[f]; }); };
  m.known = function (f) { return D.some(function (r) { return r[f] != null; }); };
  m.vM = function (k, i) { return (D[i].value || {})[k] || 0; };
  m.vE = function (k, i) { return (D[i].valueEst || {})[k] || 0; };
  m.vDay = function (i) { return sum(TOK.map(function (t) { return m.vM(t.key, i) + m.vE(t.key, i); })); };
  m.hasValue = TOK.length > 0 && D.some(function (_, i) { return m.vDay(i) > 0; });
  // weeks as lists of day indexes: the ISO weeks of DATA.weekly when present, else 7-day buckets
  var WK = (DATA.weekly || []).filter(function (w) { return w && w.weekStart; });
  var IDX = {}; m.dates.forEach(function (d, i) { IDX[d] = i; });
  m.IDX = IDX;
  m.weeks = [];
  if (WK.length) WK.forEach(function (w) {
    var idx = [];
    for (var k = 0; k < 7; k++) { var i = IDX[addDays(w.weekStart, k)]; if (i != null) idx.push(i); }
    if (idx.length) m.weeks.push({ idx: idx, start: m.dates[idx[0]] });
  });
  else for (var i = 0; i < m.N; i += 7) { var ix = []; for (var k = i; k < Math.min(m.N, i + 7); k++) ix.push(k); m.weeks.push({ idx: ix, start: m.dates[i] }); }
  m.weekSum = function (fn) { return m.weeks.map(function (w) { return sum(w.idx.map(fn)); }); };
  return m;
}

/* ------------------------------------------------------------ charts (all static SVG; the clock only moves clips and sizes) */
// Day bars on one axis: series [{v:[...], fill}] stacked. Returns {svg, clip, head} for the playhead reveal.
function dayBars(parent, W, h, N, series) {
  var svg = S('svg', { width: W, height: h, viewBox: '0 0 ' + W + ' ' + h }, parent);
  var step = W / N, bw = Math.max(1, step - (step >= 6 ? 2 : 1));
  var tot = []; for (var i = 0; i < N; i++) tot.push(sum(series.map(function (s) { return Math.max(0, s.v[i] || 0); })));
  var mx = maxOf(tot) || 1, sc = (h - 3) / mx;
  var ghost = S('g', { style: 'fill:var(--fg);opacity:.13' }, svg);
  var id = 'awvc' + (++UID);
  var cp = S('clipPath', { id: id }, svg), clip = S('rect', { x: 0, y: -4, width: 0, height: h + 8 }, cp);
  var real = S('g', { 'clip-path': 'url(#' + id + ')' }, svg);
  for (i = 0; i < N; i++) {
    if (!tot[i]) continue;
    var x = r2(i * step + (step - bw) / 2), y = h;
    S('rect', { x: x, y: r2(h - tot[i] * sc), width: r2(bw), height: r2(tot[i] * sc), rx: Math.min(2, bw / 2) }, ghost);
    series.forEach(function (s) {
      var v = Math.max(0, s.v[i] || 0); if (!v) return;
      var hh = v * sc; y -= hh;
      S('rect', { x: x, y: r2(y), width: r2(bw), height: r2(Math.max(1, hh - (y + hh < h ? 1 : 0))), rx: Math.min(2, bw / 2), fill: /^url/.test(s.fill) ? s.fill : null, style: /^url/.test(s.fill) ? null : 'fill:' + s.fill }, real);
    });
  }
  S('line', { x1: 0, x2: W, y1: h - .5, y2: h - .5, style: 'stroke:var(--soft);stroke-width:1' }, svg);
  var head = S('line', { x1: 0, x2: 0, y1: -4, y2: h, style: 'stroke:var(--fg);stroke-width:2' }, svg);
  return { svg: svg, clip: clip, head: head, tot: tot };
}
// Columns that grow from the baseline: cols [[{v, fill}]] one stack per column. grow(k, p) sets column k to p of its height.
function columns(parent, W, h, cols, o) {
  o = o || {};
  var top = 34, lab = 40, Ht = top + h + lab;
  var svg = S('svg', { width: W, height: Ht, viewBox: '0 0 ' + W + ' ' + Ht }, parent);
  var n = cols.length, step = W / n, bw = Math.min(step * 0.74, 96);
  var tot = cols.map(function (c) { return sum(c.map(function (s) { return s.v; })); });
  var mx = Math.max(maxOf(tot), o.ref ? o.ref.v * 1.15 : 0) || 1, sc = h / mx, groups = [];
  cols.forEach(function (c, k) {
    var g = S('g', { style: 'transform-box:fill-box;transform-origin:50% 100%' }, svg), y = top + h, x = k * step + (step - bw) / 2;
    c.forEach(function (s) {
      if (!(s.v > 0)) return;
      var hh = s.v * sc; y -= hh;
      S('rect', { x: r2(x), y: r2(y), width: r2(bw), height: r2(Math.max(1, hh - (y + hh < top + h ? 2 : 0))), rx: Math.min(6, bw / 4), fill: /^url/.test(s.fill) ? s.fill : null, style: /^url/.test(s.fill) ? null : 'fill:' + s.fill }, g);
    });
    groups.push(g);
  });
  S('line', { x1: 0, x2: W, y1: top + h + .5, y2: top + h + .5, style: 'stroke:var(--soft);stroke-width:2' }, svg);
  var fs = o.fs || 26;
  (o.labels || []).forEach(function (l) {
    var x = (l.k + .5) * step, a = x < 60 ? 'start' : x > W - 60 ? 'end' : 'middle';
    S('text', { x: r2(a === 'start' ? 0 : a === 'end' ? W : x), y: top + h + 32, 'text-anchor': a, style: 'font-size:' + fs + 'px' + (l.strong ? ';fill:var(--fg)' : ''), text: l.t }, svg);
  });
  var refG = null;
  if (o.ref) {
    refG = S('g', null, svg);
    var yr = r2(top + h - o.ref.v * sc);
    S('line', { x1: 0, x2: W, y1: yr, y2: yr, style: 'stroke:var(--fg);stroke-width:2;stroke-dasharray:8 7;opacity:.75' }, refG);
  }
  return { svg: svg, ref: refG, grow: function (k, p) { groups[k].style.transform = 'scaleY(' + r2(Math.max(0.001, p)) + ')'; } };
}

/* ------------------------------------------------------------ the scene plan */
function plan(DATA, story, ls) {
  var m = model(DATA), M = m.M, N = m.N, T = m.T, DER = m.DER, hero = DATA.hero || {};
  var scenes = [], skip = story.skip || [];
  function scene(key, theme, dur, build, cls) { if (skip.indexOf(key) < 0) scenes.push({ key: key, theme: theme, dur: dur, build: build, cls: cls || '' }); }
  var range = M.window ? dM(M.window.start) + ' – ' + dY(M.window.end) : '';
  var note = (M.person || {}).note || null;
  var act = ['prsMerged', 'commits', 'agentRuns', 'typedMsgs'].filter(m.known)[0];
  var actLab = { prsMerged: 'PRs merged per day', commits: 'Work commits per day', agentRuns: 'Agent runs per day', typedMsgs: 'Messages you typed per day' };

  /* 1. intro: who, how long, with which tools */
  scene('intro', 'ink', 3.8, function (sc) {
    var ey = add(sc.tx, 'div', 'ey', 'Agent Wrapped · ' + M.person.displayName);
    var big = add(sc.tx, 'div', 'big', N + ' days'); fit(big, ls ? 5.6 : 6.2);
    var hd = add(sc.tx, 'div', 'hd', story.kicker || 'of you and your agents');
    var ln = add(sc.tx, 'div', 'ln', range);
    var lg = add(sc.tx, 'div', 'lg');
    m.TOOLS.forEach(function (t) { var s = add(lg, 'span'); add(s, 'i').style.background = slotC(t.slot); s.appendChild(document.createTextNode(t.label)); });
    lg.style.marginTop = '1.1em';
    var nt = note ? add(sc.tx, 'div', 'fine', F1(note)) : null;
    sc.fade(ey, .1); sc.pop(big, .25); sc.fade(hd, .7); sc.fade(ln, 1.0); sc.fade(lg, 1.25); if (nt) sc.fade(nt, 1.5);
    var v = act ? m.col(act) : m.hasValue ? m.dates.map(function (_, i) { return m.vDay(i); }) : null;
    if (!v) return;
    var W = sc.vz.clientWidth, h = Math.round(sc.em * (ls ? 11 : 13)), step = W / N, bw = Math.max(1, step - (step >= 6 ? 2 : 1)), mx = maxOf(v) || 1;
    var svg = S('svg', { width: W, height: h, viewBox: '0 0 ' + W + ' ' + h }, sc.vz), bars = [];
    for (var i = 0; i < N; i++) {
      var hh = Math.max(2, (v[i] || 0) / mx * h);
      bars.push(S('rect', { x: r2(i * step + (step - bw) / 2), y: r2(h - hh), width: r2(bw), height: r2(hh), rx: Math.min(3, bw / 2), style: 'fill:var(--ac);transform-box:fill-box;transform-origin:50% 100%' }, svg));
    }
    var cap = add(sc.vz, 'div', 'cap', act ? actLab[act] : 'API-equivalent value per day'); cap.style.marginTop = '.7em';
    sc.fade(cap, 1.3);
    sc.at(function (lt) { for (var i = 0; i < N; i++) bars[i].style.transform = 'scaleY(' + r2(Math.max(0.001, eo(seg(lt, .5 + i / N * 1.3, .7)))) + ')'; });
  });

  /* 2. lead: the one big number */
  if (hero.lead) scene('lead', 'blue', 4.6, function (sc) {
    var L = hero.lead;
    var ey = add(sc.tx, 'div', 'ey', L.label);
    var big = add(sc.tx, 'div', 'big', L.value); fit(big, ls ? 6.4 : 7.4);
    var ln = add(sc.tx, 'div', 'ln', L.sub || '');
    var kd = L.kind === 'estimated' ? 'Estimated' : L.kind === 'mixed' ? 'Measured + estimated' : null;
    var fn = kd ? add(sc.tx, 'div', 'fine', kd) : null;
    sc.fade(ey, .15); sc.count(big, L.value, .3, 1.5); sc.fade(big, .3, .35, .4); sc.fade(ln, 1.7); if (fn) sc.fade(fn, 2.0);
    var sp = (L.spark || []).map(function (x) { return x || 0; });
    if (sp.length < 3) return;
    var W = sc.vz.clientWidth, h = Math.round(sc.em * (ls ? 12 : 15)), mx = maxOf(sp) || 1;
    var svg = S('svg', { width: W, height: h + 16, viewBox: '0 0 ' + W + ' ' + (h + 16) }, sc.vz);
    var pts = sp.map(function (y, i) { return [i / (sp.length - 1) * (W - 16) + 8, h - y / mx * (h - 14) + 4]; });
    var id = 'awvc' + (++UID), cp = S('clipPath', { id: id }, svg), clip = S('rect', { x: 0, y: -20, width: 0, height: h + 60 }, cp);
    var g = S('g', { 'clip-path': 'url(#' + id + ')' }, svg);
    var d = 'M' + pts.map(function (p) { return r2(p[0]) + ',' + r2(p[1]); }).join('L');
    S('path', { d: d + 'L' + r2(pts[pts.length - 1][0]) + ',' + (h + 8) + 'L' + r2(pts[0][0]) + ',' + (h + 8) + 'Z', style: 'fill:var(--fg);opacity:.14' }, g);
    S('path', { d: d, style: 'fill:none;stroke:var(--fg);stroke-width:6;stroke-linejoin:round;stroke-linecap:round' }, g);
    var dot = S('circle', { r: 13, style: 'fill:var(--fg)' }, svg);
    var cap = add(sc.vz, 'div', 'cap', 'Per day, week by week'); cap.style.marginTop = '.6em'; sc.fade(cap, .9);
    sc.at(function (lt) {
      var p = eio(seg(lt, .6, 2.2)), f = p * (sp.length - 1), i = Math.min(sp.length - 2, Math.floor(f)), u = f - i;
      var x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u;
      clip.setAttribute('width', r2(x)); dot.setAttribute('cx', r2(x)); dot.setAttribute('cy', r2(y));
      dot.style.opacity = r2(seg(lt, .5, .2));
    });
  });

  /* 3. the three hero tiles */
  var tiles = (hero.tiles || []).filter(function (t) { return t && t.value != null; }).slice(0, 3);
  if (tiles.length) scene('tiles', 'paper', 6.0, function (sc) {
    var ey = add(sc.tx, 'div', 'ey', 'Also in your ' + N + ' days'); sc.fade(ey, .1);
    var box = ls ? sc.vz : sc.tx;
    if (!ls) ey.style.marginBottom = '1.2em';
    tiles.forEach(function (t, k) {
      var rw = add(box, 'div', 'rw'), t0 = .35 + k * 1.05;
      var l = add(rw, 'div', 'l', t.label);
      if (t.kind === 'estimated' || t.kind === 'mixed') add(l, 'span', 'k', t.kind === 'estimated' ? 'Estimated' : 'Part estimated');
      var v = add(rw, 'div', 'v', t.value); fit(v, ls ? 2.9 : 4.5);
      add(rw, 'div', 's', t.sub || '');
      sc.fade(rw, t0); sc.count(v, t.value, t0 + .1, 1.0);
    });
    if (ls) { var hd = add(sc.tx, 'div', 'hd', 'Three more numbers'); sc.fade(hd, .3); }
  });

  /* 4. the timeline: the centrepiece, drawn day by day */
  var rows = [];
  if (m.known('prsMerged')) rows.push({ t: 'PRs merged', fmt: int, series: [{ v: m.col('prsMerged'), fill: 'var(--ac)' }] });
  else if (m.known('commits')) rows.push({ t: 'Work commits', fmt: int, series: [{ v: m.col('commits'), fill: 'var(--ac)' }] });
  if (m.hasValue) rows.push({ t: 'API-equivalent value', fmt: usd, value: true });
  if (m.known('typedMsgs')) rows.push({ t: 'Messages you typed', fmt: int, series: [{ v: m.col('typedMsgs'), fill: 'var(--fg)' }] });
  if (rows.length < 3 && m.known('agentRuns')) rows.push({ t: 'Agent runs', fmt: int, series: [{ v: m.col('agentRuns'), fill: 'var(--fg)' }] });
  rows = rows.slice(0, 3);
  var TL = DATA.timeline || {};
  var eras = (TL.eras || []).map(function (e) { return { e: e, i0: m.IDX[e.start], i1: m.IDX[e.end] }; }).filter(function (e) { return e.i0 != null && e.i1 != null; });
  if (rows.length && N > 1) scene('timeline', 'ink', 9.6, function (sc) {
    var T0 = 1.0, SPAN = 7.0, tAt = function (i) { return T0 + i / N * SPAN; };
    add(sc.tx, 'div', 'ey', 'Your ' + N + ' days, day by day');
    var eb = add(sc.tx, 'div', 'eras'), eraEls = [];
    if (eras.length) eras.forEach(function (x, k) {
      var d = add(eb, 'div');
      add(d, 'div', 'cap', 'Era ' + (k + 1) + ' of ' + eras.length + ' · ' + dM(x.e.start) + ' – ' + dM(x.e.end));
      var hd = add(d, 'div', 'hd', x.e.name); fit(hd, 2.15);
      add(d, 'div', 'ln', x.e.oneLine || '');
      eraEls.push(d);
    }); else { var d0 = add(eb, 'div'); add(d0, 'div', 'hd', 'One axis, every day'); add(d0, 'div', 'ln', range); }
    var W = sc.vz.clientWidth, step = W / N;
    var dr = add(sc.vz, 'div', 'rt'), dayCap = add(dr, 'span', 'cap', ''), dayB = add(dr, 'b', null, '');
    var strip = null, segs = [];
    if (eras.length) {
      strip = S('svg', { width: W, height: 14, viewBox: '0 0 ' + W + ' 14' }, sc.vz);
      eras.forEach(function (x) { segs.push(S('rect', { x: r2(x.i0 * step + 2), y: 2, width: r2((x.i1 - x.i0 + 1) * step - 4), height: 10, rx: 5, style: 'fill:var(--fg)' }, strip)); });
    }
    var hRow = Math.round(sc.em * (ls ? (rows.length > 2 ? 3.1 : 5) : (rows.length > 2 ? 4.3 : rows.length > 1 ? 6.6 : 10)));
    var charts = rows.map(function (r) {
      var head = add(sc.vz, 'div', 'rt'); add(head, 'span', 'cap', r.t); var b = add(head, 'b', null, '');
      var holder = add(sc.vz, 'div'), series = r.series, legend = null;
      if (r.value) {
        var tmp = S('svg', { width: 0, height: 0, style: 'position:absolute' }, holder);
        series = []; legend = add(sc.vz, 'div', 'lg');
        m.TOK.forEach(function (t) {
          var c = slotC(t.slot), ve = m.dates.map(function (_, i) { return m.vE(t.key, i); });
          series.push({ v: m.dates.map(function (_, i) { return m.vM(t.key, i); }), fill: c });
          var s = add(legend, 'span'); add(s, 'i').style.background = c; s.appendChild(document.createTextNode(t.label));
          if (sum(ve) > 0) {
            series.push({ v: ve, fill: hatchSvg(tmp, c) });
            var s2 = add(legend, 'span'); add(s2, 'i').style.background = hatchCss(c); s2.appendChild(document.createTextNode(t.label + ', estimated'));
          }
        });
      }
      var ch = dayBars(holder, W, hRow, N, series), cum = [0];
      ch.tot.forEach(function (v, i) { cum.push(cum[i] + v); });
      return { ch: ch, b: b, cum: cum, fmt: r.fmt };
    });
    var evs = (TL.events || []).filter(function (e) { return m.IDX[e.date] != null; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (b.weight || 1) - (a.weight || 1); });
    var major = evs.filter(function (e) { return (e.weight || 1) >= 3; });
    if (major.length < 3) major = evs.filter(function (e) { return (e.weight || 1) >= 2; });
    // at most one event per 0.9 s of playhead, so each can be read
    var shown = [], lastT = -9;
    major.forEach(function (e) { var t = tAt(m.IDX[e.date]); if (t - lastT >= .9) { shown.push({ e: e, t: t }); lastT = t; } });
    var tick = shown.length ? add(sc.vz, 'div', 'tick') : null;
    shown.forEach(function (x) { x.el = add(tick, 'div'); add(x.el, 'span', null, dM(x.e.date)); x.el.appendChild(document.createTextNode(x.e.title)); });
    sc.fade(eb, .2); sc.fade(sc.vz, .35, .6, .6);
    sc.at(function (lt) {
      var f = seg(lt, T0, SPAN) * N, i = Math.min(N - 1, Math.floor(f)), x = r2(Math.min(W, f * step));
      dayCap.textContent = 'Day ' + (i + 1) + ' of ' + N;
      dayB.textContent = dW(m.dates[i]);
      charts.forEach(function (c) {
        c.ch.clip.setAttribute('width', x); c.ch.head.setAttribute('x1', x); c.ch.head.setAttribute('x2', x);
        c.ch.head.style.opacity = f >= N ? 0 : 1;
        var u = Math.min(N, f), k = Math.floor(u);
        c.b.textContent = c.fmt(c.cum[k] + (k < N ? (c.cum[k + 1] - c.cum[k]) * (u - k) : 0));
      });
      eraEls.forEach(function (el, k) {
        var a = k === 0 ? 1 : seg(lt, tAt(eras[k].i0), .35), z = k < eras.length - 1 ? seg(lt, tAt(eras[k + 1].i0) - .2, .2) : 0;
        el.style.opacity = r2(a * (1 - z));
        el.style.transform = 'translateY(' + r2((1 - eo(a)) * sc.em * .6) + 'px)';
        segs[k].style.opacity = r2(.22 + .78 * (k === 0 ? 1 : seg(lt, tAt(eras[k].i0), .3)) * (1 - (k < eras.length - 1 ? seg(lt, tAt(eras[k + 1].i0), .3) : 0)));
      });
      shown.forEach(function (x, k) {
        var a = seg(lt, x.t, .25), z = k < shown.length - 1 ? seg(lt, shown[k + 1].t - .2, .2) : 0;
        x.el.style.opacity = r2(a * (1 - z));
      });
    });
  });

  /* 5. shipping: the biggest week */
  var shipF = m.known('prsMerged') ? 'prsMerged' : m.known('commits') ? 'commits' : null;
  if (shipF && m.weeks.length > 2) scene('ship', 'orange', 4.8, function (sc) {
    var noun = shipF === 'prsMerged' ? 'PRs merged' : 'work commits';
    var wk = m.weekSum(function (i) { return m.D[i][shipF]; }), best = 0;
    wk.forEach(function (v, k) { if (v > wk[best]) best = k; });
    var bm = m.BASE && m.BASE[shipF] != null && M.baseline ? m.BASE[shipF] / M.baseline.days * 7 : null;
    var ey = add(sc.tx, 'div', 'ey', 'Shipping');
    var big = add(sc.tx, 'div', 'big', int(wk[best])); fit(big, ls ? 6.4 : 7.4);
    var hd = add(sc.tx, 'div', 'hd', noun + ' in your biggest week');
    var ln = add(sc.tx, 'div', 'ln', 'The week of ' + dM(m.weeks[best].start) + '.' + (bm ? ' Before, a week was about ' + int(bm) + '.' : ' ' + int(sum(wk)) + ' in the ' + N + ' days.'));
    sc.fade(ey, .1); sc.count(big, int(wk[best]), .3, 1.3); sc.fade(big, .3, .35, .4); sc.fade(hd, .9); sc.fade(ln, 1.3);
    var W = sc.vz.clientWidth, n = wk.length, labels = [{ k: best, t: dM(m.weeks[best].start), strong: true }];
    if (best > 2) labels.push({ k: 0, t: dM(m.weeks[0].start) });
    if (best < n - 3) labels.push({ k: n - 1, t: dM(m.weeks[n - 1].start) });
    var ch = columns(sc.vz, W, Math.round(sc.em * (ls ? 13 : 15)), wk.map(function (v, k) { return [{ v: v, fill: k === best ? 'var(--fg)' : 'color-mix(in oklab,var(--fg) 36%,transparent)' }]; }),
      { labels: labels, ref: bm ? { v: bm } : null, fs: Math.round(sc.em * .68) });
    var cap = add(sc.vz, 'div', 'cap', F1(noun) + ' per week' + (bm ? '. Dashed line: a week before' : '')); cap.style.marginTop = '.5em'; sc.fade(cap, .6);
    sc.at(function (lt) {
      for (var k = 0; k < n; k++) ch.grow(k, eo(seg(lt, .5 + k / n * 1.2, .7)));
      if (ch.ref) ch.ref.style.opacity = r2(seg(lt, 2.0, .5));
    });
  });

  /* 6. tokens and value */
  if (m.hasValue) scene('value', 'ink', 5.6, function (sc) {
    var per = m.TOK.map(function (t) { return { t: t, m: sum(m.dates.map(function (_, i) { return m.vM(t.key, i); })), e: sum(m.dates.map(function (_, i) { return m.vE(t.key, i); })) }; });
    var all = sum(per.map(function (p) { return p.m + p.e; })), est = sum(per.map(function (p) { return p.e; }));
    var tk = T.tokens ? (T.tokens.measured || 0) + (T.tokens.estimated || 0) : 0;
    var ey = add(sc.tx, 'div', 'ey', 'Tokens and value');
    // when the lead scene already showed the value, lead this scene with the tokens
    var dupe = tk > 0 && hero.lead && Math.abs((hero.lead.num || 0) - all) < 1;
    var bigT = dupe ? short(tk) : usd(all);
    var big = add(sc.tx, 'div', 'big', bigT); fit(big, ls ? 5.6 : 6.4);
    var hd = add(sc.tx, 'div', 'hd', dupe ? 'tokens processed' : 'API-equivalent value');
    var ln = add(sc.tx, 'div', 'ln', (dupe ? 'Worth ' + usd(all) + ' at list API prices. Not money paid.' : (tk ? short(tk) + ' tokens. ' : '') + 'What they would cost at list API prices. Not money paid.') + (est > 0 ? ' ' + usd(est) + ' of it is an estimate.' : ''));
    sc.fade(ey, .1); sc.count(big, bigT, .3, 1.5); sc.fade(big, .3, .35, .4); sc.fade(hd, 1.0); sc.fade(ln, 1.4);
    var W = sc.vz.clientWidth, tmp = S('svg', { width: 0, height: 0, style: 'position:absolute' }, sc.vz);
    var fills = per.map(function (p) { return { c: slotC(p.t.slot), h: p.e > 0 ? hatchSvg(tmp, slotC(p.t.slot)) : null }; });
    var cols = m.weeks.map(function (w) {
      var st = [];
      per.forEach(function (p, j) {
        st.push({ v: sum(w.idx.map(function (i) { return m.vM(p.t.key, i); })), fill: fills[j].c });
        if (fills[j].h) st.push({ v: sum(w.idx.map(function (i) { return m.vE(p.t.key, i); })), fill: fills[j].h });
      });
      return st;
    });
    var n = cols.length, ch = columns(sc.vz, W, Math.round(sc.em * (ls ? 8 : 9.5)), cols, { labels: [{ k: 0, t: dM(m.weeks[0].start) }, { k: n - 1, t: dM(m.weeks[n - 1].start) }], fs: Math.round(sc.em * .68) });
    var cap = add(sc.vz, 'div', 'cap', 'Per week, by tool' + (est > 0 ? '. Hatched: estimated' : '')); sc.fade(cap, .6);
    var mxp = maxOf(per.map(function (p) { return p.m + p.e; })) || 1, bars = [];
    per.slice(0, 4).forEach(function (p, j) {
      var tr = add(sc.vz, 'div', 'tr');
      add(tr, 'div', 'n', p.t.label); var a = add(tr, 'div', 'a', usd(p.m + p.e));
      var b = add(tr, 'div', 'b'), i1 = add(b, 'i'), i2 = p.e > 0 ? add(b, 'i') : null;
      i1.style.background = slotC(p.t.slot); if (i2) i2.style.background = hatchCss(slotC(p.t.slot));
      bars.push({ i1: i1, i2: i2, wm: p.m / mxp * 100, we: p.e / mxp * 100, t0: 2.0 + j * .3 });
      sc.fade(tr, 1.9 + j * .3); sc.count(a, usd(p.m + p.e), 2.0 + j * .3, .9);
    });
    sc.at(function (lt) {
      for (var k = 0; k < n; k++) ch.grow(k, eo(seg(lt, .5 + k / n * 1.2, .7)));
      bars.forEach(function (b) { var p = eo(seg(lt, b.t0, .9)); b.i1.style.width = r2(b.wm * p) + '%'; if (b.i2) b.i2.style.width = r2(b.we * p) + '%'; });
    });
  });

  /* 7. how the way of working changed */
  var CMP = DER.firstVsLast || DER.beforeAfter;
  var cmp = CMP ? (CMP.rows || []).map(function (r) { return { m: r.metric, a: r.a, b: r.b, r: r.ratio != null ? r.ratio : r.a ? r.b / r.a : null }; }).filter(function (r) { return r.r != null && r.r > 0 && r.a != null && r.b != null; }) : [];
  cmp.sort(function (x, y) { return Math.abs(Math.log(y.r)) - Math.abs(Math.log(x.r)); });
  cmp = cmp.slice(0, 4);
  if (cmp.length >= 2) scene('work', 'violet', 5.4, function (sc) {
    var ey = add(sc.tx, 'div', 'ey', 'How you work now');
    var hd = add(sc.tx, 'div', 'hd', (CMP.h1 || 'Before') + ' against ' + (CMP.h2 || 'now').toLowerCase());
    sc.fade(ey, .1); sc.fade(hd, .25);
    var box = ls ? sc.vz : sc.tx, anim = [];
    if (!ls) hd.style.marginBottom = '.9em';
    cmp.forEach(function (r, k) {
      var cm = add(box, 'div', 'cm'), t0 = .7 + k * .7;
      add(cm, 'div', 'm', r.m);
      var x = add(cm, 'div', 'x', ratioText(r.r));
      add(cm, 'div', 'ab', num1(r.a) + ' → ' + num1(r.b));
      var bars = add(cm, 'div', 'bars'), b1 = add(bars, 'i'), b2 = add(bars, 'i'), mx = Math.max(r.a, r.b) || 1;
      anim.push({ b1: b1, b2: b2, w1: r.a / mx * 100, w2: r.b / mx * 100, t0: t0 });
      sc.fade(cm, t0); sc.pop(x, t0 + .5);
    });
    sc.at(function (lt) { anim.forEach(function (a) { a.b1.style.width = r2(a.w1 * eo(seg(lt, a.t0 + .1, .5))) + '%'; a.b2.style.width = r2(a.w2 * eo(seg(lt, a.t0 + .3, .8))) + '%'; }); });
  });

  /* 8. three awards */
  var AWS = DATA.awards || [], pick = (story.awards || [0, 1, 2]).filter(function (i) { return AWS[i]; }).slice(0, 4);
  var ATH = ['teal', 'amber', 'pink', 'teal'];
  pick.forEach(function (ix, k) {
    var a = AWS[ix];
    scene('award-' + (k + 1), ATH[k], 3.4, function (sc) {
      var orb = add(sc.root, 'div', 'orb'); sc.root.insertBefore(orb, sc.root.firstChild);
      var ey = add(sc.tx, 'div', 'ey', 'Award ' + (k + 1) + ' of ' + pick.length);
      var big = add(sc.tx, 'div', 'big', a.big); fit(big, ls ? 6.4 : 7.6);
      var hd = add(sc.tx, 'div', 'hd', a.title);
      var ln = add(sc.tx, 'div', 'ln', a.text);
      sc.fade(ey, .1); sc.pop(big, .25); if (parseNum(a.big)) sc.count(big, a.big, .25, .9); sc.fade(hd, .7); sc.fade(ln, 1.0);
      sc.at(function (lt) { orb.style.transform = 'scale(' + r2(.55 + .45 * eo(seg(lt, 0, 1.2)) + lt * .012) + ')'; });
    }, 'mid solo');
  });

  /* 9. the record day */
  var R = DER.recordDay;
  if (R && R.date) scene('record', 'paper', 5.0, function (sc) {
    var ey = add(sc.tx, 'div', 'ey', 'Your record day');
    var big = add(sc.tx, 'div', 'big', dM(R.date)); fit(big, ls ? 5.6 : 6.4);
    var hd = add(sc.tx, 'div', 'hd', R.headline || '');
    var ln = add(sc.tx, 'div', 'ln', WDL[dp(R.date).getUTCDay()] + '. ' + (R.sub || ''));
    sc.fade(ey, .1); sc.pop(big, .25); sc.fade(hd, .8); sc.fade(ln, 1.2);
    var st = add(sc.vz, 'div', 'st');
    (R.stats || []).slice(0, 6).forEach(function (s, k) {
      var d = add(st, 'div'), b = add(d, 'b', null, s.v); add(d, 'span', null, s.label);
      sc.fade(d, 1.5 + k * .16); sc.count(b, String(s.v), 1.55 + k * .16, .8);
    });
  });

  /* 10. outro */
  scene('outro', 'ink', 3.8, function (sc) {
    var orb = add(sc.root, 'div', 'orb'); sc.root.insertBefore(orb, sc.root.firstChild);
    var ey = add(sc.tx, 'div', 'ey', 'Agent Wrapped · ' + M.person.displayName);
    var hd = add(sc.tx, 'div', 'hd', story.outro || 'That was your ' + N + ' days.'); hd.style.fontSize = '2.9em';
    var ln = add(sc.tx, 'div', 'ln', 'The page has every chart' + (AWS.length ? ', all ' + AWS.length + ' awards' : '') + ' and the method.');
    var fine = add(sc.tx, 'div', 'fine', (m.hasValue ? 'Dollar figures are API-equivalent value, not money paid. ' : '') + 'Made on your own machine. Nothing was uploaded.' + (note ? ' ' + F1(note) + '.' : ''));
    sc.fade(ey, .1); sc.fade(hd, .3); sc.fade(ln, .9); sc.fade(fine, 1.3);
    sc.at(function (lt) { orb.style.transform = 'scale(' + r2(.55 + .45 * eo(seg(lt, 0, 1.4)) + lt * .012) + ')'; });
  }, 'mid solo');

  return scenes;
}
function F1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

/* ------------------------------------------------------------ the stage
   AWV.mount(host, DATA, {landscape, story}) -> {el, duration, fps, scenes:[{key, start, dur}], seek(t)}
   host must be in the document: text is measured to fit. story (all optional):
   {awards:[indexes into DATA.awards], kicker, outro, skip:[scene keys]}. */
var AWV = { fps: FPS, width: SW, height: SH };
AWV.mount = function (host, DATA, opts) {
  opts = opts || {};
  var ls = !!opts.landscape, story = opts.story || {}, em = ls ? 38 : 44;
  var st = add(host, 'div', 'awv' + (ls ? ' ls' : ''));
  var defs = plan(DATA, story, ls), t0 = 0;
  var scenes = defs.map(function (d) {
    var el = add(st, 'div', 'sc th-' + d.theme); el.setAttribute('data-scene', d.key);
    var inn = add(el, 'div', 'in' + (d.cls ? ' ' + d.cls : '')), tx = add(inn, 'div', 'tx'), vz = add(inn, 'div', 'vz');
    var sg = add(el, 'div', 'seg'), fills = defs.map(function () { return add(add(sg, 'i'), 'b'); });
    var ups = [];
    var sc = {
      root: el, tx: tx, vz: vz, em: em, ls: ls, dur: d.dur,
      at: function (fn) { ups.push(fn); },
      fade: function (e, a, dur, dy) { ups.push(function (lt) { var p = eo(seg(lt, a, dur || .5)); e.style.opacity = r2(p); e.style.transform = 'translateY(' + r2((1 - p) * (dy == null ? .9 : dy) * em) + 'px)'; }); },
      pop: function (e, a) { ups.push(function (lt) { var q = seg(lt, a, .55); e.style.opacity = r2(seg(lt, a, .2)); e.style.transform = 'scale(' + r2(.82 + .18 * back(q)) + ')'; }); },
      count: function (e, str, a, dur) { var o = parseNum(str); if (!o) return; ups.push(function (lt) { var p = seg(lt, a, dur); e.textContent = p >= 1 ? str : fmtNum(o, o.n * eo(p)); }); }
    };
    d.build(sc);
    if (!vz.firstChild) vz.remove();
    var o = { key: d.key, start: t0, dur: d.dur, el: el, inn: inn, ups: ups, fills: fills };
    t0 += d.dur;
    return o;
  });
  var total = t0, n = scenes.length;
  function seek(t) {
    t = Math.max(0, Math.min(total, t));
    for (var i = 0; i < n; i++) {
      var s = scenes[i], lt = t - s.start, end = i < n - 1 ? scenes[i + 1].start + TR : Infinity;
      var vis = i === 0 ? t < end : lt >= 0 && t < end;
      s.el.style.visibility = vis ? 'visible' : 'hidden';
      if (!vis) continue;
      var e = i === 0 ? 1 : eio(seg(lt, 0, TR));
      s.el.style.clipPath = e >= 1 ? 'none' : ls ? 'inset(0 0 0 ' + r2((1 - e) * 100) + '%)' : 'inset(' + r2((1 - e) * 100) + '% 0 0 0)';
      s.inn.style.transform = e >= 1 ? 'none' : ls ? 'translateX(' + r2((1 - e) * em * 3) + 'px)' : 'translateY(' + r2((1 - e) * em * 3) + 'px)';
      for (var k = 0; k < s.ups.length; k++) s.ups[k](lt);
      for (k = 0; k < n; k++) s.fills[k].style.width = k < i ? '100%' : k > i ? '0' : r2(clamp(lt / s.dur) * 100) + '%';
    }
    return t;
  }
  seek(0);
  return { el: st, duration: total, fps: FPS, frames: Math.round(total * FPS), width: ls ? SH : SW, height: ls ? SW : SH,
    scenes: scenes.map(function (s) { return { key: s.key, start: r2(s.start), dur: s.dur }; }), seek: seek };
};

/* ------------------------------------------------------------ the story player (the page uses it)
   AWV.player(host, DATA, {story}) -> {stage, play, pause, go(sceneIndex)}
   Tap the right side for the next scene, the left side for the previous one. Space plays and pauses,
   the arrow keys change scene, Home restarts. With prefers-reduced-motion the player does not animate:
   each step shows the finished state of the next scene. */
AWV.player = function (host, DATA, opts) {
  opts = opts || {};
  var box = add(host, 'div', 'awp');
  var stage = AWV.mount(box, DATA, { story: opts.story });
  var S_ = stage.scenes, n = S_.length, t = 0, playing = false, started = false, raf = 0, last = 0;
  var still = false;
  try { still = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var endOf = function (i) { return S_[i].start + S_[i].dur - 0.02; };
  var at = function () { for (var i = n - 1; i >= 0; i--) if (t >= S_[i].start) return i; return 0; };
  box.tabIndex = 0;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Your story: ' + n + ' scenes, about ' + Math.round(stage.duration) + ' seconds. Space plays or pauses. The left and right arrow keys change scene.');
  var zp = add(box, 'button', 'zn p'), zn = add(box, 'button', 'zn n'), pl = add(box, 'button', 'pl');
  zp.type = zn.type = pl.type = 'button';
  zp.setAttribute('aria-label', 'Previous scene'); zn.setAttribute('aria-label', 'Next scene'); pl.setAttribute('aria-label', 'Play the story');
  var ct = add(box, 'div', 'ct'), bt = add(ct, 'button', null, 'Play'), fsb = null;
  bt.type = 'button';
  if (document.fullscreenEnabled && box.requestFullscreen) { fsb = add(ct, 'button', null, 'Full screen'); fsb.type = 'button'; }
  function label() { bt.textContent = playing ? 'Pause' : t >= stage.duration - 0.05 ? 'Replay' : still && started ? 'Next' : 'Play'; box.classList.toggle('on', started); }
  function draw() { stage.seek(t); }
  function tick(now) {
    if (!playing) return;
    t += Math.min(0.1, (now - last) / 1000); last = now;
    if (t >= stage.duration) { t = stage.duration; draw(); pause(); return; }
    draw(); raf = requestAnimationFrame(tick);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); label(); }
  function play() {
    var first = !started;
    started = true;
    if (t >= stage.duration - 0.05) { t = 0; first = true; }
    if (still) { go(first ? 0 : at() + 1); return; }
    playing = true; last = performance.now(); raf = requestAnimationFrame(tick); label();
  }
  function go(i) {
    started = true;
    i = Math.max(0, Math.min(n - 1, i));
    t = still ? (i === n - 1 ? stage.duration : endOf(i)) : S_[i].start;
    draw(); label();
  }
  function next() { if (at() >= n - 1) { t = stage.duration; draw(); pause(); } else go(at() + 1); }
  function prev() { var i = at(); go(!still && t - S_[i].start > 1.2 ? i : i - 1); }
  function toggle() { if (playing) pause(); else play(); }
  pl.addEventListener('click', play);
  bt.addEventListener('click', toggle);
  zn.addEventListener('click', function () { if (!started) play(); else next(); });
  zp.addEventListener('click', function () { if (!started) play(); else prev(); });
  if (fsb) fsb.addEventListener('click', function () { if (document.fullscreenElement === box) document.exitFullscreen(); else box.requestFullscreen().catch(function () {}); });
  box.addEventListener('keydown', function (ev) {
    var onButton = ev.target !== box;
    if ((ev.key === ' ' || ev.key === 'Enter') && !onButton) { ev.preventDefault(); toggle(); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); started ? next() : play(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); prev(); }
    else if (ev.key === 'Home') { ev.preventDefault(); go(0); }
  });
  function layout() {
    var fs = document.fullscreenElement === box, w = fs ? box.clientWidth : host.clientWidth;
    if (!w) return;
    var h = fs ? box.clientHeight : Math.round(w * SH / SW);
    box.style.height = fs ? '' : h + 'px';
    stage.el.style.transform = 'translate(-50%,-50%) scale(' + (Math.round(Math.min(w / SW, h / SH) * 10000) / 10000) + ')';
  }
  layout();
  window.addEventListener('resize', layout);
  document.addEventListener('fullscreenchange', function () { layout(); if (fsb) fsb.textContent = document.fullscreenElement === box ? 'Exit full screen' : 'Full screen'; });
  if (window.ResizeObserver) new ResizeObserver(layout).observe(host);
  if (window.IntersectionObserver) new IntersectionObserver(function (en) { if (!en[0].isIntersecting && playing) pause(); }).observe(box);
  document.addEventListener('visibilitychange', function () { if (document.hidden && playing) pause(); });
  // poster: the finished first scene
  t = endOf(0); draw(); t = 0; label();
  return { el: box, stage: stage, play: play, pause: pause, go: go, layout: layout };
};

global.AWV = AWV;
})(window);
