export const meta = {
  name: 'agent-wrapped',
  description: 'Build a Wrapped-style retrospective of one person\'s GitHub and AI coding agent use: discover, collect, verify, gap-fill, synthesize, build, QA, fix',
  whenToUse: 'Launched by the agent-wrapped skill with args from the settings question round. Manual runs only.',
  phases: [
    { title: 'Discover', detail: 'inventory the data sources on this machine' },
    { title: 'Collect', detail: 'one agent per source writes a dataset' },
    { title: 'Verify', detail: 'independent recount of each dataset; may correct in place' },
    { title: 'Gap-fill', detail: 'labelled, calibrated estimates for missing days' },
    { title: 'Synthesize', detail: 'one chart-ready insights.json' },
    { title: 'Build', detail: 'bespoke page from the kit, plus the chat summary' },
    { title: 'Video', detail: 'the story video from the same insights.json' },
    { title: 'QA', detail: 'number audit, visual audit in a real browser, video audit' },
    { title: 'Fix', detail: 'apply QA findings' },
  ],
}

/* args (set by skills/agent-wrapped/SKILL.md; scripts cannot read the clock):
   { repo, dir, start, end, days, now, lastDayFraction, tz, baseStart, baseEnd (null = no baseline),
     person: { displayName, githubLogin, githubOrgs: [], gitRoots: [], knowledgeBase: null | string, notes: null | string },
     model: optional model name passed through to every agent } */
const A = args || {}
const P = A.person || {}
const REPO = A.repo
const DIR = A.dir
const DATA = `${DIR}/data`
const PIT = `${REPO}/docs/PITFALLS.md`
const MO = A.model ? { model: A.model } : {}
if (!REPO || !DIR || !A.start || !A.end || !A.tz) throw new Error('args.repo, dir, start, end and tz are required')

const BASE = `
CONTEXT
- You help build "agent-wrapped": a personal retrospective of ${P.displayName || 'the user'}'s GitHub and AI coding agent use.
- Window: ${A.start} 00:00 to ${A.end} (now: ${A.now}; the last day is partial, about ${Math.round((A.lastDayFraction || 1) * 100)}% elapsed). ${A.days} days. Time zone ${A.tz}: bucket every daily series by local date in this zone (YYYY-MM-DD).
- Baseline: ${A.baseStart ? `${A.baseStart} to ${A.baseEnd} (compute where cheap and where data exists; say when it does not)` : 'none (the user turned it off)'}.
- GitHub: login ${P.githubLogin || '(none)'}; orgs in scope: ${(P.githubOrgs || []).join(', ') || '(none)'}. Only repos owned by that login or those orgs.
- Local git roots: ${(P.gitRoots || []).join(', ') || '(none)'}.
- Run directory: ${DIR}. Datasets go to ${DATA}/<key>.json (compact JSON). Your scripts go to ${DIR}/scripts/ (collectors) or ${DIR}/verify/ (verifiers). This directory is private and never committed.
- READ-ONLY on every source: no GitHub writes, no git fetch/commit/checkout, no config edits, no deletes. Open SQLite read-only (URI mode=ro, or copy the db with its -wal/-shm into ${DIR}/scripts/ when the disk has room).
- The machine may be shared: run heavy scans one at a time under "nice -n 15" (and "ionice -c3" on Linux). No parallel fan-out of heavy jobs.
- Python: python3, or "uv run --no-project --with <pkg> python3 x.py" for packages (zstandard, orjson). Never pip install.
- Privacy: never print or store secrets, tokens or credentials. Do not copy prompt text or message bodies; titles or labels up to ~80 characters only. Nothing leaves this machine: no uploads, no public URLs.
- Count, do not estimate, where you can count. Label every approximation.
- Known pitfalls with fixes: ${PIT}. Read the sections named in your task before you start.
`

const LIST = { type: 'array', items: { type: 'string' } }
const DISCOVER_SCHEMA = {
  type: 'object',
  properties: {
    os: { type: 'string' },
    github: { type: 'object', properties: { available: { type: 'boolean' }, login: { type: 'string' }, note: { type: 'string' } }, required: ['available', 'note'] },
    gitRepos: { type: 'object', properties: { count: { type: 'integer' }, roots: LIST, note: { type: 'string' } }, required: ['count', 'roots', 'note'] },
    agentTools: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'kebab-case, e.g. claude-code, codex, cursor, opencode, copilot-cli, gemini-cli, aider, grok, pi' },
          label: { type: 'string' },
          paths: LIST,
          hasTokenCounts: { type: 'boolean', description: 'true only if per-request token usage is stored locally' },
          wrapsTools: { ...LIST, description: 'tool keys this app drives (e.g. a desktop app that runs Claude Code and Codex); its tokens are already in those tools, so it gets NO token collector' },
          earliest: { type: 'string' },
          latest: { type: 'string' },
          sizeMB: { type: 'number' },
          note: { type: 'string', description: 'retention settings, suspected deleted periods, format quirks' },
        },
        required: ['key', 'label', 'paths', 'hasTokenCounts', 'wrapsTools', 'note'],
      },
    },
    secondarySources: {
      type: 'array',
      items: { type: 'object', properties: { key: { type: 'string' }, label: { type: 'string' }, paths: LIST, covers: LIST, note: { type: 'string' } }, required: ['key', 'label', 'paths', 'covers', 'note'] },
    },
    priceTable: { type: 'object', properties: { path: { type: 'string' }, note: { type: 'string' } }, required: ['note'] },
    setupSources: LIST,
    knowledgeBase: { type: 'object', properties: { available: { type: 'boolean' }, how: { type: 'string' } }, required: ['available', 'how'] },
    warnings: LIST,
  },
  required: ['os', 'github', 'gitRepos', 'agentTools', 'secondarySources', 'priceTable', 'setupSources', 'knowledgeBase', 'warnings'],
}

