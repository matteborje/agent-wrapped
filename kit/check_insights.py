#!/usr/bin/env python3
"""Structural check for insights.json (the contract in docs/INSIGHTS.md).

    python3 kit/check_insights.py runs/<date>/data/insights.json

Prints the problems and exits 1 when any are found. It checks shape and internal
consistency only (dates, lengths, sums, estimate flags). It does not check that the
numbers are true; the verify and QA stages do that.
"""
import datetime as dt
import json
import re
import sys

TOP =["meta", "hero", "daily", "weekly", "keys", "heatmaps", "timeline", "leaderboards", "derived", "awards", "funFacts", "caveats"]


def check(d):
    p = []
    for k in TOP:
        if k not in d:
            p.append(f"missing top-level key '{k}' (use null or [] when there is no data)")
    if p:
        return p
    m = d["meta"]
    for k in ("person", "title", "tz", "window", "valueLabel", "tools", "sources"):
        if k not in m:
            p.append(f"meta.{k} missing")
    if p:
        return p
    if not (m["person"] or {}).get("displayName"):
        p.append("meta.person.displayName missing")
    w = m["window"]
    try:
        s, e = dt.date.fromisoformat(w["start"]), dt.date.fromisoformat(w["end"])
    except Exception:
        return p + ["meta.window.start/end must be YYYY-MM-DD"]
    ndays = (e - s).days + 1
    if w.get("days") != ndays:
        p.append(f"meta.window.days is {w.get('days')}, but start..end has {ndays} days")
    f = w.get("lastDayFraction")
    if f is None or not (0 < f <= 1):
        p.append("meta.window.lastDayFraction must be in (0, 1]")
    tools = {t["key"] for t in m["tools"]}
    slots = [t.get("slot") for t in m["tools"]]
    if len(set(slots)) != len(slots):
        p.append("meta.tools: each tool needs its own colour slot")

    daily = d["daily"]
    if len(daily) != ndays:
        p.append(f"daily has {len(daily)} rows, expected {ndays}")
    for i, r in enumerate(daily):
        want = (s + dt.timedelta(days=i)).isoformat()
        if r.get("date") != want:
            p.append(f"daily[{i}].date is {r.get('date')}, expected {want}")
            break
    est_ranges = [(x["tool"], x["start"], x["end"]) for x in (m.get("estimates") or [])]
    for r in daily:
        for grp in ("value", "valueEst", "tokens", "tokensEst"):
            for t in (r.get(grp) or {}):
                if t not in tools:
                    p.append(f"daily {r['date']}.{grp} has unknown tool '{t}' (add it to meta.tools)")
                    break
        for t, v in (r.get("valueEst") or {}).items():
            if v is not None and not any(t == et and a <= r["date"] <= b for et, a, b in est_ranges):
                p.append(f"daily {r['date']}: valueEst for '{t}' outside every meta.estimates range")
                break

    hero = d["hero"]
    if not hero or not hero.get("lead") or len(hero.get("tiles") or []) != 3:
        p.append("hero needs one lead tile and exactly 3 tiles")

    for wk in d["weekly"] or []:
        if not (s - dt.timedelta(days=6)).isoformat() <= wk.get("weekStart", "") <= e.isoformat():
            p.append(f"weekly {wk.get('week')}: weekStart outside the window")
    # weekly sums must match daily sums for shared fields
    for field in ("prsMerged", "prsOpened", "commits", "typedMsgs"):
        if daily and all(r.get(field) is not None for r in daily) and d["weekly"] and all(field in wk for wk in d["weekly"]):
            a = sum(r[field] for r in daily)
            b = sum(wk[field] or 0 for wk in d["weekly"])
            if a != b:
                p.append(f"sum of daily.{field} ({a}) != sum of weekly.{field} ({b})")

    tl = d["timeline"]
    if tl:
        lanes = {x["key"] for x in tl.get("lanes", [])}
        for ev in tl.get("events", []):
            if ev.get("lane") not in lanes:
                p.append(f"timeline event '{ev.get('title')}' has unknown lane '{ev.get('lane')}'")
            if not (w["start"] <= ev.get("date", "") <= w["end"]):
                p.append(f"timeline event '{ev.get('title')}' is outside the window (put it in timeline.preWindow)")
            if len(ev.get("title", "")) > 60:
                p.append(f"timeline event title over 60 chars: '{ev.get('title')}'")
        prev = None
        for era in tl.get("eras", []):
            if prev and era["start"] <= prev:
                p.append(f"era '{era['name']}' overlaps the previous era")
            prev = era["end"]

    if len(d["awards"] or []) not in (0, 12):
        p.append(f"awards has {len(d['awards'])} cards; the format uses 12 (or none)")
    for f_ in d["funFacts"] or []:
        if f_.get("verified") is not True:
            p.append(f"fun fact not marked verified: '{f_.get('text', '')[:60]}'")
    blob = json.dumps(d, ensure_ascii=False).lower()
    for mt in re.finditer(r"\b(spent|spend|paid|cost you|billed)\b[^.\"]{0,25}\$", blob):
        p.append(f"'{mt.group(0)}': dollars are API-equivalent value, not money paid or spent")
    return p


if __name__ == "__main__":
    data = json.load(open(sys.argv[1]))
    problems = check(data)
    for x in problems:
        print("-", x)
    print("ok" if not problems else f"{len(problems)} problem(s)")
    sys.exit(1 if problems else 0)
