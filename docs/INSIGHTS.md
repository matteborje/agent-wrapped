# insights.json contract

The Synthesize stage writes one file, `runs/<date>/data/insights.json`. The page builder and the video kit read only this file. `kit/check_insights.py` checks the structure; `kit/build.py` runs that check before every build.

`examples/demo-insights.json` is a complete, valid example for a fictional person. `python3 examples/make_demo_insights.py --minimal -o /tmp/min.json` writes a second example with Codex only, no GitHub and no baseline. Use both as references.

## General rules

1. **Missing is null, never 0.** If a source does not cover a field or a day, write `null`. A 0 means "measured, and it was zero". The page leaves out a chart or section when its data is null or an empty list.
2. **All twelve top-level keys must exist**: `meta`, `hero`, `daily`, `weekly`, `keys`, `heatmaps`, `timeline`, `leaderboards`, `derived`, `awards`, `funFacts`, `caveats`. Use `null` or `[]` when a part has no data.
3. **Dates** are local dates in `meta.tz`, as `YYYY-MM-DD`. Weeks start on Monday.
4. **Measured and estimated values never mix.** Estimates go in `valueEst` / `tokensEst` (per tool) and are listed in `meta.estimates`. The page hatches them.
5. **Dollar values are API-equivalent value**: what the tokens would cost at list API prices. Never write "spent", "paid", "cost you" or "billed" next to a dollar amount. The check rejects it.
6. **Colour slots** (1 to 8) give each entity a fixed colour. A tool keeps its slot on every chart. Slot 0 is neutral grey (use it for "Other").
7. **Copy fields** (`sub`, `detail`, `oneLine`, `text`, `headline`, notes) are final page copy: second person, short plain sentences, concrete numbers, dates as "D Mon" (for example "27 May").
8. **No secrets and no message text.** Titles and labels only, 80 characters at most. No money amounts other than API-equivalent value. No personal details about other people.
9. Keep the file under 250 KB. The page must stay under 512 KB in total.

## meta

| Field | Type | Meaning |
|---|---|---|
| `version` | int | Contract version. Now `1`. |
| `person.displayName` | string | Name shown in the title. Required. |
| `person.note` | string | Optional. A short note shown in small type on the first and last scene of the story video. The demo uses it to say that the person is fictional. |
| `title` | string | For example `90 days: 4 Mar – 1 Jun 2026`. |
| `generatedAt` | ISO datetime | When the data was read. |
| `tz` | IANA zone | The zone for all local dates and hours. |
| `window` | `{start, end, days, lastDayFraction}` | `days` = end − start + 1. `lastDayFraction` in (0, 1]: how much of the last day had passed. |
| `baseline` | `{start, end, days}` or null | The comparison period. null when off. |
| `valueLabel` | string | One sentence that says what the dollar values are. |
| `tools` | `[{key, label, slot, hasTokens}]` | Every agent tool on the page, in order of value. Each has its own slot. Wrapper apps that drive other tools are not listed. |
| `sources` | `[{key, label, present, coverage {start, end} or null, note}]` | Every data source, also the ones with no data. |
| `estimates` | `[{tool, start, end, method, calibrationError}]` or `[]` | Each date range with estimated values. `calibrationError` is the median absolute error as a fraction. |
| `fieldNotes` | object | Optional `"daily.agentHours": "..."` style definitions, shown in the Method section. |

## hero

`{lead, tiles[3]}`. Each tile is `{label, value, num, kind, spark, sub}`.

- `value` is the display string ("1,511", "$14,681"). `num` is the raw number.
- `kind` is `measured`, `estimated` or `mixed`.
- `spark` is a short array (one point per week, as a per-day average) or null.
- `sub` is one sentence of context, for example the baseline multiple.

Pick the lead number from this person's strongest story. Usually it is merged PRs, but a Codex-only user with no GitHub could lead with typed messages or agent hours.

## daily

One row per window date, in order, with no gaps. `daily.length` must equal `meta.window.days`.

| Field | Meaning |
|---|---|
| `date` | Local date. |
| `prsOpened`, `prsMerged` | The user's own PRs (not bots). |
| `commits`, `aiCommits` | Work commits (non-merge, user identities); those with an AI co-author trailer. |
| `contributions` | GitHub calendar count (GitHub uses UTC dates; say so in a caveat). |
| `ciRuns`, `ciFailures` | CI runs in the user's repos. |
| `typedMsgs` | Messages the user typed to agents, all tools. |
| `agentRuns`, `agentHours`, `subagents` | Agent turns started; sum of turn durations (parallel runs add up); subagents started. |
| `value`, `valueEst` | `{toolKey: dollars or null}`. Measured and estimated API-equivalent value. |
| `tokens`, `tokensEst` | `{toolKey: tokens or null}`. |

Every field may be null. A whole column of nulls means "not available" and the page leaves its chart out. You may add more fields; describe them in `meta.fieldNotes`.

## weekly

