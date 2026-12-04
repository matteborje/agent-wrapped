---
name: agent-wrapped
description: "Build a Spotify-Wrapped-style 90-day retrospective of the user's GitHub and AI coding agent use (Claude Code, Codex, Cursor, T3 Code and others) as a local interactive HTML page and a short story video. Use when the user asks for their wrapped, agent wrapped, my agent stats, or a retrospective of my GitHub/agent usage."
disable-model-invocation: false
---

# agent-wrapped

You orchestrate one run. A multi-agent workflow does the work: Discover → Collect → Verify → Gap-fill → Synthesize → Build → Video → QA → Fix. Every run makes both an interactive page and a short story video from the same data. Your job is to set it up, launch it, check the result and show both to the user.

The repo root is the directory two levels above this file (resolve the symlink: `realpath` of this SKILL.md, then `../..`). Call it `REPO`. Use absolute paths everywhere.

Read `REPO/AGENTS.md` once. The format is in `REPO/docs/FORMAT.md`; you do not need to read it unless the user asks for changes to the page.

## 0. Requirements

Stop and tell the user what is missing if one of these fails:

- The Workflow tool is available in this session.
- `python3` runs. `node` runs, version 22 or later (video renderer, palette check, test harness).
- The video needs `ffmpeg` and Chrome or Chromium. Run `node REPO/kit/video.mjs --deps`: it looks where the renderer looks (the PATH, `FFMPEG_PATH`, `CHROME_PATH`, the macOS app folders) and exits with code 1 when one is missing. If one is missing, the run still makes the page; tell the user that the video will be left out and ask whether to continue. Do not install software without asking.
- `gh auth status` succeeds. If it fails, the run still works without GitHub; tell the user the Shipping section will be left out and ask whether to continue.

## 1. Settings: one question round

Find defaults first, without asking:

- GitHub login: `gh api user --jq .login`. Orgs: `gh api user/orgs --jq '.[].login'`.
- Time zone: `timedatectl show -p Timezone --value` (Linux), or `readlink /etc/localtime` (macOS, the part after `zoneinfo/`).
- Display name: `git config --global user.name` (first name only), else the GitHub login.
- Git roots: the folders under `~` that hold many git repos (for example `~/Developer`, `~/code`, `~/src`, `~/projects`). Check with `find <dir> -maxdepth 3 -name .git -type d | wc -l`.

Then ask the user ONE round of questions (use the question tool if one exists), with the defaults filled in:

1. GitHub login and the orgs in scope (only repos owned by these are counted).
2. Time zone.
3. Window length: default 90 days ending today.
4. Baseline (the same length just before the window): on or off. Default on.
5. Display name for the page title.
6. Folders with local git repos.
7. Optional: a knowledge base to read for the project timeline (a notes folder, a CLI or an MCP server). Default none.
8. Optional: a build model. The creative stages (the page, the video, their visual checks and the fix round) gain the most from the model with the best judgement and taste. Offer the strongest model this session can start; the default is the same model as the other stages.

Also tell them what the run makes (a page and a video of under one minute) and the expected cost before they confirm: about 22–27 agents, several million subagent tokens, and 2–4 hours of wall-clock time. Everything stays on this machine.

## 2. Run directory and timestamps

Workflow scripts cannot read the clock, so you compute every date here.

```bash
python3 - <<'EOF'
import datetime as dt, zoneinfo, json
tz = zoneinfo.ZoneInfo("<TZ>"); days = <DAYS>; base = <true|false>
now = dt.datetime.now(tz); end = now.date(); start = end - dt.timedelta(days=days - 1)
frac = round((now - now.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds() / 86400, 3)
out = {"start": start.isoformat(), "end": end.isoformat(), "days": days, "now": now.isoformat(timespec="minutes"),
       "lastDayFraction": max(frac, 0.01), "tz": "<TZ>",
       "baseStart": (start - dt.timedelta(days=days)).isoformat() if base else None,
       "baseEnd": (start - dt.timedelta(days=1)).isoformat() if base else None}
print(json.dumps(out))
EOF
```

