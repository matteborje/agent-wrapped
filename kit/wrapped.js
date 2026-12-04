/* agent-wrapped kit: generic helpers for a Wrapped page. No data, no names, no network.
   Exposes window.AW. A page script calls AW.start('aw') first and AW.renderAll() last.
   Plain ES5-style JavaScript so it runs in any browser and any chat frame. */
(function (global) {
'use strict';
var AW = {};
var NS = 'http://www.w3.org/2000/svg';
var root = document.documentElement;
var RT = null, TT = null, DEFS = null;

/* ------------------------------------------------------------ theme
   Host mode: the host sets --background on :root; the page paints no background.
   Standalone: html.sa turns on the fallback colours. html.lt / html.dk choose palette steps
   from the luminance of the real page background, so a light host gets light steps. */
function toRGB(str) {
  if (!str) return null;
  var c = document.createElement('canvas'); c.width = c.height = 1;
  var x = c.getContext('2d');
  x.fillStyle = '#010203'; x.fillStyle = str;
  if (x.fillStyle === '#010203' && str.replace(/\s/g, '') !== '#010203') return null;
  x.clearRect(0, 0, 1, 1); x.fillRect(0, 0, 1, 1);
  var p = x.getImageData(0, 0, 1, 1).data;
  if (p[3] < 8) return null;
  return [p[0], p[1], p[2]];
}
function lum(rgb) {
  var f = function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}
var probe = null;
function applyTheme() {
  var hostBg = getComputedStyle(root).getPropertyValue('--background').trim();
  var sa = !hostBg;
  if (root.classList.contains('sa') !== sa) root.classList.toggle('sa', sa);
  var rgb = null;
  if (!sa) {
    rgb = toRGB(getComputedStyle(probe).backgroundColor) || toRGB(getComputedStyle(root).backgroundColor) || toRGB(getComputedStyle(document.body).backgroundColor);
    if (!rgb) { var fg = toRGB(getComputedStyle(probe).color); if (fg) rgb = lum(fg) > 0.4 ? [21, 21, 20] : [251, 251, 249]; }
  }
  if (!rgb) rgb = toRGB(getComputedStyle(root).getPropertyValue('--fb-bg').trim()) || [21, 21, 20];
  var dark = lum(rgb) < 0.2;
  var want = dark ? 'dk' : 'lt', other = dark ? 'lt' : 'dk';
  if (!root.classList.contains(want) || root.classList.contains(other)) { root.classList.remove(other); root.classList.add(want); }
}
AW.isDark = function () { return root.classList.contains('dk'); };

/* ------------------------------------------------------------ DOM */
function H(tag, attrs, kids) {
  var e = document.createElement(tag);
  if (attrs) for (var k in attrs) {
    var v = attrs[k]; if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v; else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v); else e.setAttribute(k, v);
  }
  if (kids) kids.forEach(function (c) { if (c == null) return; e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  return e;
}
function S(tag, attrs, parent) {
  var e = document.createElementNS(NS, tag);
  if (attrs) for (var k in attrs) { var v = attrs[k]; if (v == null) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
  if (parent) parent.appendChild(e);
  return e;
}
AW.H = H; AW.S = S;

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
  signed: function (v) { return v == null ? '–' : (v >= 0 ? '+' : '−') + nf.format(Math.abs(Math.round(v))); },
  // dates are 'YYYY-MM-DD' strings in the person's time zone; handled as UTC so nothing shifts
  dp: function (s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); },
  d: function (s) { var d = F.dp(s); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; },
  dy: function (s) { var d = F.dp(s); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); },
  dw: function (s) { var d = F.dp(s); return WD[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; },
  wd: function (s) { return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][F.dp(s).getUTCDay()]; },
  range: function (a, b) { var x = F.dp(a), y = F.dp(b); return (x.getUTCMonth() === y.getUTCMonth() && x.getUTCFullYear() === y.getUTCFullYear() ? String(x.getUTCDate()) : F.d(a)) + ' – ' + F.d(b); },
  addDays: function (s, n) { var d = F.dp(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
  cap: function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; },
  MON: MON
};
AW.F = F;
AW.sum = function (a) { return a.reduce(function (s, v) { return s + (v || 0); }, 0); };
AW.has = function (v) { return v != null && !(Array.isArray(v) && !v.length); };
function argmax(a) { var b = 0; for (var i = 1; i < a.length; i++) if ((a[i] || 0) > (a[b] || 0)) b = i; return b; }
function nice(v) {
  if (!(v > 0)) return 1;
  var e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e;
  var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (var i = 0; i < steps.length; i++) if (f <= steps[i] + 1e-9) return steps[i] * e;
  return 10 * e;
}
AW.nice = nice;
var MCANVAS = document.createElement('canvas').getContext('2d'), FFAM = null;
function tw(text, size, weight) { if (!FFAM) FFAM = getComputedStyle(RT).fontFamily; MCANVAS.font = (weight || 400) + ' ' + size + 'px ' + FFAM; return MCANVAS.measureText(text).width; }
function barPath(x, y, w, h, r) {
  if (h <= 0 || w <= 0) return '';
  r = Math.max(0, Math.min(r, w / 2, h));
  return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
}
function paint(c, extra) { var o = {}; if (/^url\(/.test(c)) { o.fill = c; if (extra) o.style = extra; } else o.style = 'fill:' + c + (extra ? ';' + extra : ''); return o; }
function PA(base, c, extra) { var p = paint(c, extra); for (var k in p) base[k] = p[k]; return base; }

/* ------------------------------------------------------------ colour
   Colour follows the entity: register each tool / model family once, use the same slot everywhere. */
var SLOTS = {};
AW.slot = function (key, n) { SLOTS[key] = n; };
AW.c = function (key) { var n = SLOTS[key]; return n ? 'var(--s' + n + ')' : 'var(--gm)'; };
var HATCH = {};
// Estimated values: a hatch in the entity's colour. Returns a paint for SVG fill.
AW.hatch = function (color) {
  if (HATCH[color]) return HATCH[color];
  var id = 'aw-h' + Object.keys(HATCH).length;
  var p = S('pattern', { id: id, patternUnits: 'userSpaceOnUse', width: 5, height: 5, patternTransform: 'rotate(45)' }, DEFS);
  S('rect', { width: 5, height: 5, style: 'fill:' + color + ';opacity:.22' }, p);
  S('line', { x1: 1, y1: 0, x2: 1, y2: 5, style: 'stroke:' + color + ';stroke-width:1.4;opacity:.9' }, p);
  return (HATCH[color] = 'url(#' + id + ')');
};

/* ------------------------------------------------------------ tooltip */
function tipShow(spec, cx, cy) {
  var kids = [];
  if (spec.t1) kids.push(H('div', { class: 't1', text: spec.t1 }));
  if (spec.t2) kids.push(H('div', { class: 't2', text: spec.t2 }));
  if (spec.rows && spec.rows.length) {
    var g = H('div', { class: 'rows' });
    spec.rows.forEach(function (r) {
      var key = H('i');
      if (r.c) {
        if (r.k === 'hatch') key.style.background = 'repeating-linear-gradient(90deg,' + r.c + ' 0 2px,transparent 2px 4px)'; else key.style.background = r.c;
        if (r.k === 'rect' || r.k === 'hatch') { key.style.height = '8px'; key.style.width = '8px'; key.style.borderRadius = '2px'; }
      }
      g.appendChild(key); g.appendChild(H('b', { text: r.v })); g.appendChild(H('span', { text: r.l }));
    });
    kids.push(g);
  }
  if (spec.evs && spec.evs.length) {
    var ev = H('div', { class: 'evs' });
    spec.evs.forEach(function (e) {
      ev.appendChild(H('div', { class: 'ev' }, [e.h ? H('div', { class: 'eh', text: e.h }) : null, e.t ? H('div', { class: 'et', text: e.t }) : null, e.d ? H('div', { class: 'edd', text: e.d }) : null]));
    });
    kids.push(ev);
  }
  if (spec.note) kids.push(H('div', { class: 'note', text: spec.note }));
  TT.replaceChildren.apply(TT, kids);
  TT.classList.add('on'); TT.setAttribute('aria-hidden', 'false');
  var vw = document.documentElement.clientWidth, vh = window.innerHeight;
  var r = TT.getBoundingClientRect();
  var x = cx + 14, y = cy + 14;
  if (x + r.width > vw - 6) x = Math.max(6, cx - r.width - 14);
  if (y + r.height > vh - 6) y = Math.max(6, cy - r.height - 14);
  TT.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
}
function tipHide() { TT.classList.remove('on'); TT.setAttribute('aria-hidden', 'true'); }
function tipAt(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 40)]; }
var HIDES = new Map();
function hideAllTips() { tipHide(); HIDES.forEach(function (f) { f(); }); }
// A touch tap fires pointerdown, then pointerleave at once and often no pointermove:
// show on pointerdown, and let only mouse and pen hover show and hide.
function bindTip(el, show, hide, touchMove) {
  el.addEventListener('pointerdown', show);
  el.addEventListener('pointermove', function (e) { if (touchMove || e.pointerType !== 'touch') show(e); });
  el.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'touch') (hide || tipHide)(); });
}
AW.tip = { show: tipShow, hide: tipHide, bind: bindTip, at: tipAt };
// Bind a fixed tooltip spec to an element.
AW.tipOn = function (el, spec) { bindTip(el, function (ev) { var p = ev && ev.clientX != null ? [ev.clientX, ev.clientY] : tipAt(el); tipShow(typeof spec === 'function' ? spec() : spec, p[0], p[1]); }, tipHide); };

