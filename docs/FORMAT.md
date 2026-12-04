# The Wrapped format

This is the recipe for the two things a run makes from one `insights.json`: the page (a small web app for viewing the result) and the story video. The format is fixed: the same section order, scenes, voice and visual system for every person. The content is not fixed: the fun stats, awards, eras and events come from each person's own data.

The page and the video are for viewing only. Nothing in them starts a run or changes data; an agent does that with the skill.

Start from the reference page. Copy `examples/demo-page.js` to `runs/<date>/page.js` and adapt it. It already does the section order, the collapse rules and the kit calls. Build with:

```
python3 kit/build.py runs/<date>/data/insights.json runs/<date>/page.js -o runs/<date>/wrapped.html --story runs/<date>/story.json
python3 kit/chat.py  runs/<date>/data/insights.json -o runs/<date>/wrapped-chat.html
node kit/video.mjs   runs/<date>/data/insights.json -o runs/<date>/wrapped.mp4 --poster runs/<date>/wrapped-poster.png --story runs/<date>/story.json
```

`--story` is optional (section 6). Give the page and the video the same file. A story file that does not exist yet means no options, so the same commands work before a run writes it.

## 1. Section order

| # | Section | What it shows | Leave it out when |
|---|---|---|---|
| – | **Title and lede** | Eyebrow (person and window), a title, one sentence that says the story of the 90 days. | Never. |
| – | **Story player** | The scenes of the video (section 6), played live beside the title: play and pause, tap or arrow keys for the next and previous scene, full screen. | Never. |
| – | **Hero** | One big lead number and 3 tiles, each with a sparkline and one line of context. | Never. Pick tiles from the data that exists. |
| 01 | **Timeline** (centrepiece) | One shared day axis: era bands, event lanes with hover cards, then aligned small multiples (merged PRs, value per day stacked by tool with estimates hatched, typed messages, agent runs). Shared crosshair, keyboard support. | Never. Drop rows without data. |
| 02 | **Shipping** | PRs per week, time to merge (window vs baseline), top repos, branch-name families by week. | No GitHub data. |
| 03 | **Code** | Contribution calendar, weekday × hour heatmaps, AI co-author trailers by week, before → now, language mix. | No git data. |
| 04 | **Tokens and value** | Value by model per week, tool comparison, cache savings, top models. | No tool with token counts. |
| 05 | **How you work now** | First 30 vs last 30 days, tool-call mix by week, MCP servers by week, top skills, delegation. | No agent behaviour data. |
| 06 | **Your setup evolved** | Rules-file size, skills count, rule versions and hook changes on the same day axis and eras as the timeline. | No setup history. |
| 07 | **Awards** | 12 cards: big number, short title, one sentence. | No verified facts (rare). |
| 08 | **Record day** | The busiest day: headline, stats, and that day's share of the window for each metric. | No daily data. |
| 09 | **Method and caveats** | Collapsed by default. Sources and coverage, estimate method, definitions, caveats, all fun facts, pre-window context. Table views of the data. | Never. |

A **section bar** sits between the hero and the first section: one link per numbered section. It sticks to the top while the page scrolls, marks the section in view and scrolls to a section on click. On a phone it scrolls sideways. `AW.nav()` builds it from the sections that exist; give a long section title a short label (the fifth argument of `AW.section`).

Number the sections that are present in order (01, 02 ...). Do not leave a gap where a section was left out. Inside a section, leave out each chart whose data is null; never show an empty chart or a chart of zeros that stand for "no data".

## 2. The timeline

The timeline is the reason the page exists. Give it the most care.

- **One x-axis for every row.** All rows share the same day scale and the same left and right edges, so a vertical line through any day reads across every row.
- **Era bands** run across the top: 3–6 named periods with a short name in the band and a one-line description in the hover card and the era list below. The era list is always there, with each era's name, dates and description.
- **Event lanes** (2–5) hold dated events as marks. Major events (weight 3) are larger. Several events on one day stack in one mark; the hover card lists them all.
- **Small multiples** below the lanes, each with its own fixed height and its own y-axis: merged PRs (bars), API-equivalent value per day stacked by tool (estimated days hatched), messages typed (line), agent runs (line). Mark each row's peak with a small label.
- **Shared crosshair.** Pointer or keyboard focus on any row shows the same day in every row, with one hover card that lists that day's values and events.
- **Era buttons.** One button per era and one for all days, above the chart. An era button shows only that era's days on the same rows, with a tick for each Monday (a tick shows its date where there is room for it). The label on an estimate counts only the days shown. The hover card and the table still name the real dates. The page gives `AW.dailyPanels` the rows of the whole window and the chosen `range`; the kit cuts the rows.
- **Keyboard.** The chart is focusable. Left and right arrows move one day, Home and End jump to the ends, Escape hides the card.
- **Partial last day.** Label it in the header and in its hover card ("partial day, to about 14:24") so a low last day does not look like a drop. Weekly sparklines average the last week over its elapsed days.

