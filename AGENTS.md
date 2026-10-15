# agent-wrapped: agent instructions

## Purpose

This repo makes a Spotify-Wrapped-style 90-day retrospective of one person's GitHub and AI coding agent use. Agents do every run: the skill in `skills/agent-wrapped/SKILL.md` launches `workflows/wrapped.js` (Discover → Collect → Verify → Gap-fill → Synthesize → Build → QA → Fix). Runs are manual only.

The format is fixed (`docs/FORMAT.md`). The fun stats are found per person.

## Map

- `skills/agent-wrapped/SKILL.md`: settings round, timestamps, launch, review, show.
- `workflows/wrapped.js`: the workflow. Plain JS for the Workflow tool: `meta` must be a pure literal; no `Date.now()`, `Math.random()` or argless `new Date()`; no filesystem access.
- `kit/wrapped.css`, `kit/wrapped.js`: the page kit (`window.AW`). `kit/build.py`: inlines kit, data and page script into one HTML file. `kit/chat.py`: the compact chat summary. `kit/check_insights.py`: contract check. `kit/check_palette.mjs`: palette check.
- `examples/make_demo_insights.py` → `examples/demo-insights.json`: synthetic data for a fictional person. `examples/demo-page.js`: the reference page that every run copies.
- `docs/FORMAT.md` (page recipe), `docs/INSIGHTS.md` (data contract), `docs/PITFALLS.md` (lessons, referenced by section name from the workflow prompts), `docs/HOW-IT-WAS-MADE.md`.

## Constraints

- **`runs/` is never committed.** It holds personal data. Keep it in `.gitignore`.
- **No personal data in tracked files**: no real names, logins, orgs, client or company names, home paths, repo names or run data. Examples use the fictional data in `examples/`. Pitfalls stay generic. `docs/HOW-IT-WAS-MADE.md` keeps only anonymised aggregate counts (agents, tokens, issues found).
- **Universal**: no hardcoded user, path, org, tool or model. Sources come from Discover; settings come from the skill's question round. Pass a model only through `args.model`.
- **Read-only on sources**: no GitHub writes, no git fetch or commit in the user's repos, no config edits, SQLite opened read-only.
- **Local only**: the page makes no external requests and is never published. Serve it only on 127.0.0.1 or as a file.
- **Keep format docs and kit in sync.** A change to the page format changes `docs/FORMAT.md`, the kit, `examples/demo-page.js` and (for data) `docs/INSIGHTS.md`, `kit/check_insights.py` and `examples/make_demo_insights.py` together.
- **Section names in `docs/PITFALLS.md` are referenced from `workflows/wrapped.js`.** Rename them in both places.
- No palette or code copied from sources without a licence that allows it. The `dataviz` skill is used at run time when available; its rules are described in our own words in `docs/FORMAT.md`.

## Verify a change

Run these from the repo root:

```bash
node tests/workflow-harness.mjs                       # workflow parses; Discover → Collect wiring per machine type
python3 examples/make_demo_insights.py -o examples/demo-insights.json
python3 kit/check_insights.py examples/demo-insights.json
node kit/check_palette.mjs                             # 0 FAIL required
python3 kit/build.py examples/demo-insights.json examples/demo-page.js -o /tmp/agent-wrapped-demo.html
python3 examples/make_demo_insights.py --minimal -o /tmp/aw-min.json
python3 kit/build.py /tmp/aw-min.json examples/demo-page.js -o /tmp/agent-wrapped-minimal.html
python3 kit/chat.py examples/demo-insights.json -o /tmp/agent-wrapped-chat.html
```

For any change to the kit or the reference page, open both demo pages in a real browser at 728 px and 390 px wide, in dark and light colour schemes. Check: zero console errors, no horizontal overflow at 390 px, tooltips and the timeline crosshair work, table toggles work. Look at the screenshots.

Before a commit, grep the tracked files for personal data (names, logins, org names, home paths).