Create `REPO/runs/<end date>/` with the subfolders `data/`, `scripts/`, `verify/` and `shots/`. If that folder exists already, add `-2`, `-3` and so on. `runs/` is ignored by Git; never commit it.

## 3. Launch

Call the Workflow tool with `scriptPath: "REPO/workflows/wrapped.js"` and these `args` (a JSON object, not a string):

```json
{
  "repo": "<REPO absolute>",
  "dir": "<REPO>/runs/<date>",
  "start": "...", "end": "...", "days": 90, "now": "...", "lastDayFraction": 0.6, "tz": "...",
  "baseStart": "... or null", "baseEnd": "... or null",
  "person": {
    "displayName": "...", "githubLogin": "... or null", "githubOrgs": ["..."],
    "gitRoots": ["/abs/path"], "knowledgeBase": null, "notes": null
  }
}
```

Add `"model": "<name>"` only if the user asked for a specific model. Otherwise leave it out; agents then use the session model. Add `"buildModel": "<name>"` only if the user chose a build model in question 8; it sets the model of Build, Video, the visual and video QA, and Fix, and nothing else.

If the run stops part way, relaunch with the same `scriptPath`, the same args and `resumeFromRunId`; finished agents return from cache.

## 4. Review the result

The workflow returns a summary. Before you show the page, check:

- `missing`: datasets that failed. Say which sections are thin because of them.
- Each dataset's `verdict`. `unreliable` means its section needs a caveat or must go; read the dataset's `verification` object.
- `gaps` and `gapFill`: what was estimated and the calibration error.
- `qa.blockers` after Fix. If blockers remain, fix them yourself (edit `runs/<date>/page.js` or the synthesis script, rebuild with `kit/build.py ... --story runs/<date>/story.json`, and render the video again with `kit/video.mjs` when a number or the story changed) before you show the result.
- Run `python3 REPO/kit/check_insights.py runs/<date>/data/insights.json` and confirm `ok`.
- Open the page once yourself in a browser (your own tab; close it after) and look at the hero, the story player and the timeline.
- `video`: the path of the video, or null. If it is null, read `videoStage.warnings` and tell the user why (most often Chrome or ffmpeg is missing). If it is there, look at `runs/<date>/wrapped-poster.png` and two or three frames (`ffmpeg -ss <seconds> -i runs/<date>/wrapped.mp4 -frames:v 1 <frame.png>`).

## 5. Show it

Show both the page and the video.

- The page is one file: `runs/<date>/wrapped.html`. Open it locally: `xdg-open` (Linux) or `open` (macOS), or give the user the `file://` path.
- The video is `runs/<date>/wrapped.mp4` (vertical, under one minute, no sound). Open it the same way, or give the path. If this session can show a local video or image inline, show the video, or else the poster `runs/<date>/wrapped-poster.png`.
- If the user wants a URL, serve the folder on loopback only: `python3 -m http.server 8765 --bind 127.0.0.1 --directory REPO/runs/<date>`. **Never** publish the page or the video: no tunnels, no public hosting, no uploads to any service, no `0.0.0.0` binds. Both hold personal usage data. If the user wants to share the video, they do that themselves.
- If this session has an inline HTML tool (for example `html_render`), render `runs/<date>/wrapped-chat.html` in the chat. It is the compact summary (about 10 KB).
- In your reply: the hero numbers, three to five of the best awards, what was estimated, which sources were missing, and the paths of the page and the video. Every dollar figure is API-equivalent value, not money paid.

## Do not

- Do not commit anything under `runs/`. Do not copy numbers, names or paths from a run into tracked files.
- Do not write to any source: no GitHub writes, no git fetch or commit in the user's repos, no config changes.
- Do not change the format for one run. Format changes go in `docs/FORMAT.md`, the kit and `examples/demo-page.js` together. A run may choose its story options (`runs/<date>/story.json`); it does not edit the kit.
- Do not publish, upload or send the page or the video anywhere.
