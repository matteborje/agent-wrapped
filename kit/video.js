/* agent-wrapped story kit: turns an insights.json (docs/INSIGHTS.md) into a short Wrapped-style story.
   The same scenes drive two things:
     - the video: kit/video.mjs seeks the stage frame by frame in headless Chromium and encodes with ffmpeg;
     - the story player at the top of the page (AWV.player).
   Rules: no data, no names, no network. Nothing reads the wall clock while drawing: stage.seek(t) sets
   every moving property from t, so a frame looks the same whenever and wherever it is drawn.
   Scenes whose data is missing drop out, as the page sections do. Exposes window.AWV. */
(function (global) {
'use strict';
var C = global.AWC, S = C.S, F = C.F, sum = C.sum;
var FPS = 30, TR = 0.55, UID = 0;
// The one definition of the stage: its size in px and the scene font size that every em follows.
// kit/video.css has no size of its own, and kit/video.mjs reads the size from the mounted stage.
var GEO = { portrait: { w: 1080, h: 1920, em: 44 }, landscape: { w: 1920, h: 1080, em: 38 } };

/* ------------------------------------------------------------ small helpers */
function add(parent, tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
// how far time t is through the span that starts at a and lasts d: 0..1
function progress(t, a, d) { return clamp((t - a) / d); }
function eo(p) { return 1 - Math.pow(1 - p, 3); }
function eio(p) { return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
function back(p) { var c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); }
function r2(v) { return Math.round(v * 100) / 100; }
function maxOf(a) { var m = 0; for (var i = 0; i < a.length; i++) if ((a[i] || 0) > m) m = a[i]; return m; }
function num1(v) { return Math.abs(v) >= 100 ? F.int(v) : F.dec(v, 1); }
// A display string with exactly one number in it can count up: "$14,681", "1,511", "4.2B", "41 s".
function parseNum(str) {
  var all = String(str).match(/\d[\d,]*(?:\.\d+)?/g);
  if (!all || all.length !== 1) return null;
  var m = all[0], at = str.indexOf(m), dot = m.indexOf('.');
  var o = { pre: str.slice(0, at), post: str.slice(at + m.length), n: parseFloat(m.replace(/,/g, '')), dec: dot < 0 ? 0 : m.length - dot - 1, comma: m.indexOf(',') >= 0 };
  return isFinite(o.n) ? o : null;
}
function fmtNum(o, v) { return o.pre + (o.comma ? F.dec(v, o.dec) : v.toFixed(o.dec)) + o.post; }
// The largest font size (in em) at which a one-line element fits its parent.
function fit(el, maxEm) {
  el.style.fontSize = maxEm + 'em';
  var avail = el.parentNode.clientWidth, w = el.scrollWidth;
  if (avail && w > avail) el.style.fontSize = r2(maxEm * avail / w * 0.985) + 'em';
}
function slotC(n) { return 'var(--s' + (n || 0) + ')'; }
// the two paints of one tool: its colour, and the hatch of its estimated part (SVG fill and CSS background)
function hatchSvg(parent, c) { return C.hatch(S('defs', null, S('svg', { width: 0, height: 0, style: 'position:absolute' }, parent)), 'awvh' + (++UID), c, 7); }
function hatchCss(c) { return C.hatchCss(c, '.09em', '.24em'); }
function swatch(legend, paint, label) { var s = add(legend, 'span'); add(s, 'i').style.background = paint; s.appendChild(document.createTextNode(label)); }

/* ------------------------------------------------------------ charts (all static SVG; the clock only moves clips and sizes) */
// One stack of segments [{v, fill}] that grows up from base. A segment without a fill takes its group's fill.
function stack(g, segs, x, base, bw, sc, gap, rx) {
  var y = base;
  segs.forEach(function (s) {
    var v = Math.max(0, s.v || 0); if (!v) return;
    var hh = v * sc; y -= hh;
    var a = { x: r2(x), y: r2(y), width: r2(bw), height: r2(Math.max(1, hh - (y + hh < base ? gap : 0))), rx: rx };
    S('rect', s.fill ? C.paint(a, s.fill) : a, g);
  });
}
// A group that shows only what is left of x: {g, to(x)}.
function reveal(svg, h) {
  var id = 'awvc' + (++UID), r = S('rect', { x: 0, y: -20, width: 0, height: h + 60 }, S('clipPath', { id: id }, svg));
  return { g: S('g', { 'clip-path': 'url(#' + id + ')' }, svg), to: function (x) { r.setAttribute('width', r2(x)); } };
}
// Day bars on one axis: series [{v:[...], fill}] stacked. to(f) draws the days before day position f (0..N) and puts the playhead there.
function dayBars(parent, W, h, N, series) {
  var svg = S('svg', { width: W, height: h, viewBox: '0 0 ' + W + ' ' + h }, parent);
  var step = W / N, bw = Math.max(1, step - (step >= 6 ? 2 : 1)), rx = Math.min(2, bw / 2);
  var tot = []; for (var i = 0; i < N; i++) tot.push(sum(series.map(function (s) { return Math.max(0, s.v[i] || 0); })));
  var sc = (h - 3) / (maxOf(tot) || 1);
  var ghost = S('g', { style: 'fill:var(--fg);opacity:.13' }, svg), real = reveal(svg, h);
  for (i = 0; i < N; i++) {
    var x = i * step + (step - bw) / 2;
    stack(ghost, [{ v: tot[i] }], x, h, bw, sc, 0, rx);
    stack(real.g, series.map(function (s) { return { v: s.v[i], fill: s.fill }; }), x, h, bw, sc, 1, rx);
  }
  S('line', { x1: 0, x2: W, y1: h - .5, y2: h - .5, style: 'stroke:var(--soft);stroke-width:1' }, svg);
  var head = S('line', { x1: 0, x2: 0, y1: -4, y2: h, style: 'stroke:var(--fg);stroke-width:2' }, svg);
  return { tot: tot, to: function (f) {
    var x = r2(Math.min(W, f * step));
    real.to(x); head.setAttribute('x1', x); head.setAttribute('x2', x); head.style.opacity = f >= N ? 0 : 1;
  } };
}
// Columns that grow from the baseline: cols [[{v, fill}]] one stack per column. grow(lt) sets every column for scene time lt.
function columns(parent, W, h, cols, o) {
  o = o || {};
  var top = 34, lab = 40, Ht = top + h + lab;
  var svg = S('svg', { width: W, height: Ht, viewBox: '0 0 ' + W + ' ' + Ht }, parent);
  var n = cols.length, step = W / n, bw = Math.min(step * 0.74, 96);
  var tot = cols.map(function (c) { return sum(c.map(function (s) { return s.v; })); });
  var mx = Math.max(maxOf(tot), o.ref ? o.ref.v * 1.15 : 0) || 1, sc = h / mx;
  var groups = cols.map(function (c, k) {
    var g = S('g', { style: 'transform-box:fill-box;transform-origin:50% 100%' }, svg);
    stack(g, c, k * step + (step - bw) / 2, top + h, bw, sc, 2, Math.min(6, bw / 4));
    return g;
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
  return { ref: refG, grow: function (lt) { groups.forEach(function (g, k) { g.style.transform = 'scaleY(' + r2(Math.max(0.001, eo(progress(lt, .5 + k / n * 1.2, .7)))) + ')'; }); } };
}

/* ------------------------------------------------------------ scene parts */
// The text block of a scene: eyebrow, a fitted big number, headline, line. Every part is optional.
// o: {ey, big, max (em), hd, ln, pop: the number pops in, count: seconds the number counts up}
function headline(sc, o) {
  var e = {}, t = o.pop ? .25 : .3, t2 = o.big == null ? .3 : o.pop ? .7 : 1.0;
  if (o.ey) { e.ey = add(sc.tx, 'div', 'ey', o.ey); sc.fade(e.ey, .1); }
  if (o.big != null) {
    e.big = add(sc.tx, 'div', 'big', o.big); fit(e.big, o.max);
    if (o.pop) sc.pop(e.big, t); else sc.fade(e.big, t, .35, .4);
    if (o.count) sc.count(e.big, o.big, t, o.count);
  }
  if (o.hd) { e.hd = add(sc.tx, 'div', 'hd', o.hd); sc.fade(e.hd, t2); }
  if (o.ln) { e.ln = add(sc.tx, 'div', 'ln', o.ln); sc.fade(e.ln, t2 + .35); }
  return e;
}
// The soft disc behind a centred scene; it grows in and then drifts.
function orb(sc) {
  var el = add(null, 'div', 'orb'); sc.root.insertBefore(el, sc.root.firstChild);
  sc.at(function (lt) { el.style.transform = 'scale(' + r2(.55 + .45 * eo(progress(lt, 0, 1.3)) + lt * .012) + ')'; });
}

/* ------------------------------------------------------------ the scene plan */
function plan(DATA, story, ls) {
  var m = C.model(DATA), M = m.M, N = m.N, DER = DATA.derived || {}, T = DER.totals || {}, BASE = DER.baseline, hero = DATA.hero || {};
  var scenes = [], skip = story.skip || [];
  // intro and outro always stay: a story needs a first and a last scene
  function scene(key, theme, dur, build, cls) { if (key === 'intro' || key === 'outro' || skip.indexOf(key) < 0) scenes.push({ key: key, theme: theme, dur: dur, build: build, cls: cls || '' }); }
  var range = M.window ? F.d(M.window.start) + ' – ' + F.dy(M.window.end) : '';
  var note = (M.person || {}).note || null;
  // what "shipping" is for this person: merged PRs, else work commits
  var ship = m.first(['prsMerged', 'commits']);

  /* 1. intro: who, how long, with which tools */
  scene('intro', 'ink', 3.8, function (sc) {
    headline(sc, { ey: 'Agent Wrapped · ' + M.person.displayName, big: N + ' days', max: ls ? 5.6 : 6.2, pop: true, hd: story.kicker || 'of you and your agents', ln: range });
    var lg = add(sc.tx, 'div', 'lg');
    m.TOOLS.forEach(function (t) { swatch(lg, slotC(t.slot), t.label); });
    lg.style.marginTop = '1.1em';
    sc.fade(lg, 1.25); if (note) sc.fade(add(sc.tx, 'div', 'fine', F.cap(note)), 1.5);
    var act = ship || m.first(['agentRuns', 'typedMsgs']);
    var v = act ? m.col(act) : m.hasValue ? m.dates.map(function (_, i) { return m.vDay(i); }) : null;
    if (!v) return;
    var ch = dayBars(sc.vz, sc.vz.clientWidth, Math.round(sc.em * (ls ? 11 : 13)), N, [{ v: v, fill: 'var(--ac)' }]);
    var cap = add(sc.vz, 'div', 'cap', (act ? m.LABEL[act] : 'API-equivalent value') + ' per day'); cap.style.marginTop = '.7em';
    sc.fade(cap, 1.3);
    sc.at(function (lt) { ch.to(N * eio(progress(lt, .5, 2.0))); });
  });

  /* 2. lead: the one big number */
  if (hero.lead) scene('lead', 'blue', 4.6, function (sc) {
    var L = hero.lead;
    headline(sc, { ey: L.label, big: L.value, max: ls ? 6.4 : 7.4, count: 1.5, ln: L.sub });
    if (m.KIND[L.kind]) sc.fade(add(sc.tx, 'div', 'fine', m.KIND[L.kind]), 2.0);
    var sp = (L.spark || []).map(function (x) { return x || 0; });
    if (sp.length < 3) return;
    var W = sc.vz.clientWidth, h = Math.round(sc.em * (ls ? 12 : 15)), mx = maxOf(sp) || 1;
    var svg = S('svg', { width: W, height: h + 16, viewBox: '0 0 ' + W + ' ' + (h + 16) }, sc.vz);
    var pts = sp.map(function (y, i) { return [i / (sp.length - 1) * (W - 16) + 8, h - y / mx * (h - 14) + 4]; });
    var line = reveal(svg, h);
    var d = 'M' + pts.map(function (p) { return r2(p[0]) + ',' + r2(p[1]); }).join('L');
    S('path', { d: d + 'L' + r2(pts[pts.length - 1][0]) + ',' + (h + 8) + 'L' + r2(pts[0][0]) + ',' + (h + 8) + 'Z', style: 'fill:var(--fg);opacity:.14' }, line.g);
    S('path', { d: d, style: 'fill:none;stroke:var(--fg);stroke-width:6;stroke-linejoin:round;stroke-linecap:round' }, line.g);
    var dot = S('circle', { r: 13, style: 'fill:var(--fg)' }, svg);
    var cap = add(sc.vz, 'div', 'cap', 'Per day, week by week'); cap.style.marginTop = '.6em'; sc.fade(cap, .9);
    sc.at(function (lt) {
      var p = eio(progress(lt, .6, 2.2)), f = p * (sp.length - 1), i = Math.min(sp.length - 2, Math.floor(f)), u = f - i;
      var x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u;
      line.to(x); dot.setAttribute('cx', r2(x)); dot.setAttribute('cy', r2(y));
      dot.style.opacity = r2(progress(lt, .5, .2));
    });
  });

  /* 3. the three hero tiles */
  var tiles = (hero.tiles || []).filter(function (t) { return t && t.value != null; }).slice(0, 3);
  if (tiles.length) scene('tiles', 'paper', 6.0, function (sc) {
    var ey = headline(sc, { ey: 'Also in your ' + N + ' days', hd: ls ? 'Three more numbers' : null }).ey;
    var box = ls ? sc.vz : sc.tx;
    if (!ls) ey.style.marginBottom = '1.2em';
    tiles.forEach(function (t, k) {
      var rw = add(box, 'div', 'rw'), t0 = .35 + k * 1.05;
      var l = add(rw, 'div', 'l', t.label);
      if (m.KIND[t.kind]) add(l, 'span', 'k', m.KIND[t.kind]);
      var v = add(rw, 'div', 'v', t.value); fit(v, ls ? 2.9 : 4.5);
      add(rw, 'div', 's', t.sub || '');
      sc.fade(rw, t0); sc.count(v, t.value, t0 + .1, 1.0);
    });
  });

  /* 4. the timeline: the centrepiece, drawn day by day */
  var rows = [];
  if (ship) rows.push({ t: m.LABEL[ship], fmt: F.int, series: [{ v: m.col(ship), fill: 'var(--ac)' }] });
  if (m.hasValue) rows.push({ t: 'API-equivalent value', fmt: F.usd, value: true });
  ['typedMsgs', 'agentRuns'].filter(m.known).forEach(function (f) { rows.push({ t: m.LABEL[f], fmt: F.int, series: [{ v: m.col(f), fill: 'var(--fg)' }] }); });
  rows = rows.slice(0, 3);
  var TL = DATA.timeline || {};
  var eras = (TL.eras || []).map(function (e) { return { e: e, i0: m.IDX[e.start], i1: m.IDX[e.end] }; }).filter(function (e) { return e.i0 != null && e.i1 != null; });
  if (rows.length && N > 1) scene('timeline', 'ink', 9.6, function (sc) {
    var T0 = 1.0, SPAN = 7.0, tAt = function (i) { return T0 + i / N * SPAN; };
    add(sc.tx, 'div', 'ey', 'Your ' + N + ' days, day by day');
    var eb = add(sc.tx, 'div', 'eras'), eraEls = [];
    if (eras.length) eras.forEach(function (x, k) {
      var d = add(eb, 'div');
      add(d, 'div', 'cap', 'Era ' + (k + 1) + ' of ' + eras.length + ' · ' + F.d(x.e.start) + ' – ' + F.d(x.e.end));
      var hd = add(d, 'div', 'hd', x.e.name); fit(hd, 2.15);
      add(d, 'div', 'ln', x.e.oneLine || '');
      eraEls.push(d);
    }); else { var d0 = add(eb, 'div'); add(d0, 'div', 'hd', 'One axis, every day'); add(d0, 'div', 'ln', range); }
    var W = sc.vz.clientWidth, step = W / N;
    var dr = add(sc.vz, 'div', 'rt'), dayCap = add(dr, 'span', 'cap', ''), dayB = add(dr, 'b', null, '');
    var strip = null, eraBars = [];
    if (eras.length) {
      strip = S('svg', { width: W, height: 14, viewBox: '0 0 ' + W + ' 14' }, sc.vz);
      eras.forEach(function (x) { eraBars.push(S('rect', { x: r2(x.i0 * step + 2), y: 2, width: r2((x.i1 - x.i0 + 1) * step - 4), height: 10, rx: 5, style: 'fill:var(--fg)' }, strip)); });
    }
    var hRow = Math.round(sc.em * (ls ? (rows.length > 2 ? 3.1 : 5) : (rows.length > 2 ? 4.3 : rows.length > 1 ? 6.6 : 10)));
    var charts = rows.map(function (r) {
      var head = add(sc.vz, 'div', 'rt'); add(head, 'span', 'cap', r.t); var b = add(head, 'b', null, '');
      var holder = add(sc.vz, 'div'), series = r.series;
      if (r.value) {
        var legend = add(sc.vz, 'div', 'lg');
        series = [];
        m.TOK.forEach(function (t) {
          var c = slotC(t.slot), ve = m.dates.map(function (_, i) { return m.vE(t.key, i); });
          series.push({ v: m.dates.map(function (_, i) { return m.vM(t.key, i); }), fill: c });
          swatch(legend, c, t.label);
          if (sum(ve) > 0) { series.push({ v: ve, fill: hatchSvg(holder, c) }); swatch(legend, hatchCss(c), t.label + ', estimated'); }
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
    shown.forEach(function (x) { x.el = add(tick, 'div'); add(x.el, 'span', null, F.d(x.e.date)); x.el.appendChild(document.createTextNode(x.e.title)); });
    sc.fade(eb, .2); sc.fade(sc.vz, .35, .6, .6);
    sc.at(function (lt) {
      var f = progress(lt, T0, SPAN) * N, i = Math.min(N - 1, Math.floor(f));
      dayCap.textContent = 'Day ' + (i + 1) + ' of ' + N;
      dayB.textContent = F.dw(m.dates[i]);
      charts.forEach(function (c) {
        c.ch.to(f);
        var k = Math.floor(f);
        c.b.textContent = c.fmt(c.cum[k] + (k < N ? (c.cum[k + 1] - c.cum[k]) * (f - k) : 0));
      });
      eraEls.forEach(function (el, k) {
        var a = k === 0 ? 1 : progress(lt, tAt(eras[k].i0), .35), z = k < eras.length - 1 ? progress(lt, tAt(eras[k + 1].i0) - .2, .2) : 0;
        el.style.opacity = r2(a * (1 - z));
        el.style.transform = 'translateY(' + r2((1 - eo(a)) * sc.em * .6) + 'px)';
        eraBars[k].style.opacity = r2(.22 + .78 * (k === 0 ? 1 : progress(lt, tAt(eras[k].i0), .3)) * (1 - (k < eras.length - 1 ? progress(lt, tAt(eras[k + 1].i0), .3) : 0)));
      });
      shown.forEach(function (x, k) {
        var a = progress(lt, x.t, .25), z = k < shown.length - 1 ? progress(lt, shown[k + 1].t - .2, .2) : 0;
        x.el.style.opacity = r2(a * (1 - z));
      });
    });
  });

  /* 5. shipping: the biggest week */
  if (ship && m.weeks.length > 2) scene('ship', 'orange', 4.8, function (sc) {
    var noun = m.LABEL[ship];
    var wk = m.weekSum(function (i) { return m.D[i][ship]; }), best = 0;
    wk.forEach(function (v, k) { if (v > wk[best]) best = k; });
    var bm = BASE && BASE[ship] != null && M.baseline ? BASE[ship] / M.baseline.days * 7 : null;
    headline(sc, { ey: 'Shipping', big: F.int(wk[best]), max: ls ? 6.4 : 7.4, count: 1.3, hd: noun + ' in your biggest week',
      ln: 'The week of ' + F.d(m.weeks[best].start) + '.' + (bm ? ' Before, a week was about ' + F.int(bm) + '.' : ' ' + F.int(sum(wk)) + ' in the ' + N + ' days.') });
    var W = sc.vz.clientWidth, n = wk.length, labels = [{ k: best, t: F.d(m.weeks[best].start), strong: true }];
    if (best > 2) labels.push({ k: 0, t: F.d(m.weeks[0].start) });
    if (best < n - 3) labels.push({ k: n - 1, t: F.d(m.weeks[n - 1].start) });
    var ch = columns(sc.vz, W, Math.round(sc.em * (ls ? 13 : 15)), wk.map(function (v, k) { return [{ v: v, fill: k === best ? 'var(--fg)' : 'color-mix(in oklab,var(--fg) 36%,transparent)' }]; }),
      { labels: labels, ref: bm ? { v: bm } : null, fs: Math.round(sc.em * .68) });
    var cap = add(sc.vz, 'div', 'cap', noun + ' per week' + (bm ? '. Dashed line: a week before' : '')); cap.style.marginTop = '.5em'; sc.fade(cap, .6);
    sc.at(function (lt) {
      ch.grow(lt);
      if (ch.ref) ch.ref.style.opacity = r2(progress(lt, 2.0, .5));
    });
  });

  /* 6. tokens and value */
  if (m.hasValue) scene('value', 'ink', 5.6, function (sc) {
    var per = m.TOK.map(function (t) { return { t: t, m: sum(m.dates.map(function (_, i) { return m.vM(t.key, i); })), e: sum(m.dates.map(function (_, i) { return m.vE(t.key, i); })) }; });
    var all = sum(per.map(function (p) { return p.m + p.e; })), est = sum(per.map(function (p) { return p.e; }));
    var tkE = (T.tokens || {}).estimated || 0, tk = ((T.tokens || {}).measured || 0) + tkE;
    // when the lead scene already showed the value, lead this scene with the tokens
    var dupe = tk > 0 && hero.lead && Math.abs((hero.lead.num || 0) - all) < 1;
    // every estimated part is named: the tokens and the dollars
    var ests = [tkE > 0 && F.short(tkE) + ' tokens', est > 0 && F.usd(est) + ' of the value'].filter(Boolean);
    headline(sc, { ey: 'Tokens and value', big: dupe ? F.short(tk) : F.usd(all), max: ls ? 5.6 : 6.4, count: 1.5, hd: dupe ? 'tokens processed' : 'API-equivalent value',
      ln: (dupe ? 'Worth ' + F.usd(all) + ' at list API prices. Not money paid.' : (tk ? F.short(tk) + ' tokens. ' : '') + 'What they would cost at list API prices. Not money paid.') + (ests.length ? ' Estimated: ' + ests.join(' and ') + '.' : '') });
    var W = sc.vz.clientWidth;
    var toolPaints = per.map(function (p) { return { c: slotC(p.t.slot), h: p.e > 0 ? hatchSvg(sc.vz, slotC(p.t.slot)) : null }; });
    var cols = m.weeks.map(function (w) {
      var st = [];
      per.forEach(function (p, j) {
        st.push({ v: sum(w.idx.map(function (i) { return m.vM(p.t.key, i); })), fill: toolPaints[j].c });
        if (toolPaints[j].h) st.push({ v: sum(w.idx.map(function (i) { return m.vE(p.t.key, i); })), fill: toolPaints[j].h });
      });
      return st;
    });
    var n = cols.length, ch = columns(sc.vz, W, Math.round(sc.em * (ls ? 8 : 9.5)), cols, { labels: [{ k: 0, t: F.d(m.weeks[0].start) }, { k: n - 1, t: F.d(m.weeks[n - 1].start) }], fs: Math.round(sc.em * .68) });
    var cap = add(sc.vz, 'div', 'cap', 'Per week, by tool' + (est > 0 ? '. Hatched: estimated' : '')); sc.fade(cap, .6);
    var mxp = maxOf(per.map(function (p) { return p.m + p.e; })) || 1, bars = [];
    per.slice(0, 4).forEach(function (p, j) {
      var tr = add(sc.vz, 'div', 'tr');
      add(tr, 'div', 'n', p.t.label); var a = add(tr, 'div', 'a', F.usd(p.m + p.e));
      var b = add(tr, 'div', 'b'), i1 = add(b, 'i'), i2 = p.e > 0 ? add(b, 'i') : null;
      i1.style.background = slotC(p.t.slot); if (i2) i2.style.background = hatchCss(slotC(p.t.slot));
      bars.push({ i1: i1, i2: i2, wm: p.m / mxp * 100, we: p.e / mxp * 100, t0: 2.0 + j * .3 });
      sc.fade(tr, 1.9 + j * .3); sc.count(a, F.usd(p.m + p.e), 2.0 + j * .3, .9);
    });
    sc.at(function (lt) {
      ch.grow(lt);
      bars.forEach(function (b) { var p = eo(progress(lt, b.t0, .9)); b.i1.style.width = r2(b.wm * p) + '%'; if (b.i2) b.i2.style.width = r2(b.we * p) + '%'; });
    });
  });

  /* 7. how the way of working changed: the first comparison that has two usable rows. A ratio of 0 is usable ("stopped"). */
  function usable(src) {
    return ((src || {}).rows || []).map(function (r) { return { m: r.metric, a: r.a, b: r.b, r: r.ratio != null ? r.ratio : r.a ? r.b / r.a : null }; })
      .filter(function (r) { return r.r != null && r.r >= 0 && r.a != null && r.b != null; });
  }
  var cmpSource = [DER.firstVsLast, DER.beforeAfter].filter(function (src) { return usable(src).length >= 2; })[0];
  var size = function (r) { return r.r > 0 ? Math.abs(Math.log(r.r)) : 99; };
  var cmpRows = usable(cmpSource).sort(function (x, y) { return size(y) - size(x); }).slice(0, 4);
  if (cmpSource) scene('work', 'violet', 5.4, function (sc) {
    var hd = headline(sc, { ey: 'How you work now', hd: (cmpSource.h1 || 'Before') + ' against ' + (cmpSource.h2 || 'now').toLowerCase() }).hd;
    var box = ls ? sc.vz : sc.tx, anim = [];
    if (!ls) hd.style.marginBottom = '.9em';
    cmpRows.forEach(function (r, k) {
      var cm = add(box, 'div', 'cm'), t0 = .7 + k * .7;
      add(cm, 'div', 'm', r.m);
      var x = add(cm, 'div', 'x', F.ratio(r.r));
      add(cm, 'div', 'ab', num1(r.a) + ' → ' + num1(r.b));
      var bars = add(cm, 'div', 'bars'), b1 = add(bars, 'i'), b2 = add(bars, 'i'), mx = Math.max(r.a, r.b) || 1;
      anim.push({ b1: b1, b2: b2, w1: r.a / mx * 100, w2: r.b / mx * 100, t0: t0 });
      sc.fade(cm, t0); sc.pop(x, t0 + .5);
    });
    sc.at(function (lt) { anim.forEach(function (a) { a.b1.style.width = r2(a.w1 * eo(progress(lt, a.t0 + .1, .5))) + '%'; a.b2.style.width = r2(a.w2 * eo(progress(lt, a.t0 + .3, .8))) + '%'; }); });
  });

  /* 8. three awards */
  var AWS = DATA.awards || [], pick = (story.awards || [0, 1, 2]).filter(function (i) { return AWS[i]; }).slice(0, 3);
  pick.forEach(function (ix, k) {
    var a = AWS[ix];
    scene('award-' + (k + 1), ['teal', 'amber', 'pink'][k], 3.4, function (sc) {
      orb(sc);
      headline(sc, { ey: 'Award ' + (k + 1) + ' of ' + pick.length, big: a.big, max: ls ? 6.4 : 7.6, pop: true, count: .9, hd: a.title, ln: a.text });
    }, 'mid solo');
  });

  /* 9. the record day */
  var R = DER.recordDay;
  if (R && R.date) scene('record', 'paper', 5.0, function (sc) {
    headline(sc, { ey: 'Your record day', big: F.d(R.date), max: ls ? 5.6 : 6.4, pop: true, hd: R.headline, ln: F.wd(R.date) + '. ' + (R.sub || '') });
    var st = add(sc.vz, 'div', 'st');
    (R.stats || []).slice(0, 6).forEach(function (s, k) {
      var d = add(st, 'div'), b = add(d, 'b', null, s.v); add(d, 'span', null, s.label);
      sc.fade(d, 1.5 + k * .16); sc.count(b, String(s.v), 1.55 + k * .16, .8);
    });
  });

  /* 10. outro */
  scene('outro', 'ink', 3.8, function (sc) {
    orb(sc);
    headline(sc, { ey: 'Agent Wrapped · ' + M.person.displayName, hd: story.outro || 'That was your ' + N + ' days.', ln: 'The page has every chart' + (AWS.length ? ', all ' + AWS.length + ' awards' : '') + ' and the method.' }).hd.style.fontSize = '2.9em';
    sc.fade(add(sc.tx, 'div', 'fine', (m.hasValue ? 'Dollar figures are API-equivalent value, not money paid. ' : '') + 'Made on your own machine. Nothing was uploaded.' + (note ? ' ' + F.cap(note) + '.' : '')), 1.3);
  }, 'mid solo');

  return scenes;
}

/* ------------------------------------------------------------ the stage
   AWV.mount(host, DATA, {landscape, story}) ->
     {el, duration, fps, width, height, scenes:[{key, start, dur, end}], seek(t), tight()}
   host must be in the document: text is measured to fit. story (all optional):
   {awards:[indexes into DATA.awards], kicker, outro, skip:[scene keys]}.
   A scene's `end` is the time of its finished frame: a still, a poster or a paused player shows that.
   tight() names the scenes that hold more than fits the frame. */
var AWV = {};
AWV.mount = function (host, DATA, opts) {
  opts = opts || {};
  var ls = !!opts.landscape, story = opts.story || {}, geo = ls ? GEO.landscape : GEO.portrait, em = geo.em;
  var st = add(host, 'div', 'awv' + (ls ? ' ls' : ''));
  st.style.width = geo.w + 'px'; st.style.height = geo.h + 'px'; st.style.fontSize = em + 'px';
  var defs = plan(DATA, story, ls), t0 = 0;
  var scenes = defs.map(function (d) {
    var el = add(st, 'div', 'sc th-' + d.theme);
    var inn = add(el, 'div', 'in' + (d.cls ? ' ' + d.cls : '')), tx = add(inn, 'div', 'tx'), vz = add(inn, 'div', 'vz');
    var bar = add(el, 'div', 'seg'), segFills = defs.map(function () { return add(add(bar, 'i'), 'b'); });
    var ups = [];
    var sc = {
      root: el, tx: tx, vz: vz, em: em,
      at: function (fn) { ups.push(fn); },
      fade: function (e, a, dur, dy) { ups.push(function (lt) { var p = eo(progress(lt, a, dur || .5)); e.style.opacity = r2(p); e.style.transform = 'translateY(' + r2((1 - p) * (dy == null ? .9 : dy) * em) + 'px)'; }); },
      pop: function (e, a) { ups.push(function (lt) { var q = progress(lt, a, .55); e.style.opacity = r2(progress(lt, a, .2)); e.style.transform = 'scale(' + r2(.82 + .18 * back(q)) + ')'; }); },
      count: function (e, str, a, dur) { var o = parseNum(str); if (!o) return; ups.push(function (lt) { var p = progress(lt, a, dur); e.textContent = p >= 1 ? str : fmtNum(o, o.n * eo(p)); }); }
    };
    d.build(sc);
    if (!vz.firstChild) vz.remove();
    var o = { key: d.key, start: t0, dur: d.dur, el: el, inn: inn, ups: ups, segFills: segFills };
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
      var e = i === 0 ? 1 : eio(progress(lt, 0, TR));
      s.el.style.clipPath = e >= 1 ? 'none' : ls ? 'inset(0 0 0 ' + r2((1 - e) * 100) + '%)' : 'inset(' + r2((1 - e) * 100) + '% 0 0 0)';
      s.inn.style.transform = e >= 1 ? 'none' : ls ? 'translateX(' + r2((1 - e) * em * 3) + 'px)' : 'translateY(' + r2((1 - e) * em * 3) + 'px)';
      for (var k = 0; k < s.ups.length; k++) s.ups[k](lt);
      for (k = 0; k < n; k++) s.segFills[k].style.width = k < i ? '100%' : k > i ? '0' : r2(clamp(lt / s.dur) * 100) + '%';
    }
    return t;
  }
  seek(0);
  return { el: st, duration: total, fps: FPS, width: geo.w, height: geo.h, seek: seek,
    scenes: scenes.map(function (s) { return { key: s.key, start: r2(s.start), dur: s.dur, end: r2(s.start + s.dur - 0.02) }; }),
    tight: function () { return scenes.filter(function (s) { return s.inn.scrollHeight > s.inn.clientHeight + 2 || s.inn.scrollWidth > s.inn.clientWidth + 2; }).map(function (s) { return s.key; }); } };
};

/* ------------------------------------------------------------ the story player (the page uses it)
   AWV.player(host, DATA, {story}) -> the length of the story in seconds
   Tap the right side for the next scene, the left side for the previous one. Space plays and pauses,
   the arrow keys change scene, Home restarts. A step while the story plays starts that scene; a step
   while it is paused shows the scene's finished frame. With prefers-reduced-motion the player never
   animates: each step shows the finished frame of the next scene. */
AWV.player = function (host, DATA, opts) {
  var box = add(host, 'div', 'awp');
  var stage = AWV.mount(box, DATA, { story: (opts || {}).story });
  var scenes = stage.scenes, n = scenes.length, t = 0, playing = false, started = false, raf = 0, last = 0;
  var still = false;
  try { still = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var at = function () { for (var i = n - 1; i >= 0; i--) if (t >= scenes[i].start) return i; return 0; };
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
  // At a scene's start the wipe still hides it, so only a playing story goes there.
  function go(i) {
    started = true;
    i = Math.max(0, Math.min(n - 1, i));
    t = playing ? scenes[i].start : scenes[i].end;
    draw(); label();
  }
  function next() { if (at() >= n - 1) { t = stage.duration; draw(); pause(); } else go(at() + 1); }
  function prev() { var i = at(); go(playing && t - scenes[i].start > 1.2 ? i : i - 1); }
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
    var h = fs ? box.clientHeight : Math.round(w * stage.height / stage.width);
    box.style.height = fs ? '' : h + 'px';
    stage.el.style.transform = 'translate(-50%,-50%) scale(' + (Math.round(Math.min(w / stage.width, h / stage.height) * 10000) / 10000) + ')';
  }
  layout();
  window.addEventListener('resize', layout);
  document.addEventListener('fullscreenchange', function () { layout(); if (fsb) fsb.textContent = document.fullscreenElement === box ? 'Exit full screen' : 'Full screen'; });
  if (window.ResizeObserver) new ResizeObserver(layout).observe(host);
  if (window.IntersectionObserver) new IntersectionObserver(function (en) { if (!en[0].isIntersecting && playing) pause(); }).observe(box);
  document.addEventListener('visibilitychange', function () { if (document.hidden && playing) pause(); });
  // poster: the finished first scene
  t = scenes[0].end; draw(); t = 0; label();
  return stage.duration;
};

global.AWV = AWV;
})(window);