const COLLECT_SCHEMA = {
  type: 'object',
  properties: {
    dataFile: { type: 'string' },
    coverage: { type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' } }, required: ['start', 'end'] },
    headline: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' }, method: { type: 'string' } }, required: ['label', 'value', 'method'] } },
    funFacts: LIST,
    caveats: LIST,
    gaps: {
      type: 'array',
      description: 'window days with missing data (for example transcripts deleted by retention) that a secondary source could estimate',
      items: { type: 'object', properties: { tool: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, reason: { type: 'string' }, secondarySource: { type: 'string' } }, required: ['tool', 'start', 'end', 'reason', 'secondarySource'] },
    },
    schemaNotes: { type: 'string' },
  },
  required: ['dataFile', 'coverage', 'headline', 'funFacts', 'caveats', 'gaps', 'schemaNotes'],
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['ok', 'corrected', 'unreliable'] },
    checks: { type: 'array', items: { type: 'object', properties: { claim: { type: 'string' }, collectorValue: { type: 'string' }, independentValue: { type: 'string' }, method: { type: 'string' }, match: { type: 'boolean' } }, required: ['claim', 'collectorValue', 'independentValue', 'method', 'match'] } },
    correctionsApplied: LIST,
    funFactsRejected: LIST,
    remainingCaveats: LIST,
  },
  required: ['verdict', 'checks', 'correctionsApplied', 'funFactsRejected', 'remainingCaveats'],
}

const COLLECT_OUTPUT = `
OUTPUT
- Write the dataset to the path above. Add a top-level "collector" object: {headline, funFacts, caveats, gaps, coverage, schemaNotes} (the same as your structured output), so later stages can read it from the file.
- Daily series: one row per window date, null where unknown (never 0 for missing).
- Structured output: dataFile, coverage, 6-15 headline numbers (label, value, method), 8-20 fun facts with concrete numbers (surprising or delightful, each backed by the data), caveats, gaps (empty if none) and schemaNotes (the JSON layout, so a later agent can chart it without reading your scripts).`

// ---------------------------------------------------------------- Discover
phase('Discover')
const disc = await agent(`${BASE}
TASK: Inventory which data sources exist on THIS machine. Do not collect data yet; only find, size and date the sources. Read the "Discover" section of ${PIT}.
Check each and report what exists (paths, earliest and latest dates from file names or mtimes, size, whether per-request token counts are stored):
- GitHub: "gh auth status" and "gh api user --jq .login" (must match ${P.githubLogin || 'any login'}); note rate-limit headroom.
- Local git repos under: ${(P.gitRoots || []).join(', ') || '(no roots given: skip)'}. Count repos (skip node_modules, vendor, caches). Note linked worktrees.
- Claude Code: ~/.claude/projects/**/*.jsonl (incl. */subagents/), ~/.claude/history.jsonl, ~/.claude/settings.json (cleanupPeriodDays = transcript retention; default deletion after 30 days).
- Codex: ~/.codex/sessions/YYYY/MM/DD/*.jsonl, ~/.codex/archived_sessions (may be .jsonl.zst), ~/.codex/config.toml and backups.
- T3 Code: ~/.t3/userdata (state sqlite files, usage caches, price table). It drives other agent CLIs: mark wrapsTools.
- Cursor (~/.cursor, ~/.config/Cursor, ~/Library/Application Support/Cursor), opencode (~/.local/share/opencode), GitHub Copilot CLI (~/.copilot), Gemini CLI (~/.gemini), Aider (.aider.chat.history.md in repos, ~/.aider*), Grok (~/.grok), pi (~/.pi), and folders that look like session archives (e.g. ~/session-archive*, backups of ~/.claude or ~/.codex).
- Any other agent tool you find in ~ or in common app-data folders.
- Price tables on disk (e.g. a LiteLLM model_prices JSON in an app's data folder).
- Setup history: agent rules files (AGENTS.md, CLAUDE.md, .cursorrules) and their git history or backups, skills/plugins/hooks folders, settings backups, scheduled jobs (systemd user timers or launchd agents) related to agents.
- Knowledge base: ${P.knowledgeBase ? `the user named "${P.knowledgeBase}": find how to read it (path, CLI or MCP tool)` : 'none named: set available=false'}.
Linux and macOS paths differ: check both forms. Do not read message bodies. Return the structured inventory; warnings for anything odd (huge sizes, retention that deleted history inside the window, unreadable files).`, { label: 'discover:sources', phase: 'Discover', schema: DISCOVER_SCHEMA, ...MO })