One row per ISO week that touches the window: `{week: "2026-W13", weekStart, days, daysEffective, ...}`. `days` is the count of window days in the week; `daysEffective` subtracts the unused part of the last day. Counts for shared fields (`prsMerged`, `prsOpened`, `commits`, `typedMsgs`) must sum to the daily totals.

Optional per-week breakdowns, each keyed by the keys in `keys`:

- `branchFamilies {key: count}`: PRs by branch-name prefix family.
- `aiTrailer {key: count}` and `noTrailer`: commits by co-author trailer family.
- `ciRuns`, `ciFailures`.
- `valueByModel {modelFamilyKey: dollars}`.
- `toolMix {key: calls}`, `mcpCalls`, `mcpByServer {key: calls}`.

## keys

Lists that fix label and colour slot for each family. Each is `[{key, label, slot}]` or null.

- `branchFamilies`, `trailerFamilies`, `toolMix`, `mcpServers`.
- `modelFamilies`: also `tool` (which tool the model ran in) and optional `estimated: true` for an estimated family.

At most 8 coloured entries per list. Fold the tail into one entry with key `other` and slot 0.

## heatmaps

`{rows, tz, maps, calendar}` or null.

- `rows`: weekday labels, Monday first.
- `maps`: `[{key, label, unit, m, total, nightShare, weekendShare}]`. `m` is 7 rows × 24 hours of counts in local time. `nightShare` covers 00:00–05:59.
- `calendar`: `{metric, unit, bins, window [[date, n]...], baseline [[date, n]...] or null, note}` or null. `bins` are the lower edges of the colour steps.

## timeline

`{lanes, eras, events, preWindow}` or null. The timeline is the centrepiece of the page.

- `lanes`: `[{key, label}]`, 2 to 5 lanes, for example Projects, Tooling, Rules and skills, Models.
- `eras`: `[{start, end, name, short, oneLine}]`. 3 to 6 eras, in order, with no overlap, covering the window. `short` is 14 characters at most. `oneLine` says how the user worked in that era.
- `events`: `[{date, lane, title, detail, weight, source, dateConfidence}]`. 15 to 45 events. `title` ≤ 60 characters. `weight` is 1 (minor) to 3 (major). `dateConfidence` is `exact` or `approx`. Dates must be inside the window.
- `preWindow`: `[{date, title, detail}]` for context before the window. Shown in the Method section.

## leaderboards

All optional (null when not available).

- `repos`: `[{repo, prsMerged, prsOpened, commits, netLines, value}]`, top 6–10. `reposNote` explains the value column.
- `models`: `[{model, tool, family, value, tokens, requests, firstSeen, lastSeen}]`.
- `skills`: `[{skill, uses}]`.
- `languages`: `[{language, share, added, deleted}]`; `languagesNote` says what was excluded.
- `subagents`: `[{type, value, count}]`.
- `ttm`: time to merge `{buckets [{key, label, short}], window [counts], baseline [counts] or null, medianMinWindow, medianMinBaseline}`.

## derived

All optional.

- `totals`: `{prsMerged, prsOpened, commits, aiCommitShare, netCodeLines, tokens {measured, estimated}, value {measured, estimated, byTool}, typedMsgs, toolCalls, agentRuns, agentHours}`.
- `baseline`: the same kind of totals for the baseline, or null. Only fields with comparable coverage.
- `unit`: unit economics, for example `valuePerMergedPR`, `valuePerTypedMsg`, `toolCallsPerTypedMsg`.
- `cache`: `{measuredValue, valueWithoutCaching, savedNet, savedGross, writePremium, hitShare {tool: share}}`.
- `split`: `[{label, n, parts [{tool, v}]}]` for share bars.
- `firstVsLast`: `{h1, h2, rows [{metric, a, b, unit, ratio}], note}`. First 30 days against last 30 days, per-day averages. Store `ratio` unrounded (`b / a`): `a` and `b` may be rounded for display, and a ratio from rounded values is wrong for small `b`.
- `beforeAfter`: the same shape, baseline against window. null when there is no baseline.
- `delegation`: `[{label, share, detail}]`.
- `setup`: `{daily {rulesWords [], skills [], ruleVersions []}, hookChanges [{date, change, count, tool, what}], tiles [{label, value, sub}]}`. Daily arrays have one value per window day.
- `recordDay`: `{date, headline, sub, stats [{v, label}], shares [{label, share, days}]}`. `share` is the record day's share of the window total for that metric.

## awards

Exactly 12 cards, or `[]`. Each is `{big, title, text, source}`.

- `big`: a short number or ratio ("41 s", "11 : 1").
- `title`: 2–6 words.
- `text`: one sentence with the fact.
- `source`: the dataset field it comes from.

Pick surprising contrasts, records and oddities from this person's data. Do not repeat the hero numbers.

## funFacts

`[{text, category, source, verified}]`, 20–35 items. `verified` must be `true`: a verifier confirmed the fact or the synthesizer recomputed it. Facts a verifier rejected must never appear, not even reworded.

## caveats

`[{topic, text}]`. Each limit a reader needs: coverage gaps, estimates, partial last day, UTC calendars, dedupe choices, price-table corrections.
