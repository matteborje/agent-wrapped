/* Reference page script for the Wrapped format (docs/FORMAT.md).
   Reads the global DATA (an insights.json, docs/INSIGHTS.md) and composes the page with the kit (window.AW).
   The global STORY holds the story options (docs/FORMAT.md, section 6); the story player shows the video's scenes.
   A builder agent copies this file to runs/<date>/page.js and adapts copy and charts to the person's data.
   Every section checks its data first and is left out when the source is missing. */
(function () {
'use strict';
var F = AW.F, H = AW.H, sum = AW.sum, has = AW.has;
var M = DATA.meta, D = DATA.daily, WK = DATA.weekly || [], K = DATA.keys || {}, DER = DATA.derived || {}, LB = DATA.leaderboards || {};
var T = DER.totals || {}, BASE = DER.baseline;
var N = D.length, DATES = D.map(function (r) { return r.date; });
var IDX = {}; DATES.forEach(function (d, i) { IDX[d] = i; });
var WIN = M.window, PARTIAL = WIN.lastDayFraction < 1;
var TOOLS = M.tools, TOK = TOOLS.filter(function (t) { return t.hasTokens; });
TOOLS.forEach(function (t) { AW.slot(t.key, t.slot); });
function slotC(n) { return n ? 'var(--s' + n + ')' : 'var(--gm)'; }
function col(field) { return D.map(function (r) { return r[field]; }); }
function known(field) { return D.some(function (r) { return r[field] != null; }); }
function toolLabel(k) { var t = TOOLS.filter(function (x) { return x.key === k; })[0]; return t ? t.label : k; }
var ESTS = M.estimates || [];
var EST_V = sum(D.map(function (r) { return sum(Object.values(r.valueEst || {})); }));
var nums = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'], sec = 0;
function next() { return nums[sec++]; }
function lastDayNote() { return PARTIAL ? ' (partial day, to about ' + hhmm(WIN.lastDayFraction) + ')' : ''; }
function hhmm(f) { var m = Math.round(f * 24 * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
var MONTH_TICKS = DATES.filter(function (d, i) { return i > 3 && i < N - 4 && d.slice(8) === '01'; });

AW.start('aw');

/* ---------------- title, lede, meta */
var who = M.person.displayName;
var lede = [];
if (T.prsMerged != null) lede.push('In ' + N + ' days you merged ' + F.int(T.prsMerged) + ' pull requests' + (BASE ? ', ' + F.x(T.prsMerged / BASE.prsMerged) + ' the ' + F.int(BASE.prsMerged) + ' in the ' + M.baseline.days + ' days before' : '') + '.');
if (T.typedMsgs != null) lede.push('You typed ' + F.int(T.typedMsgs) + ' messages to agents.');
if (T.toolCalls != null) lede.push('The agents made at least ' + F.int(T.toolCalls) + ' tool calls.');
AW.header({
  eyebrow: who + ' · ' + 'your ' + N + ' days with agents',
  title: M.title,
  lede: lede.join(' '),
  meta: 'Window ' + F.d(WIN.start) + ' – ' + F.dy(WIN.end) + ', ' + M.tz + ' time.' + (PARTIAL ? ' ' + F.d(WIN.end) + ' stops at about ' + hhmm(WIN.lastDayFraction) + '.' : '') +
    (M.baseline ? ' Baseline: the ' + M.baseline.days + ' days before (' + F.d(M.baseline.start) + ' – ' + F.d(M.baseline.end) + ').' : '') + ' ' + M.valueLabel,
  story: { data: DATA, options: typeof STORY === 'undefined' ? {} : STORY }
});

/* ---------------- hero: one lead number and three tiles */
(function () {
  var s = H('section', { class: 'first' });
  AW.main().appendChild(s);
  var hero = DATA.hero, kindLab = { estimated: 'Estimated', mixed: 'Measured + estimated' };
  AW.hero(s, [hero.lead].concat(hero.tiles).map(function (t, i) { return { lab: t.label, val: t.value, sub: t.sub, spark: t.spark, kind: kindLab[t.kind] || null, lead: i === 0 }; }));
  if (WK.length) s.appendChild(H('div', { class: 'fig-n', text: 'Sparklines: per-day average for each week. The dot is the last week' + (PARTIAL ? ', averaged over its elapsed days.' : '.') }));
})();

/* ---------------- 01 timeline: one shared day axis */
var ERAS = ((DATA.timeline || {}).eras || []).map(function (e, k) { return { i0: IDX[e.start], i1: IDX[e.end], n: k + 1, name: e.name, short: e.short, start: e.start, end: e.end, e: e }; }).filter(function (e) { return e.i0 != null && e.i1 != null; });
function eraOf(i) { for (var k = 0; k < ERAS.length; k++) if (i >= ERAS[k].i0 && i <= ERAS[k].i1) return ERAS[k]; return null; }
var LANES = ((DATA.timeline || {}).lanes || []);
var EVBYDAY = {};
((DATA.timeline || {}).events || []).forEach(function (e) { var i = IDX[e.date]; if (i == null) return; (EVBYDAY[i] = EVBYDAY[i] || []).push(e); });
var GROUPS = [];
Object.keys(EVBYDAY).forEach(function (i) {
  LANES.forEach(function (ln) {
    var items = EVBYDAY[i].filter(function (e) { return e.lane === ln.key; });
    if (items.length) GROUPS.push({ i: +i, lane: ln.key, items: items, w: Math.max.apply(null, items.map(function (e) { return e.weight || 1; })) });
  });
});
var laneOrder = LANES.map(function (l) { return l.key; });
function dayEvents(i) { return (EVBYDAY[i] || []).slice().sort(function (a, b) { return laneOrder.indexOf(a.lane) - laneOrder.indexOf(b.lane); }); }
function eventCards(i) {
  var last = null;
  return dayEvents(i).map(function (e) { var lab = LANES.filter(function (l) { return l.key === e.lane; })[0]; var h = e.lane !== last ? lab.label : null; last = e.lane; return { h: h, t: e.title, d: e.detail }; });
}
function dayHead(i) { var era = eraOf(i); return { t1: F.dw(DATES[i]) + (i === N - 1 ? lastDayNote() : ''), t2: era ? 'Era ' + era.n + ': ' + era.name : '' }; }
function eraTip(i) { var era = eraOf(i); return era ? { t1: 'Era ' + era.n + ': ' + era.name, t2: F.d(era.start) + ' – ' + F.d(era.end), evs: [{ d: era.e.oneLine }] } : dayHead(i); }
// value per day per tool, measured and estimated
function vM(t, i) { return (D[i].value || {})[t] || 0; }
function vE(t, i) { return (D[i].valueEst || {})[t] || 0; }
function vDay(i) { return sum(TOK.map(function (t) { return vM(t.key, i) + vE(t.key, i); })); }
(function () {
  var rowsNamed = [known('prsMerged') && 'merged PRs', TOK.length && 'API-equivalent value', known('typedMsgs') && 'the messages you typed', known('agentRuns') && 'the agent runs'].filter(Boolean);
  var listed = rowsNamed.length > 1 ? rowsNamed.slice(0, -1).join(', ') + ' and ' + rowsNamed[rowsNamed.length - 1] : rowsNamed.join('');
  var s = AW.section(next(), 'The timeline', 'One shared day axis. Eras run across the top and events sit in lanes. Below them: ' + listed + ', per day. Move along the chart to compare one day in every row.', null, 'Timeline');
  // The chart shows the whole window, or one era when the reader picks it. range = [first day index, last day index].
  var range = [0, N - 1];
  function panelsFor(a, b) {
    var cut = function (arr) { return arr.slice(a, b + 1); };
    var eras = ERAS.filter(function (e) { return e.i1 >= a && e.i0 <= b; }).map(function (e) { return { i0: Math.max(e.i0, a) - a, i1: Math.min(e.i1, b) - a, n: e.n, short: e.short }; });
    var groups = GROUPS.filter(function (g) { return g.i >= a && g.i <= b; }).map(function (g) { return { i: g.i - a, lane: g.lane, items: g.items, w: g.w }; });
    var panels = [];
    if (eras.length) panels.push({ type: 'eras', h: 22, eras: eras, gap: 12 });
    if (LANES.length && GROUPS.length) panels.push({ type: 'lanes', title: 'Events', lanes: LANES.map(function (l) { return { k: l.key, label: l.label }; }), groups: groups, laneH: 15, h: LANES.length * 15 });
    if (known('prsMerged')) panels.push({ type: 'bars', title: 'PRs merged per day', v: cut(col('prsMerged')), c: 'var(--s1)', h: 78, peak: true, fmt: F.int });
    if (TOK.length) {
      var layers = [], leg = [];
      TOK.forEach(function (t) {
        var c = AW.c(t.key);
        layers.push({ v: cut(DATES.map(function (_, i) { return vM(t.key, i); })), fill: c, op: .3, c: c });
        leg.push({ n: t.label, c: c });
        if (ESTS.some(function (e) { return e.tool === t.key; })) { layers.push({ v: cut(DATES.map(function (_, i) { return vE(t.key, i); })), fill: AW.hatch(c), c: c }); leg.push({ n: t.label + ', estimated', c: AW.hatch(c) }); }
      });
      var est0 = ESTS[0], e0 = est0 && IDX[est0.start] != null ? IDX[est0.start] : null, e1 = est0 ? (IDX[est0.end] == null ? N - 1 : IDX[est0.end]) : null;
      var annot = e0 != null && e1 >= a && e0 <= b ? { i0: Math.max(e0, a) - a, i1: Math.min(e1, b) - a, t: toolLabel(est0.tool) + ' estimated: ' + F.usd(EST_V), ts: 'Estimated' } : null;
      panels.push({ type: 'stack', title: 'API-equivalent value per day', h: 140, peak: true, fmt: F.usd, fmtT: F.usds, legend: leg, layers: layers, annot: annot });
    }
    if (known('typedMsgs')) panels.push({ type: 'line', title: 'Messages you typed per day', v: cut(col('typedMsgs')), c: 'var(--ink)', h: 56, peak: true, fmt: F.int });
    if (known('agentRuns')) panels.push({ type: 'line', title: 'Agent runs per day', v: cut(col('agentRuns')), c: 'var(--s1)', h: 56, peak: true, fmt: F.int });
    return { panels: panels, eras: eras, snap: groups.map(function (g) { return g.i; }) };
  }
  // month starts for the whole window; Mondays when one era is shown
  function ticksFor(a, b) {
    if (b - a > 45) return MONTH_TICKS.filter(function (d) { return IDX[d] > a + 3 && IDX[d] < b - 3; });
    return DATES.slice(a, b + 1).filter(function (d, i) { return i > 1 && i < b - a - 1 && F.dp(d).getUTCDay() === 1; });
  }
  var estNote = ESTS.map(function (e) { return toolLabel(e.tool) + ' value from ' + F.d(e.start) + ' to ' + F.d(e.end) + ' is an estimate (hatched): ' + e.method; }).join(' ');
  var zoom = ERAS.length > 1 ? AW.segmented('Days shown', [{ label: 'All ' + N + ' days' }].concat(ERAS.map(function (e) { return { label: e.n + ' ' + e.name, title: F.d(e.start) + ' – ' + F.d(e.end) }; })), function (k) {
    range = k ? [ERAS[k - 1].i0, ERAS[k - 1].i1] : [0, N - 1];
    f.redraw();
  }) : null;
  var f = AW.figure(s, {
    title: F.d(WIN.start) + ' – ' + F.dy(WIN.end) + ', day by day',
    sub: 'Hover or tap a day. On the event lanes the pointer snaps to the nearest event. Keyboard: focus the chart, then use the arrow keys.' + (zoom ? ' Pick an era to see only its days.' : ''),
    extraTop: zoom,
    note: estNote || null,
    table: function () {
      return { head: ['Date', 'PRs merged', 'Value'].concat(TOK.map(function (t) { return t.label; })).concat(['Estimated', 'Messages typed', 'Agent runs', 'Events']),
        rows: D.map(function (r, i) { return [r.date, r.prsMerged, F.usd(vDay(i))].concat(TOK.map(function (t) { return r.value[t.key] == null ? '–' : F.usd(r.value[t.key]); })).concat([EST_V ? F.usd(sum(Object.values(r.valueEst || {}))) : '–', r.typedMsgs, r.agentRuns, dayEvents(i).map(function (e) { return e.title; }).join(' | ')]); }) };
    },
    render: function (host, W) {
      var a = range[0], b = range[1], P = panelsFor(a, b);
      AW.dailyPanels(host, W, {
        dates: DATES.slice(a, b + 1), aria: 'Timeline of ' + (b - a + 1) + ' days: eras, events, PRs merged, API-equivalent value, typed messages and agent runs per day',
        eras: P.eras, ticks: ticksFor(a, b), snap: P.snap, panels: P.panels,
        say: function (j) { var i = j + a, ev = dayEvents(i); return F.dw(DATES[i]) + ': ' + (D[i].prsMerged != null ? F.int(D[i].prsMerged) + ' PRs merged, ' : '') + F.usd(vDay(i)) + ' value, ' + F.int(D[i].typedMsgs) + ' messages' + (ev.length ? '. Events: ' + ev.map(function (e) { return e.title; }).join('; ') : '') + '.'; },
        tip: function (j, zone) {
          var i = j + a, hd = dayHead(i);
          if (zone === 'eras') return eraTip(i);
          if (zone === 'lanes') return { t1: hd.t1, t2: hd.t2, evs: eventCards(i) };
          var r = D[i], rows = [];
          if (r.prsMerged != null) rows.push({ v: F.int(r.prsMerged), l: 'PRs merged' + (r.prsOpened != null ? ' (' + F.int(r.prsOpened) + ' opened)' : '') });
          if (TOK.length) {
            var anyEst = TOK.some(function (t) { return vE(t.key, i); });
            rows.push({ v: F.usd(vDay(i)), l: 'API-equivalent value' + (anyEst ? ', part estimated' : '') });
            TOK.forEach(function (t) {
              if (r.value[t.key] != null) rows.push({ c: AW.c(t.key), v: F.usd(r.value[t.key]), l: t.label });
              if ((r.valueEst || {})[t.key] != null) rows.push({ c: AW.c(t.key), k: 'hatch', v: F.usd(r.valueEst[t.key]), l: t.label + ', estimated' });
            });
          }
          if (r.typedMsgs != null) rows.push({ v: F.int(r.typedMsgs), l: 'messages you typed' });
          if (r.agentRuns != null) rows.push({ v: F.int(r.agentRuns), l: 'agent runs' });
          return { t1: hd.t1, t2: hd.t2, rows: rows, evs: eventCards(i) };
        }
      });
    }
  });
  if (ERAS.length === 1) f.fig.insertBefore(AW.eraList(ERAS), f.note || null);
})();

/* weekly helpers */
var WKCATS = WK.map(function (w) { return { l: F.d(w.weekStart < WIN.start ? WIN.start : w.weekStart) + (w.daysEffective < 7 ? '*' : '') }; });
function wkHead(i) { var w = WK[i]; return w.week + ' · ' + F.d(w.weekStart) + ' – ' + F.d(F.addDays(w.weekStart, 6)) + (w.daysEffective < 7 ? ' (' + F.dec(w.daysEffective, w.daysEffective % 1 ? 1 : 0) + ' days in the window)' : ''); }
function keyRows(list, getter, fmt) { return list.slice().reverse().filter(function (k) { return getter(k); }).map(function (k) { return { c: slotC(k.slot), k: 'rect', v: fmt(getter(k)), l: k.label }; }); }

/* ---------------- 02 shipping */
if (known('prsMerged') && WK.length) (function () {
  var best = WK.slice().sort(function (a, b) { return b.prsMerged - a.prsMerged; })[0];
  var s = AW.section(next(), 'Shipping', 'Your biggest week started ' + F.d(best.weekStart) + ', with ' + F.int(best.prsMerged) + ' PRs merged.');
  var bm = BASE ? BASE.prsMerged / M.baseline.days * 7 : null;
  AW.figure(s, {
    title: 'Pull requests per week',
    sub: 'Opened and merged, by ISO week.' + (bm ? ' The dashed line is the baseline average of ' + F.dec(bm, 1) + ' merged per week.' : ''),
    legend: [{ n: 'Opened', c: 'var(--s2)' }, { n: 'Merged', c: 'var(--s1)' }],
    note: WK.some(function (w) { return w.daysEffective < 7; }) ? '* Partial week: fewer than 7 days fall in the window.' : null,
    table: function () { return { head: ['Week', 'Start', 'Days', 'Opened', 'Merged'], rows: WK.map(function (w) { return [w.week, w.weekStart, F.dec(w.daysEffective, 1), w.prsOpened, w.prsMerged]; }) }; },
    render: function (host, W) {
      AW.colChart(host, W, { cats: WKCATS, mode: 'group', h: 170, series: [{ v: WK.map(function (w) { return w.prsOpened; }), c: 'var(--s2)' }, { v: WK.map(function (w) { return w.prsMerged; }), c: 'var(--s1)' }],
        ref: bm ? { v: bm, label: 'Baseline ≈ ' + F.int(bm) + ' merged / wk' } : null, aria: 'PRs opened and merged per week',
        tip: function (i) { var w = WK[i]; return { t1: wkHead(i), rows: [{ c: 'var(--s2)', k: 'rect', v: F.int(w.prsOpened), l: 'opened' }, { c: 'var(--s1)', k: 'rect', v: F.int(w.prsMerged), l: 'merged' }], note: bm ? 'Merged is ' + F.x(w.prsMerged / (bm * w.daysEffective / 7)) + ' the baseline rate.' : null }; } });
    }
  });
  var two = AW.two(s);
  var TT = LB.ttm;
  if (TT) {
    var tw_ = sum(TT.window), tb_ = TT.baseline ? sum(TT.baseline) : 0;
    var ser = [{ v: TT.window.map(function (v) { return v / tw_; }), c: 'var(--s1)' }], lg = [{ n: 'Window (' + F.int(tw_) + ' PRs)', c: 'var(--s1)' }];
    if (TT.baseline) { ser.push({ v: TT.baseline.map(function (v) { return v / tb_; }), c: 'var(--gm)' }); lg.push({ n: 'Baseline (' + F.int(tb_) + ' PRs)', c: 'var(--gm)' }); }
    AW.figure(two, {
      title: 'Time to merge', legend: lg,
      sub: 'Share of merged PRs per bucket. Median now ' + F.dec(TT.medianMinWindow / 60, 1) + ' h' + (TT.medianMinBaseline != null ? ', before ' + F.dec(TT.medianMinBaseline / 60, 1) + ' h.' : '.'),
      note: 'Measured from PR creation, so draft time counts.',
      table: function () { return { head: ['Bucket', 'Window', 'Share'].concat(TT.baseline ? ['Baseline', 'Share'] : []), rows: TT.buckets.map(function (b, i) { return [b.label, TT.window[i], F.pct(TT.window[i] / tw_, 1)].concat(TT.baseline ? [TT.baseline[i], F.pct(TT.baseline[i] / tb_, 1)] : []); }) }; },
      render: function (host, W) {
        AW.colChart(host, W, { cats: TT.buckets.map(function (b) { return { l: b.short }; }), mode: 'group', h: 140, yFmt: function (v) { return F.pct(v); }, series: ser, aria: 'Time to merge distribution',
          tip: function (i) { var rows = [{ c: 'var(--s1)', k: 'rect', v: F.pct(TT.window[i] / tw_, 1), l: F.int(TT.window[i]) + ' PRs, window' }]; if (TT.baseline) rows.push({ c: 'var(--gm)', k: 'rect', v: F.pct(TT.baseline[i] / tb_, 1), l: F.int(TT.baseline[i]) + ' PRs, baseline' }); return { t1: 'Merged in ' + TT.buckets[i].label, rows: rows }; } });
      }
    });
  }
  if (LB.repos && LB.repos.length) {
    var f = AW.figure(two, { title: 'Top repos by merged PRs', sub: 'With the API-equivalent value of the agent work in each repo.', note: LB.reposNote || null,
      table: function () { return { head: ['Repo', 'PRs merged', 'PRs opened', 'Commits', 'Net lines', 'Value'], rows: LB.repos.map(function (r) { return [r.repo, r.prsMerged, r.prsOpened, F.int(r.commits), F.signed(r.netLines), F.usd(r.value)]; }) }; } });
    AW.barList(f.plot, LB.repos.map(function (r) { return { l: r.repo, v: r.prsMerged, vt: F.int(r.prsMerged), x: '· ' + F.usd(r.value), tip: { t1: r.repo, rows: [{ c: 'var(--s1)', k: 'rect', v: F.int(r.prsMerged), l: 'PRs merged' }, { v: F.int(r.commits), l: 'work commits' }, { v: F.signed(r.netLines), l: 'net lines' }, { v: F.usd(r.value), l: 'API-equivalent value' }] } }; }));
  }
  var BF = K.branchFamilies || [];
  if (BF.length && WK[0].branchFamilies) AW.figure(s, {
    title: 'Branch names by week', sub: 'Share of opened PRs by branch-name family. This shows naming habits, not which agent did the work.',
    legend: BF.map(function (f) { return { n: f.label, c: slotC(f.slot) }; }),
    table: function () { return { head: ['Week'].concat(BF.map(function (f) { return f.label; })), rows: WK.map(function (w) { return [w.week].concat(BF.map(function (f) { return w.branchFamilies[f.key]; })); }) }; },
    render: function (host, W) {
      AW.colChart(host, W, { cats: WKCATS, mode: 'pct', h: 140, series: BF.map(function (f) { return { v: WK.map(function (w) { return w.branchFamilies[f.key]; }), c: slotC(f.slot) }; }), aria: 'Branch name families per week',
        tip: function (i) { var w = WK[i]; return { t1: wkHead(i), rows: keyRows(BF, function (f) { return w.branchFamilies[f.key]; }, F.int), note: F.int(w.prsOpened) + ' PRs opened' }; } });
    }
  });
})();

/* ---------------- 03 code */
if (known('commits')) (function () {
  var s = AW.section(next(), 'Code', T.aiCommitShare != null ? F.pct(T.aiCommitShare) + ' of your work commits carry an AI co-author trailer.' : null);
  if (T.netCodeLines != null) AW.keyFigs(s, [{ lab: 'Net lines of code landed', val: F.signed(T.netCodeLines), sub: 'Default branches, code only: no docs, data, build output or lockfiles.' + (BASE ? ' ' + F.x(T.netCodeLines / BASE.netCodeLines) + ' the baseline (' + F.signed(BASE.netCodeLines) + ').' : '') }]);
  var cal = (DATA.heatmaps || {}).calendar;
  if (cal) AW.figure(s, {
    title: cal.metric, sub: (cal.baseline ? 'Before: ' + F.int(sum(cal.baseline.map(function (r) { return r[1]; }))) + '. Now: ' : 'Now: ') + F.int(sum(cal.window.map(function (r) { return r[1]; }))) + '. ' + (cal.note || ''),
    table: function () { var a = cal.baseline || [], b = cal.window; return { head: ['Before: date', cal.unit, 'Now: date', cal.unit], rows: b.map(function (r, i) { return [a[i] ? a[i][0] : '', a[i] ? a[i][1] : '', r[0], r[1]]; }) }; },
    render: function (host, W) {
      var parts = cal.baseline ? [['Before', cal.baseline], ['Now', cal.window]] : [['Now', cal.window]];
      var wide = W >= 560 && parts.length > 1, cw = wide ? (W - 24) / 2 : W;
      var wrap = H('div', { style: { display: 'grid', gridTemplateColumns: wide ? '1fr 1fr' : '1fr', gap: '10px 24px' } });
      host.appendChild(wrap);
      parts.forEach(function (p) {
        var c = H('div'); c.appendChild(H('div', { class: 'fig-s', style: { fontWeight: '600', color: 'var(--ink)' }, text: p[0] + ' · ' + F.int(sum(p[1].map(function (r) { return r[1]; }))) }));
        wrap.appendChild(c); AW.calendar(c, cw, { data: p[1], bins: cal.bins, unit: cal.unit, title: p[0] + ' calendar' });
      });
      host.appendChild(AW.calendarLegend(cal.bins));
    }
  });
  var maps = (DATA.heatmaps || {}).maps || [];
  if (maps.length) AW.figure(s, {
    title: 'When the work happens', sub: 'Weekday × hour, ' + M.tz + ' time. Each map has its own scale; a stronger blue means more. The bar under 00:00–06:00 marks the night.',
    table: function () { var rows = []; maps.forEach(function (m) { DATA.heatmaps.rows.forEach(function (rn, r) { rows.push([m.label, rn].concat(m.m[r])); }); }); return { head: ['Metric', 'Day'].concat(Array.from({ length: 24 }, function (_, h) { return String(h).padStart(2, '0'); })), rows: rows }; },
    render: function (host, W) {
      var wide = W >= 600, cw = wide ? (W - 28) / 2 : W;
      var wrap = H('div', { style: { display: 'grid', gridTemplateColumns: wide ? '1fr 1fr' : '1fr', gap: '14px 28px' } });
      host.appendChild(wrap);
      maps.forEach(function (m) {
        var c = H('div');
        c.appendChild(H('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '12.5px', marginBottom: '4px' } }, [H('b', { text: m.label, style: { fontWeight: '600' } }), H('span', { style: { color: 'var(--ink3)' }, text: 'night ' + F.pct(m.nightShare, 1) + ' · weekend ' + F.pct(m.weekendShare, 1) })]));
        wrap.appendChild(c);
        AW.hourHeat(c, cw, { m: m.m, rows: DATA.heatmaps.rows, unit: m.unit, total: m.total, title: m.label + ' by weekday and hour' });
      });
      host.appendChild(AW.scaleLegend(['0', 'Fewer', '', '', '', '', 'More']));
    }
  });
  var TRF = K.trailerFamilies || [];
  if (TRF.length && WK[0].aiTrailer) AW.figure(s, {
    title: 'AI co-author trailers by week', sub: 'Share of work commits by the model named in the Co-Authored-By trailer.',
    legend: [{ n: 'No AI trailer', c: 'var(--gm)' }].concat(TRF.slice().reverse().map(function (t) { return { n: t.label, c: slotC(t.slot) }; })),
    note: 'Some agents add no trailer, so the AI share is a lower bound.',
    table: function () { return { head: ['Week', 'Commits'].concat(TRF.map(function (t) { return t.label; })).concat(['No trailer']), rows: WK.map(function (w) { return [w.week, w.commits].concat(TRF.map(function (t) { return w.aiTrailer[t.key]; })).concat([w.noTrailer]); }) }; },
    render: function (host, W) {
      AW.colChart(host, W, { cats: WKCATS, mode: 'pct', h: 140, series: TRF.map(function (t) { return { v: WK.map(function (w) { return w.aiTrailer[t.key]; }), c: slotC(t.slot) }; }).concat([{ v: WK.map(function (w) { return w.noTrailer; }), c: 'var(--gm)' }]), aria: 'AI co-author trailer share per week',
        tip: function (i) { var w = WK[i]; return { t1: wkHead(i), t2: F.pct(1 - w.noTrailer / w.commits, 1) + ' of ' + F.int(w.commits) + ' work commits have an AI trailer', rows: [{ c: 'var(--gm)', k: 'rect', v: F.int(w.noTrailer), l: 'no AI trailer' }].concat(keyRows(TRF, function (t) { return w.aiTrailer[t.key]; }, F.int)) }; } });
    }
  });
  var BA = DER.beforeAfter;
  if (BA) { var bf = AW.figure(s, { title: 'Before → now', sub: BA.note }); AW.ratioTable(bf.plot, { h1: BA.h1, h2: BA.h2, maxR: 10, rows: BA.rows.map(function (r) { return { m: r.metric, a: F.int(r.a), b: F.int(r.b), ratio: r.a ? r.b / r.a : null }; }) }); }
  if (LB.languages && LB.languages.length) {
    var lf = AW.figure(s, { title: 'Language mix', sub: LB.languagesNote, table: function () { return { head: ['Language', 'Added', 'Deleted', 'Share'], rows: LB.languages.map(function (r) { return [r.language, F.int(r.added), F.int(r.deleted), F.pct(r.share, 1)]; }) }; } });
    lf.plot.style.maxWidth = '640px';
    AW.barList(lf.plot, LB.languages.map(function (r) { return { l: r.language, v: r.share, vt: F.pct(r.share, 1), tip: { t1: r.language, rows: [{ c: 'var(--s1)', k: 'rect', v: F.pct(r.share, 1), l: 'of changed lines' }] } }; }));
  }
})();

/* ---------------- 04 tokens and value */
if (TOK.length) (function () {
  var V = T.value || {}, C = DER.cache;
  var all = (V.measured || 0) + (V.estimated || 0);
  var s = AW.section(next(), 'Tokens and value', 'At list API prices your tokens were worth ' + F.usd(all) + (V.estimated ? ', incl. ' + F.usd(V.estimated) + ' estimated' : '') + '.' + (C ? ' Without prompt caching, the measured tokens would be worth ' + F.usd(C.valueWithoutCaching) + '.' : ''));
  var TKN = T.tokens || {};
  AW.keyFigs(s, [{ lab: 'Tokens processed', val: F.dec(((TKN.measured || 0) + (TKN.estimated || 0)) / 1e9, 1) + 'B', sub: F.dec((TKN.measured || 0) / 1e9, 1) + 'B measured' + (TKN.estimated ? ' + ' + F.dec(TKN.estimated / 1e9, 1) + 'B estimated.' : '.') }]);
  var MF = K.modelFamilies || [];
  if (MF.length && WK[0].valueByModel) {
    var mfC = function (m) { return m.estimated ? AW.hatch(slotC(m.slot)) : slotC(m.slot); };
    AW.figure(s, {
      title: 'API-equivalent value by model, per week', sub: 'Colour follows the tool and model family in every chart.' + (MF.some(function (m) { return m.estimated; }) ? ' Hatched: estimated, no model split.' : ''),
      legend: MF.slice().reverse().map(function (m) { return { n: m.label, c: slotC(m.slot), k: m.estimated ? 'hatch' : null }; }),
      table: function () { return { head: ['Week'].concat(MF.map(function (m) { return m.label; })).concat(['Total']), rows: WK.map(function (w) { return [w.week].concat(MF.map(function (m) { return F.usd(w.valueByModel[m.key]); })).concat([F.usd(sum(Object.values(w.valueByModel)))]); }) }; },
      render: function (host, W) {
        AW.colChart(host, W, { cats: WKCATS, mode: 'stack', h: 190, yFmt: F.usds, series: MF.map(function (m) { return { v: WK.map(function (w) { return w.valueByModel[m.key]; }), c: mfC(m) }; }), aria: 'Value by model per week',
          tip: function (i) { var w = WK[i]; return { t1: wkHead(i), t2: F.usd(sum(Object.values(w.valueByModel))) + ' in total', rows: MF.slice().reverse().filter(function (m) { return w.valueByModel[m.key] >= 0.5; }).map(function (m) { return { c: slotC(m.slot), k: m.estimated ? 'hatch' : 'rect', v: F.usd(w.valueByModel[m.key]), l: m.label }; }) }; } });
      }
    });
  }
  var two = AW.two(s);
  if (DER.split && DER.split.length) {
    var cf = AW.figure(two, { title: TOK.map(function (t) { return t.label; }).join(' and ') + ' compared', sub: 'Window totals.' });
    DER.split.forEach(function (sp) { AW.splitBar(cf.plot, { l: sp.label, n: sp.n, parts: sp.parts.map(function (p) { return { name: toolLabel(p.tool), v: p.v, vt: /alue/.test(sp.label) ? F.usd(p.v) : F.short(p.v), c: AW.c(p.tool) }; }) }); });
  }
  if (C) {
    var mf = AW.figure(two, { title: 'Cache savings', sub: 'Measured tokens only. List-price value with and without prompt caching.', note: 'Savings are net: ' + F.usd(C.savedGross) + ' gross from cache reads, less a ' + F.usd(C.writePremium) + ' cache-write premium.' });
    AW.meter(mf.plot, { big: F.pct(1 - C.measuredValue / C.valueWithoutCaching) + ' less', sub: 'Without caching the value would be ' + F.x(C.valueWithoutCaching / C.measuredValue) + ' higher.', share: C.measuredValue / C.valueWithoutCaching,
      left: F.usd(C.measuredValue) + ' with caching', right: F.usd(C.valueWithoutCaching) + ' without',
      tip: { t1: 'Measured value', rows: [{ c: 'var(--s1)', k: 'rect', v: F.usd(C.measuredValue), l: 'with caching' }, { c: 'var(--trk)', k: 'rect', v: F.usd(C.valueWithoutCaching), l: 'without caching' }, { v: F.usd(C.savedNet), l: 'saved (net)' }] } });
  }
  var U = DER.unit || {}, ut = [];
  if (U.valuePerMergedPR != null) ut.push({ lab: 'Per merged PR', val: F.usd2(U.valuePerMergedPR) });
  if (U.valuePerCommit != null) ut.push({ lab: 'Per work commit', val: F.usd2(U.valuePerCommit) });
  if (U.valuePerTypedMsg != null) ut.push({ lab: 'Per typed message', val: F.usd2(U.valuePerTypedMsg) });
  if (U.tokensPerNetLine != null) ut.push({ lab: 'Tokens per net code line', val: F.int(U.tokensPerNetLine) });
  if (ut.length) { s.appendChild(H('div', { class: 'fig-t', text: 'API-equivalent value per unit of output', style: { marginBottom: '10px' } })); AW.tiles(s, ut, ut.length === 3 ? 't3' : null); }
  if (LB.models && LB.models.length) {
    var fam = {}; MF.forEach(function (m) { fam[m.key] = m; });
    var tf = AW.figure(s, { title: 'Top models by API-equivalent value', sub: 'The dot shows the model family colour used in the weekly chart.',
      table: function () { return { head: ['Model', 'Tool', 'Value', 'Tokens', 'Requests', 'First seen', 'Last seen'], rows: LB.models.map(function (m) { return [m.model, toolLabel(m.tool), F.usd(m.value), F.short(m.tokens), F.int(m.requests), m.firstSeen, m.lastSeen]; }) }; } });
    tf.plot.style.maxWidth = '640px';
    AW.barList(tf.plot, LB.models.slice().sort(function (a, b) { return b.value - a.value; }).slice(0, 8).map(function (m) { var f = fam[m.family]; return { l: m.model, sw: f ? slotC(f.slot) : 'var(--gm)', v: m.value, vt: F.usd(m.value), tip: { t1: m.model, t2: toolLabel(m.tool), rows: [{ v: F.usd(m.value), l: 'API-equivalent value' }, { v: F.short(m.tokens), l: 'tokens' }, { v: F.int(m.requests), l: 'requests' }, { v: F.d(m.firstSeen) + ' – ' + F.d(m.lastSeen), l: 'in use' }] } }; }), { c: 'var(--gm)' });
  }
})();

/* ---------------- 05 how you work now */
if (known('typedMsgs')) (function () {
  var FL = DER.firstVsLast, typed = FL && FL.rows.filter(function (r) { return /typed/i.test(r.metric); })[0], runs = FL && FL.rows.filter(function (r) { return /runs/i.test(r.metric); })[0];
  var s = AW.section(next(), 'How you work now', typed && runs ? 'In the last 30 days you typed ' + F.x(typed.ratio) + ' as many messages per day as in the first 30. Agent runs per day grew ' + F.x(runs.ratio) + '.' : null);
  var U = DER.unit || {}, tl = [];
  if (T.agentHours != null) tl.push({ lab: 'Agent hours', val: F.int(T.agentHours) + ' h', sub: F.dec(T.agentHours / N, 1) + ' h per day over parallel runs.' });
  if (U.toolCallsPerTypedMsg != null) tl.push({ lab: 'Tool calls per typed message', val: F.int(U.toolCallsPerTypedMsg), sub: 'At least ' + F.int(T.toolCalls) + ' tool calls in total.', kind: 'Lower bound' });
  if (T.agentRuns != null) tl.push({ lab: 'Agent runs per typed message', val: F.dec(T.agentRuns / T.typedMsgs, 1), sub: F.int(T.agentRuns) + ' runs in total.' });
  if (T.typedMsgs != null) tl.push({ lab: 'Messages you typed', val: F.int(T.typedMsgs), sub: F.dec(T.typedMsgs / N, 1) + ' per day.' });
  if (tl.length) AW.tiles(s, tl);
  if (FL) { var ff = AW.figure(s, { title: FL.h1 + ' vs ' + FL.h2, sub: 'Per-day averages. The bar shows the change on a log scale.', note: FL.note }); AW.ratioTable(ff.plot, { h1: FL.h1, h2: FL.h2, maxR: 20, rows: FL.rows.map(function (r) { return { m: r.metric, a: F.dec(r.a, 1), b: F.dec(r.b, 1), ratio: r.ratio }; }) }); }
  var CT = K.toolMix || [];
  if (CT.length && WK[0].toolMix) AW.figure(s, {
    title: 'Tool calls by type, per week', sub: 'Share of agent tool calls.', legend: CT.map(function (c) { return { n: c.label, c: slotC(c.slot) }; }),
    table: function () { return { head: ['Week'].concat(CT.map(function (c) { return c.label; })), rows: WK.map(function (w) { return [w.week].concat(CT.map(function (c) { return F.int(w.toolMix[c.key]); })); }) }; },
    render: function (host, W) {
      AW.colChart(host, W, { cats: WKCATS, mode: 'pct', h: 140, series: CT.map(function (c) { return { v: WK.map(function (w) { return w.toolMix[c.key]; }), c: slotC(c.slot) }; }), aria: 'Tool call mix per week',
        tip: function (i) { var w = WK[i], tot = sum(Object.values(w.toolMix)); return { t1: wkHead(i), t2: F.int(tot) + ' tool calls', rows: keyRows(CT, function (c) { return w.toolMix[c.key]; }, function (v) { return F.pct(v / tot, 1); }) }; } });
    }
  });
  var MC = K.mcpServers || [];
  if (MC.length && WK[0].mcpByServer) AW.figure(s, {
    title: 'MCP calls by server, per week', sub: 'Share of MCP tool calls, all agents together.', legend: MC.map(function (c) { return { n: c.label, c: slotC(c.slot) }; }),
    table: function () { return { head: ['Week', 'MCP calls'].concat(MC.map(function (c) { return c.label; })), rows: WK.map(function (w) { return [w.week, w.mcpCalls].concat(MC.map(function (c) { return F.int(w.mcpByServer[c.key]); })); }) }; },
    render: function (host, W) {
      AW.colChart(host, W, { cats: WKCATS, mode: 'pct', h: 140, emptyLabel: '0', series: MC.map(function (c) { return { v: WK.map(function (w) { return w.mcpByServer[c.key]; }), c: slotC(c.slot) }; }), aria: 'MCP server share per week',
        tip: function (i) { var w = WK[i]; return { t1: wkHead(i), t2: F.int(w.mcpCalls) + ' MCP calls', rows: keyRows(MC, function (c) { return w.mcpByServer[c.key]; }, function (v) { return F.pct(v / (w.mcpCalls || 1), 1); }) }; } });
    }
  });
  var two = AW.two(s);
  if (LB.skills && LB.skills.length) {
    var kf = AW.figure(two, { title: 'Top skills', sub: 'Skill uses across all agents.', table: function () { return { head: ['Skill', 'Uses'], rows: LB.skills.map(function (r) { return [r.skill, r.uses]; }) }; } });
    AW.barList(kf.plot, LB.skills.map(function (r) { return { l: r.skill, v: r.uses, vt: F.int(r.uses), tip: { t1: r.skill, rows: [{ c: 'var(--s1)', k: 'rect', v: F.int(r.uses), l: 'uses' }] } }; }));
  }
  if (DER.delegation && DER.delegation.length) {
    var df = AW.figure(two, { title: 'Delegation', sub: 'Share of runs that started at least one subagent or workflow.' });
    DER.delegation.forEach(function (m) { AW.meter(df.plot, { label: m.label, share: m.share, left: m.detail }); });
    if (LB.subagents && LB.subagents.length) {
      df.plot.appendChild(H('div', { class: 'fig-t', text: 'Subagents started', style: { marginTop: '16px', fontSize: '13px' } }));
      AW.barList(df.plot, LB.subagents.map(function (r) { return { l: r.type, v: r.count, vt: F.int(r.count), x: '· ' + F.usd(r.value), tip: { t1: r.type, rows: [{ c: 'var(--s1)', k: 'rect', v: F.int(r.count), l: 'started' }, { v: F.usd(r.value), l: 'API-equivalent value' }] } }; }));
    }
  }
})();

/* ---------------- 06 your setup evolved */
if (DER.setup) (function () {
  var SU = DER.setup, sd = SU.daily;
  var s = AW.section(next(), 'Your setup evolved', 'Rules, skills and hooks changed with the way you worked. Same day axis and eras as the timeline.', null, 'Setup');
  var hooks = (SU.hookChanges || []).map(function (c) { return { i: IDX[c.date], filled: c.change === 'added', c: c }; }).filter(function (h) { return h.i != null; });
  var HBY = {}; hooks.forEach(function (h) { (HBY[h.i] = HBY[h.i] || []).push(h.c); });
  var panels = [];
  if (ERAS.length) panels.push({ type: 'eras', h: 22, eras: ERAS, gap: 12 });
  if (sd.rulesWords) panels.push({ type: 'step', title: 'Rules file, words', v: sd.rulesWords, c: 'var(--s1)', h: 72, fmt: F.int });
  if (sd.skills) panels.push({ type: 'step', title: 'Skills', v: sd.skills, c: 'var(--s1)', h: 44, fmt: F.int });
  if (sd.ruleVersions) panels.push({ type: 'bars', title: 'Rule versions per day', v: sd.ruleVersions, c: 'var(--s1)', h: 36, fmt: F.int });
  if (hooks.length) panels.push({ type: 'marks', title: 'Hook changes', items: hooks, h: 18 });
  AW.figure(s, {
    title: 'Rules, skills and hooks, day by day', sub: 'Filled dots: hooks added. Rings: hooks removed.',
    table: function () { return { head: ['Date', 'Rules words', 'Skills', 'Rule versions', 'Hook changes'], rows: DATES.map(function (d, i) { return [d, sd.rulesWords && sd.rulesWords[i], sd.skills && sd.skills[i], sd.ruleVersions && sd.ruleVersions[i], (HBY[i] || []).map(function (c) { return c.change + ' ' + c.count + ' (' + c.tool + ')'; }).join('; ')]; }) }; },
    render: function (host, W) {
      AW.dailyPanels(host, W, {
        dates: DATES, aria: 'Rules file size, skills, rule versions and hook changes per day', eras: ERAS, ticks: MONTH_TICKS, snap: hooks.map(function (h) { return h.i; }), panels: panels,
        say: function (i) { return F.dw(DATES[i]) + ': rules file ' + F.int(sd.rulesWords[i]) + ' words, ' + F.int(sd.skills[i]) + ' skills.'; },
        tip: function (i, zone) {
          if (zone === 'eras') return eraTip(i);
          var hd = dayHead(i), evs = (HBY[i] || []).map(function (c) { return { h: (c.change === 'added' ? 'Added ' : 'Removed ') + c.count + ' · ' + c.tool, t: c.what }; });
          dayEvents(i).filter(function (e) { return e.lane === 'workflow' || e.lane === 'tooling'; }).forEach(function (e) { evs.push({ h: F.cap(e.lane), t: e.title }); });
          return { t1: hd.t1, t2: hd.t2, rows: [{ v: F.int(sd.rulesWords[i]), l: 'words in the rules file' }, { v: F.int(sd.skills[i]), l: 'skills' }, { v: F.int(sd.ruleVersions[i]), l: 'rule versions this day' }], evs: evs };
        }
      });
    }
  });
  if (SU.tiles && SU.tiles.length) AW.tiles(s, SU.tiles.map(function (t) { return { lab: t.label, val: t.value, sub: t.sub }; }));
  if (ERAS.length) {
    s.appendChild(H('div', { class: 'fig-t', text: 'The ' + ERAS.length + ' eras', style: { marginBottom: '4px' } }));
    AW.eraRows(s, ERAS.map(function (e) { return { n: e.n, name: e.name, start: e.start, end: e.end, oneLine: e.e.oneLine, meta: F.d(e.start) + ' – ' + F.d(e.end) + ' · ' + (e.i1 - e.i0 + 1) + ' days' + (e.e.stats ? ' · ' + e.e.stats : '') }; }));
  }
})();

/* ---------------- 07 awards */
if (DATA.awards && DATA.awards.length) (function () {
  var s = AW.section(next(), 'Awards', 'Records and oddities from the ' + N + ' days. Every card uses a checked fact.');
  AW.cards(s, DATA.awards.map(function (a) { return { big: a.big, title: a.title, text: a.text }; }));
})();

/* ---------------- 08 record day */
if (DER.recordDay) (function () {
  var R = DER.recordDay;
  var s = AW.section(next(), F.d(R.date) + ': the record day', null, null, 'Record day');
  AW.dayBox(s, { big: R.headline, sub: F.wd(R.date) + '. ' + (R.sub || ''), stats: R.stats,
    shares: R.shares.map(function (x) { return { label: x.label, share: x.share, avg: 1 / x.days }; }), shareSub: 'The thin line marks an average day: 1/' + N + ' = ' + F.pct(1 / N, 1) + '.' });
})();

/* ---------------- 09 method and caveats */
(function () {
  var s = AW.section(next(), 'Method and caveats', null, null, 'Method');
  AW.details(s, 'Caveats', AW.list((DATA.caveats || []).map(function (c) { return [H('b', { text: c.topic + '. ', style: { color: 'var(--ink)' } }), c.text]; })));
  var src = (M.sources || []).map(function (x) { return x.label + (x.coverage ? ' (' + F.d(x.coverage.start) + ' – ' + F.d(x.coverage.end) + ')' : ' (no counts)') + (x.note ? ': ' + x.note : ''); });
  var est = ESTS.map(function (e) { return 'Estimate, ' + toolLabel(e.tool) + ', ' + F.d(e.start) + ' – ' + F.d(e.end) + ': ' + e.method + (e.calibrationError != null ? ' Median error on overlap days: ' + F.pct(e.calibrationError) + '.' : ''); });
  var notes = Object.keys(M.fieldNotes || {}).map(function (k) { return k + ': ' + M.fieldNotes[k]; });
  AW.details(s, 'Sources and definitions', AW.list([M.valueLabel].concat(src, est, notes)));
  if (DATA.funFacts && DATA.funFacts.length) AW.details(s, 'All ' + DATA.funFacts.length + ' checked fun facts', AW.list(DATA.funFacts.map(function (f) { return f.text; })));
  var pre = (DATA.timeline || {}).preWindow || [];
  if (pre.length) AW.details(s, 'Before the window', AW.list(pre.map(function (e) { return F.d(e.date) + ': ' + e.title + '. ' + e.detail; })));
})();
AW.foot('Generated ' + M.generatedAt.slice(0, 16).replace('T', ' ') + ' (' + M.tz + '). All dollar figures are API-equivalent value, not money paid. Everything on this page stays on your machine.');

AW.nav();
AW.renderAll();
})();