if (!disc) throw new Error('Discover returned nothing; cannot continue')
const tools = disc.agentTools || []
const tokenTools = tools.filter(t => t.hasTokenCounts && !(t.wrapsTools && t.wrapsTools.length))
const toolList = tools.map(t => `${t.label} (${t.key}): ${t.paths.join(', ')}; ${t.note}`).join('\n  ')
const secList = (disc.secondarySources || []).map(s => `${s.label}: ${s.paths.join(', ')} (covers ${s.covers.join(', ') || '-'}; ${s.note})`).join('\n  ')
log(`Discovered: GitHub ${disc.github.available ? 'yes' : 'no'}, ${disc.gitRepos.count} git repos, agent tools: ${tools.map(t => t.key).join(', ') || 'none'}; token collectors: ${tokenTools.map(t => t.key).join(', ') || 'none'}`)
const SOURCES = `
SOURCES FOUND BY DISCOVER
- Agent tools:
  ${toolList || '(none)'}
- Secondary sources (app databases, usage caches, archives):
  ${secList || '(none)'}
- Price table: ${disc.priceTable.path || '(none on disk)'}; ${disc.priceTable.note}
`

// ---------------------------------------------------------------- collectors (only for sources that exist)
const C = []
if (disc.github.available) {
  C.push({ key: 'gh-prs', prompt: `TASK: Every pull request authored by ${P.githubLogin} in scope, created OR merged in the window (and the baseline if set), plus PRs in those repos by others and by bots, kept separate. Read "GitHub" and "Time and windows" in ${PIT}.
- Search caps at 1000 results per query: use GraphQL search sliced by day (smaller if a day nears 1000) on created: and merged: ranges, dedupe by PR id, and prove completeness (log the largest slice). Do not trust the closed: qualifier; it undercounts closed-unmerged PRs. Cross-check totals with a per-repo listing.
- Attribute by author login. Bots and agent accounts (for example the Copilot coding agent) are separate authors, even when GitHub search counts them as the user's.
- Per PR: repo, number, title (<=80 chars), createdAt, mergedAt, closedAt, state, isDraft, additions, deletions, changedFiles, headRefName, baseRefName, labels, commits count, reviews and comments counts, mergedBy, author.
- Compute: daily opened/merged/closed-unmerged; totals; merge rate; time to merge (median, p90, fastest, slowest; buckets <5m, 5-60m, 1-4h, 4-24h, 1-7d, >7d) for window and baseline; size buckets with and without data/generated giants; per-repo counts; weekday x hour heatmap of creation (local time); branch-prefix families by week (exact prefix definitions in the dataset); title type mix; biggest merge day; longest daily merge streak; repo number milestones (#100, #500 ...), dated in local time; weekly series; baseline headline totals.
- Dataset: ${DATA}/gh-prs.json` })
  C.push({ key: 'gh-activity', prompt: `TASK: GitHub activity beyond PRs. Read "GitHub" and "Time and windows" in ${PIT}.
- contributionsCollection for ${P.githubLogin} (window and baseline): calendar days (GitHub calendar dates are UTC; say so), totals, restricted contributions.
- Repos owned by the login and orgs: createdAt, pushedAt, language, visibility, archived; repos created or archived in the window.
- Default-branch commits per repo in the window (default branch may not be main), split by author login: the user's own vs others vs bots. Flag imported upstream history (commits that predate the repo or are by other people in a fork or import); it inflates baselines.
- Issues created/closed in the window (day-sliced), by author; median time to close.
- Actions runs per repo (the API caps total_count; slice by date until each slice is complete; log every cap); conclusions; failure rate by week.
- Releases and tags in the window (release publishedAt, not createdAt).
- Dataset: ${DATA}/gh-activity.json` })
}
if (disc.gitRepos.count > 0) {
  C.push({ key: 'local-git', prompt: `TASK: Local git history across every repo under ${disc.gitRepos.roots.join(', ')}. Read "Local git" and "Time and windows" in ${PIT}.
- Dedupe commits by SHA across repos and linked worktrees. Use local refs plus remote-tracking refs already present (do not fetch). Exclude tool snapshot refs (e.g. refs/t3/*, refs/codex/*, stash).
- "Mainline" = reachable from the repo's real default branch (read origin/HEAD, but check it against the GitHub default branch when gh works; they can differ).
- Per commit in the window: repo, sha, author, author date (local), Co-Authored-By trailers classified by tool and model named (Claude models, Cursor, Copilot, other human, none), numstat.
- Exclude lockfiles, build output, minified, vendored, binary, data/fixture files and unpacked office XML from code line totals; report their volume separately.
- Compute: work commits per day (non-merge, user identities); lines added/removed per day; per repo; language mix; weekday x hour heatmap; AI-trailer share by week and by model; commit type mix; biggest commit; streaks; most edited files; net code lines; baseline totals (repos still on disk only; say so).
- Dataset: ${DATA}/local-git.json` })
}
for (const t of tokenTools) {
  C.push({ key: `tokens-${t.key}`, prompt: `TASK: ${t.label} token usage and API-equivalent value. Sources: ${t.paths.join(', ')}. Notes from Discover: ${t.note}. Read "Value and prices", "Retention gaps and estimates", "Time and windows" and the section for this tool in ${PIT}.
- Per local day x model: requests, input, output, cache write (5m/1h split if present), cache read (or cached input), reasoning tokens if separate. Main thread vs subagent/sidechain where the format shows it. Per project (cwd -> repo name). Sessions per day; longest session by active time (gaps <= 15 min), not wall time.
- Dedupe exactly as ${PIT} says for this tool (for example message.id + requestId for Claude Code; per-call last usage for Codex, not the cumulative counter; sessions present in both live and archived folders).
- Value: API list price per model from ${disc.priceTable.path || 'the official price pages'} (check tiers). Where a model is missing or a table price disagrees with the official price, use the official price and record it. Label it "API-equivalent value", not money paid. Also compute cache savings net (value without caching minus measured) and gross (cache-read saving before the cache-write premium).
- Coverage: find the first and last day with data. If retention or deletion removed days inside the window, report each range in "gaps" and name a secondary source that could estimate it (from: ${(disc.secondarySources || []).map(s => s.label).join(', ') || 'none found'}).
- Model mix by week; cache hit share; tokens by weekday x hour; baseline totals if data exists (partial coverage must be flagged and compared per active day).
- Dataset: ${DATA}/tokens-${t.key}.json` })
}
if (tools.length) {
  C.push({ key: 'agent-behaviour', prompt: `TASK: How the user works with agents, measured across every tool. Read "Agent behaviour" and "Time and windows" in ${PIT}.
- Messages the user typed per day per tool (exclude agent-written and subagent messages; avoid counting the same message in an app and in the CLI it drives). Agent runs/turns per day; agent hours (sum of turn durations; parallel runs add up; exclude queued-never-started runs); subagents started per day; delegation share (runs that started a subagent or workflow).
- Tool-call mix by ISO week per tool (shell, read, edit/write, subagent/workflow, skill, MCP by server, web, other). Note that some tools wrap real calls in a code cell (Codex "exec"): count what is visible and say so.
- Top skills and slash commands; MCP server share by week; busiest hour; longest thread by active time; first-30-days vs last-30-days per-day averages for 6-10 metrics.
- Use the app databases found by Discover for run, thread and PR-link counts; open SQLite read-only. Copy only if the disk has room.
- Dataset: ${DATA}/agent-behaviour.json` })
  C.push({ key: 'setup-evolution', prompt: `TASK: A dated timeline of how the user's agent setup changed in the window (and just before, if it explains a change). Read "Setup evolution" and "Time and windows" in ${PIT}.
- Evidence: ${(disc.setupSources || []).join(', ') || 'agent rules files, skills, hooks, settings and their backups'}; git history of any repo that versions rules or skills; tool config backups; scheduled agent jobs; MCP servers configured.
- Rules-file size per day (words) and versions per day. If the rules file is not in git, recover versions from transcripts that embed it (first-seen time = upper bound) and from backups.
- Skills count per day; hooks added/removed with dates; tools built or adopted; model and default-setting switches.
- Events {date, category: tooling|rules|skills|models|automation|process, title <= 60 chars, detail one plain sentence, evidence path or commit}. Dates in local time (convert UTC timestamps).
- 3-6 named eras {start, end, name, short (<= 14 chars), oneLine}: how the user worked in each. Eras must not overlap and must cover the window.
- Dataset: ${DATA}/setup-evolution.json` })
}
C.push({ key: 'timeline', prompt: `TASK: Project milestones in the window, for the "Projects" lane of the timeline. Read "Timeline" in ${PIT}.
- Sources: repo creation, archive and rename dates (GitHub if available, else first commits), tagged releases, README or CHANGELOG milestones, big merges${P.knowledgeBase ? `, and the knowledge base the user named: ${disc.knowledgeBase.how}` : ''}.
- Events {date, category: project|release|repo|decision, title <= 60 chars, detail one plain sentence, source, dateConfidence exact|approx}. 15-45 events. No money amounts, no personal details about other people, nothing confidential; client or company names only if they appear in the user's own repo names.
${P.notes ? `- The user added: ${P.notes}` : ''}
- Dataset: ${DATA}/timeline.json` })