/* ------------------------------------------------------------ start / render loop */
var RENDERERS = [];
AW.start = function (id) {
  RT = document.getElementById(id || 'aw');
  probe = H('div');
  probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;background-color:var(--background);color:var(--foreground)';
  RT.appendChild(probe);
  applyTheme();
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}
  var queued = false;
  new MutationObserver(function () {
    if (queued) return; queued = true;
    requestAnimationFrame(function () { queued = false; applyTheme(); });
  }).observe(root, { attributes: true, attributeFilter: ['style', 'class', 'data-theme', 'data-appearance'] });
  if (document.head) new MutationObserver(function () { applyTheme(); }).observe(document.head, { childList: true, subtree: true, characterData: true });
  var defsSvg = S('svg', { width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' });
  DEFS = S('defs', null, defsSvg);
  RT.appendChild(defsSvg);
  TT = H('div', { class: 'tt', role: 'tooltip', 'aria-hidden': 'true' });
  RT.appendChild(TT);
  document.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch' && !(e.target.closest && e.target.closest('.plot,.bl,.split,.trk,.meter'))) hideAllTips(); }, true);
  document.addEventListener('scroll', hideAllTips, { passive: true });
  return RT;
};
// Width of a chart host, measured with its old chart hidden: a stale, wider SVG must not hold the box open.
function hostWidth(el) {
  var kids = Array.prototype.slice.call(el.children), prev = kids.map(function (k) { return k.style.display; });
  kids.forEach(function (k) { k.style.display = 'none'; });
  var w = el.clientWidth;
  kids.forEach(function (k, i) { k.style.display = prev[i]; });
  return w;
}
AW.hostWidth = hostWidth;
var WATCH = [], RO = null, rerunQueued = false;
// Re-render every chart whose host width changed. Runs on the next animation frame, with a timer as a fallback:
// background tabs and some embedded frames do not run animation frames, and a chart must never stay at a stale width.
function rerun() {
  if (rerunQueued) return;
  rerunQueued = true;
  var done = false;
  var go = function () { if (done) return; done = true; rerunQueued = false; RENDERERS.forEach(function (r) { r(false); }); };
  requestAnimationFrame(go);
  setTimeout(go, 120);
}
// fn(force) draws into el. Registered hosts are watched for size changes after AW.renderAll().
function addRenderer(el, fn) {
  RENDERERS.push(fn);
  if (el) { WATCH.push(el); if (RO) RO.observe(el); }
}
AW.onRender = function (fn, el) { addRenderer(el || null, fn); };
AW.renderAll = function () {
  RENDERERS.forEach(function (r) { r(true); });
  window.addEventListener('resize', rerun);
  if (window.ResizeObserver) {
    RO = new ResizeObserver(rerun);
    RO.observe(RT);
    WATCH.forEach(function (el) { RO.observe(el); });
  }
};

/* ------------------------------------------------------------ page scaffold */
// The top of the page: title, lede and meta in the main column, and the story player beside it.
// o.story: {data, options} plays the same scenes as the video (kit/video.js). Leave it out for no player.
var MAIN = null;
AW.header = function (o) {
  var h = H('header', null, [H('div', { class: 'eyebrow', text: o.eyebrow }), H('h1', { text: o.title }), o.lede ? H('p', { class: 'lede', text: o.lede }) : null, o.meta ? H('p', { class: 'meta', text: o.meta }) : null]);
  MAIN = H('div', { class: 'main' }, [h]);
  var top = H('div', { class: 'top' }, [MAIN]);
  RT.insertBefore(top, TT);
  if (o.story && global.AWV) {
    var host = H('div', { class: 'story' });
    top.classList.add('has-story');
    top.appendChild(host);
    try {
      var pl = global.AWV.player(host, o.story.data, { story: o.story.options || {} });
      host.appendChild(H('div', { class: 'cap', text: 'Your story, ' + Math.round(pl.stage.duration) + ' seconds. Tap the right side for the next scene, the left side to go back.' }));
    } catch (e) { top.classList.remove('has-story'); host.remove(); if (global.console) console.warn('story player left out: ' + e.message); }
  }
  return h;
};
// The main column of the top block: the hero goes here, next to the story player.
AW.main = function () { return MAIN || RT; };
// A numbered section. Returns the <section>. Pass num null for an unnumbered section.
// nav: a short label for the section bar (default: the title).
AW.section = function (num, title, lede, cls, nav) {
  var s = H('section', cls ? { class: cls } : null);
  if (num && title) { s.setAttribute('data-num', num); s.setAttribute('data-nav', nav || title); s.id = 'aw-' + num; }
  if (title) s.appendChild(H('h2', null, [num ? H('span', { class: 'num', text: num }) : null, num ? ' ' : null, title]));
  if (lede) s.appendChild(H('p', { class: 'sl', text: lede }));
  RT.insertBefore(s, TT);
  return s;
};
// The section bar: one link per numbered section. It sticks to the top while the page scrolls and marks
// the section in view. Call it after the last section and before AW.renderAll().
AW.nav = function () {
  var secs = Array.prototype.slice.call(RT.querySelectorAll('section[data-nav]'));
  if (secs.length < 3) return null;
  var nav = H('nav', { class: 'nav', 'aria-label': 'Sections' }), links = [], cur = -1;
  var calm = false; try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  secs.forEach(function (s) {
    var a = H('a', { href: '#' + s.id }, [H('span', { class: 'num', text: s.getAttribute('data-num') }), s.getAttribute('data-nav')]);
    a.addEventListener('click', function (ev) {
      ev.preventDefault();
      s.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      try { history.replaceState(null, '', '#' + s.id); } catch (e) {}
    });
    nav.appendChild(a); links.push(a);
  });
  RT.insertBefore(nav, secs[0]);
  var queued = false;
  function spy() {
    queued = false;
    var k = -1, line = nav.getBoundingClientRect().bottom + 24;
    secs.forEach(function (s, i) { if (s.getBoundingClientRect().top <= line) k = i; });
    if (k === cur) return;
    cur = k;
    links.forEach(function (a, i) { if (i === k) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    if (k >= 0) { var a = links[k]; nav.scrollLeft = Math.max(0, a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2); }
  }
  document.addEventListener('scroll', function () { if (!queued) { queued = true; requestAnimationFrame(spy); } }, { passive: true });
  spy();
  return nav;
};
// A segmented control: items [{label, title}], onPick(index). Returns the element; the first item starts selected.
AW.segmented = function (label, items, onPick) {
  var g = H('div', { class: 'segc', role: 'group', 'aria-label': label }), btns = [];
  items.forEach(function (it, i) {
    var b = H('button', { class: 'btn', type: 'button', 'aria-pressed': i === 0 ? 'true' : 'false', title: it.title || null, text: it.label });
    b.addEventListener('click', function () { btns.forEach(function (x, j) { x.setAttribute('aria-pressed', j === i ? 'true' : 'false'); }); onPick(i); });
    g.appendChild(b); btns.push(b);
  });
  return g;
};
AW.foot = function (text) { var p = H('p', { class: 'foot', text: text }); RT.insertBefore(p, TT); return p; };
AW.two = function (parent) { var d = H('div', { class: 'two' }); parent.appendChild(d); return d; };

function legend(items) {
  var l = H('div', { class: 'legend' });
  items.forEach(function (it) {
    var sw = H('i', { class: 'sw' + (it.k === 'line' ? ' ln' : it.k === 'dot' ? ' dot' : '') });
    if (it.k === 'hatch') sw.style.background = 'repeating-linear-gradient(45deg,' + it.c + ' 0 1.6px,transparent 1.6px 4px),color-mix(in oklab,' + it.c + ' 25%,transparent)';
    else if (it.k === 'ring') { sw.className = 'sw dot'; sw.style.border = '1.5px solid ' + it.c; }
    else sw.style.background = it.c;
    l.appendChild(H('span', null, [sw, it.n]));
  });
  return l;
}
AW.legend = legend;

/* A figure: title, subtitle, legend, plot, optional table toggle and note.
   o: {title, sub, legend:[{n,c,k}], note, table: () => ({head, rows}), render: (host, width) => void} */
AW.figure = function (parent, o) {
  var f = H('figure', { class: 'fig', style: { margin: '0 0 34px' } });
  var head = H('figcaption', { class: 'fig-h' });
  head.appendChild(H('div', null, [H('div', { class: 'fig-t', text: o.title }), o.sub ? H('div', { class: 'fig-s', text: o.sub }) : null]));
  var tools = H('div', { style: { display: 'flex', gap: '6px' } });
  head.appendChild(tools);
  f.appendChild(head);
  if (o.extraTop) f.appendChild(o.extraTop);
  if (o.legend) f.appendChild(legend(o.legend));
  var plot = H('div', { class: 'plot' });
  f.appendChild(plot);
  var note = null, tw_ = null;
  if (o.table) {
    var b = H('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Show table: ' + o.title, text: 'Table' });
    tools.appendChild(b);
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) {
        var t = o.table();
        var tb = H('table', { class: 'dt' });
        var th = H('thead'), tr = H('tr'); t.head.forEach(function (c) { tr.appendChild(H('th', { scope: 'col', text: c })); }); th.appendChild(tr); tb.appendChild(th);
        var bd = H('tbody'); t.rows.forEach(function (r) { var row = H('tr'); r.forEach(function (c) { row.appendChild(H('td', { text: c == null ? '–' : String(c) })); }); bd.appendChild(row); }); tb.appendChild(bd);
        tw_ = H('div', { class: 'tw' }, [tb]); f.insertBefore(tw_, note || null);
      } else if (tw_) { tw_.remove(); tw_ = null; }
    });
  }
  if (o.note) { note = H('div', { class: 'fig-n', text: o.note }); f.appendChild(note); }
  parent.appendChild(f);
  var draw = null;
  if (o.render) {
    var last = -1;
    draw = function (force) { var w = hostWidth(plot); if (!w || (w === last && !force)) return; last = w; plot.replaceChildren(); o.render(plot, w); };
    addRenderer(plot, draw);
  }
  // redraw(): draw the chart again after its data or range changed
  return { fig: f, plot: plot, tools: tools, note: note, redraw: function () { hideAllTips(); if (draw) draw(true); } };
};

