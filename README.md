# agent-wrapped

A Spotify-Wrapped-style look back at your last 90 days of GitHub and AI coding agents. You ask Claude Code for it; a team of agents reads your local logs and GitHub, checks each number twice, and builds one interactive HTML page about you.

The page always has the same shape: a hero, a big shared timeline of your 90 days, then shipping, code, tokens and value, how you work, how your setup changed, 12 awards, your record day, and a method section. What goes into it is yours: the awards, eras and fun stats come from your own data.

> **Screenshot**: not included, because every real page holds personal data. Build the synthetic demo (below) to see the format.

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
- **node** (for the palette check and the test harness).
- **uv** (optional): agents use it for one-off Python packages such as `zstandard`.

## Install

```bash
git clone <this repo> ~/agent-wrapped
mkdir -p ~/.claude/skills
ln -s ~/agent-wrapped/skills/agent-wrapped ~/.claude/skills/agent-wrapped
```

## Run

In Claude Code, type `/agent-wrapped`, or ask: "make my agent wrapped".

Claude asks one round of questions (GitHub login and orgs, time zone, window length, baseline on or off, display name, folders with your repos). Then it launches the workflow and waits.

**Cost of one run** (measured on the first real run): 2 workflows, 22 agents, about 5.2 million subagent tokens, about 3 hours of wall-clock time. The repo version runs as one workflow with a similar number of agents. On a subscription plan this uses a large part of a usage window; on API billing, check the token price for your model first.

## View it

The result is one file: `runs/<date>/wrapped.html`. Open it in your browser (double-click, `open` on macOS, `xdg-open` on Linux). It makes no network requests.

If you prefer a URL, serve it on your own machine only:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory runs/<date>
```

`runs/<date>/wrapped-chat.html` is a small summary that fits in a chat window.

## Privacy

- Everything stays on your machine, in `runs/`. Git ignores that folder.
- Nothing is uploaded. The page is a local file with no external requests.
- Agents read your logs but do not copy message text into the page: only counts, dates, titles and labels.
- Agents never write to your sources: no GitHub writes, no git fetch or commit in your repos, no config changes.
- Do not publish the page. It shows your work rhythm, repos and usage.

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

## How it works

| Stage | What it does |
|---|---|
| Discover | Finds which tools, logs and repos exist on this machine. |
| Collect | One agent per source writes a dataset. |
| Verify | A second agent recomputes each dataset another way and corrects it. |
| Gap-fill | Estimates days that deleted logs left empty, from a second source. Estimates are labelled and hatched. |
| Synthesize | Turns the datasets into one chart-ready `insights.json`. |
| Build | Makes your page from the kit and the reference page. |
| QA | One agent audits every number; another checks the page in a browser. |
| Fix | Applies the QA findings and rebuilds. |

More: [docs/FORMAT.md](docs/FORMAT.md) (the page recipe), [docs/INSIGHTS.md](docs/INSIGHTS.md) (the data contract), [docs/PITFALLS.md](docs/PITFALLS.md) (what goes wrong), [docs/HOW-IT-WAS-MADE.md](docs/HOW-IT-WAS-MADE.md) (the story).

## Repo layout

```
skills/agent-wrapped/SKILL.md   the skill Claude Code runs
workflows/wrapped.js            the multi-agent workflow
kit/                            page CSS and JS, build, checks, chat summary
examples/                       synthetic demo data and the reference page
docs/                           format, data contract, pitfalls, story
tests/workflow-harness.mjs      offline test of the workflow wiring
runs/                           your results (ignored by Git)
```