log(`Collectors: ${C.map(c => c.key).join(', ')}`)

// ---------------------------------------------------------------- Collect -> Verify (no barrier between them)
phase('Collect')
const results = await pipeline(
  C,
  c => agent(`${BASE}${SOURCES}\n${c.prompt}\n${COLLECT_OUTPUT}`, { label: `collect:${c.key}`, phase: 'Collect', schema: COLLECT_SCHEMA, ...MO }),
  (res, c) => {
    if (!res) return null
    const heads = res.headline.map(h => `- ${h.label}: ${h.value} (${h.method})`).join('\n')
    const facts = res.funFacts.map(f => `- ${f}`).join('\n')
    return agent(`${BASE}
TASK: Adversarially verify another agent's dataset "${c.key}". Assume it has mistakes until you prove otherwise. Read the matching sections of ${PIT}.
Dataset: ${res.dataFile}
Layout: ${res.schemaNotes}
Collector headline numbers:
${heads}
Collector fun facts:
${facts}
Do this:
1. Recompute at least 5 of the most important headline numbers with a DIFFERENT method or source (another API query, raw files instead of a cache, another dedupe key, git rev-list, a per-repo listing). Do not read the collector's scripts in ${DIR}/scripts/ before you have your own number.
2. Check consistency: daily series sum to totals; no dates outside the window; local-time bucketing; no double counting (worktrees, duplicate message ids, live + archived sessions, PRs across slices, repos that moved owner); weekday names match dates.
3. Check every fun fact against the data. List wrong or unsupported ones in funFactsRejected (quote them, then say why).
4. When a number is wrong and you are sure of the fix, correct the dataset in place (keep a copy as ${DIR}/verify/${c.key}.before.json) and write a top-level "verification" object {verdict, checks, corrections, rejectedFacts, remainingCaveats, definitions}. Always write the "verification" object, even when everything matches.
Return verdict ok | corrected | unreliable.`, { label: `verify:${c.key}`, phase: 'Verify', schema: VERIFY_SCHEMA, ...MO })
      .then(v => ({ key: c.key, collected: res, verification: v }))
  },
)
const out = results.filter(Boolean)
const missing = C.map(c => c.key).filter(k => !out.find(o => o.key === k))
if (missing.length) log(`Missing datasets: ${missing.join(', ')}`)
const unverified = out.filter(o => !o.verification).map(o => o.key)
if (unverified.length) log(`Not verified: ${unverified.join(', ')}`)
const rejected = out.flatMap(o => (o.verification ? o.verification.funFactsRejected : []).map(f => `[${o.key}] ${f.slice(0, 220)}`))
const fixedCount = out.reduce((n, o) => n + (o.verification ? o.verification.checks.filter(x => !x.match).length : 0), 0)
log(`Verify: ${fixedCount} mismatches, ${rejected.length} rejected facts`)