/* ------------------------------------------------------------ tiles */
// Hero: one lead tile (big number) and three supporting tiles, each with an optional sparkline.
// tiles: [{lab, val, sub, spark:[numbers], kind:'Estimated'|null, lead:bool}]
AW.hero = function (parent, tiles) {
  var host = H('div', { class: 'tiles hero' });
  parent.appendChild(host);
  tiles.forEach(function (t) {
    var el = H('div', { class: 'tile' + (t.lead ? ' lead' : '') });
    el.appendChild(H('div', { class: 'lab', text: t.lab }));
    el.appendChild(H('div', { class: 'val', text: t.val }));
    if (t.sub) el.appendChild(H('div', { class: 'sub', text: t.sub }));
    if (t.spark && t.spark.length > 1) {
      var holder = H('div', { class: 'sp', 'aria-hidden': 'true' });
      el.appendChild(holder);
      var lastW = -1;
      addRenderer(holder, function (force) {
        var w = hostWidth(holder); if (!w) { holder.replaceChildren(); lastW = 0; return; }
        if (w === lastW && !force) return;
        lastW = w; holder.replaceChildren();
        var v = t.spark, hh = t.lead ? 40 : 26, mx = Math.max.apply(null, v.map(function (x) { return x || 0; })) || 1;
        var svg = S('svg', { class: 'spark', width: w, height: hh, viewBox: '0 0 ' + w + ' ' + hh });
        var pts = v.map(function (y, i) { return [(i / (v.length - 1)) * (w - 5) + 1, hh - 2 - ((y || 0) / mx) * (hh - 6)]; });
        S('path', { d: 'M' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join('L'), style: 'fill:none;stroke:var(--gm);stroke-width:1.5;stroke-linejoin:round' }, svg);
        var lp = pts[pts.length - 1];
        S('circle', { cx: lp[0], cy: lp[1], r: 3, style: 'fill:var(--s1);stroke:var(--tile);stroke-width:1.5' }, svg);
        holder.appendChild(svg);
      });
    }
    if (t.kind) el.appendChild(H('div', { class: 'kind est' }, [H('i'), t.kind]));
    host.appendChild(el);
  });
  return host;
};
// A row of plain tiles: items [{lab, val | [val, unit], sub, kind}]
AW.tiles = function (parent, items, cls) {
  var row = H('div', { class: 'tiles' + (cls ? ' ' + cls : ''), style: { marginBottom: '34px' } });
  items.forEach(function (u) {
    var t = H('div', { class: 'tile' }, [H('div', { class: 'lab', text: u.lab }), Array.isArray(u.val) ? H('div', { class: 'val' }, [u.val[0], H('small', { text: u.val[1] })]) : H('div', { class: 'val', text: u.val }), H('div', { class: 'sub', text: u.sub || '' })]);
    if (u.kind) t.appendChild(H('div', { class: 'kind est' }, [H('i'), u.kind]));
    row.appendChild(t);
  });
  parent.appendChild(row);
  return row;
};
// Key figures: a quieter row of big numbers. items [{lab, val, sub}]
AW.keyFigs = function (parent, items) {
  var k = H('div', { class: 'kf' });
  items.forEach(function (it) { k.appendChild(H('div', null, [H('div', { class: 'kl', text: it.lab }), H('div', { class: 'kv', text: it.val }), H('div', { class: 'ks', text: it.sub || '' })])); });
  parent.appendChild(k);
  return k;
};
// Award cards: items [{big, title, text}]
AW.cards = function (parent, items) {
  var g = H('div', { class: 'cards' });
  items.forEach(function (a) { g.appendChild(H('div', { class: 'card' }, [H('div', { class: 'bn', text: a.big }), H('div', { class: 'ct', text: a.title }), H('div', { class: 'cx', text: a.text })])); });
  parent.appendChild(g);
  return g;
};
AW.details = function (parent, title, body, open) {
  var d = H('details', open ? { open: '' } : null, [H('summary', { text: title }), H('div', null, [body])]);
  parent.appendChild(d);
  return d;
};
AW.list = function (items) { var ul = H('ul'); items.forEach(function (t) { ul.appendChild(typeof t === 'string' ? H('li', { text: t }) : H('li', null, t)); }); return ul; };

