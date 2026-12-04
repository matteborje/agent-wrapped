#!/usr/bin/env python3
"""Build one self-contained Wrapped page from the kit, a page script and an insights JSON file.

    python3 kit/build.py <insights.json> <page.js> -o <out.html> [--story story.json] [--title "..."] [--max-kb 512]

The output inlines the kit (kit/palette.css, kit/wrapped.css, kit/video.css, kit/core.js, kit/wrapped.js,
kit/video.js), the data (as `var DATA`), the story options (as `var STORY`) and the page script. Pass the
same --story file to kit/video.mjs, so the story player on the page and the video show the same scenes.
A --story file that does not exist yet means no options, so one command serves before and after it is written.
It makes no network requests. The build fails when:
  - the file is larger than --max-kb (default 512 KB, the chat-frame limit),
  - the page or kit reference an external resource (http(s) URLs in src/href/url()/@import/fetch),
  - the insights file fails the structural checks in kit/check_insights.py.
"""
import argparse
import json
import pathlib
import re
import sys

KIT = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(KIT))
from check_insights import check as check_insights  # noqa: E402

EXTERNAL = re.compile(r"""(?:src|href)\s*=\s*["']?\s*https?:|url\(\s*["']?https?:|@import|\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket""", re.I)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("insights")
    ap.add_argument("page")
    ap.add_argument("-o", "--out", required=True)
    ap.add_argument("--story", help="story options JSON (docs/FORMAT.md, section 6); no file: no options")
    ap.add_argument("--title")
    ap.add_argument("--max-kb", type=int, default=512)
    ap.add_argument("--no-check", action="store_true", help="skip the insights structure check")
    a = ap.parse_args()

    data = json.loads(pathlib.Path(a.insights).read_text())
    if not a.no_check:
        problems = check_insights(data)
        if problems:
            print("insights check failed:", *("  - " + p for p in problems), sep="\n", file=sys.stderr)
            sys.exit(2)
    parts = {f"kit/{n}": (KIT / n).read_text() for n in ("palette.css", "wrapped.css", "video.css", "core.js", "wrapped.js", "video.js")}
    page = pathlib.Path(a.page).read_text()
    story = json.loads(pathlib.Path(a.story).read_text()) if a.story and pathlib.Path(a.story).exists() else {}
    if not isinstance(story, dict):
        sys.exit("--story must hold a JSON object")
    for name, text in [*parts.items(), (a.page, page)]:
        m = EXTERNAL.search(text)
        if m:
            sys.exit(f"external resource in {name}: {m.group(0)!r}")
    css = "".join(t for n, t in parts.items() if n.endswith(".css"))
    scripts = "".join(f"<script>\n{t}</script>\n" for t in [*(t for n, t in parts.items() if n.endswith(".js")), page])

    # Inline JSON safely: '</' could close the script element early.
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    sblob = json.dumps(story, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    title = a.title or (data.get("meta") or {}).get("title") or "Wrapped"
    title = title.replace("&", "&amp;").replace("<", "&lt;")
    html = (
        "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n"
        f"<title>{title}</title>\n<style>\n{css}</style>\n</head>\n<body>\n"
        "<div class=\"aw\" id=\"aw\"></div>\n"
        f"<script>\nvar DATA = {blob};\nvar STORY = {sblob};\n</script>\n"
        f"{scripts}</body>\n</html>\n"
    )
    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html)
    kb = len(html.encode()) / 1024
    print(f"wrote {out} ({kb:.0f} KB)")
    if kb > a.max_kb:
        sys.exit(f"too large: {kb:.0f} KB > {a.max_kb} KB. Trim insights.json (shorter lists, fewer decimals) or the page.")


if __name__ == "__main__":
    main()