// ---------------------------------------------------------------- Gap-fill (one agent per gapped tool)
phase('Gap-fill')
const gapMap = {}
for (const o of out) for (const g of o.collected.gaps || []) {
  const k = g.tool
  if (!gapMap[k]) gapMap[k] = { ...g, ranges: [] }
  gapMap[k].ranges.push(`${g.start}..${g.end} (${g.reason})`)
}
const gaps = Object.values(gapMap)
let gapResults = []
if (!gaps.length) log('No coverage gaps reported; skipping gap-fill')
else gapResults = (await pipeline(gaps, g => agent(`${BASE}${SOURCES}
TASK: ${g.tool} data is missing for ${g.ranges.join('; ')}. Build a calibrated, clearly labelled ESTIMATE for those days. Read "Retention gaps and estimates" in ${PIT}.
- Secondary source: ${g.secondarySource}. Find per-day signals there that track this tool's usage (for example main-thread request events with token sizes, turns per day, sessions per day).
- Calibrate on overlap days where BOTH the true data and the secondary source exist: fit a simple, explainable model (ratio estimator; then a subagent multiplier from the true data in the era closest to the gap). Report the median absolute % error per day on the overlap days, and a leave-one-week-out error.
- Apply it to the gap days only. Per day: estimated requests, tokens, API-equivalent value, with a low/high band. Never overwrite measured data.
- Write ${DATA}/gapfill-${g.tool}.json {tool, ranges, method (plain sentences), calibration {overlapDays, medianAbsPctError, params}, daily [{date, requests, tokens, value, valueLow, valueHigh}], totals, caveats}.
Return a 5-line summary: totals, band, calibration error, and what share of usage the secondary source cannot see.`, { label: `gapfill:${g.tool}`, phase: 'Gap-fill', ...MO }))).filter(Boolean)