/* ------------------------------------------------------------ column chart
   o: {cats:[{l}], series:[{v:[...], c}], mode:'stack'|'group'|'pct', h, ref:{v,label}, yFmt, tip:(i)=>spec, aria, emptyLabel, barMax} */
AW.colChart = function (host, W, o) {
  var n = o.cats.length, L = 42, R = 6, T = 16, B = 24, Hp = o.h, Ht = T + Hp + B;
  var band = (W - L - R) / n;
  var mode = o.mode || 'stack';
  var series = o.series;
  var totals = o.cats.map(function (_, i) { return series.reduce(function (s, se) { return s + Math.max(0, se.v[i] || 0); }, 0); });
  var max = mode === 'pct' ? 1 : nice((mode === 'group' ? Math.max.apply(null, series.map(function (se) { return Math.max.apply(null, se.v.map(function (x) { return x || 0; })); })) : Math.max.apply(null, totals)) * 1.04);
  if (o.ref && mode !== 'pct') max = Math.max(max, nice(o.ref.v * 1.1));
  if (o.max) max = o.max;
  var Y = function (v) { return T + Hp - (v / max) * Hp; };
  var svg = S('svg', { width: W, height: Ht, viewBox: '0 0 ' + W + ' ' + Ht, role: 'img', 'aria-label': o.aria || '' });
  var ticks = mode === 'pct' ? [0, .5, 1] : [0, max / 2, max];
  ticks.forEach(function (t) {
    var y = Math.round(Y(t)) + .5;
    S('line', { x1: L, x2: W - R, y1: y, y2: y, class: t === 0 ? 'ax' : 'gl' }, svg);
    S('text', { x: L - 6, y: y + 3.5, 'text-anchor': 'end', class: 'tk', text: mode === 'pct' ? F.pct(t) : (o.yFmt || F.short)(t) }, svg);
  });
  var cols = [];
  for (var i = 0; i < n; i++) {
    var g = S('g', { class: 'col' }, svg);
    cols.push(g);
    var x0 = L + i * band;
    if (mode === 'group') {
      var k = series.length, gap = 2, bw = Math.min(o.barMax || 24, (band * 0.8 - gap * (k - 1)) / k);
      var sx = x0 + (band - (k * bw + (k - 1) * gap)) / 2;
      series.forEach(function (se, j) {
        var v = se.v[i] || 0, y = Y(v);
        S('path', PA({ d: barPath(sx + j * (bw + gap), y, bw, T + Hp - y, 4) }, se.c), g);
      });
    } else {
      var bw2 = Math.min(o.barMax || 24, band * 0.66), bx = x0 + (band - bw2) / 2, acc = 0, tot = totals[i] || 1;
      var segs = [];
      series.forEach(function (se) { var v = se.v[i] || 0; if (mode === 'pct') v = v / tot; if (v > 0) segs.push({ v: v, c: se.c }); });
      segs.forEach(function (sg, j) {
        var yb = Y(acc), yt = Y(acc + sg.v); acc += sg.v;
        var hh = yb - yt - (j > 0 ? 2 : 0);
        if (hh < 0.6) return;
        var top = j === segs.length - 1;
        S('path', PA({ d: top ? barPath(bx, yt, bw2, hh, 4) : 'M' + bx + ',' + yt + 'h' + bw2 + 'v' + hh + 'h' + (-bw2) + 'Z' }, sg.c), g);
      });
      if (o.emptyLabel && !totals[i]) S('text', { x: x0 + band / 2, y: T + Hp - 6, 'text-anchor': 'middle', class: 'pk', text: o.emptyLabel }, g);
    }
  }
  if (o.ref) {
    var yr = Math.round(Y(o.ref.v)) + .5;
    S('line', { x1: L, x2: W - R, y1: yr, y2: yr, style: 'stroke:var(--ink);stroke-opacity:.5;stroke-width:1;stroke-dasharray:4 3' }, svg);
    S('text', { x: L + 4, y: yr - 5, 'text-anchor': 'start', class: 'pk', style: 'paint-order:stroke;stroke:var(--bg);stroke-width:3px;stroke-linejoin:round', text: o.ref.label }, svg);
  }
  var lw = Math.max.apply(null, o.cats.map(function (c) { return tw(c.l, 10.5); })) + 5;
  var every = Math.max(1, Math.ceil(lw / band));
  o.cats.forEach(function (c, i) {
    if ((n - 1 - i) % every) return;
    S('text', { x: L + (i + .5) * band, y: T + Hp + 15, 'text-anchor': 'middle', class: 'tk', text: c.l }, svg);
  });
  var hits = [], cur = n - 1;
  function onCol(i, ev) {
    cur = i; svg.classList.add('dimmed'); cols.forEach(function (g, j) { g.classList.toggle('on', j === i); });
    var p = ev && ev.clientX != null ? [ev.clientX, ev.clientY] : tipAt(hits[i]);
    tipShow(o.tip(i), p[0], p[1]);
  }
  var off = function () { svg.classList.remove('dimmed'); tipHide(); };
  HIDES.set(host, function () { svg.classList.remove('dimmed'); });
  o.cats.forEach(function (c, i) {
    var r = S('rect', { x: L + i * band, y: T - 6, width: band, height: Hp + 6 + B, class: 'hit' }, svg);
    hits.push(r);
    bindTip(r, function (ev) { onCol(i, ev); }, off);
  });
  host.tabIndex = 0;
  host.setAttribute('aria-label', (o.aria || '') + '. Use the left and right arrow keys to move between columns, Escape to hide the details.');
  host.onkeydown = function (ev) {
    if (ev.key === 'Escape') { off(); return; }
    if (!/^(ArrowLeft|ArrowRight|Home|End)$/.test(ev.key)) return;
    ev.preventDefault();
    onCol(ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, cur + (ev.key === 'ArrowLeft' ? -1 : 1))));
  };
  host.onfocus = function () { onCol(cur); };
  host.onblur = off;
  host.appendChild(svg);
};

