#!/usr/bin/env node
// Check the kit's categorical palette against a chart surface.
//
//   node kit/check_palette.mjs                 -> checks the light and dark steps in kit/palette.css
//   node kit/check_palette.mjs "#aaa,#bbb" --surface "#151514"
//
// Checks (computed, never eyeballed):
//   contrast  - WCAG contrast of each colour against the surface. Below 3:1 is a WARN:
//               the chart must then have the table view or direct labels.
//   normal    - OKLab distance x100 between neighbouring slots. FAIL below 15.
//   cvd       - the same distance under simulated protanopia and deuteranopia
//               (Machado et al. 2009, severity 1). FAIL below 6, WARN from 6 to 8.
// Neighbouring slots are the ones that touch in stacks and grouped bars, so slot ORDER matters.
// Exit code 1 when any FAIL is found.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const hex2rgb = h => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); };
const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const lum = rgb => { const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
function oklabLin([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const sim = (linRgb, M) => M.map(row => Math.min(1, Math.max(0, row[0] * linRgb[0] + row[1] * linRgb[1] + row[2] * linRgb[2])));
const dE = (a, b) => 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function check(colors, surface, name) {
  const s = hex2rgb(surface);
  const rgbs = colors.map(hex2rgb);
  const lins = rgbs.map(c => c.map(lin));
  let fails = 0, warns = 0;
  console.log(`\n${name}: ${colors.length} slots on ${surface}`);
  colors.forEach((c, i) => {
    const cr = contrast(rgbs[i], s);
    const flag = cr < 3 ? 'WARN (needs table view or direct labels)' : 'ok';
    if (cr < 3) warns++;
    console.log(`  slot ${i + 1} ${c}  contrast ${cr.toFixed(2)}:1  ${flag}`);
  });
  for (let i = 0; i < colors.length - 1; i++) {
    const n = dE(oklabLin(lins[i]), oklabLin(lins[i + 1]));
    const p = dE(oklabLin(sim(lins[i], CVD.protan)), oklabLin(sim(lins[i + 1], CVD.protan)));
    const d = dE(oklabLin(sim(lins[i], CVD.deutan)), oklabLin(sim(lins[i + 1], CVD.deutan)));
    const worst = Math.min(p, d);
    let flag = 'ok';
    if (n < 15 || worst < 6) { flag = 'FAIL'; fails++; } else if (worst < 8) { flag = 'WARN'; warns++; }
    console.log(`  ${i + 1}-${i + 2}  normal ${n.toFixed(1)}  protan ${p.toFixed(1)}  deutan ${d.toFixed(1)}  ${flag}`);
  }
  return { fails, warns };
}

const argv = process.argv.slice(2);
let total = { fails: 0, warns: 0 };
const add = r => { total.fails += r.fails; total.warns += r.warns; };
if (argv[0] && argv[0].startsWith('#')) {
  const si = argv.indexOf('--surface');
  add(check(argv[0].split(',').map(x => x.trim()), si > -1 ? argv[si + 1] : '#151514', 'palette'));
} else {
  // the slots are in palette.css; the surfaces they are checked against are the page's fallback backgrounds
  const read = f => readFileSync(join(dirname(fileURLToPath(import.meta.url)), f), 'utf8');
  const css = read('palette.css') + read('wrapped.css');
  const block = sel => { const m = css.match(new RegExp(sel.replace(/[.]/g, '\\.') + '\\s*\\{([^}]*)\\}')); if (!m) throw new Error('no block ' + sel); return m[1]; };
  const slots = b => [1, 2, 3, 4, 5, 6, 7, 8].map(k => (b.match(new RegExp('--s' + k + ':(#[0-9a-fA-F]{3,6})')) || [])[1]).filter(Boolean);
  const bg = (b, k) => (b.match(new RegExp(k + ':(#[0-9a-fA-F]{3,6})')) || [])[1];
  const root = block(':root'), rootLight = css.match(/prefers-color-scheme:light\)\{:root\{([^}]*)\}/)[1];
  add(check(slots(block('html.lt .aw')), bg(rootLight, '--fb-bg'), 'light steps'));
  add(check(slots(block('.awv,html.dk .aw')), bg(root, '--fb-bg'), 'dark steps'));
}
console.log(`\n${total.fails} FAIL, ${total.warns} WARN`);
process.exit(total.fails ? 1 : 0);