// ---------------------------------------------------------------- Synthesize
phase('Synthesize')
const datasets = out.map(o => `${o.collected.dataFile} (verdict ${o.verification ? o.verification.verdict : 'not verified'})`).join('\n- ')
const synth = await agent(`${BASE}
INPUT
- Verified datasets (each has "collector" and "verification" objects; use verifier-corrected values where they differ):
- ${datasets}
- Gap-fill files: ${gaps.length ? gaps.map(g => `${DATA}/gapfill-${g.tool}.json`).join(', ') : 'none'}${gapResults.length ? `\n- Gap-fill summaries:\n${gapResults.join('\n')}` : ''}
- REJECTED facts. Never reuse them, not even reworded:
${rejected.map(r => `  - ${r}`).join('\n') || '  (none)'}
TASK: Write ONE chart-ready file ${DATA}/insights.json that follows the contract in ${REPO}/docs/INSIGHTS.md exactly. The page builder will read only this file. Read "Synthesis and copy" in ${PIT}.
- Compute it with a script (${DIR}/scripts/synthesize.py). Do not hand-type numbers. Editorial choices (which events, awards, era names) are fine by hand.
- meta.person.displayName = "${P.displayName || 'You'}". meta.window.lastDayFraction = ${A.lastDayFraction}. meta.tools: one entry per agent tool with a fixed colour slot (1..8) in order of value, so colour follows the tool on every chart. Wrapper apps are not tools here.
- null for anything a source does not cover (never 0 for missing). Sections without data must be null or [] as INSIGHTS.md says; the page then leaves them out.
- Estimated values go only in valueEst/tokensEst and meta.estimates; measured values never mix with them.
- Pick the fun stats from THIS person's data: 12 awards (big number, short title, one sentence) and 20-35 funFacts, each traced to a dataset field, marked verified:true only if a verifier confirmed it or you recomputed it. Surprising contrasts, records and oddities beat totals.
- Copy: second person ("you"), short plain sentences, concrete numbers, dates as "D Mon". Every dollar figure is API-equivalent value, never "spent" or "paid".
- Run "python3 ${REPO}/kit/check_insights.py ${DATA}/insights.json" and fix every problem it reports. Keep the file under 250 KB.
Return: the hero numbers, the 12 award titles, which INSIGHTS sections are null and why, and the check output.`, { label: 'synthesize:insights', phase: 'Synthesize', ...MO })

// ---------------------------------------------------------------- Build
// From here on the stages are creative: Build, Video, the visual and video QA, and Fix.
// args.buildModel (optional) names the model for them; without it they use args.model, like every other stage.
phase('Build')
const MB = A.buildModel ? { model: A.buildModel } : MO
const HTML = `${DIR}/wrapped.html`
const CHAT = `${DIR}/wrapped-chat.html`
const VIDEO = `${DIR}/wrapped.mp4`
const POSTER = `${DIR}/wrapped-poster.png`
const STORY = `${DIR}/story.json`
// The page and the video always get the same story file. Until the Video stage writes it, it means "no options".
const BUILD_PAGE = `python3 ${REPO}/kit/build.py ${DATA}/insights.json ${DIR}/page.js -o ${HTML} --story ${STORY}`
const RENDER = `nice -n 15 node ${REPO}/kit/video.mjs ${DATA}/insights.json -o ${VIDEO} --poster ${POSTER} --story ${STORY}`
const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    sizeKB: { type: 'number' },
    chatSizeKB: { type: 'number' },
    sections: LIST,
    sectionsLeftOut: LIST,
    paletteCheck: { type: 'string' },
    screenshots: LIST,
    consoleErrors: { type: 'integer' },
    knownIssues: LIST,
  },
  required: ['sizeKB', 'chatSizeKB', 'sections', 'sectionsLeftOut', 'paletteCheck', 'screenshots', 'consoleErrors', 'knownIssues'],
}
const build = await agent(`${BASE}
INPUT: ${DATA}/insights.json (read only this). Synthesis summary: ${synth}
TASK: Build the Wrapped page for this person in the fixed format of ${REPO}/docs/FORMAT.md. The page is a small web app for viewing the result: a story player at the top, a section bar, an interactive timeline, then the sections.
1. Read ${REPO}/docs/FORMAT.md (section order, copy voice, visual system, host rules) and the kit API in ${REPO}/kit/wrapped.js. If the "dataviz" skill is available, invoke it and follow it; otherwise follow the visual rules in FORMAT.md.
2. Copy ${REPO}/examples/demo-page.js to ${DIR}/page.js and adapt it: write the section ledes and notes for THIS person's data, drop charts whose data is null, add a bespoke chart only where the data has a story the reference page cannot tell (use kit helpers; keep the visual system). Keep colour-follows-entity: use the slots in meta.tools and keys. Keep the story player, the section bar and the era buttons of the timeline.
3. Build: ${BUILD_PAGE} (fails over 512 KB or on any external request). ${STORY} does not exist yet: the Video stage writes it and builds the page again.
4. Chat summary: python3 ${REPO}/kit/chat.py ${DATA}/insights.json -o ${CHAT} (<= ~10 KB, under 2000 px tall).
5. Palette: node ${REPO}/kit/check_palette.mjs must report 0 FAIL. Run the dataviz skill's validator too when it is available.
6. Check in a real browser: open file://${HTML} (your own tab only; close it when done) at 728 px and 390 px wide, dark and light colour scheme. Save screenshots to ${DIR}/shots/build-*.png and LOOK at them. Fix overlaps, clipped labels, overflow and empty charts. Zero console errors. Hover the timeline and one weekly chart to check tooltips. Play the story once, pick one era button, and click one link in the section bar.
Return the structured result.`, { label: 'build:page', phase: 'Build', schema: BUILD_SCHEMA, ...MB })