/* ------------------------------------------------------------ the timeline: aligned small multiples on one day axis
   cfg: {dates:[...], aria, eras:[{i0,i1,n,short}], ticks:[dates], snap:[day indexes], say:(i)=>string, tip:(i, zone)=>spec,
         panels:[
           {type:'eras', h, eras}
           {type:'lanes', title, lanes:[{k,label}], groups:[{i, lane, w, items}], laneH, h}
           {type:'bars', title, v, c, h, peak, fmt, max}
           {type:'stack', title, layers:[{v, fill, op, c}], legend, h, peak, fmt, fmtT, annot:{i0,i1,t,ts}}
           {type:'line'|'step', title, v, c, h, peak, fmt, max}
           {type:'marks', title, items:[{i, filled}], h}
         ]} */
AW.dailyPanels = function (host, W, cfg) {
  var DATES = cfg.dates, IDX = {}; DATES.forEach(function (d, i) { IDX[d] = i; });
  var narrow = W < 540, L = narrow ? 52 : 70, R = 6;
  var n = DATES.length, step = (W - L - R) / n;
  var X = function (i) { return L + (i + .5) * step; };
  var y = 0, lay = [];
  cfg.panels.forEach(function (p) {
    var head = p.title ? (p.legend && narrow ? 38 : 20) : 0;
    lay.push({ p: p, y0: y, top: y + head, h: p.h });
    y += head + p.h + (p.gap == null ? 14 : p.gap);
  });
  var bottom = y - 14, axisY = bottom + 4, Ht = axisY + 18;
  var svg = S('svg', { width: W, height: Ht, viewBox: '0 0 ' + W + ' ' + Ht, role: 'img', 'aria-label': cfg.aria });
  var first = lay.find(function (l) { return l.p.type !== 'eras'; });
  var shadeTop = first ? first.top : 0;
  if (cfg.eras) cfg.eras.forEach(function (e, k) {
    var x1 = X(e.i0) - step / 2, x2 = X(e.i1) + step / 2;
    if (k % 2 === 1) S('rect', { x: x1, y: shadeTop, width: x2 - x1, height: bottom - shadeTop, style: 'fill:var(--ink);opacity:.035' }, svg);
  });
  lay.forEach(function (l) {
    var p = l.p;
    if (p.title) {
      S('text', { x: 0, y: l.y0 + 12, class: 'pt', text: p.title }, svg);
      if (p.legend) {
        var ly = narrow ? l.y0 + 27 : l.y0 + 12, lx;
        if (narrow) {
          lx = 0;
          p.legend.forEach(function (it) { S('rect', PA({ x: lx, y: ly - 8, width: 9, height: 9, rx: 2 }, it.c), svg); lx += 13; S('text', { x: lx, y: ly, text: it.n }, svg); lx += tw(it.n, 10.5) + 12; });
        } else {
          lx = W - R;
          p.legend.slice().reverse().forEach(function (it) { lx -= tw(it.n, 10.5); S('text', { x: lx, y: ly, text: it.n }, svg); lx -= 13; S('rect', PA({ x: lx, y: ly - 8, width: 9, height: 9, rx: 2 }, it.c), svg); lx -= 14; });
        }
      }
    }
    if (p.type === 'eras') {
      p.eras.forEach(function (e, k) {
        var x1 = X(e.i0) - step / 2 + 1, x2 = X(e.i1) + step / 2 - 1, w = x2 - x1;
        S('rect', { x: x1, y: l.top, width: w, height: p.h, rx: 5, style: 'fill:var(--ink);opacity:' + (k % 2 ? .11 : .07) }, svg);
        var full = e.n + '  ' + (e.short || ''), short = String(e.n);
        var txt = tw(full, 10.5, 600) + 14 < w ? full : short;
        S('text', { x: x1 + (txt === short ? w / 2 : 8), y: l.top + p.h / 2 + 3.5, 'text-anchor': txt === short ? 'middle' : 'start', class: 'el', text: txt }, svg);
      });
      return;
    }
    if (p.type === 'lanes') {
      p.lanes.forEach(function (ln, k) {
        var cy = l.top + k * p.laneH + p.laneH / 2;
        S('line', { x1: L, x2: W - R, y1: Math.round(cy) + .5, y2: Math.round(cy) + .5, class: 'gl' }, svg);
        S('text', { x: L - 8, y: cy + 3.5, 'text-anchor': 'end', text: ln.label }, svg);
      });
      p.groups.forEach(function (gr) {
        var k = p.lanes.findIndex(function (ln) { return ln.k === gr.lane; });
        if (k < 0) return;
        var cy = l.top + k * p.laneH + p.laneH / 2, cx = X(gr.i);
        var r = gr.w >= 3 ? 5 : gr.w === 2 ? 4 : 3;
        if (gr.items.length > 1) S('circle', { cx: cx, cy: cy, r: r + 2.5, style: 'fill:none;stroke:var(--ink);stroke-width:1;opacity:.55' }, svg);
        S('circle', { cx: cx, cy: cy, r: r, style: 'fill:var(--ink);stroke:var(--bg);stroke-width:1.5;paint-order:stroke;opacity:' + (gr.w >= 3 ? 1 : gr.w === 2 ? .78 : .55) }, svg);
      });
      return;
    }
    if (p.type === 'marks') {
      var cy = l.top + p.h / 2;
      S('line', { x1: L, x2: W - R, y1: Math.round(cy) + .5, y2: Math.round(cy) + .5, class: 'gl' }, svg);
      p.items.forEach(function (m) {
        S('circle', { cx: X(m.i), cy: cy, r: 4.5, style: m.filled ? 'fill:var(--ink);stroke:var(--bg);stroke-width:1.5;paint-order:stroke' : 'fill:var(--bg);stroke:var(--ink);stroke-width:1.5' }, svg);
      });
      return;
    }
    var vals = p.type === 'stack' ? p.layers[0].v.map(function (_, i) { return p.layers.reduce(function (s, la) { return s + (la.v[i] || 0); }, 0); }) : p.v;
    var vmax = Math.max.apply(null, vals.map(function (v) { return v || 0; }));
    var pIdx = argmax(vals), pLab = p.peak ? (p.fmt || F.int)(vals[pIdx]) + ' · ' + F.d(DATES[pIdx]) : '';
    var pW = p.peak ? tw(pLab, 10.5, 550) : 0, pRight = p.peak && X(pIdx) + pW / 2 > W - R - 2;
    var max = p.max || nice(vmax * (p.peak && !pRight ? 1.2 : 1.04));
    var Y = function (v) { return l.top + p.h - (v / max) * p.h; };
    l.Y = Y; l.vals = vals;
    var tks = p.h < 50 ? [0, max] : [0, max / 2, max];
    tks.forEach(function (t) {
      var yy = Math.round(Y(t)) + .5;
      S('line', { x1: L, x2: W - R, y1: yy, y2: yy, class: t === 0 ? 'ax' : 'gl' }, svg);
      S('text', { x: L - 8, y: yy + 3.5, 'text-anchor': 'end', class: 'tk', text: (p.fmtT || p.fmt || F.short)(t) }, svg);
    });
    if (p.type === 'bars') {
      var gapb = step >= 5 ? 2 : 1, bw = Math.max(1, Math.min(24, step - gapb));
      vals.forEach(function (v, i) { if (!v) return; var yy = Y(v); S('path', { d: barPath(X(i) - bw / 2, yy, bw, l.top + p.h - yy, 4), style: 'fill:' + p.c }, svg); });
    } else if (p.type === 'stack') {
      var acc = vals.map(function () { return 0; });
      p.layers.forEach(function (la) {
        var lo = acc.slice(), hi = acc.map(function (a, i) { return a + (la.v[i] || 0); });
        var pts = [], i;
        for (i = 0; i < n; i++) pts.push(X(i).toFixed(1) + ',' + Y(hi[i]).toFixed(1));
        for (i = n - 1; i >= 0; i--) pts.push(X(i).toFixed(1) + ',' + Y(lo[i]).toFixed(1));
        S('polygon', PA({ points: pts.join(' ') }, la.fill, la.op != null ? 'fill-opacity:' + la.op : ''), svg);
        var d = '', pen = false;
        for (i = 0; i < n; i++) {
          var segOn = i < n - 1 && ((la.v[i] || 0) > 0 || (la.v[i + 1] || 0) > 0);
          var prevOn = i > 0 && ((la.v[i - 1] || 0) > 0 || (la.v[i] || 0) > 0);
          if (segOn || prevOn) { d += (prevOn && pen ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(hi[i]).toFixed(1); pen = true; } else pen = false;
        }
        if (d) S('path', { d: d, style: 'fill:none;stroke:' + la.c + ';stroke-width:2;stroke-linejoin:round;stroke-linecap:round' }, svg);
        acc = hi;
      });
      if (p.annot) {
        var ax1 = X(p.annot.i0) - step / 2, ax2 = X(p.annot.i1) + step / 2, ay = l.top + 10;
        S('path', { d: 'M' + ax1 + ',' + (ay + 4) + 'V' + ay + 'H' + ax2 + 'V' + (ay + 4), style: 'fill:none;stroke:var(--axis);stroke-width:1' }, svg);
        var at = tw(p.annot.t, 10.5) < ax2 - ax1 - 6 ? p.annot.t : p.annot.ts;
        if (tw(at, 10.5) < Math.max(ax2 - ax1 + 60, 80)) S('text', { x: Math.max(L + tw(at, 10.5) / 2, (ax1 + ax2) / 2), y: ay + 15, 'text-anchor': 'middle', class: 'pk', text: at }, svg);
      }
    } else if (p.type === 'line' || p.type === 'step') {
      var dd = '', area = '', i2;
      for (i2 = 0; i2 < n; i2++) {
        var v = vals[i2] || 0, xx = X(i2), yv = Y(v);
        if (p.type === 'step') {
          if (i2 === 0) dd += 'M' + (xx - step / 2).toFixed(1) + ',' + yv.toFixed(1);
          else dd += 'H' + (xx - step / 2).toFixed(1) + 'V' + yv.toFixed(1);
          if (i2 === n - 1) dd += 'H' + (xx + step / 2).toFixed(1);
        } else dd += (i2 ? 'L' : 'M') + xx.toFixed(1) + ',' + yv.toFixed(1);
      }
      if (p.type === 'line') area = dd + 'L' + X(n - 1).toFixed(1) + ',' + (l.top + p.h) + 'L' + X(0).toFixed(1) + ',' + (l.top + p.h) + 'Z';
      else area = dd + 'V' + (l.top + p.h) + 'H' + (X(0) - step / 2).toFixed(1) + 'Z';
      S('path', { d: area, style: 'fill:' + p.c + ';fill-opacity:.09;stroke:none' }, svg);
      S('path', { d: dd, style: 'fill:none;stroke:' + p.c + ';stroke-width:2;stroke-linejoin:round;stroke-linecap:round' }, svg);
    }
    if (p.peak) {
      var px = X(pIdx), pyv = Y(vals[pIdx]);
      if (pRight) S('text', { x: px - 7, y: pyv + 4, 'text-anchor': 'end', class: 'pk', text: pLab }, svg);
      else S('text', { x: Math.max(L + pW / 2, px), y: pyv - 6, 'text-anchor': 'middle', class: 'pk', text: pLab }, svg);
    }
    if (p.note) S('text', { x: L + 4, y: l.top + 11, class: 'pk', text: p.note }, svg);
  });
  (cfg.ticks || []).forEach(function (t) {
    var i = IDX[t]; if (i == null) return;
    S('line', { x1: X(i) - step / 2, x2: X(i) - step / 2, y1: bottom, y2: bottom + 4, class: 'ax' }, svg);
    S('text', { x: X(i) - step / 2, y: axisY + 12, 'text-anchor': 'middle', class: 'tk', text: F.d(t) }, svg);
  });
  if (step > 4.4) {
    S('text', { x: L, y: axisY + 12, 'text-anchor': 'start', class: 'tk', text: F.d(DATES[0]) }, svg);
    S('text', { x: W - R, y: axisY + 12, 'text-anchor': 'end', class: 'tk', text: F.d(DATES[n - 1]) }, svg);
  }
  // shared crosshair across every row
  var ch = S('g', { style: 'display:none;pointer-events:none' }, svg);
  var chl = S('line', { y1: shadeTop - 4, y2: bottom, style: 'stroke:var(--ink);stroke-width:1;opacity:.45' }, ch);
  var dots = lay.filter(function (l) { return l.Y; }).map(function (l) {
    return { l: l, c: S('circle', { r: 4, style: 'fill:' + (l.p.type === 'stack' ? 'var(--ink)' : l.p.c) + ';stroke:var(--bg);stroke-width:2' }, ch) };
  });
  var ov = S('rect', { x: 0, y: 0, width: W, height: axisY, class: 'hit' }, svg);
  var cur = n - 1;
  function zoneOf(py) {
    for (var k = 0; k < lay.length; k++) { var l = lay[k]; if (py >= l.y0 - 4 && py <= l.top + l.h + 6) return l.p.type; }
    return 'data';
  }
  function show(i, zone, cx, cy) {
    cur = i; ch.style.display = '';
    var x = X(i); chl.setAttribute('x1', x); chl.setAttribute('x2', x);
    dots.forEach(function (d) { d.c.setAttribute('cx', x); d.c.setAttribute('cy', d.l.Y(d.l.vals[i] || 0)); });
    tipShow(cfg.tip(i, zone), cx, cy);
  }
  function pick(ev) {
    var r = svg.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
    var zone = zoneOf(py);
    var i = Math.max(0, Math.min(n - 1, Math.floor((px - L) / step)));
    if ((zone === 'lanes' || zone === 'marks') && cfg.snap) {
      var f = (px - L) / step - .5, tol = Math.max(1.5, 10 / step), best = null;
      cfg.snap.forEach(function (gi) { var dd = Math.abs(gi - f); if (dd <= tol && (!best || dd < best.d)) best = { d: dd, i: gi }; });
      if (best) i = best.i; else zone = 'data';
    }
    show(i, zone, ev.clientX, ev.clientY);
  }
  var hideCh = function () { ch.style.display = 'none'; };
  HIDES.set(host, hideCh);
  bindTip(ov, pick, function () { hideCh(); tipHide(); }, true);
  var live = H('div', { class: 'sr', 'aria-live': 'polite' });
  host.setAttribute('tabindex', '0');
  host.setAttribute('aria-label', cfg.aria + '. Use the left and right arrow keys to move between days, Escape to hide the details.');
  host.onkeydown = function (ev) {
    if (ev.key === 'Escape') { hideCh(); tipHide(); return; }
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Home' && ev.key !== 'End') return;
    ev.preventDefault();
    cur = ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, cur + (ev.key === 'ArrowLeft' ? -1 : 1)));
    var r = svg.getBoundingClientRect();
    show(cur, 'data', r.left + X(cur), r.top + 40);
    if (cfg.say) live.textContent = cfg.say(cur);
  };
  host.onfocus = function () { var r = svg.getBoundingClientRect(); show(cur, 'data', r.left + X(cur), r.top + 40); };
  host.onblur = function () { hideCh(); tipHide(); };
  host.appendChild(svg);
  host.appendChild(live);
};

