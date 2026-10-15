# Pitfalls

Each item here caused a wrong number in a real run, or nearly did. The workflow prompts point agents to the sections by name. Add a new item when a verifier or QA finds a new class of mistake; keep it generic (no names, paths or numbers from a person's run).

## Discover

- **Retention deletes history silently.** Claude Code deletes transcripts older than `cleanupPeriodDays` (default 30 days) in `~/.claude/settings.json`. A 90-day window can have only 30–45 days of transcripts. Report the first day with data per tool, and look for a secondary source for the rest (see Retention gaps).
- **Wrapper apps double count.** Desktop apps that drive agent CLIs (for example T3 Code driving Claude Code and Codex) store their own usage copies. Their tokens are already in the CLI's own logs. Mark them `wrapsTools`; they are a secondary source, not a token tool.
- **Archives and backups exist.** Look for session archives copied from another machine, `archived_sessions`, `.zst` files and settings backups. They can fill gaps and baselines. A baseline from another machine is partial: compare per active day.
- **Huge databases.** App state databases can be tens of GB. Do not copy them onto a nearly full disk. Open them read-only in place (`sqlite3 "file:<path>?mode=ro"`, or Python `sqlite3.connect("file:...?mode=ro", uri=True)`).
- **macOS and Linux paths differ** (`~/Library/Application Support/...` against `~/.config/...` and `~/.local/share/...`). Check both.
- **Tools without token counts.** Cursor and some others keep no per-request tokens locally. They still count in commits (co-author trailers) and in activity, but they get no value figure. Say so.

## Time and windows

- **Bucket by local date, not UTC.** Convert every timestamp to the user's zone before you take the date. A PR created at 01:47 local is on the next day in local time, though its UTC date is the day before. This caused several wrong dates in fun facts.
- **GitHub's contribution calendar uses its own (UTC) dates** and cannot be moved to local dates. Say so in a caveat; do not mix it with local-date series in one chart.
- **The last day is partial.** Per-day rates that include today are low. Use `lastDayFraction` for "effective days". Say "to about HH:MM" in copy.
- **Full ISO weeks leak outside the window.** A week that starts before the window start contains days before the window. Weekly fields must use window days only, or say that they do not.
- **Calendar months against window days.** "In July" is not the same as "the July days in the window". Do not compare a full calendar month with a partial one.
- **Weekday names must be computed from the date**, never written from memory. A wrong weekday ("Tuesday 30 Sep" when it was a Wednesday) is the most common copy mistake.
- **Data drifts during the run.** Live logs keep growing; PRs merge after the fetch. Record the snapshot time per dataset and cut later records off at that time.
- **"Median" with an even count** is the mean of the two middle values, not the upper one.

## GitHub

- **Search caps at 1,000 results per query.** Slice GraphQL search by day (smaller if a day nears 1,000), dedupe by PR id, log the largest slice and prove no slice hit the cap.
- **`closed:` undercounts closed-unmerged PRs.** Use `created:` and `merged:` slices; find closed-unmerged PRs from the created slices.
- **Cross-check with a per-repo listing** (REST `pulls?state=all`) to catch PRs that search missed.
- **Bots and agent accounts are separate authors.** `author:<login>` search can count a coding-agent bot's PRs as the user's. Attribute by the GraphQL author login and keep bots apart.
- **Repos that moved owner** show up twice (old and new owner) in some sources. Dedupe by PR node id, or by repo id plus number.
- **The default branch may not be `main`.** Read it from the API per repo. Local `origin/HEAD` can be stale and point to the wrong branch.
- **Imported upstream history** (a repo created by importing another project) brings thousands of commits by other people, dated before the repo existed. It inflates baselines and changes "your" rhythm stats. Split own commits from others by author login.
- **The Actions API caps `total_count`.** Slice by date until every slice is under the cap, then page each slice in full.
- **Release `createdAt` is the commit date.** Use `publishedAt`. Lightweight tags have no creation time.
- **Draft state is current only.** GitHub keeps no draft history. Time to merge measured from creation includes draft time.
- **Issue and PR numbers share one counter.** A "#1000" milestone may be an issue.
- **Restricted contributions.** Private contributions can come back as "restricted" with no breakdown by type, even with a full-scope token.
- **Generated or data PRs dominate line counts.** Report line totals with and without PRs above a size cut (for example 10k lines), and say which.

## Local git

- **Worktrees and clones share commits.** Dedupe by SHA across all repos and linked worktrees.
- **Tool snapshot refs** (for example `refs/t3/*`, `refs/codex/*`, `refs/stash`) hold thousands of whole-tree pseudo-commits. Exclude them.
- **Do not fetch.** Remote-tracking refs are as fresh as the last fetch; say so.
- **Mainline** = reachable from the real default branch. Check the branch name against GitHub when possible.
- **Exclude non-code from line counts**: lockfiles, build output (for example `.next`, `dist`), minified and vendored files, binary files, data and fixture JSON, SVG, and unpacked office documents (`ppt/slides/*.xml`). Report their volume separately.
- **Rebase duplicates** (same author, date and subject) can be deduped, but the same key also merges different commits made in several repos in the same second. Say which you used.
- **Co-author trailers are a lower bound** for agent work. Some tools add none (Codex adds no trailer), so their work counts as "no trailer". Never say "this work had no AI" from a missing trailer.
- **Agent commits use the user's identity.** Git cannot tell what the user typed from what an agent typed.
- **First words** in commit subjects: say whether stopwords ("the", "a") were dropped.

## Value and prices

- **Label every dollar "API-equivalent value"**: tokens × list API price. It is not money paid; most users are on subscriptions.
- **Check the price table against official prices.** A local LiteLLM-style table can be wrong (one run found a cache-read price at half the official rate). Use the official price and record the correction and its effect.
- **Price tiers.** Some models charge more above a context size. Apply the tier per request.
- **Cache writes have two prices** (5-minute and 1-hour TTL). Use the split from the logs; do not assume one.
- **Thinking tokens** may already be part of output tokens. Do not add them twice.
- **Models with no public price** (internal review or helper models): price them as the nearest public model, and say so.
- **Cache savings**: report net (value without caching minus measured) and gross (cache-read saving before the write premium). Both are counterfactuals.

## Claude Code

- Transcripts: `~/.claude/projects/<project>/*.jsonl`, subagents in `*/subagents/` or as sidechain records.
- **Dedupe usage by `message.id` + `requestId`.** One API response is written as several lines (one per content block), each with the same usage.
- Usage lines from streaming can repeat; keep the last complete usage per request.
- `cwd` on each line gives the project. Strip worktree suffixes to get the repo name.
- Session wall time counts resumes across days. Use active time (gaps of 15 minutes or less) for "longest session".
- A "subagent transcripts on day X" count must say whether it means started or active that day.
- Raw parse of tens of GB with `orjson` takes about two minutes under `nice`. It is often cheaper than reconciling a stale cache.
- Exclude the retrospective's own session from counts, or say it is included.

## Codex

- Sessions: `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`; archives in `~/.codex/archived_sessions` (can be `.jsonl.zst`). A session can be in both: dedupe by session id.
- **Sum per-call usage (`last_token_usage`), not the cumulative counter.** The cumulative total is wrong in forks and subagents (they inherit the parent's counter) and resets on resume.
- Newer CLIs write `token_usage_record` events that also include context compaction calls; older ones have only `token_count`. Say which you used.
- Some old rollouts were rewritten in one write, so every event has the same timestamp. Re-time them from the UUIDv7 time in the turn id, or from `task_started`.
- Forked subagent sessions can replay the parent's history. Drop replayed usage records, and say how many.
- Codex "code mode" wraps real tool calls in one `exec` cell. Count `exec` cells, and say that the inner calls are not visible as calls.
- Plan type and credit state appear in rate-limit headers; show them as recorded, not as billing facts.

## T3 Code and other wrapper apps

- T3 Code keeps state in `~/.t3/userdata` (SQLite state files, usage scan caches, a price table). Treat it as a secondary source for the CLIs it drives.
- **Its usage cache can under-count output tokens** (one version stored only the first streamed output line: about 40% low). Use the raw CLI logs where they exist; use the cache only for days the raw logs lost, and flag the output under-count.
- The cache may cover only live session folders, not archives, and may have stale entries for compressed files.
- Two schema versions can coexist (for example v1 until a date, v2 after). Model and creator fields differ between them; say which fields exist for which period.
- Thread "visited" events also fire at night: they are partly automatic, not human attention.
- Exclude queued runs that were cancelled before they started, and runs in child threads, from "agent hours" unless you say otherwise.
- PR links made by agents count as links; the PR state is the last synced snapshot.

## Agent behaviour

- **Typed messages** = messages the user typed. Exclude agent-written messages, subagent prompts, tool results and messages that an app forwards to a CLI (count them once, where they were typed). Answers to agent question cards may be counted; say so.
- **Agent hours** add turn durations across parallel runs, so a day can have more than 24 agent hours. Call it agent time, not keyboard time.
- **Busiest-day claims** need the definition next to them (runs started, agent hours, typed messages).
- Skill use counted from tool inputs that mention `SKILL.md` is approximate (it includes listings and greps).
- First-30 vs last-30 days: the last 30 include the partial last day.

## Setup evolution

- **Rules files are often not in git.** Recover versions from transcripts that embed the rules text (first-seen time is an upper bound for the edit) and from backups. Say it is a lower bound on the number of versions.
- File birth times can show a later rewrite, not the first install. Prefer commit dates.
- Hooks and scheduled jobs can be added and removed inside the window. Count both, and say that removed ones are found only from backups or logs.
- Settings "default model" is not the model used: apps often pick the model per thread. Count models from transcripts.
- Events and eras are curated. Counts inside eras must still be computed.

## Retention gaps and estimates

- An estimate needs a **secondary source that covers the gap and overlaps the true data** (for example an app's per-turn usage events for days the CLI transcripts were deleted).
- **Calibrate on overlap days**: fit a simple ratio from the secondary signal to the true value. Add a multiplier for subagent usage the secondary source cannot see, taken from the true data in the era closest to the gap. Report the median absolute error per day and a leave-one-week-out error.
- Apply it to gap days only; never overwrite measured data. Give a low and high band.
- **Show estimates as estimates**: separate fields, hatched in charts, named in text, listed in Method with the error.
- If no secondary source exists, leave the days null and say so. Do not interpolate.

## Timeline

- Event titles ≤ 60 characters, one plain sentence of detail, a source and a date confidence.
- No money amounts (other than API-equivalent value), no deal terms, no personal details about other people, no client names unless they appear in the user's own repo names.
- A "quarter of net pruning" style claim needs both sides counted (created against archived) and the earlier periods compared. One comparison is not a trend.
- Dates of reported facts ("approved about a week earlier") are approximate: mark them `approx`.

## Synthesis and copy

- **Use verifier-corrected values.** When a dataset has a `verification` object, its corrections win.
- **Never reuse a rejected fact**, not even reworded.
- **Every number traces to a field.** Compute with a script; do not hand-type numbers.
- **Definitions travel with numbers.** "1,750 subagents on one day" must say started or active.
- **Like-for-like comparisons only.** A baseline with partial coverage is compared per active day, not as a total. Say how many baseline days had data.
- **Inference is not data.** "Codex work is not in git" was wrong: it is in git without a trailer. Say what the data shows.
- **Ratios and multiples**: check the direction and the base. "4.7×" needs the two numbers it comes from.
- **Rounding** must not change meaning ("about 3 h" for 2.6 h is fine; "doubled" for 1.7× is not).