// ---------------------------------------------------------------- Video (the same insights.json as the page)
phase('Video')
const VIDEO_SCHEMA = {
  type: 'object',
  properties: {
    made: { type: 'boolean', description: 'false when Chrome or ffmpeg is missing; say which in warnings' },
    seconds: { type: 'number' },
    sizeMB: { type: 'number' },
    renderSeconds: { type: 'number' },
    scenes: LIST,
    scenesLeftOut: { ...LIST, description: 'scene key and why (no data, or skipped in story.json)' },
    story: { type: 'string', description: 'the story.json you wrote, and why you chose those awards and lines' },
    frames: LIST,
    warnings: LIST,
  },
  required: ['made', 'seconds', 'sizeMB', 'renderSeconds', 'scenes', 'scenesLeftOut', 'story', 'frames', 'warnings'],
}
const video = await agent(`${BASE}
INPUT: ${DATA}/insights.json (read only this). The page ${HTML} is built already${build ? '' : ' (the build stage reported nothing; check that the file exists)'}.
TASK: Make the story video for this person: a short vertical video (1080 x 1920, under one minute, no audio) with the same numbers as the page. The kit draws it; you choose what it tells.
1. Read section 6 of ${REPO}/docs/FORMAT.md (scenes, story options, checks) and the header of ${REPO}/kit/video.mjs. Do not edit the kit.
2. Stills first (a few seconds): node ${REPO}/kit/video.mjs ${DATA}/insights.json --stills ${DIR}/shots/story. It writes one PNG per scene and prints a WARNING for a scene that holds more than fits. LOOK at every still (make a copy at most 1568 px on the long side before you read it).
3. Write ${STORY}: {"awards": [three indexes into insights.awards], "kicker": "...", "outro": "...", "skip": [scene keys]}. Pick the three awards that are the most surprising and the easiest to read in three seconds (short big number, short sentence). "kicker" is the line under the day count on the first scene; "outro" is the last line. Both follow the copy voice in FORMAT.md: second person, plain, no hype, at most 6 words. Skip a scene only when its still reads badly and insights.json cannot be shortened. Run the stills again with --story ${STORY} and look again.
4. Render, one render at a time: ${RENDER}. If Chrome or ffmpeg is missing, do not install anything: return made=false with the reason in warnings.
5. Check the file: ffprobe (duration, 1080x1920, no audio stream, size). Extract 10 frames with ffmpeg at even steps plus two frames 0.3 s after a scene starts (a transition), into ${DIR}/shots/video-*.png, and LOOK at them: no clipped or overlapping text, numbers equal to insights.json, estimates labelled, dollars called API-equivalent value.
6. Rebuild the page, so its player shows the video's scenes: ${BUILD_PAGE}.
Return the structured result.`, { label: 'video:story', phase: 'Video', schema: VIDEO_SCHEMA, ...MB })
const hasVideo = !!(video && video.made)
if (!hasVideo) log(`No video: ${video && video.warnings ? video.warnings.join('; ') : 'the video stage returned nothing'}`)

// ---------------------------------------------------------------- QA (independent auditors: numbers, page, video)
phase('QA')
const QA_SCHEMA = {
  type: 'object',
  properties: {
    issues: { type: 'array', items: { type: 'object', properties: { severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, where: { type: 'string' }, problem: { type: 'string' }, fix: { type: 'string' } }, required: ['severity', 'where', 'problem', 'fix'] } },
    summary: { type: 'string' },
  },
  required: ['issues', 'summary'],
}
const [numbers, visual, videoQa] = await parallel([
  () => agent(`${BASE}
TASK: Adversarial number audit of ${HTML} (built from ${DATA}/insights.json and ${DIR}/page.js). Assume numbers are wrong until traced. Read "Synthesis and copy" in ${PIT}.
- Extract every number, date and claim shown (hero, ledes, chart labels, tooltip data, awards, record day, appendix). Trace each to insights.json AND back to the source dataset in ${DATA}/ (respect each dataset's "verification" object). Recompute at least 15 key figures yourself with a script in ${DIR}/verify/.
- Flag: wrong numbers; rounding that changes meaning; wrong units; dollars called money spent; estimated values not labelled or not hatched; baseline comparisons with mismatched coverage; wrong weekday for a date; UTC/local mistakes; partial last day treated as full; claims the data does not support; reuse of these rejected facts:
${rejected.map(r => `  - ${r}`).join('\n') || '  (none)'}
Do not edit files. Return issues with exact fixes.`, { label: 'qa:numbers', phase: 'QA', schema: QA_SCHEMA, ...MO }),
  () => agent(`${BASE}
TASK: Visual, interaction and accessibility audit of ${HTML} against ${REPO}/docs/FORMAT.md. Builder notes: ${build ? JSON.stringify({ sections: build.sections, knownIssues: build.knownIssues }) : 'none'}.
- If the "dataviz" skill is available, invoke it and check every chart against its rules; otherwise use the visual rules in FORMAT.md.
- Open file://${HTML} in a real browser (your own tab; close it after). Widths 728, 390 and 1200; dark and light. Hover tooltips and the shared timeline crosshair; arrow keys on a focused chart; table toggles; the collapsed appendix; console errors. Screenshots to ${DIR}/shots/qa-*.png; look at them.
- The app parts: the story player (play, pause, next and previous scene by tap and by arrow keys, full screen where the browser allows it, no animation with prefers-reduced-motion); the section bar (sticks while scrolling, marks the section in view, each link scrolls to its section, scrolls sideways at 390 px without widening the page); the era buttons (the timeline shows only that era, tooltips name the right day, the first button restores all days).
- Host rules: no background on html/body/outer element in host mode; no outer card or banner; no 100vh; fixed chart heights; inner boxes padded >= 16px with var(--radius); theme variables with fallbacks; < 512 KB; no external requests. Also open ${CHAT}: <= ~10 KB, under 2000 px tall at 728 px.
- Judge taste: is the timeline the clear centrepiece, does it feel like a premium Wrapped, is anything cluttered, illegible or colour-only, does colour follow the same tool on every chart.
Do not edit files. Return issues with exact fixes.`, { label: 'qa:visual', phase: 'QA', schema: QA_SCHEMA, ...MB }),
  () => hasVideo ? agent(`${BASE}
TASK: Audit the story video ${VIDEO} (made from ${DATA}/insights.json with ${STORY}) against section 6 of ${REPO}/docs/FORMAT.md. Maker notes: ${JSON.stringify({ scenes: video.scenes, scenesLeftOut: video.scenesLeftOut, warnings: video.warnings })}.
- ffprobe: 1080 x 1920, under 60 s, no audio stream, plays from the first frame (faststart). Note the size.
- Extract one frame per second with ffmpeg (run it under "nice -n 15") into ${DIR}/shots/qa-video/, make copies at most 1568 px on the long side, and LOOK at one frame from every scene plus the frame 0.3 s after each scene starts.
- Flag: clipped, overlapping or unreadable text; a scene too short to read (read it aloud once at normal speed); a number that differs from insights.json or from the page; an estimate shown without "estimated" or hatching; dollars called money spent or paid; the person's name used outside the first and last scene; message text, secrets or other people's names; an award that needs context the scene does not give; tool colours that differ from the page.
- Judge taste: does the first scene make you want to watch, is the timeline scene the centrepiece, is the pace even, would this person want to keep it.
Do not edit files. Return issues with exact fixes (a story.json change, an insights.json copy change, or a scene to skip).`, { label: 'qa:video', phase: 'QA', schema: QA_SCHEMA, ...MB }) : Promise.resolve(null),
])
const issues = [...(numbers ? numbers.issues : []), ...(visual ? visual.issues : []), ...(videoQa ? videoQa.issues : [])]
log(`QA found ${issues.length} issues (${issues.filter(i => i.severity === 'blocker').length} blockers)`)