/* ------------------------------------------------------------ html bar list
   rows [{l, v, vt, x, sw, tip}], o {c, max} */
AW.barList = function (host, rows, o) {
  o = o || {};
  var max = o.max || Math.max.apply(null, rows.map(function (r) { return r.v; })) || 1;
  var g = H('div', { class: 'bl', role: 'list' });
  rows.forEach(function (r) {
    var lab = H('div', { class: 'l', title: r.l }, [r.sw ? H('i', { class: 'sw dot', style: { background: r.sw } }) : null, H('span', { text: r.l, style: { overflow: 'hidden', textOverflow: 'ellipsis' } })]);
    var b = H('div', { class: 'b' }, [H('i', { style: { width: Math.max(0.4, r.v / max * 100) + '%', background: r.c || o.c || 'var(--s1)' } })]);
    var v = H('div', { class: 'v' }, [H('b', { text: r.vt }), r.x ? ' ' + r.x : null]);
    var row = H('div', { class: 'row', role: 'listitem' }, [lab, b, v]);
    if (r.tip) { var on = function (ev) { var p = ev && ev.clientX != null ? [ev.clientX, ev.clientY] : tipAt(b); tipShow(r.tip, p[0], p[1]); }; [lab, b, v].forEach(function (el) { bindTip(el, on, tipHide); }); }
    g.appendChild(row);
  });
  host.appendChild(g);
  return g;
};
/* A part-to-whole bar: o {l, n, parts:[{name, v, vt, c}], height} */
AW.splitBar = function (host, o) {
  var t = AW.sum(o.parts.map(function (p) { return p.v; })) || 1;
  var w = H('div', { class: 'split' });
  w.appendChild(H('div', { class: 'sh' }, [H('b', { text: o.l }), H('span', { style: { color: 'var(--ink3)' }, text: o.n || '' })]));
  var bar = H('div', { class: 'bar', style: o.height ? { height: o.height + 'px' } : null });
  o.parts.forEach(function (p) { if (p.v > 0) bar.appendChild(H('i', { style: { width: (p.v / t * 100) + '%', background: p.c } })); });
  w.appendChild(bar);
  w.appendChild(H('div', { class: 'cap' }, o.parts.map(function (p) { return H('span', { text: p.name + ' ' + p.vt + ' · ' + F.pct(p.v / t) }); })));
  bindTip(bar, function (ev) { tipShow({ t1: o.l, rows: o.parts.map(function (p) { return { c: p.c, k: 'rect', v: p.vt, l: p.name + ', ' + F.pct(p.v / t, 1) }; }), note: o.n }, ev.clientX, ev.clientY); }, tipHide);
  host.appendChild(w);
  return w;
};
/* A meter: o {big, sub, label, share (0..1), left, right, tip, color} */
AW.meter = function (host, o) {
  var mt = H('div', { class: 'meter', style: { marginBottom: '12px' } });
  if (o.big) mt.appendChild(H('div', { class: 'big', text: o.big }));
  if (o.sub) mt.appendChild(H('div', { class: 'fig-s', text: o.sub }));
  if (o.label) mt.appendChild(H('div', { class: 'mc' }, [H('span', { text: o.label, style: { color: 'var(--ink)' } }), H('b', { text: F.pct(o.share, 1) })]));
  var trk = H('div', { class: 'trk', role: 'img', 'aria-label': (o.label || o.big || '') + ': ' + F.pct(o.share, 1) }, [H('i', { style: { width: Math.min(100, o.share * 100) + '%', background: o.color || 'var(--s1)' } })]);
  mt.appendChild(trk);
  if (o.left || o.right) mt.appendChild(H('div', { class: 'mc' }, [H('span', { text: o.left || '' }), H('span', { text: o.right || '' })]));
  if (o.tip) AW.tipOn(trk, o.tip);
  host.appendChild(mt);
  return mt;
};
/* Before/after table with a log-scale change bar. o {h1, h2, rows:[{m, a, b, ratio}], maxR} */
AW.ratioTable = function (host, o) {
  var maxR = o.maxR || 10;
  var t = H('table', { class: 'rtab' });
  t.appendChild(H('thead', null, [H('tr', null, [H('th', { text: 'Metric' }), H('th', { text: o.h1 }), H('th', { text: o.h2 }), H('th', { text: 'Change' })])]));
  var b = H('tbody');
  o.rows.forEach(function (r) {
    var up = r.ratio >= 1, w = r.ratio > 0 ? Math.min(1, Math.abs(Math.log(r.ratio)) / Math.log(maxR)) * 100 : 0;
    var lab = r.ratio === 0 ? 'stopped' : r.ratio == null ? '–' : (up ? (r.ratio >= 100 ? F.int(r.ratio) : F.dec(r.ratio, 1)) + '×' : '÷' + F.dec(1 / r.ratio, 1));
    var cell = H('td', { class: 'r' }, [H('div', { class: 'rb' }, [H('s', null, [w ? H('i', { class: up ? null : 'dn', style: { width: w + '%' } }) : null]), H('b', { text: lab })])]);
    b.appendChild(H('tr', null, [H('td', { class: 'm', text: r.m }), H('td', { class: 'n', text: r.a }), H('td', { class: 'n', text: r.b }), cell]));
  });
  t.appendChild(b);
  host.appendChild(H('div', { style: { overflowX: 'auto' } }, [t]));
};

