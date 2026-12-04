#!/usr/bin/env node
// Checks of kit/core.js (window.AWC) that need no browser.   node tests/core.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const window = {}
vm.runInNewContext(readFileSync(new URL('../kit/core.js', import.meta.url), 'utf8'), { window, Intl })
const { rowRatio, F, model } = window.AWC

// A change says "stopped" only when the measure ended at zero
assert.equal(F.ratio(rowRatio({ a: 10, b: 0, ratio: 0 })), 'stopped')
assert.equal(F.ratio(rowRatio({ a: 10, b: 0.03, ratio: 0 })), '÷333.3', 'a ratio that only rounds to 0 is not a stop')
assert.equal(rowRatio({ a: 10, b: null, ratio: null }), null, 'a missing value is no change, not a stop')
assert.equal(rowRatio({ a: 2, b: 5, ratio: 2.5 }), 2.5)
assert.equal(rowRatio({ a: 2, b: 5 }), 2.5, 'no stored ratio: from the values')
assert.equal(rowRatio({ a: 0, b: 5 }), null, 'no ratio from a start at 0')

// The model keeps only eras that lie in the window, numbered from 1, with their day indexes
const m = model({ meta: {}, daily: [{ date: '2026-01-01' }, { date: '2026-01-02' }, { date: '2026-01-03' }],
  timeline: { eras: [{ name: 'Out', start: '2025-12-01', end: '2025-12-31' }, { name: 'In', start: '2026-01-02', end: '2026-01-03' }] } })
assert.deepEqual(JSON.parse(JSON.stringify(m.eras)), [{ name: 'In', start: '2026-01-02', end: '2026-01-03', i0: 1, i1: 2, n: 1 }])
console.log('core: all checks passed')