// ---------------------------------------------------------------- Fix
phase('Fix')
const fixed = issues.length === 0 ? 'no issues' : await agent(`${BASE}
TASK: Apply these QA findings to ${DIR}/page.js, to ${STORY} (the story options of the video and the player) and, for wrong numbers, to ${DATA}/insights.json (through ${DIR}/scripts/synthesize.py, not by hand). Re-check the source dataset before you change a number; if the QA claim is itself wrong, keep the value and say why. Do not edit the kit.
Findings:
${issues.map((i, n) => `${n + 1}. [${i.severity}] ${i.where}: ${i.problem} -> ${i.fix}`).join('\n')}
Then rebuild: ${BUILD_PAGE} and python3 ${REPO}/kit/chat.py ${DATA}/insights.json -o ${CHAT}. Re-open ${HTML} in a real browser (own tab, close after) at 728 and 390 px, dark and light; screenshots to ${DIR}/shots/final-*.png; zero console errors; check that each fix is visible.
${hasVideo ? `If ${STORY} or ${DATA}/insights.json changed, render the video again (one render at a time): ${RENDER}. Extract 10 frames into ${DIR}/shots/final-video-*.png and look at them.` : 'There is no video in this run; skip findings about it.'}
Return: findings fixed, findings rejected with reason, final file sizes.`, { label: 'fix:page', phase: 'Fix', ...MB })

return {
  html: HTML,
  chat: CHAT,
  video: hasVideo ? VIDEO : null,
  poster: hasVideo ? POSTER : null,
  story: hasVideo ? STORY : null,
  discovery: { github: disc.github.available, gitRepos: disc.gitRepos.count, tools: tools.map(t => t.key), tokenTools: tokenTools.map(t => t.key), warnings: disc.warnings },
  datasets: out.map(o => ({
    key: o.key,
    dataFile: o.collected.dataFile,
    headline: o.collected.headline,
    verdict: o.verification ? o.verification.verdict : 'not-verified',
    mismatches: o.verification ? o.verification.checks.filter(x => !x.match) : [],
    corrections: o.verification ? o.verification.correctionsApplied : [],
    rejectedFacts: o.verification ? o.verification.funFactsRejected : [],
    caveats: [...o.collected.caveats, ...(o.verification ? o.verification.remainingCaveats : [])],
  })),
  missing,
  gaps: gaps.map(g => ({ tool: g.tool, ranges: g.ranges })),
  gapFill: gapResults,
  synth,
  build,
  videoStage: video,
  qa: { numbers: numbers && numbers.summary, visual: visual && visual.summary, video: videoQa && videoQa.summary, issueCount: issues.length, blockers: issues.filter(i => i.severity === 'blocker').length },
  fixed,
}