/* ------------------------------------------------------------ heatmaps */
function qColor(t) {
  if (!(t > 0)) return 'var(--grid)';
  return 'var(--q' + Math.min(6, Math.max(1, Math.ceil(t * 6))) + ')';
}
AW.qColor = qColor;
AW.scaleLegend = function (labels) {
  var s = H('div', { class: 'scale' });
  labels.forEach(function (lb, k) { s.appendChild(H('i', { style: { background: k === 0 ? 'var(--grid)' : 'var(--q' + k + ')' } })); s.appendChild(H('span', { text: lb, style: { marginRight: '6px' } })); });
  return s;
};
/* Weekday x hour heatmap. o {m: 7x24, rows:['Mon'..], unit, total, title} */
AW.hourHeat = function (host, W, o) {
  var L = 32, R = 2, T = 4, cw = (W - L - R) / 24, chh = Math.min(15, Math.max(11, cw)), Ht = T + 7 * chh + 20;
  var svg = S('svg', { width: W, height: Ht, viewBox: '0 0 ' + W + ' ' + Ht, role: 'img', 'aria-label': o.title });
  var M = o.m, max = Math.max.apply(null, M.map(function (r) { return Math.max.apply(null, r); })) || 1;
  var g = Math.min(2, cw * 0.15);
  o.rows.forEach(function (rn, r) {
    S('text', { x: L - 6, y: T + r * chh + chh / 2 + 3.5, 'text-anchor': 'end', text: rn }, svg);
    for (var c = 0; c < 24; c++) {
      var v = M[r][c];
      var rect = S('rect', { x: L + c * cw + g / 2, y: T + r * chh + g / 2, width: cw - g, height: chh - g, rx: 2, class: 'cell', style: 'fill:' + qColor(v / max) }, svg);
      (function (rn, c, v, rect) {
        bindTip(rect, function (ev) { tipShow({ t1: rn + ' ' + String(c).padStart(2, '0') + ':00–' + String(c + 1).padStart(2, '0') + ':00', rows: [{ c: qColor(v / max), k: 'rect', v: F.int(v), l: o.unit }], note: o.total ? F.pct(v / o.total, 1) + ' of the total' : null }, ev.clientX, ev.clientY); }, tipHide);
      })(rn, c, v, rect);
    }
  });
  [0, 6, 12, 18].forEach(function (hh) { S('text', { x: L + hh * cw, y: T + 7 * chh + 13, 'text-anchor': 'start', class: 'tk', text: String(hh).padStart(2, '0') + ':00' }, svg); });
  S('path', { d: 'M' + (L + 1) + ',' + (T + 7 * chh + 3) + 'H' + (L + 6 * cw - 1), style: 'stroke:var(--ink);stroke-width:1.5;opacity:.5' }, svg);
  host.appendChild(svg);
};
/* Calendar heatmap, Monday-first columns. o {data:[[date, n]], bins:[1,..6 thresholds], title, unit} */
AW.calendar = function (host, W, o) {
  var data = o.data, bins = o.bins || [1, 5, 10, 20, 40, 80], start = F.dp(data[0][0]);
  var bin = function (v) { if (!v) return 0; var k = 0; for (var i = 0; i < bins.length; i++) if (v >= bins[i]) k = i + 1; return k; };
  var dow = (start.getUTCDay() + 6) % 7;
  var weeks = Math.ceil((dow + data.length) / 7);
  var L = 30, T = 16, cs = Math.min(17, (W - L - 2) / weeks), Ht = T + 7 * cs + 4;
  var svg = S('svg', { width: Math.min(W, L + weeks * cs + 2), height: Ht, role: 'img', 'aria-label': o.title });
  ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach(function (d, r) { if (d) S('text', { x: L - 6, y: T + r * cs + cs / 2 + 3.5, 'text-anchor': 'end', text: d }, svg); });
  var lastMonth = -1, lastCol = -9;
  data.forEach(function (row, k) {
    var pos = dow + k, c = Math.floor(pos / 7), r = pos % 7, d = F.dp(row[0]);
    if (d.getUTCMonth() !== lastMonth && c - lastCol >= 3) { S('text', { x: L + c * cs + 1, y: 10, class: 'tk', text: MON[d.getUTCMonth()] }, svg); lastMonth = d.getUTCMonth(); lastCol = c; }
    var b = bin(row[1]);
    var rect = S('rect', { x: L + c * cs + 1, y: T + r * cs + 1, width: cs - 2, height: cs - 2, rx: 2.5, class: 'cell', style: 'fill:' + (b ? 'var(--q' + b + ')' : 'var(--grid)') }, svg);
    bindTip(rect, function (ev) { tipShow({ t1: F.dw(row[0]) + ' ' + row[0].slice(0, 4), rows: [{ c: b ? 'var(--q' + b + ')' : 'var(--grid)', k: 'rect', v: F.int(row[1]), l: o.unit || 'contributions' }] }, ev.clientX, ev.clientY); }, tipHide);
  });
  host.appendChild(svg);
};
AW.calendarLegend = function (bins) {
  var lab = ['0'];
  for (var i = 0; i < bins.length; i++) lab.push(i === bins.length - 1 ? bins[i] + '+' : bins[i] + '–' + (bins[i + 1] - 1));
  return AW.scaleLegend(lab);
};