## 3. Copy voice

- Second person: "you merged", "your busiest week". Never the person's name in the copy, except the title.
- Short plain sentences. One idea per sentence. Concrete numbers ("94 PRs merged from 166 messages"), not adjectives ("massive").
- Dates as "D Mon" ("27 May"). Weekdays only when they are checked against the date.
- Every dollar amount is **API-equivalent value**: what the tokens would cost at list API prices. Never "spent", "paid", "cost" or "billed". Say it once near the top and in the Method section.
- Estimates are always called estimates, in text and in the chart (hatching).
- Section ledes tell the finding, not the chart type: "Your biggest week started 18 May, with 241 PRs merged." not "This chart shows PRs per week."
- No hype, no emoji, no exclamation marks. The numbers carry the fun.

## 4. Visual system

These are the chart rules the kit follows. If the `dataviz` skill is available in the session, invoke it while you build and check charts against it; it goes deeper than this list.

**Form**
- Pick the chart from the question: change over time → bars or lines on a day or week axis; share of a whole over time → 100% stacked bars; ranking → horizontal bars sorted by value; two periods → a ratio table; when in the week → a weekday × hour heatmap.
- One y-axis per chart. Never two scales on one chart. If two measures need comparing, use two aligned charts.
- Fixed pixel heights for every chart. Width follows the frame.
- Thin marks: bars with small gaps, lines 1.5–2 px, hairline grid lines in a quiet colour. No 3D, no shadows, no gradients on data.

**Colour**
- Colour follows the entity. A tool, model family or branch family has one slot (1–8) and keeps it on every chart. Do not colour by rank.
- At most 8 colours in one chart. Fold the tail into "Other" in neutral grey.
- One hue for a sequential scale (heatmaps, calendar): light to dark in one blue ramp.
- Stacked segments have a thin gap in the surface colour between them so neighbours stay apart.
- Estimated values use hatching in the tool's colour, never a different colour.
- A legend for every chart with 2 or more series. Label directly only where it helps.
- Text is always in ink colours (foreground and muted), never in a series colour.
- The palette is in `kit/palette.css`, for the page and for the story scenes. It is checked with `node kit/check_palette.mjs`: contrast against both backgrounds, distance between neighbouring slots, and separation under the two common colour-vision deficiencies. 0 FAIL is required. A slot below 3:1 contrast against the surface needs relief: a table view or direct labels on that chart.

**Theme**
- The kit reads the host's theme variables (`--background`, `--foreground`, `--muted-foreground`, `--border`, `--card`, `--radius`, `--font-sans` and so on) and has fallbacks for each.
- The outer background is transparent in a host frame. Standalone (opened as a file) the page uses its own fallback background.
- Light or dark palette steps are picked at runtime from the luminance of the real background, not from `prefers-color-scheme` alone.
- Inner boxes (tiles, cards, hover cards) have at least 16 px padding and the host radius.

**Interaction and access**
- Every chart has a hover tooltip with the exact values.
- Every chart has a "Table" toggle that shows the same data as a table.
- Charts have an `aria-label` that says what they show. Forced-colours mode keeps marks visible.
- Phone: the layout works at 360 px wide. Two-column rows stack, tiles wrap, the timeline stays one column and scrolls nothing sideways.

**Limits**
- One self-contained HTML file. No external requests: no CDN, no web fonts, no images from the internet. The story player draws its scenes live; the page does not embed the video file.
- Under 512 KB. `kit/build.py` fails the build above that.
- No `100vh`, no `height: 100%` on html or body; the frame grows to the page.

## 5. Chat summary

`kit/chat.py` makes a compact variant for an inline chat frame (for example a `html_render` tool):

- At most about 10 KB.
- Title line and the value label.
- 4 tiles: the hero lead and the 3 hero tiles.
- 2–3 weekly charts: merged PRs (or commits), API-equivalent value stacked by tool with estimates hatched, messages typed. Each has a tooltip. Weeks are 7-day buckets from the window start; a short or partial last week is drawn lighter, with a one-line note under the charts, so it does not look like a drop.
- 6 award cards.
- Under 2000 px tall at 728 px wide.

It uses the same theme rules (host variables, transparent background, runtime light or dark palette).

## 6. The story: video and player

