/* agent-wrapped core: what the page kit (kit/wrapped.js) and the story kit (kit/video.js) share, so the page
   and the video cannot disagree: number and date formats, the data model of an insights.json
   (docs/INSIGHTS.md), the labels of metrics and estimate kinds, and SVG paint helpers.
   No data, no names, no network. Exposes window.AWC. Plain ES5-style JavaScript. */
(function (global) {
'use strict';
var NS = 'http://www.w3.org/2000/svg';
function S(tag, attrs, parent) {
  var e = document.createElementNS(NS, tag);
  if (attrs) for (var k in attrs) { var v = attrs[k]; if (v == null) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
  if (parent) parent.appendChild(e);
  return e;
}
function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] || 0; return s; }

/* ------------------------------------------------------------ format */
var nf = new Intl.NumberFormat('en-US');
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var F = {
  int: function (v) { return v == null ? '–' : nf.format(Math.round(v)); },
  dec: function (v, d) { return v == null ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); },
  short: function (v) {
    if (v == null) return '–';
    var a = Math.abs(v), s;
    if (a >= 1e9) s = (v / 1e9).toFixed(1) + 'B';
    else if (a >= 1e6) s = (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    else if (a >= 1e3) s = (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
    else s = String(Math.round(v * 10) / 10);
    return s.replace('.0', '');
  },
  usd: function (v) { return v == null ? '–' : '$' + nf.format(Math.round(v)); },
  usds: function (v) { return v == null ? '–' : '$' + F.short(v); },
  usd2: function (v) { return v == null ? '–' : '$' + F.dec(v, 2); },
  pct: function (v, d) { return v == null ? '–' : (v * 100).toFixed(d == null ? 0 : d) + '%'; },
  x: function (v) { return v == null ? '–' : F.dec(v, 1) + '×'; },
  // a change as a ratio: "3.2×", "÷1.8", "stopped" for 0
  ratio: function (r) { return r == null ? '–' : r === 0 ? 'stopped' : r >= 1 ? (r >= 100 ? F.int(r) : F.dec(r, 1)) + '×' : '÷' + F.dec(1 / r, 1); },
  signed: function (v) { return v == null ? '–' : (v >= 0 ? '+' : '−') + nf.format(Math.abs(Math.round(v))); },
  // dates are 'YYYY-MM-DD' strings in the person's time zone; handled as UTC so nothing shifts
  dp: function (s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); },
  d: function (s) { var d = F.dp(s); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; },
  dy: function (s) { return F.d(s) + ' ' + F.dp(s).getUTCFullYear(); },
  dw: function (s) { return WD[F.dp(s).getUTCDay()] + ' ' + F.d(s); },
  wd: function (s) { return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][F.dp(s).getUTCDay()]; },
  range: function (a, b) { var x = F.dp(a), y = F.dp(b); return (x.getUTCMonth() === y.getUTCMonth() && x.getUTCFullYear() === y.getUTCFullYear() ? String(x.getUTCDate()) : F.d(a)) + ' – ' + F.d(b); },
  addDays: function (s, n) { var d = F.dp(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
  cap: function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; },
  MON: MON
};

/* ------------------------------------------------------------ paint
   A paint is a CSS colour or a 'url(#pattern)'. paint(attrs, c, extra) adds it to an attribute object. */
function paint(attrs, c, extra) {
  if (/^url\(/.test(c)) { attrs.fill = c; if (extra) attrs.style = extra; } else attrs.style = 'fill:' + c + (extra ? ';' + extra : '');
  return attrs;
}
// Estimated values: a hatch in the entity's colour. Adds a pattern to defs and returns its paint.
// unit is the stripe period in SVG units (5 on the page; larger on the 1080 px story stage).
function hatch(defs, id, color, unit) {
  var u = unit || 5;
  var p = S('pattern', { id: id, patternUnits: 'userSpaceOnUse', width: u, height: u, patternTransform: 'rotate(45)' }, defs);
  S('rect', { width: u, height: u, style: 'fill:' + color + ';opacity:.22' }, p);
  S('line', { x1: u / 5, y1: 0, x2: u / 5, y2: u, style: 'stroke:' + color + ';stroke-width:' + (u * .28) + ';opacity:.9' }, p);
  return 'url(#' + id + ')';
}

// The same hatch as a CSS background, for legend swatches. w is the stripe width, period the repeat (CSS lengths).
function hatchCss(color, w, period) { return 'repeating-linear-gradient(45deg,' + color + ' 0 ' + w + ',transparent ' + w + ' ' + period + '),color-mix(in oklab,' + color + ' 25%,transparent)'; }

/* ------------------------------------------------------------ data model
   model(DATA) -> the accessors that decide what "a day's value" and "a week" mean. */
// hero tile kind -> the label shown with the number
var KIND = { estimated: 'Estimated', mixed: 'Measured + estimated' };
// daily count fields, in the order a chart prefers them, and their labels
var LABEL = { prsMerged: 'PRs merged', commits: 'Work commits', typedMsgs: 'Messages you typed', agentRuns: 'Agent runs' };
// The change of a comparison row {a, b, ratio}. A stored ratio may be rounded to 0 while b is not 0 (10 -> 0.03
// is stored as 0), so a stored 0 is worked out from the values: the result is 0 ("stopped") only when b is 0,
// and null ("–") when a value is missing.
function rowRatio(r) { return r.ratio || (r.a && r.b != null ? r.b / r.a : null); }
function model(DATA) {
  var M = DATA.meta, D = DATA.daily || [], TOOLS = M.tools || [];
  var m = { M: M, D: D, N: D.length, TOOLS: TOOLS, TOK: TOOLS.filter(function (t) { return t.hasTokens; }), LABEL: LABEL, KIND: KIND };
  m.dates = D.map(function (r) { return r.date; });
  m.dayIndexByDate = {}; m.dates.forEach(function (d, i) { m.dayIndexByDate[d] = i; });
  m.col = function (f) { return D.map(function (r) { return r[f]; }); };
  m.known = function (f) { return D.some(function (r) { return r[f] != null; }); };
  // the first of these fields that has data, or undefined
  m.first = function (fields) { return fields.filter(m.known)[0]; };
  // value per day per tool, measured and estimated
  m.measuredValue = function (k, i) { return (D[i].value || {})[k] || 0; };
  m.estimatedValue = function (k, i) { return (D[i].valueEst || {})[k] || 0; };
  m.totalValueForDay = function (i) { return sum(m.TOK.map(function (t) { return m.measuredValue(t.key, i) + m.estimatedValue(t.key, i); })); };
  // both day series of one tool; a chart decides when it shows the estimated one
  m.valueSeries = function (k) { return { measured: D.map(function (_, i) { return m.measuredValue(k, i); }), estimated: D.map(function (_, i) { return m.estimatedValue(k, i); }) }; };
  m.hasValue = m.TOK.length > 0 && D.some(function (_, i) { return m.totalValueForDay(i) > 0; });
  // the eras that lie in the window: each era's own fields, its first and last day index (i0, i1) and its number n (from 1)
  m.eras = ((DATA.timeline || {}).eras || []).map(function (e) { return Object.assign({}, e, { i0: m.dayIndexByDate[e.start], i1: m.dayIndexByDate[e.end] }); })
    .filter(function (e) { return e.i0 != null && e.i1 != null; });
  m.eras.forEach(function (e, k) { e.n = k + 1; });
  // weeks as lists of day indexes: the ISO weeks of DATA.weekly when present, else 7-day buckets
  var WK = (DATA.weekly || []).filter(function (w) { return w && w.weekStart; });
  m.weeks = [];
  if (WK.length) WK.forEach(function (w) {
    var idx = [];
    for (var k = 0; k < 7; k++) { var i = m.dayIndexByDate[F.addDays(w.weekStart, k)]; if (i != null) idx.push(i); }
    if (idx.length) m.weeks.push({ idx: idx, start: m.dates[idx[0]] });
  });
  else for (var i = 0; i < m.N; i += 7) { var ix = []; for (var k = i; k < Math.min(m.N, i + 7); k++) ix.push(k); m.weeks.push({ idx: ix, start: m.dates[i] }); }
  m.weekSum = function (fn) { return m.weeks.map(function (w) { return sum(w.idx.map(fn)); }); };
  return m;
}

global.AWC = { S: S, sum: sum, F: F, paint: paint, hatch: hatch, hatchCss: hatchCss, model: model, rowRatio: rowRatio };
})(window);
