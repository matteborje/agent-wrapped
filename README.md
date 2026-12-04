# agent-wrapped

A Spotify-Wrapped-style look back at your last 90 days of GitHub and AI coding agents. You ask Claude Code for it; a team of agents reads your local logs and GitHub, checks each number twice, and makes two things about you:

- **A page**: one interactive HTML file that you open in your browser. It has a story player, a big shared timeline of your 90 days that you can zoom by era, then shipping, code, tokens and value, how you work, how your setup changed, 12 awards, your record day, and a method section.
- **A video**: a vertical story of under one minute (1080 × 1920, no sound) with the same numbers.

The shape is the same for everyone. What goes into it is yours: the awards, eras and fun stats come from your own data.

> **Screenshot and video**: not included, because every real page and video holds personal data. Build the synthetic demo (below) to see the format.

Your agent does the run. There is nothing to click to make a Wrapped: the page and the video are only for looking at the result.

## What it reads

Only what it finds on your machine. Each source is optional; sections without data are left out.

- **GitHub** through the `gh` CLI: your PRs, commits, issues, CI runs and releases in the accounts and orgs you name.
- **Local git** repos under folders you name.
- **Agent logs**: Claude Code, Codex, T3 Code, Cursor, opencode, Copilot CLI, Gemini CLI, Aider and others, on Linux or macOS.
- **Your agent setup**: rules files, skills, hooks and their backups.

Dollar figures are **API-equivalent value**: what your tokens would cost at list API prices. They are not what you paid.

## Requirements

- **Claude Code** with the **Workflow** tool.
- **gh** CLI, logged in (`gh auth status`). Without it, the GitHub sections are left out.
- **git** and **python3** (3.9 or later).
- **node** 22 or later (the video renderer, the palette check and the test harness). No npm packages.
- **ffmpeg** and **Chrome or Chromium** for the video. Without them the run still makes the page and leaves the video out. Set `CHROME_PATH` or `FFMPEG_PATH` when they are not on the PATH.
- **uv** (optional): agents use it for one-off Python packages such as `zstandard`.

That is the whole list. The video is drawn by a page in headless Chrome and encoded by ffmpeg; it needs no video library.

## Install

```bash
git clone <URL of this repo> ~/agent-wrapped
mkdir -p ~/.claude/skills
ln -s ~/agent-wrapped/skills/agent-wrapped ~/.claude/skills/agent-wrapped
```

## Run

In Claude Code, type `/agent-wrapped`, or ask: "make my agent wrapped".

Claude asks one round of questions (GitHub login and orgs, time zone, window length, baseline on or off, display name, folders with your repos, and optionally a model for the creative stages). Then it launches the workflow and waits.

**Cost of one run** (measured on the first real run, before the video stage existed): 2 workflows, 22 agents, about 5.2 million subagent tokens, about 3 hours of wall-clock time. The repo version runs as one workflow with a similar number of agents. The video adds two agents (one makes it, one checks it) and a render of two to three minutes; their token use is not measured yet. On a subscription plan a run uses a large part of a usage window; on API billing, check the token price for your model first.

## View it

Everything is in `runs/<date>/`:

| File | What it is |
|---|---|
| `wrapped.html` | The page. Open it in your browser (double-click, `open` on macOS, `xdg-open` on Linux). It makes no network requests. |
| `wrapped.mp4` | The video. Any player opens it. `wrapped-poster.png` is one frame of it. |
| `wrapped-chat.html` | A small summary that fits in a chat window. |

On the page: press play on the story, or tap its right side to step through the scenes. The bar under the hero jumps to a section. On the timeline, pick an era to see only its days, and move along the chart to read one day in every row. Every chart has a table view.

If you prefer a URL, serve the folder on your own machine only:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory runs/<date>
```

## Privacy

- Everything stays on your machine, in `runs/`. Git ignores that folder.
- Nothing is uploaded. The page is a local file with no external requests, and the video is rendered on your machine with the browser's network off.
- Agents read your logs but do not copy message text into the page: only counts, dates, titles and labels.
- Agents never write to your sources: no GitHub writes, no git fetch or commit in your repos, no config changes.
- Agents never publish the page or the video. They show your work rhythm, repos and usage; sharing them is your own choice.

## See the demo

A made-up person, built from synthetic data:

```bash
python3 kit/build.py examples/demo-insights.json examples/demo-page.js -o /tmp/agent-wrapped-demo.html
python3 kit/chat.py examples/demo-insights.json -o /tmp/agent-wrapped-chat.html
```

Open `/tmp/agent-wrapped-demo.html`. For a smaller setup (Codex only, no GitHub, no baseline):

```bash
python3 examples/make_demo_insights.py --minimal -o /tmp/aw-min.json
python3 kit/build.py /tmp/aw-min.json examples/demo-page.js -o /tmp/agent-wrapped-minimal.html
```

The demo video, one command:

```bash
node kit/video.mjs examples/demo-insights.json -o /tmp/agent-wrapped-demo.mp4
```

It takes two to three minutes. `--stills <dir>` writes one picture per scene in a few seconds instead, and `--landscape` makes a 1920 × 1080 video.

## How it works

| Stage | What it does |
|---|---|
| Discover | Finds which tools, logs and repos exist on this machine. |
| Collect | One agent per source writes a dataset. |
| Verify | A second agent recomputes each dataset another way and corrects it. |
| Gap-fill | Estimates days that deleted logs left empty, from a second source. Estimates are labelled and hatched. |
| Synthesize | Turns the datasets into one chart-ready `insights.json`. |
| Build | Makes your page from the kit and the reference page. |
| Video | Picks the story (which awards, which lines) and renders the video from the same data. |
| QA | One agent audits every number, one checks the page in a browser, one checks the video frame by frame. |
| Fix | Applies the QA findings, then rebuilds the page and renders the video again. |

More: [docs/FORMAT.md](docs/FORMAT.md) (the page recipe), [docs/INSIGHTS.md](docs/INSIGHTS.md) (the data contract), [docs/PITFALLS.md](docs/PITFALLS.md) (what goes wrong), [docs/HOW-IT-WAS-MADE.md](docs/HOW-IT-WAS-MADE.md) (the story).

## Repo layout

```
skills/agent-wrapped/SKILL.md   the skill Claude Code runs
workflows/wrapped.js            the multi-agent workflow
kit/                            shared core and palette, page kit, story and video kit, build, checks, chat summary
examples/                       synthetic demo data and the reference page
docs/                           format, data contract, pitfalls, story
tests/workflow-harness.mjs      offline test of the workflow wiring
runs/                           your results (ignored by Git)
```
