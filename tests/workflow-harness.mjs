// Offline harness for workflows/wrapped.js. No agents run; every agent() call returns a fixture.
//   node tests/workflow-harness.mjs
// It proves that the script parses, that meta is a pure literal, that the script avoids the clock and
// randomness (the Workflow runtime throws on them), and that Discover -> Collect wiring starts the
// expected agents for different machines.
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const SRC = readFileSync(fileURLToPath(new URL('../workflows/wrapped.js', import.meta.url)), 'utf8')
let failed = 0
function test(name, fn) {
  return Promise.resolve().then(fn).then(
    () => console.log(`ok   ${name}`),
    e => { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`) },
  )
}

// --- static checks
const metaMatch = SRC.match(/^export const meta = (\{[\s\S]*?\n\})\n/m)
await test('meta is a pure literal that evaluates without any globals', () => {
  assert.ok(metaMatch, 'export const meta = {...} not found at the top')
  const meta = new Function(`"use strict"; return (${metaMatch[1]})`)()
  assert.equal(meta.name, 'agent-wrapped')
  assert.ok(meta.description)
  assert.deepEqual(meta.phases.map(p => p.title), ['Discover', 'Collect', 'Verify', 'Gap-fill', 'Synthesize', 'Build', 'Video', 'QA', 'Fix'])
})
await test('no Date.now(), Math.random() or argless new Date()', () => {
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.ok(!/Date\.now\s*\(/.test(code), 'Date.now() found')
  assert.ok(!/Math\.random\s*\(/.test(code), 'Math.random() found')
  assert.ok(!/new Date\(\s*\)/.test(code), 'new Date() found')
})
await test('no hardcoded user, home path or model', () => {
  assert.ok(!/\/home\/|\/Users\//.test(SRC), 'absolute home path found')
  assert.ok(!/model:\s*['"]/.test(SRC), 'hardcoded model found')
})

await test('every PITFALLS section the prompts name exists, and every repo file they name exists', () => {
  const pit = readFileSync(fileURLToPath(new URL('../docs/PITFALLS.md', import.meta.url)), 'utf8')
  const heads = new Set([...pit.matchAll(/^## (.+)$/gm)].map(m => m[1].trim()))
  const named = new Set([...SRC.matchAll(/"([A-Z][A-Za-z ]+)"(?=[^"]*(?:in \$\{PIT\}|section))/g)].map(m => m[1]))
  for (const n of ['Discover', 'GitHub', 'Time and windows', 'Local git', 'Value and prices', 'Retention gaps and estimates', 'Agent behaviour', 'Setup evolution', 'Timeline', 'Synthesis and copy']) named.add(n)
  for (const n of named) assert.ok(heads.has(n), `docs/PITFALLS.md has no "## ${n}" section`)
  for (const m of SRC.matchAll(/\$\{REPO\}\/([\w./-]+\.(?:md|py|mjs|js))/g)) {
    assert.ok(existsSync(fileURLToPath(new URL(`../${m[1]}`, import.meta.url))), `workflow names ${m[1]}, which does not exist`)
  }
})

// A stopped run resumes from the cache of finished agents. The cache holds a call only while its prompt and
// options are the same, so one changed character before the Build phase runs every collector again (hours).
// When you change those stages on purpose, put the new hash here and say so in the PR.
await test('the stages before Build keep their exact text, so a stopped run can resume from cache', () => {
  const a = SRC.indexOf('/* args (set by'), b = SRC.indexOf('// ---------------------------------------------------------------- Build')
  assert.ok(a > 0 && b > a, 'markers not found')
  assert.equal(createHash('sha256').update(SRC.slice(a, b)).digest('hex'), 'c5de4499eddef8344bfa03c58bb01c29201c2b6199b2a495df195e7dc491c374')
})

// --- run the body with stubs
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const body = SRC.replace(/^export const meta =/m, 'const meta =')
const run = new AsyncFunction('agent', 'pipeline', 'parallel', 'phase', 'log', 'args', 'budget', 'workflow', body)

const ARGS = {
  repo: '/r/agent-wrapped', dir: '/r/agent-wrapped/runs/2026-06-01', start: '2026-03-04', end: '2026-06-01', days: 90,
  now: '2026-06-01T14:30:00+02:00', lastDayFraction: 0.6, tz: 'Europe/Berlin', baseStart: '2025-12-04', baseEnd: '2026-03-03',
  person: { displayName: 'Robin', githubLogin: 'robin-example', githubOrgs: ['example-org'], gitRoots: ['/r/code'], knowledgeBase: null, notes: null },
}
const tool = (key, hasTokenCounts, wrapsTools = []) => ({ key, label: key, paths: [`/r/.${key}`], hasTokenCounts, wrapsTools, note: '' })
function discovery({ gh = true, repos = 3, agentTools = [], secondary = [] } = {}) {
  return {
    os: 'linux',
    github: { available: gh, login: 'robin-example', note: '' },
    gitRepos: { count: repos, roots: ['/r/code'], note: '' },
    agentTools,
    secondarySources: secondary,
    priceTable: { note: 'none' },
    setupSources: [],
    knowledgeBase: { available: false, how: '' },
    warnings: [],
  }
}
const collected = (key, gaps = []) => ({
  dataFile: `/r/data/${key}.json`, coverage: { start: '2026-03-04', end: '2026-06-01' },
  headline: [{ label: 'n', value: '1', method: 'count' }], funFacts: ['fact'], caveats: [], gaps, schemaNotes: '',
})
const verified = () => ({ verdict: 'ok', checks: [{ claim: 'n', collectorValue: '1', independentValue: '1', method: 'm', match: true }], correctionsApplied: [], funFactsRejected: [], remainingCaveats: [] })

async function simulate(disc, gapsFor = {}, opts = {}) {
  const calls = []
  const logs = []
  const agent = async (prompt, o = {}) => {
    calls.push({ label: o.label, phase: o.phase, model: o.model, schema: !!o.schema, prompt })
    const [kind, key] = (o.label || '').split(':')
    if (kind === 'discover') return disc
    if (kind === 'collect') return collected(key, gapsFor[key] || [])
    if (kind === 'verify') return verified()
    if (kind === 'gapfill') return `estimate for ${key}`
    if (kind === 'synthesize') return 'insights written'
    if (kind === 'build') return { sizeKB: 160, chatSizeKB: 8, sections: [], sectionsLeftOut: [], paletteCheck: '0 FAIL', screenshots: [], consoleErrors: 0, knownIssues: [] }
    if (kind === 'video') return opts.noVideo ? { made: false, seconds: 0, sizeMB: 0, renderSeconds: 0, scenes: [], scenesLeftOut: [], story: '', frames: [], warnings: ['ffmpeg not found'] }
      : { made: true, seconds: 58, sizeMB: 3.5, renderSeconds: 150, scenes: ['intro', 'lead'], scenesLeftOut: [], story: '{}', frames: [], warnings: [] }
    if (kind === 'qa') return { issues: opts.qaIssues ? [{ severity: 'minor', where: 'x', problem: 'y', fix: 'z' }] : [], summary: 'ok' }
    if (kind === 'fix') return 'fixed'
    throw new Error(`unexpected agent label ${o.label}`)
  }
  const pipeline = async (items, ...stages) => Promise.all(items.map(async (item, i) => {
    let prev = item
    for (const [n, st] of stages.entries()) {
      try { prev = await st(n === 0 ? item : prev, item, i) } catch { return null }
    }
    return prev
  }))
  const parallel = async thunks => Promise.all(thunks.map(t => t().catch(() => null)))
  const budget = { total: null, spent: () => 0, remaining: () => Infinity }
  const result = await run(agent, pipeline, parallel, () => {}, m => logs.push(m), { ...ARGS, ...(opts.args || {}) }, budget, async () => null)
  return { calls, logs, result, labels: calls.map(c => c.label) }
}

await test('Claude Code + Codex + Cursor (no tokens) + T3 Code (wrapper) with GitHub', async () => {
  const s = await simulate(discovery({
    agentTools: [tool('claude-code', true), tool('codex', true), tool('cursor', false), tool('t3-code', true, ['claude-code', 'codex'])],
  }))
  const collect = s.labels.filter(l => l.startsWith('collect:')).sort()
  assert.deepEqual(collect, ['collect:agent-behaviour', 'collect:gh-activity', 'collect:gh-prs', 'collect:local-git', 'collect:setup-evolution', 'collect:timeline', 'collect:tokens-claude-code', 'collect:tokens-codex'])
  for (const c of collect) assert.ok(s.labels.includes(c.replace('collect:', 'verify:')), `no verifier for ${c}`)
  assert.ok(!s.labels.includes('collect:tokens-cursor'), 'Cursor has no token counts; no token collector expected')
  assert.ok(!s.labels.includes('collect:tokens-t3-code'), 'wrapper app must not get a token collector (double count)')
  assert.equal(s.labels[0], 'discover:sources')
  assert.ok(!s.labels.some(l => l.startsWith('gapfill:')), 'no gaps -> no gap-fill agents')
  for (const l of ['synthesize:insights', 'build:page', 'video:story', 'qa:numbers', 'qa:visual', 'qa:video']) assert.ok(s.labels.includes(l), `missing ${l}`)
  assert.ok(s.labels.indexOf('build:page') < s.labels.indexOf('video:story') && s.labels.indexOf('video:story') < s.labels.indexOf('qa:numbers'), 'order must be Build, Video, QA')
  assert.equal(s.result.video, '/r/agent-wrapped/runs/2026-06-01/wrapped.mp4')
  assert.equal(s.result.html, '/r/agent-wrapped/runs/2026-06-01/wrapped.html')
  assert.ok(!s.labels.includes('fix:page'), 'no QA issues -> no fix agent')
  assert.ok(s.calls.every(c => c.model === undefined), 'model must not be set when args.model is unset')
  assert.ok(s.calls.find(c => c.label === 'collect:gh-prs').prompt.includes('robin-example'))
  assert.equal(s.result.datasets.length, 8)
})

await test('Codex only, no GitHub: no gh collectors, Codex tokens collected', async () => {
  const s = await simulate(discovery({ gh: false, agentTools: [tool('codex', true)] }), {}, { qaIssues: true })
  const collect = s.labels.filter(l => l.startsWith('collect:')).sort()
  assert.deepEqual(collect, ['collect:agent-behaviour', 'collect:local-git', 'collect:setup-evolution', 'collect:timeline', 'collect:tokens-codex'])
  assert.ok(s.labels.includes('fix:page'), 'QA issues -> fix agent')
})

await test('No git repos and no agent tools: only the timeline collector', async () => {
  const s = await simulate(discovery({ gh: false, repos: 0 }))
  assert.deepEqual(s.labels.filter(l => l.startsWith('collect:')), ['collect:timeline'])
})

await test('A retention gap starts one gap-fill agent per tool, and args.model passes through', async () => {
  const gap = { tool: 'claude-code', start: '2026-03-04', end: '2026-03-22', reason: 'transcripts deleted', secondarySource: 'app usage cache' }
  const s = await simulate(discovery({ agentTools: [tool('claude-code', true)] }), { 'tokens-claude-code': [gap], 'agent-behaviour': [gap] }, { args: { model: 'some-model' } })
  assert.deepEqual(s.labels.filter(l => l.startsWith('gapfill:')), ['gapfill:claude-code'])
  assert.ok(s.calls.every(c => c.model === 'some-model'), 'every agent gets args.model')
  const synth = s.calls.find(c => c.label === 'synthesize:insights').prompt
  assert.ok(synth.includes('gapfill-claude-code.json'), 'synthesize must read the gap-fill file')
})

const CREATIVE = ['build:page', 'video:story', 'qa:visual', 'qa:video', 'fix:page']
await test('args.buildModel sets the model of the creative stages only; the other stages keep args.model', async () => {
  const s = await simulate(discovery({ agentTools: [tool('codex', true)] }), {}, { qaIssues: true, args: { model: 'work-model', buildModel: 'taste-model' } })
  for (const l of CREATIVE) assert.equal(s.calls.find(c => c.label === l).model, 'taste-model', `${l} must use args.buildModel`)
  for (const c of s.calls.filter(c => !CREATIVE.includes(c.label))) assert.equal(c.model, 'work-model', `${c.label} must use args.model`)
  const only = await simulate(discovery({ agentTools: [tool('codex', true)] }), {}, { qaIssues: true, args: { buildModel: 'taste-model' } })
  for (const c of only.calls) assert.equal(c.model, CREATIVE.includes(c.label) ? 'taste-model' : undefined, `${c.label}: wrong model when only args.buildModel is set`)
})

await test('The video and the page share one story file, and Fix renders the video again', async () => {
  const s = await simulate(discovery({ agentTools: [tool('codex', true)] }), {}, { qaIssues: true })
  const dir = '/r/agent-wrapped/runs/2026-06-01'
  const v = s.calls.find(c => c.label === 'video:story').prompt, f = s.calls.find(c => c.label === 'fix:page').prompt
  assert.ok(v.includes(`kit/video.mjs ${dir}/data/insights.json -o ${dir}/wrapped.mp4 --poster ${dir}/wrapped-poster.png --story ${dir}/story.json`), 'video stage must render with the story file')
  assert.ok(v.includes(`-o ${dir}/wrapped.html --story ${dir}/story.json`), 'video stage must rebuild the page with the same story file')
  assert.ok(v.includes('nice -n 15'), 'renders run under nice')
  const build = `-o ${dir}/wrapped.html --story ${dir}/story.json`, render = `kit/video.mjs ${dir}/data/insights.json -o ${dir}/wrapped.mp4 --poster ${dir}/wrapped-poster.png --story ${dir}/story.json`
  assert.ok(s.calls.find(c => c.label === 'build:page').prompt.includes(build), 'build stage must name the story file that the Video stage writes')
  assert.ok(f.includes(build), 'fix stage must rebuild the page with the story file')
  assert.ok(f.includes(render), 'fix stage must render the video with the story file')
  assert.ok(s.calls.find(c => c.label === 'build:page').prompt.includes('${') === false, 'no unfilled template text')
})

await test('No Chrome or ffmpeg: the run goes on without a video and without a video audit', async () => {
  const s = await simulate(discovery({ agentTools: [tool('codex', true)] }), {}, { qaIssues: true, noVideo: true })
  assert.ok(!s.labels.includes('qa:video'), 'no video -> no video audit')
  assert.equal(s.result.video, null)
  assert.ok(s.logs.some(l => /No video: ffmpeg not found/.test(l)), 'the reason is logged')
  const f = s.calls.find(c => c.label === 'fix:page').prompt
  assert.ok(!f.includes('kit/video.mjs'), 'fix must not render a video that does not exist')
  assert.ok(f.includes('--story /r/agent-wrapped/runs/2026-06-01/story.json'), 'fix must rebuild the page with the story file, also without a video')
})

await test('A collector that returns null is reported as missing and skips its verifier', async () => {
  const disc = discovery({ agentTools: [tool('codex', true)] })
  const calls = []
  const base = async (p, o = {}) => {
    calls.push(o.label)
    if (o.label === 'discover:sources') return disc
    if (o.label === 'collect:tokens-codex') return null
    if (o.label.startsWith('collect:')) return collected(o.label.split(':')[1])
    if (o.label.startsWith('verify:')) return verified()
    if (o.label.startsWith('qa:')) return { issues: [], summary: '' }
    if (o.label === 'build:page') return null
    return 'x'
  }
  const pipeline = async (items, ...st) => Promise.all(items.map(async (it, i) => { let p = it; for (const [n, f] of st.entries()) { try { p = await f(n ? p : it, it, i) } catch { return null } } return p }))
  const parallel = async th => Promise.all(th.map(t => t().catch(() => null)))
  const r = await run(base, pipeline, parallel, () => {}, () => {}, ARGS, {}, async () => null)
  assert.deepEqual(r.missing, ['tokens-codex'])
  assert.ok(!calls.includes('verify:tokens-codex'))
})

await test('Missing required args fail fast', async () => {
  await assert.rejects(() => run(async () => null, async () => [], async () => [], () => {}, () => {}, { repo: '/r' }, {}, async () => null), /required/)
})

console.log(failed ? `\n${failed} test(s) failed` : '\nall tests passed')
process.exit(failed ? 1 : 0)
