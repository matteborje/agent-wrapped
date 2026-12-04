#!/usr/bin/env python3
"""Generate SYNTHETIC demo insights for a fictional person. Every number, name and repo is made up.

    python3 examples/make_demo_insights.py                      -> examples/demo-insights.json (full: 3 tools, GitHub, baseline)
    python3 examples/make_demo_insights.py --minimal -o X.json  -> one agent tool, no GitHub, no baseline (tests that sections collapse)

Deterministic (fixed seed), so the demo page looks the same on every build.
"""
import argparse
import datetime as dt
import json
import math
import pathlib
import random

HERE = pathlib.Path(__file__).resolve().parent
START = dt.date(2026, 3, 4)
DAYS = 90
END = START + dt.timedelta(days=DAYS - 1)
LAST_FRACTION = 0.6  # the last day stops at about 14:24
DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
DATES = [(START + dt.timedelta(days=i)).isoformat() for i in range(DAYS)]


def iso_week(d):
    y, w, _ = dt.date.fromisoformat(d).isocalendar()
    return f"{y}-W{w:02d}"


def week_start(d):
    x = dt.date.fromisoformat(d)
    return (x - dt.timedelta(days=x.weekday())).isoformat()


def build(minimal=False):
    R = random.Random(7)
    gh = not minimal
    tools = [
        {"key": "claude-code", "label": "Claude Code", "slot": 1, "hasTokens": True},
        {"key": "codex", "label": "Codex", "slot": 2, "hasTokens": True},
        {"key": "cursor", "label": "Cursor", "slot": 3, "hasTokens": False},
    ]
    if minimal:
        tools = [{"key": "codex", "label": "Codex", "slot": 2, "hasTokens": True}]
    tk = [t["key"] for t in tools if t["hasTokens"]]
    gap = ("2026-03-04", "2026-03-22") if not minimal else None  # deleted transcripts: estimated

    # growth curve with three steps (the eras)
    def level(i):
        return 1.0 + (1.2 if i >= 20 else 0) + (1.6 if i >= 48 else 0) + (2.4 if i >= 71 else 0) + i * 0.02

    daily = []
    for i, d in enumerate(DATES):
        wd = dt.date.fromisoformat(d).weekday()
        f = level(i) * (0.45 if wd >= 5 else 1.0) * (0.75 + R.random() * 0.5)
        if i == DAYS - 1:
            f *= LAST_FRACTION
        if d == "2026-05-27":
            f *= 1.9  # the record day
        typed = max(0, round(9 * f + R.gauss(0, 2)))
        runs = round(typed * (2 + i / 30) + R.gauss(0, 3))
        merged = max(0, round(5 * f + R.gauss(0, 1.5))) if gh else None
        opened = merged + max(0, round(R.gauss(1.5, 1.2))) if gh else None
        commits = round(merged * 3.2 + R.gauss(4, 2)) if gh else None
        ai = min(commits, round(commits * min(0.95, 0.35 + i / 140))) if gh else None
        val, vest, tok, test = {}, {}, {}, {}
        for t in tk:
            share = {"claude-code": 0.6, "codex": 0.4}.get(t, 1.0) if not minimal else 1.0
            if not minimal and d < "2026-03-24":
                share = {"claude-code": 1.0, "codex": 0.0}[t]  # Codex joins on 24 Mar
            v = round(48 * f * share * (0.8 + R.random() * 0.4), 2)
            tokens = round(v * 1.9e6)
            if gap and t == "claude-code" and gap[0] <= d <= gap[1]:
                val[t], tok[t] = None, None
                vest[t], test[t] = v, tokens
            else:
                val[t], tok[t] = v, tokens
                vest[t], test[t] = None, None
        daily.append({
            "date": d, "prsOpened": opened, "prsMerged": merged, "commits": commits, "aiCommits": ai,
            "contributions": (commits + opened + R.randint(0, 3)) if gh else None,
            "ciRuns": round(merged * 4.5 + R.randint(0, 6)) if gh else None,
            "ciFailures": R.randint(0, max(1, round(merged * 0.4))) if gh else None,
            "typedMsgs": typed, "agentRuns": max(0, runs), "agentHours": round(max(0, runs) * 0.11, 1),
            "subagents": max(0, round(runs * (0.1 + i / 120) + R.gauss(0, 2))),
            "value": val, "valueEst": vest if gap else {t: None for t in tk}, "tokens": tok, "tokensEst": test if gap else {t: None for t in tk},
        })

    # weekly
    weeks = []
    for d in DATES:
        if not weeks or weeks[-1]["weekStart"] != week_start(d):
            weeks.append({"week": iso_week(d), "weekStart": week_start(d), "_d": []})
        weeks[-1]["_d"].append(d)
    byd = {r["date"]: r for r in daily}
    fams = ["agent", "tool", "type", "other"]
    trailer = ["opus", "sonnet", "cursor"]
    vfam = ["claude-opus", "claude-sonnet", "claude-est", "codex-gpt", "codex-mini"] if not minimal else ["codex-gpt", "codex-mini"]
    for k, wk in enumerate(weeks):
        rows = [byd[d] for d in wk.pop("_d")]
        wk["days"] = len(rows)
        wk["daysEffective"] = len(rows) - (1 - LAST_FRACTION if rows[-1]["date"] == DATES[-1] else 0)
        t = k / max(1, len(weeks) - 1)
        if gh:
            wk["prsOpened"] = sum(r["prsOpened"] for r in rows)
            wk["prsMerged"] = sum(r["prsMerged"] for r in rows)
            po = wk["prsOpened"]
            mix = [0.15 + 0.45 * t, 0.35 - 0.2 * t, 0.3 - 0.15 * t]
            mix.append(1 - sum(mix))
            parts = [round(po * x) for x in mix]
            parts[-1] = po - sum(parts[:-1])
            wk["branchFamilies"] = dict(zip(fams, parts))
            wk["commits"] = sum(r["commits"] for r in rows)
            ai = sum(r["aiCommits"] for r in rows)
            tm = [0.25 + 0.6 * t, 0.45 - 0.3 * t, 0.3 - 0.3 * t]
            tp = [round(ai * x) for x in tm]
            tp[-1] = ai - sum(tp[:-1])
            wk["aiTrailer"] = dict(zip(trailer, tp))
            wk["noTrailer"] = wk["commits"] - ai
            wk["ciRuns"] = sum(r["ciRuns"] for r in rows)
            wk["ciFailures"] = sum(r["ciFailures"] for r in rows)
        wk["typedMsgs"] = sum(r["typedMsgs"] for r in rows)
        vb = {}
        for r in rows:
            for tool in tk:
                v, e = r["value"][tool], r["valueEst"][tool]
                if tool == "claude-code":
                    if e is not None:
                        vb["claude-est"] = vb.get("claude-est", 0) + e
                    if v is not None:
                        vb["claude-opus"] = vb.get("claude-opus", 0) + v * (0.45 + 0.4 * t)
                        vb["claude-sonnet"] = vb.get("claude-sonnet", 0) + v * (0.55 - 0.4 * t)
                elif tool == "codex":
                    vb["codex-gpt"] = vb.get("codex-gpt", 0) + v * 0.9
                    vb["codex-mini"] = vb.get("codex-mini", 0) + v * 0.1
        wk["valueByModel"] = {f_: round(vb.get(f_, 0), 2) for f_ in vfam}
        calls = sum(r["agentRuns"] for r in rows) * 14
        mixk = ["bash", "read", "edit", "agent", "skill", "mcp", "other"]
        mm = [0.34 - 0.08 * t, 0.26 + 0.06 * t, 0.2 - 0.04 * t, 0.03 + 0.08 * t, 0.02 + 0.03 * t, 0.07 + 0.03 * t, 0.08 - 0.08 * t + 0.0]
        wk["toolMix"] = {a: round(calls * b) for a, b in zip(mixk, mm)}
        mcp = wk["toolMix"]["mcp"]
        srv = ["browser", "docs-search", "issue-tracker", "other"]
        sm = [0.2 + 0.4 * t, 0.4 - 0.15 * t, 0.25 - 0.15 * t, 0.15 - 0.1 * t]
        if k == 2:  # MCP servers were off this week (see the timeline event on 16 Mar)
            wk["toolMix"]["other"] += mcp
            wk["toolMix"]["mcp"] = 0
            mcp, sm = 0, [0, 0, 0, 0]
        wk["mcpCalls"] = mcp
        wk["mcpByServer"] = {a: round(mcp * b) for a, b in zip(srv, sm)}
        weeks[k] = wk

    S = lambda f: sum(r[f] or 0 for r in daily)
    meas = {t: round(sum(r["value"][t] or 0 for r in daily), 2) for t in tk}
    est = {t: round(sum(r["valueEst"][t] or 0 for r in daily), 2) for t in tk}
    mv, ev = sum(meas.values()), sum(est.values())
    toks_m = sum(sum(r["tokens"][t] or 0 for t in tk) for r in daily)
    toks_e = sum(sum(r["tokensEst"][t] or 0 for t in tk) for r in daily)
    typed = S("typedMsgs")
    calls = sum(sum(w["toolMix"].values()) for w in weeks)
    merged, commits = (S("prsMerged"), S("commits")) if gh else (None, None)
    net_lines = 186400 if gh else None
    base = {"prsMerged": 212, "prsOpened": 251, "commits": 902, "netCodeLines": 24410, "contributions": 1260, "ciRuns": 1490, "issuesOpened": 41} if gh else None

    def weekly_avg(field):
        out = []
        for wk in weeks:
            rows = [r for r in daily if week_start(r["date"]) == wk["weekStart"]]
            out.append(round(sum(r[field] or 0 for r in rows) / wk["daysEffective"], 2))
        return out

    weekly_value = [round(sum(wk["valueByModel"].values()) / wk["daysEffective"], 2) for wk in weeks]
    name = "Robin" if not minimal else "Kim"
    win_title = f"{DAYS} days: 4 Mar – 1 Jun 2026"
    person_note = "fictional demo person"

    if gh:
        hero = {
            "lead": {"label": "PRs merged", "value": f"{merged:,}", "num": merged, "kind": "measured", "spark": weekly_avg("prsMerged"),
                     "sub": f"{merged / base['prsMerged']:.1f}× the {base['prsMerged']} in the {DAYS} days before."},
            "tiles": [
                {"label": "Work commits", "value": f"{commits:,}", "num": commits, "kind": "measured", "spark": weekly_avg("commits"),
                 "sub": f"{commits / base['commits']:.1f}× before. {sum(r['aiCommits'] for r in daily) / commits:.0%} carry an AI co-author trailer."},
                {"label": "API-equivalent value", "value": f"${mv + ev:,.0f}", "num": round(mv + ev, 2), "kind": "mixed", "spark": weekly_value,
                 "sub": f"${mv:,.0f} measured + ${ev:,.0f} estimated."},
                {"label": "Messages you typed", "value": f"{typed:,}", "num": typed, "kind": "measured", "spark": weekly_avg("typedMsgs"),
                 "sub": f"{typed / DAYS:.1f} per day."},
            ]}
    else:
        hero = {
            "lead": {"label": "API-equivalent value", "value": f"${mv:,.0f}", "num": round(mv, 2), "kind": "measured", "spark": weekly_value,
                     "sub": "Codex tokens at list API prices. Not money paid."},
            "tiles": [
                {"label": "Tokens", "value": f"{toks_m / 1e9:.1f}B", "num": toks_m, "kind": "measured", "spark": None, "sub": "Input, cached input and output."},
                {"label": "Messages you typed", "value": f"{typed:,}", "num": typed, "kind": "measured", "spark": weekly_avg("typedMsgs"), "sub": f"{typed / DAYS:.1f} per day."},
                {"label": "Agent runs", "value": f"{S('agentRuns'):,}", "num": S("agentRuns"), "kind": "measured", "spark": weekly_avg("agentRuns"), "sub": f"{S('agentRuns') / typed:.1f} per message you typed."},
            ]}

    def hm(scale, night=0.05):
        m = []
        for r in range(7):
            row = []
            for h in range(24):
                work = math.exp(-((h - 11) ** 2) / 18) + 0.7 * math.exp(-((h - 16) ** 2) / 10) + 0.35 * math.exp(-((h - 21) ** 2) / 6)
                v = work * (0.4 if r >= 5 else 1) + (night if h < 6 else 0)
                row.append(round(scale * v * (0.8 + R.random() * 0.4)))
            m.append(row)
        return m

    maps = []
    for key, label, unit, sc, night in ([("prsCreated", "PRs created", "PRs", 6, 0.02), ("commits", "Work commits", "commits", 22, 0.15)] if gh else []) + [("typedMsgs", "Messages you typed", "messages", 18, 0.01), ("agentRequests", "Agent API requests", "requests", 260, 0.6)]:
        m = hm(sc, night)
        tot = sum(map(sum, m))
        maps.append({"key": key, "label": label, "unit": unit, "m": m, "total": tot,
                     "nightShare": round(sum(sum(row[:6]) for row in m) / tot, 3), "weekendShare": round(sum(map(sum, m[5:])) / tot, 3)})
    cal = None
    if gh:
        bdates = [(START - dt.timedelta(days=DAYS - i)).isoformat() for i in range(DAYS)]
        cal = {"metric": "GitHub contributions per day", "unit": "contributions", "bins": [1, 10, 20, 40, 70, 110],
               "window": [[r["date"], r["contributions"]] for r in daily],
               "baseline": [[d, max(0, round(14 * (0.4 if dt.date.fromisoformat(d).weekday() >= 5 else 1) * (0.5 + R.random())))] for d in bdates],
               "note": "GitHub calendar dates (UTC)."}

    lanes = [{"key": "projects", "label": "Projects"}, {"key": "workflow", "label": "Workflow"}, {"key": "models", "label": "Models"}, {"key": "tooling", "label": "Tooling"}]
    eras = [
        {"start": "2026-03-04", "end": "2026-03-23", "name": "Pair programming", "short": "Pairing", "oneLine": "You drove one agent at a time and read most diffs line by line."},
        {"start": "2026-03-24", "end": "2026-04-20", "name": "Two agents, one queue", "short": "Two agents", "oneLine": "You ran Codex for long tasks and Claude Code for quick fixes, side by side."},
        {"start": "2026-04-21", "end": "2026-05-13", "name": "Subagents everywhere", "short": "Subagents", "oneLine": "Most runs started subagents. Your messages got shorter and the PRs got smaller."},
        {"start": "2026-05-14", "end": "2026-06-01", "name": "Review, not write", "short": "Review", "oneLine": "Agents opened most PRs. You spent your time on review rules and checks."},
    ]
    evl = [
        ("2026-03-06", "projects", "Started pantry-app", "A small meal-planning app, built mostly by agents.", 2),
        ("2026-03-12", "tooling", "First project rules file", "You wrote a 300-word rules file for agents in your main repo.", 2),
        ("2026-03-16", "tooling", "MCP servers off for a week", "A config change turned them off until 23 Mar.", 1),
        ("2026-03-19", "models", "Switched the default model", "You moved the default model for long tasks to the larger model.", 2),
        ("2026-03-23", "tooling", "Transcript retention raised", "Old transcripts stopped being deleted after 30 days.", 1),
        ("2026-03-24", "workflow", "Codex joins", "You started to run Codex next to Claude Code.", 3),
        ("2026-04-02", "projects", "ledger-api v1.0", "First tagged release of the API.", 3),
        ("2026-04-09", "workflow", "Branch names by agent", "Agent branches now start with agent/.", 1),
        ("2026-04-15", "tooling", "Browser checks by default", "Agents now check every page change in a real browser.", 2),
        ("2026-04-21", "workflow", "Subagents by default", "A new rule: split large tasks into subagents.", 3),
        ("2026-04-28", "models", "Smaller model for subagents", "Subagents moved to the cheaper model.", 2),
        ("2026-05-04", "projects", "orbit-web redesign shipped", "The marketing site moved to the new design.", 2),
        ("2026-05-11", "tooling", "Pre-commit checks", "A hook now runs tests before each agent commit.", 2),
        ("2026-05-14", "workflow", "Review-first rule", "You review PRs; agents write and merge after checks pass.", 3),
        ("2026-05-20", "tooling", "Two hooks removed", "Two slow hooks went away.", 1),
        ("2026-05-27", "projects", "Record day", "The busiest day of the window.", 3),
        ("2026-05-29", "projects", "fieldnotes archived", "An old side project was archived.", 1),
    ]
    events = [{"date": a, "lane": b, "title": c, "detail": d, "weight": w, "source": "synthetic", "dateConfidence": "exact"} for a, b, c, d, w in evl]
    if minimal:  # one tool: no "Codex joins" event, and the second era is about longer runs
        events = [e for e in events if e["lane"] != "projects" and e["title"] != "Codex joins"]
        eras[1] = {**eras[1], "name": "Longer runs", "short": "Longer runs", "oneLine": "You gave the agent bigger tasks and checked in less often."}
        lanes = [l for l in lanes if l["key"] != "projects"]
        eras[2] = {**eras[2], "oneLine": "Most runs started subagents. Your messages got shorter."}
        eras[3] = {**eras[3], "oneLine": "Agents checked their own work. You spent your time on review rules and checks."}

    repos = [("pantry-app", 0.34), ("ledger-api", 0.27), ("orbit-web", 0.18), ("infra-scripts", 0.1), ("dotfiles", 0.06), ("fieldnotes", 0.05)]
    leader = {
        "repos": [{"repo": n, "prsMerged": round(merged * s), "prsOpened": round(merged * s * 1.15), "commits": round(commits * s), "netLines": round(net_lines * s), "value": round((mv + ev) * s * 0.9, 2)} for n, s in repos] if gh else [],
        "reposNote": "Repo value counts measured value only.",
        "models": ([{"model": "Claude Opus", "tool": "claude-code", "family": "claude-opus", "value": round(meas["claude-code"] * 0.62, 2), "tokens": round(toks_m * 0.36), "requests": 41200, "firstSeen": "2026-03-23", "lastSeen": DATES[-1]},
                    {"model": "Claude Sonnet", "tool": "claude-code", "family": "claude-sonnet", "value": round(meas["claude-code"] * 0.38, 2), "tokens": round(toks_m * 0.22), "requests": 38800, "firstSeen": "2026-03-23", "lastSeen": DATES[-1]},
                    {"model": "Claude, estimated", "tool": "claude-code", "family": "claude-est", "value": est["claude-code"], "tokens": toks_e, "requests": 9100, "firstSeen": DATES[0], "lastSeen": "2026-03-22"}] if not minimal else [])
                  + [{"model": "GPT (Codex)", "tool": "codex", "family": "codex-gpt", "value": round(meas["codex"] * 0.9, 2), "tokens": round(toks_m * (0.38 if not minimal else 0.9)), "requests": 30500, "firstSeen": "2026-03-24" if not minimal else DATES[0], "lastSeen": DATES[-1]},
                     {"model": "GPT mini (Codex)", "tool": "codex", "family": "codex-mini", "value": round(meas["codex"] * 0.1, 2), "tokens": round(toks_m * (0.04 if not minimal else 0.1)), "requests": 6200, "firstSeen": "2026-04-06", "lastSeen": DATES[-1]}],
        "skills": [{"skill": s, "uses": u} for s, u in [("review-pr", 312), ("write-tests", 244), ("browser-check", 201), ("release-notes", 96), ("refactor-plan", 71), ("triage-issue", 52), ("db-migration", 18)]],
        "languages": [{"language": l, "share": s, "added": round(net_lines * s * 1.6) if gh else None, "deleted": round(net_lines * s * 0.6) if gh else None} for l, s in [("TypeScript", 0.52), ("Python", 0.18), ("CSS", 0.09), ("SQL", 0.07), ("Shell", 0.06), ("Markdown", 0.05), ("Other", 0.03)]] if gh else [],
        "languagesNote": "Share of added plus deleted lines on default branches. Lockfiles, build output and data files are left out.",
        "subagents": [{"type": "General purpose", "value": round(mv * 0.21, 2), "count": 2210}, {"type": "Explore", "value": round(mv * 0.09, 2), "count": 1490}, {"type": "Workflow agents", "value": round(mv * 0.16, 2), "count": 380}],
        "ttm": {"buckets": [{"key": "<5m", "label": "< 5 min", "short": "<5m"}, {"key": "5-60m", "label": "5–60 min", "short": "<1h"}, {"key": "1-4h", "label": "1–4 h", "short": "<4h"}, {"key": "4-24h", "label": "4–24 h", "short": "<1d"}, {"key": "1-7d", "label": "1–7 days", "short": "<7d"}, {"key": ">7d", "label": "> 7 days", "short": "7d+"}],
                "window": [round(merged * x) for x in (0.12, 0.31, 0.24, 0.2, 0.1, 0.03)], "baseline": [round(base["prsMerged"] * x) for x in (0.03, 0.12, 0.2, 0.33, 0.24, 0.08)],
                "medianMinWindow": 74, "medianMinBaseline": 410} if gh else None,
    }

    first = [r for r in daily[:30]]
    last = [r for r in daily[-30:]]
    avg = lambda rows, f: sum(r[f] or 0 for r in rows) / len(rows)

    def row(metric, f, unit="count"):
        a, b = avg(first, f), avg(last, f)
        return {"metric": metric, "a": round(a, 2), "b": round(b, 2), "unit": unit, "ratio": round(b / a, 2) if a else None}

    fvl_rows = [row("Messages you typed per day", "typedMsgs"), row("Agent runs per day", "agentRuns"), row("Subagents per day", "subagents"), row("Agent hours per day", "agentHours")]
    if gh:
        fvl_rows = [row("PRs merged per day", "prsMerged"), row("Work commits per day", "commits")] + fvl_rows
    derived = {
        "totals": {"prsMerged": merged, "prsOpened": S("prsOpened") if gh else None, "commits": commits, "aiCommitShare": round(sum(r["aiCommits"] for r in daily) / commits, 3) if gh else None,
                   "netCodeLines": net_lines, "tokens": {"measured": toks_m, "estimated": toks_e}, "value": {"measured": round(mv, 2), "estimated": round(ev, 2), "byTool": {t: round(meas[t] + est[t], 2) for t in tk}},
                   "typedMsgs": typed, "toolCalls": calls, "agentRuns": S("agentRuns"), "agentHours": round(S("agentHours"), 1)},
        "baseline": base,
        "unit": {"valuePerMergedPR": round((mv + ev) / merged, 2) if gh else None, "valuePerCommit": round((mv + ev) / commits, 2) if gh else None,
                 "valuePerTypedMsg": round((mv + ev) / typed, 2), "tokensPerNetLine": round((toks_m + toks_e) / net_lines) if gh else None, "toolCallsPerTypedMsg": round(calls / typed, 1)},
        "cache": {"measuredValue": round(mv, 2), "valueWithoutCaching": round(mv * 5.4, 2), "savedNet": round(mv * 4.4, 2), "savedGross": round(mv * 4.55, 2), "writePremium": round(mv * 0.15, 2),
                  "hitShare": {t: s for t, s in zip(tk, [0.93, 0.88])}},
        "split": [{"label": "API-equivalent value", "n": f"incl. ${ev:,.0f} estimated", "parts": [{"tool": t, "v": round(meas[t] + est[t], 2)} for t in tk]},
                  {"label": "Tokens", "n": "measured + estimated", "parts": [{"tool": t, "v": sum((r["tokens"][t] or 0) + (r["tokensEst"][t] or 0) for r in daily)} for t in tk]}] if len(tk) > 1 else [],
        "firstVsLast": {"h1": "First 30 days", "h2": "Last 30 days", "rows": fvl_rows, "note": "The last 30 days include the partial last day."},
        "beforeAfter": {"h1": "Before", "h2": "Now", "note": "Baseline: the 90 days before the window.", "rows": [
            {"metric": "PRs merged", "a": base["prsMerged"], "b": merged}, {"metric": "Work commits", "a": base["commits"], "b": commits},
            {"metric": "Net code lines", "a": base["netCodeLines"], "b": net_lines}, {"metric": "CI runs", "a": base["ciRuns"], "b": S("ciRuns")}]} if gh else None,
        "delegation": [{"label": "Runs that started a subagent, first 30 days", "share": 0.09, "detail": "61 of 680 runs"}, {"label": "Runs that started a subagent, last 30 days", "share": 0.41, "detail": "1,190 of 2,902 runs"}],
        "setup": {"daily": {"rulesWords": [300 if i < 8 else 300 + min(900, (i - 8) * 14) - (420 if i >= 76 else 0) for i in range(DAYS)],
                            "skills": [min(12, 2 + i // 8) for i in range(DAYS)],
                            "ruleVersions": [1 if i in (8, 20, 21, 34, 47, 48, 58, 70, 76, 77, 85) else 0 for i in range(DAYS)]},
                  "hookChanges": [{"date": "2026-04-15", "change": "added", "count": 1, "tool": "Claude Code", "what": "Format on save"}, {"date": "2026-05-11", "change": "added", "count": 2, "tool": "Claude Code", "what": "Tests before commit"}, {"date": "2026-05-20", "change": "removed", "count": 2, "tool": "Codex", "what": "Slow lint hooks"}],
                  "tiles": [{"label": "Rule versions", "value": "11", "sub": "One new version every 8 days."}, {"label": "Skills", "value": "2 → 12", "sub": "10 added, none removed."}, {"label": "Hooks live now", "value": "3", "sub": "3 added and 2 removed in the window."}, {"label": "Rules file now", "value": ["810", "words"], "sub": "Peak 1,240 words on 18 May."}]},
        "recordDay": None,
    }
    rec = max(daily, key=lambda r: r["agentRuns"])
    tot = lambda f: sum(r[f] or 0 for r in daily)
    derived["recordDay"] = {
        "date": rec["date"],
        "headline": (f"{rec['prsMerged']:,} PRs merged from {rec['typedMsgs']:,} messages" if gh else f"{rec['agentRuns']:,} agent runs from {rec['typedMsgs']:,} messages"),
        "sub": "Your first message came at 08:12 and the last at 23:40.",
        "stats": ([{"v": f"{rec['prsOpened']:,}", "label": "PRs opened"}, {"v": f"{rec['commits']:,}", "label": "work commits"}, {"v": f"{rec['ciRuns']:,}", "label": "CI runs"}] if gh else [])
                 + [{"v": f"{rec['agentRuns']:,}", "label": "agent runs"}, {"v": f"{rec['subagents']:,}", "label": "subagents"}, {"v": f"{rec['agentHours']} h", "label": "agent hours"},
                    {"v": f"${sum((rec['value'][t] or 0) for t in tk):,.0f}", "label": "API-equivalent value"}, {"v": f"{rec['typedMsgs']:,}", "label": "messages you typed"}],
        "shares": [{"label": l, "share": round(rec[f] / tot(f), 4), "days": DAYS} for l, f in ([("PRs merged", "prsMerged"), ("Work commits", "commits")] if gh else []) + [("Agent runs", "agentRuns"), ("Messages you typed", "typedMsgs")]],
    }

    awards = [
        ("41 s", "Fastest merge", "A one-line typo fix went from open to merged in 41 seconds."),
        ("11 : 1", "Agent messages per message you typed", "For each message you typed, agents wrote 11 back."),
        ("212", "Requests in one minute", "On 27 May agents sent 212 API requests in the busiest minute."),
        ("380", "Subagents from one session", "One planning session started 380 subagents."),
        ("0 of 14", "Nightly builds that passed in April", "A broken cache key failed every nightly build for two weeks."),
        ("6 min", "Life of a 40,000-line mistake", "An agent committed build output, then removed it 6 minutes later."),
        ("188K", "Tokens in the largest prompt", "The largest single prompt held 188,000 tokens."),
        ("3", "Repos archived in one afternoon", "You archived three old repos in 20 minutes on 29 May."),
        ("23:40", "Latest message you typed", "Most days ended before 20:00. The record day did not."),
        ("0", "Runs in plan mode", "You never used plan mode. You wrote plans as issues instead."),
        ("57", "Runs with no human in the thread", "Scheduled jobs ran 57 times with no message from you."),
        ("9 → 0", "PRs you wrote by hand per week", "By May every PR came from an agent branch."),
    ]
    if minimal:  # no GitHub and no git: swap the awards that need them for agent-log facts
        swap = {
            "Fastest merge": ("4 s", "Shortest run", "One run read a file, answered and stopped in 4 seconds."),
            "Nightly builds that passed in April": ("182", "Runs on one Sunday", "Your busiest Sunday was 24 May, with 182 agent runs."),
            "Life of a 40,000-line mistake": ("6 h 12 min", "Longest single run", "One refactor run worked for 6 hours and 12 minutes without a message from you."),
            "Repos archived in one afternoon": ("31", "Projects in one week", "Agents worked in 31 different folders in the week of 18 May."),
            "PRs you wrote by hand per week": ("34% → 26%", "Shell share of tool calls", "In week one, a third of tool calls ran a shell command. By the last week it was about a quarter."),
        }
        awards = [swap.get(t, (b_, t, x)) for b_, t, x in awards]
    out = {
        "meta": {
            "version": 1, "person": {"displayName": name, "note": person_note}, "title": win_title, "generatedAt": "2026-06-01T14:30:00+02:00", "tz": "Europe/Berlin",
            "window": {"start": DATES[0], "end": DATES[-1], "days": DAYS, "lastDayFraction": LAST_FRACTION},
            "baseline": {"start": (START - dt.timedelta(days=DAYS)).isoformat(), "end": (START - dt.timedelta(days=1)).isoformat(), "days": DAYS} if gh else None,
            "valueLabel": "Dollar values are API-equivalent value: what the tokens would cost at list API prices. Not money paid.",
            "tools": tools,
            "sources": ([{"key": "github", "label": "GitHub", "present": True, "coverage": {"start": DATES[0], "end": DATES[-1]}, "note": "PRs, issues, CI runs, contributions."},
                         {"key": "git", "label": "Local git", "present": True, "coverage": {"start": DATES[0], "end": DATES[-1]}, "note": "14 repos, deduplicated by SHA."},
                         {"key": "claude-code", "label": "Claude Code transcripts", "present": True, "coverage": {"start": "2026-03-23", "end": DATES[-1]}, "note": "Older transcripts were deleted; 4–22 Mar estimated."},
                         {"key": "cursor", "label": "Cursor", "present": True, "coverage": None, "note": "No local token counts; counted in commits only."}] if gh else [])
                       + [{"key": "codex", "label": "Codex sessions", "present": True, "coverage": {"start": DATES[0], "end": DATES[-1]}, "note": "Live and archived sessions."}],
            "estimates": [{"tool": "claude-code", "start": gap[0], "end": gap[1], "method": "Calibrated from app usage events on overlap days.", "calibrationError": 0.06}] if gap else [],
            "fieldNotes": {"daily.agentRuns": "Agent turns started, all tools.", "daily.agentHours": "Sum of turn durations; parallel runs add up."},
        },
        "hero": hero,
        "daily": daily,
        "weekly": weeks,
        "keys": {
            "branchFamilies": [{"key": "agent", "label": "Agent-named (agent/)", "slot": 1}, {"key": "tool", "label": "Tool-named (codex/, claude/)", "slot": 2}, {"key": "type", "label": "Type (fix/, feat/)", "slot": 3}, {"key": "other", "label": "Other", "slot": 0}] if gh else [],
            "trailerFamilies": [{"key": "cursor", "label": "Cursor", "slot": 3}, {"key": "opus", "label": "Claude Opus", "slot": 1}, {"key": "sonnet", "label": "Claude Sonnet", "slot": 5}] if gh else [],
            "modelFamilies": ([{"key": "claude-opus", "label": "Claude Opus", "slot": 1, "tool": "claude-code"}, {"key": "claude-sonnet", "label": "Claude Sonnet", "slot": 5, "tool": "claude-code"},
                               {"key": "claude-est", "label": "Claude, estimated", "slot": 1, "tool": "claude-code", "estimated": True}] if not minimal else [])
                             + [{"key": "codex-gpt", "label": "GPT (Codex)", "slot": 2, "tool": "codex"}, {"key": "codex-mini", "label": "GPT mini (Codex)", "slot": 4, "tool": "codex"}],
            "toolMix": [{"key": k, "label": l, "slot": s} for k, l, s in [("bash", "Shell", 1), ("read", "Read", 2), ("edit", "Edit / Write", 3), ("agent", "Subagent / Workflow", 4), ("skill", "Skill", 5), ("mcp", "MCP", 6), ("other", "Other", 0)]],
            "mcpServers": [{"key": k, "label": l, "slot": s} for k, l, s in [("browser", "Browser", 1), ("docs-search", "Docs search", 2), ("issue-tracker", "Issue tracker", 3), ("other", "Other servers", 0)]],
        },
        "heatmaps": {"rows": DOW, "tz": "Europe/Berlin", "maps": maps, "calendar": cal},
        "timeline": {"lanes": lanes, "eras": eras, "events": events,
                     "preWindow": [{"date": "2026-02-10", "title": "First agent PR", "detail": "Your first PR opened by an agent."}]},
        "leaderboards": leader,
        "derived": derived,
        "awards": [{"big": a, "title": b, "text": c, "source": "synthetic"} for a, b, c in awards],
        "funFacts": [{"text": c, "category": "record", "source": "synthetic", "verified": True} for _, _, c in awards],
        "caveats": [
            {"topic": "Synthetic data", "text": "This page uses made-up data for a fictional person. It shows the format only."},
            {"topic": "API-equivalent value", "text": "Dollar values are what the tokens would cost at list API prices. They are not money paid; subscriptions cost much less."},
            {"topic": "Estimated days", "text": "Claude Code transcripts for 4–22 Mar were deleted by retention. Those days are estimated (hatched) from app usage events, calibrated on overlap days (median error 6%)."},
            {"topic": "Partial last day", "text": "1 Jun stops at about 14:24, so the last week is partial."},
            {"topic": "Cache savings", "text": "Savings are net: the value without caching minus the measured value, after the cache-write premium."},
        ],
    }
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--minimal", action="store_true")
    ap.add_argument("-o", "--out", default=str(HERE / "demo-insights.json"))
    a = ap.parse_args()
    data = build(a.minimal)
    pathlib.Path(a.out).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print("wrote", a.out)
