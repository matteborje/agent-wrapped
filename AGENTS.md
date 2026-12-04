# agent-wrapped: agent instructions

## Purpose

This repo makes a Spotify-Wrapped-style 90-day retrospective of one person's GitHub and AI coding agent use. Agents do every run: the skill in `skills/agent-wrapped/SKILL.md` launches `workflows/wrapped.js` (Discover → Collect → Verify → Gap-fill → Synthesize → Build → Video → QA → Fix). Runs are manual only.

Each run makes two things from one `insights.json`: an interactive page (a web app for viewing the result) and a short story video. Agents start and steer a run through the skill; the page and the video are for viewing only, so the repo has no interface for making a run.

The format is fixed (`docs/FORMAT.md`). The fun stats are found per person.

## Map

- `skills/agent-wrapped/SKILL.md`: settings round, timestamps, launch, review, show.
- `workflows/wrapped.js`: the workflow. Plain JS for the Workflow tool: `meta` must be a pure literal; no `Date.now()`, `Math.random()` or argless `new Date()`; no filesystem access.
- `kit/core.js`: what the page kit and the story kit share (`window.AWC`): number and date formats, the day, week and era model of an `insights.json`, metric and estimate labels, the change of a comparison row, paint helpers. A format or a definition lives here once. `kit/manifest.json`: the one list of kit files and their load order, for the page build and the video stage. `kit/palette.css`: the one list of colour slots, for the page and the story.
- `kit/wrapped.css`, `kit/wrapped.js`: the page kit (`window.AW`). `kit/build.py`: inlines kit, story kit, data, story options and page script into one HTML file. `kit/chat.py`: the compact chat summary. `kit/check_insights.py`: contract check. `kit/check_palette.mjs`: palette check.
- `kit/video.css`, `kit/video.js`: the story kit (`window.AWV`): the scenes of the video and of the page's story player. Every frame is drawn from a clock value, never from the wall clock. `kit/video.js` alone sets the size of the stage. `kit/video.mjs`: renders the scenes to an MP4 with headless Chrome or Chromium and ffmpeg; no npm packages.
- `examples/make_demo_insights.py` → `examples/demo-insights.json`: synthetic data for a fictional person. `examples/demo-page.js`: the reference page that every run copies.
- `docs/FORMAT.md` (page recipe), `docs/INSIGHTS.md` (data contract), `docs/PITFALLS.md` (lessons, referenced by section name from the workflow prompts), `docs/HOW-IT-WAS-MADE.md`.

## Constraints

- **`runs/` is never committed.** It holds personal data. Keep it in `.gitignore`.
- **No personal data in tracked files**: no real names, logins, orgs, client or company names, home paths, repo names or run data. Examples use the fictional data in `examples/`. Pitfalls stay generic. `docs/HOW-IT-WAS-MADE.md` keeps only anonymised aggregate counts (agents, tokens, issues found).
- **Universal**: no hardcoded user, path, org, tool or model. Sources come from Discover; settings come from the skill's question round. Pass a model only through `args.model` and `args.buildModel` (the creative stages: Build, Video, the visual and video QA, Fix).
- **A stopped run resumes from cache.** The cache keeps an agent's result only while its prompt and options are unchanged. A change to a stage before Build makes a resumed run collect everything again. The harness pins that text with a hash; change the hash only on purpose.
- **Short dependency list.** The video needs node, ffmpeg and Chrome or Chromium, and nothing else: no npm packages, and no library whose licence limits who may use it (so not Remotion). No audio unless it needs no licence.
- **Read-only on sources**: no GitHub writes, no git fetch or commit in the user's repos, no config edits, SQLite opened read-only.
- **Local only**: the page and the video make no external requests and are never published. Serve the page only on 127.0.0.1 or as a file.
- **Keep format docs and kit in sync.** A change to the page format changes `docs/FORMAT.md`, the kit, `examples/demo-page.js` and (for data) `docs/INSIGHTS.md`, `kit/check_insights.py` and `examples/make_demo_insights.py` together. A change to the scenes changes `docs/FORMAT.md` section 6 and `kit/video.js` together.
- **Section names in `docs/PITFALLS.md` are referenced from `workflows/wrapped.js`.** Rename them in both places.
- No palette or code copied from sources without a licence that allows it. The `dataviz` skill is used at run time when available; its rules are described in our own words in `docs/FORMAT.md`.

## Verify a change

Run these from the repo root:

```bash
node tests/workflow-harness.mjs                       # workflow parses; Discover → Collect wiring per machine type
node tests/core.mjs                                   # the shared model: eras, the change of a comparison row
python3 examples/make_demo_insights.py -o examples/demo-insights.json
python3 kit/check_insights.py examples/demo-insights.json
node kit/check_palette.mjs                             # 0 FAIL required
python3 kit/build.py examples/demo-insights.json examples/demo-page.js -o /tmp/agent-wrapped-demo.html
python3 examples/make_demo_insights.py --minimal -o /tmp/aw-min.json
python3 kit/build.py /tmp/aw-min.json examples/demo-page.js -o /tmp/agent-wrapped-minimal.html
python3 kit/chat.py examples/demo-insights.json -o /tmp/agent-wrapped-chat.html
node kit/video.mjs examples/demo-insights.json --stills /tmp/agent-wrapped-stills        # one PNG per scene; no WARNING lines
node kit/video.mjs /tmp/aw-min.json --stills /tmp/agent-wrapped-stills-min
```

For any change to the kit or the reference page, open both demo pages in a real browser at 728 px and 390 px wide, in dark and light colour schemes. Check: zero console errors, no horizontal overflow at 390 px, tooltips and the timeline crosshair work, table toggles work, the story plays and steps, the era buttons and the section bar work. Look at the screenshots.

For any change to the story kit, look at every still of both data sets. Then render both videos, one at a time and under `nice -n 15` on a shared machine, extract frames with ffmpeg and look at them (make a copy at most 1568 px on the long side first):

```bash
nice -n 15 node kit/video.mjs examples/demo-insights.json -o /tmp/agent-wrapped-demo.mp4 --poster /tmp/agent-wrapped-demo-poster.png
nice -n 15 node kit/video.mjs /tmp/aw-min.json -o /tmp/agent-wrapped-minimal.mp4
```

Render to a folder outside the repo. No video or frame is committed, not even the demo's.

Before a commit, grep the tracked files for personal data (names, logins, org names, home paths).