`kit/video.js` turns `insights.json` into a short story: 10 to 12 scenes, under one minute, 1080 × 1920 (vertical), 30 frames per second, no audio. The same scenes run in two places: `kit/video.mjs` renders them to `wrapped.mp4`, and the story player at the top of the page plays them live. The numbers are the page's numbers, because both read the same file through the same model and formats (`kit/core.js`). The page puts the player beside the title with `AW.story(DATA, STORY)`. Stepping while the story is paused shows the finished frame of that scene.

| Scene (key) | What it shows | Left out when |
|---|---|---|
| `intro` | The day count, the person's name, the window, the tools, and a bar for each day. | Never. |
| `lead` | The hero lead number, counting up, with its weekly sparkline. | No `hero.lead`. |
| `tiles` | The three hero tiles. | No hero tiles. |
| `timeline` | The centrepiece: up to three daily rows on one axis, drawn day by day, with running totals, the era that the playhead is in and the major events as it passes them. | No daily series. |
| `ship` | The biggest week of merged PRs (or work commits), with every week as a column. | No PR and no commit data. |
| `value` | API-equivalent value in total, per week and per tool. Estimates are hatched and named. When the lead number is the value already, this scene leads with the tokens. | No tool with token counts. |
| `work` | Up to four rows of first 30 days against last 30 days (or baseline against window when the first has fewer than two usable rows), with the change. A measure that fell to zero shows as "stopped"; one that only rounds to zero shows its real change. | Fewer than two comparable rows in both. |
| `award-1` to `award-3` | One award each: big number, title, sentence. | No awards. |
| `record` | The record day: date, headline, up to six stats. | No `derived.recordDay`. |
| `outro` | The closing line, and what the dollar figures mean. | Never. |

**Story options.** A run may write `runs/<date>/story.json`. Every key is optional:

```json
{ "awards": [0, 4, 7], "kicker": "of you and your agents", "outro": "That was your 90 days.", "skip": ["work"] }
```

- `awards`: indexes into `insights.awards` for the award scenes (default the first three). Pick the most surprising ones that read in three seconds.
- `kicker`: the line under the day count on the first scene. `outro`: the last line. At most six words each.
- `skip`: scene keys to leave out. `intro` and `outro` always stay.

**Rules**

- The copy voice of section 3 applies. The person's name appears on the first and last scene only.
- Tool colours appear only on the two neutral scene themes (near-black and paper) and use the page's slots (the dark steps of `kit/palette.css`). The coloured scenes use ink on one flat colour.
- Every dollar figure is API-equivalent value; the `value` and `outro` scenes say so. Estimates are hatched and named: the `value` scene names the estimated dollars and the estimated tokens.
- Every frame is drawn from the scene clock (`stage.seek(t)`), never from the wall clock, so the same input gives the same frames on a slow or busy machine. No scene reads the network; the render page has a Content-Security-Policy that blocks requests.
- No audio. Do not add music or sounds that need a licence.
- Text is fitted to the frame. `kit/video.mjs` prints a WARNING for a scene that holds more than fits; shorten that copy in `insights.json` or skip the scene.

**Render and check**

```
node kit/video.mjs --deps                                    # are ffmpeg and a browser found?
node kit/video.mjs <insights.json> --stills <dir>            # one PNG per scene, in a few seconds; replaces the stills of an earlier run
node kit/video.mjs <insights.json> -o <out.mp4> --poster <out.png> [--story story.json] [--landscape]
```

Look at the stills before the full render, and at frames from the finished file after it (`ffmpeg -ss <t> -i <out.mp4> -frames:v 1 <frame.png>`). `--landscape` makes a 1920 × 1080 variant of the same scenes. A full render takes two to three minutes; run one at a time.

The video holds personal data, like the page. It stays in `runs/` and is never published by an agent.

## 7. When a source is missing

| Missing | Effect |
|---|---|
| GitHub | No Shipping section, no merged-PR row in the timeline, no contribution calendar. The hero leads with another number. The video has no `ship` scene unless local git has commits. |
| Local git | No Code section. |
| Every tool with token counts (for example Cursor only) | No Tokens and value section, no value row and no `value` scene. Say in Method that the tool keeps no token counts. |
| One tool's token history (retention deleted it) | Gap-fill estimates those days. They are hatched and listed in Method with the calibration error. If no secondary source exists, the days stay null and a caveat says so. |
| Agent behaviour | No How you work now section, no typed-messages or agent-runs rows. |
| Setup history | No Your setup evolved section. |
| Baseline (turned off or no data) | No before → now tables. First 30 vs last 30 days still works inside the window. |
| Knowledge base | The timeline uses repo and release events only. |

The Method section always lists every source with its coverage, including the ones that were not found.