/* ------------------------------------------------------------ eras and the record day */
AW.eraList = function (eras) {
  var el = H('div', { class: 'eralist' });
  eras.forEach(function (e) { el.appendChild(H('span', null, [H('b', { text: String(e.n) }), e.name + ' (' + F.d(e.start) + ' – ' + F.d(e.end) + ')'])); });
  return el;
};
AW.eraRows = function (parent, eras) {
  eras.forEach(function (e) {
    parent.appendChild(H('div', { class: 'era' }, [H('div', { class: 'en', text: String(e.n) }), H('div', null, [
      H('div', { class: 'et', text: e.name }), H('div', { class: 'ed', text: e.meta || (F.d(e.start) + ' – ' + F.d(e.end)) }), H('p', { text: e.oneLine })])]));
  });
};
/* o {big, sub, stats:[{v, label}], shareTitle, shareSub, shares:[{label, share, avg}], scaleMax} */
AW.dayBox = function (parent, o) {
  var box = H('div', { class: 'day' });
  box.appendChild(H('div', { class: 'big', text: o.big }));
  if (o.sub) box.appendChild(H('div', { class: 'fig-s', text: o.sub }));
  var dg = H('div', { class: 'dg' });
  o.stats.forEach(function (d) { dg.appendChild(H('div', null, [H('div', { class: 'dv', text: d.v }), H('div', { class: 'dl', text: d.label })])); });
  box.appendChild(dg);
  if (o.shares && o.shares.length) {
    var mx = o.scaleMax || nice(Math.max.apply(null, o.shares.map(function (s) { return s.share; })) * 1.1);
    box.appendChild(H('div', { class: 'fig-t', text: o.shareTitle || 'Share of the window on this one day', style: { marginTop: '22px' } }));
    if (o.shareSub) box.appendChild(H('div', { class: 'fig-s', text: o.shareSub }));
    o.shares.forEach(function (r) {
      box.appendChild(H('div', { class: 'share' }, [H('div', { text: r.label }), H('div', { class: 'b' }, [H('i', { style: { width: Math.min(100, r.share / mx * 100) + '%' } }), H('u', { style: { left: Math.min(100, r.avg / mx * 100) + '%' } })]), H('div', { class: 'v', text: F.pct(r.share, 1) })]));
    });
    box.appendChild(H('div', { class: 'fig-n', text: 'Bar scale: 0 to ' + F.pct(mx) + '. The thin line marks an average day.' }));
  }
  parent.appendChild(box);
  return box;
};

global.AW = AW;
})(window);
