# How it was made

agent-wrapped started as a one-off: one developer asked an agent for "a Spotify Wrapped of my last 90 days with agents". The first run produced a page that was worth keeping, so the method was turned into this repo. This file tells that story without the person's data, and says why each stage exists.

## The first run

- **Machine**: one Linux workstation with Claude Code, Codex and T3 Code (a desktop app that drives both), plus Cursor with no local token counts. A few months of session logs, about 40 GB in total. GitHub with a personal account and one org.
- **Shape**: two workflows. The first one collected and verified eight datasets: GitHub PRs, other GitHub activity, local git, Claude Code tokens, Codex tokens, agent behaviour, setup evolution and a business timeline. The second one filled a gap, synthesized, built the page, ran QA and fixed.
- **Cost**: 22 agents, about 5.2 million subagent tokens, about 3 hours of wall-clock time. The main session used more on top, mostly on page design.
- **Result**: one HTML file of about 180 KB, plus a 9 KB summary for the chat.

## Why each stage exists

### Discover

The first run hardcoded its sources, because the person was known. A friend's machine is different: maybe Codex only, maybe Cursor and no GitHub, maybe macOS. Discover makes one inventory first, so the workflow starts only the collectors that have data. It also finds the two things that change the method most: retention settings that deleted history, and wrapper apps that would double count tokens.

### Collect

One agent per source, because each source has its own traps (see `PITFALLS.md`) and its own dedupe key. Each writes one JSON dataset with a fixed outer shape: headline numbers with their method, fun facts, caveats, gaps and a note on the layout. Collectors run in parallel and each one goes straight to its verifier when done.

### Verify

This stage paid for itself many times over. Each verifier was told to assume the dataset was wrong and to recompute the important numbers with a different method before it looked at the collector's scripts. Seven of eight datasets came back "corrected".

- About **20 wrong numbers** were found and fixed in place. Examples of the class of mistake: a stale local default branch that hid 85 commits; unpacked presentation XML counted as code; agent hours that included queued runs that never started; PRs counted twice after their repos moved to another owner; a weekly bucket that included four days before the window; a rules-file version count that missed five versions.
- About **30 fun facts were rejected** as wrong or unsupported. Most were near misses: a UTC date where the local date was the next day, a wrong weekday, "the median" that was the upper middle value, a total for all repos called the total for one repo, an inference stated as data, a baseline inflated by thousands of imported upstream commits by other people.

The verifiers also wrote down what they could not check. Those notes became the caveats in the Method section.

### Gap-fill

Claude Code had deleted every transcript older than 30 days, so the first weeks of the window had no Claude token data. The desktop app that drives Claude Code had kept its own per-turn usage events for those days. A small model, calibrated on the days where both sources existed (median error about 2.5% per day), estimated the missing days. Without this stage the value chart would have shown a fake jump on the day the transcripts began. With it, the estimate is visible, hatched and explained.

### Synthesize

The page builder should not read eight datasets and their verification notes. Synthesis turns them into one chart-ready file with a fixed contract (`INSIGHTS.md`), picks the awards and fun facts from the verified material, and writes the copy in second person. A script computes the numbers so that a rerun gives the same file.

### Build

The first page was designed by hand over many iterations: the timeline with era bands, event lanes and aligned small multiples; colour that follows the tool; hatched estimates; tables behind every chart; a chat-sized variant. That work is now the kit (`kit/`) and the reference page (`examples/demo-page.js`), so a build agent adapts a proven page instead of designing from zero.

### QA

Two auditors in parallel, with no access to each other: one traced every number on the page back to the datasets, one checked the page in a real browser at several widths in light and dark. They found **39 issues**: numbers that had drifted between synthesis and copy, a dollar figure described as spending, a weekly chart that mixed partial and full weeks, labels that overlapped at phone width, a colour that changed meaning between two charts, and missing table views.

### Fix

One agent applied the QA findings, re-checked each against the source data first (some QA claims were themselves wrong), rebuilt and took new screenshots.

## What changed for the repo version

- No hardcoded person, paths, orgs, tools or models. Everything comes from Discover and the settings round.
- One workflow instead of two, with the stages in order.
- The page format, the kit and the data contract are written down, with a synthetic demo that builds without any personal data.
- The lessons from the verifiers are in `PITFALLS.md`, so the next run starts where the first one ended.
