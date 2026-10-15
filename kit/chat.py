#!/usr/bin/env python3
"""Build the compact chat summary of a Wrapped run from insights.json.

    python3 kit/chat.py <insights.json> -o <out.html> [--max-kb 10]

The output is for an inline chat frame (for example an html_render tool): about 10 KB at most,
4 tiles, 2-3 weekly charts, 6 award cards, under 2000 px tall at 728 px wide. It uses the host
theme variables with fallbacks, a transparent outer background and no external requests.
Charts are drawn at the real frame width by a small script, so text never scales down.
"""
import argparse
import datetime as dt
import html
import json
import pathlib
import sys

CSS = """
:root{color-scheme:light dark}
.cw{--line:var(--border,rgba(127,127,127,.28));--tile:var(--card,rgba(127,127,127,.08));--rad:var(--radius,10px);font:14px/1.45 var(--font-sans,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--ink)}
.cw.lt{--bg:var(--background,#fbfbf9);--ink:var(--foreground,#111);--ink2:var(--muted-foreground,#5d5c57)}
.cw.dk{--bg:var(--background,#151514);--ink:var(--foreground,#efeee9);--ink2:var(--muted-foreground,#a3a29c)}
.cw.lt{--s1:#2f6fd0;--s2:#e0662a;--s3:#13a08a;--s4:#d49a00;--s5:#d6578f;--s6:#3d8f2f;--s7:#7457d6;--s8:#d64545}
.cw.dk{--s1:#4a8ff0;--s2:#e2702f;--s3:#1fa98f;--s4:#c99300;--s5:#dc6699;--s6:#3f9a32;--s7:#9a83ef;--s8:#e65a5a}
.cw h2{font-size:18px;margin:0 0 2px}.cw p{margin:0 0 14px;color:var(--ink2)}
.cw .t{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px}
.cw .t div,.cw .f div{background:var(--tile);border-radius:var(--rad);padding:16px}
.cw .t b{display:block;font-size:24px;line-height:1.15;font-variant-numeric:tabular-nums}.cw .t .ld b{font-size:30px}
.cw small{display:block;color:var(--ink2);font-size:12px}
.cw h3{font-size:13px;font-weight:600;margin:16px 0 4px}.cw .lg{font-size:12px;color:var(--ink2)}
.cw .lg i{display:inline-block;width:9px;height:9px;border-radius:2px;margin:0 4px 0 10px;vertical-align:-1px}
.cw svg{display:block;width:100%;height:130px;overflow:visible}.cw svg text{fill:var(--ink2);font-size:11px}
.cw .lg i.hx{background:repeating-linear-gradient(45deg,var(--ink2) 0 1.5px,transparent 1.5px 4px);outline:1px solid var(--ink2);outline-offset:-1px}
.cw .g{stroke:var(--line);stroke-width:1}.cw p.nt{font-size:12px;margin:6px 0 0}
.cw .f{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-top:18px}
.cw .f b{display:block;font-size:20px}.cw .f span{display:block;font-weight:600;margin:2px 0}
.cw .tp{position:fixed;pointer-events:none;background:var(--popover,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:6px 8px;font-size:12px;display:none;z-index:9}
"""

JS = r"""
(function(){var R=document.getElementById('cw'),D=JSON.parse(document.getElementById('cd').textContent);
function lum(c){var m=c.match(/[\d.]+/g);if(!m)return 0;var a=m.map(Number);if(a.length>3&&a[3]===0)return null;return(.2126*a[0]+.7152*a[1]+.0722*a[2])/255}
var el=R,L=null;while(el&&L===null){L=lum(getComputedStyle(el).backgroundColor);el=el.parentElement}
if(L===null){L=matchMedia('(prefers-color-scheme: light)').matches?1:0}
R.classList.add(L>.5?'lt':'dk');
var tp=document.createElement('div');tp.className='tp';R.appendChild(tp);
var NS='http://www.w3.org/2000/svg';function S(t,a,p){var e=document.createElementNS(NS,t);for(var k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e}
function fm(v,u){return u==='$'?'$'+Math.round(v).toLocaleString('en-US'):Math.round(v).toLocaleString('en-US')}
function draw(){R.querySelectorAll('svg[data-i]').forEach(function(sv){
var c=D.charts[+sv.dataset.i],W=sv.clientWidth||600,H=130,P=26,B=16,n=c.weeks.length;sv.innerHTML='';
var defs=S('defs',{},sv),tot=c.weeks.map(function(_,i){return c.series.reduce(function(s,x){return s+(x.v[i]||0)+(x.e?x.e[i]||0:0)},0)});
var mx=Math.max.apply(0,tot)||1,st=Math.pow(10,Math.floor(Math.log10(mx))),top=Math.ceil(mx/st)*st,bw=(W-P)/n;
[0,top/2,top].forEach(function(t){var y=H-B-(H-B-6)*t/top;S('line',{x1:P,x2:W,y1:y,y2:y,'class':'g'},sv);S('text',{x:P-4,y:y+4,'text-anchor':'end'},sv).textContent=t>=1000?(t/1000)+'k':t});
c.series.forEach(function(x,j){if(!x.e)return;var p=S('pattern',{id:'h'+sv.dataset.i+j,width:5,height:5,patternUnits:'userSpaceOnUse',patternTransform:'rotate(45)'},defs);S('rect',{width:5,height:5,style:'fill:var('+x.c+');fill-opacity:.25'},p);S('line',{x1:0,y1:0,x2:0,y2:5,style:'stroke:var('+x.c+');stroke-width:2'},p)});
c.weeks.forEach(function(w,i){var y=H-B,x0=P+i*bw+1.5,bwi=Math.max(1,bw-3);
c.series.forEach(function(x,j){[[x.v[i],'fill:var('+x.c+')'],[x.e?x.e[i]:0,'fill:url(#h'+sv.dataset.i+j+')']].forEach(function(q){if(!q[0])return;var h=(H-B-6)*q[0]/top;y-=h;S('rect',{x:x0,y:y,width:bwi,height:Math.max(0,h-(c.series.length>1?1:0)),style:q[1]+(c.part[i]?';opacity:.45':''),rx:1},sv)})});
if(i%Math.ceil(n/6)===0){var tx=S('text',{x:x0,y:H-2},sv);tx.textContent=w;if(x0+44>W){tx.setAttribute('x',x0+bwi);tx.setAttribute('text-anchor','end')}}});
sv.onpointermove=function(ev){var r=sv.getBoundingClientRect(),i=Math.floor((ev.clientX-r.left-P)/bw);if(i<0||i>=n){tp.style.display='none';return}
tp.innerHTML='<b>Week of '+c.weeks[i]+(c.part[i]?' (partial)':'')+'</b><br>'+c.series.map(function(x){return x.n+': '+fm(x.v[i]||0,c.u)+(x.e&&x.e[i]?' + '+fm(x.e[i],c.u)+' est.':'')}).join('<br>');
tp.style.display='block';tp.style.left=Math.min(ev.clientX+12,innerWidth-200)+'px';tp.style.top=(ev.clientY+12)+'px'};
sv.onpointerleave=function(){tp.style.display='none'}})}
D.charts.forEach(function(c){c.series.forEach(function(x){x.c='--s'+x.s})});
draw();addEventListener('resize',draw)})();
"""

MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def dlabel(s):
    d = dt.date.fromisoformat(s)
    return f"{d.day} {MON[d.month - 1]}"


def esc(x):
    return html.escape(str(x if x is not None else ""))


def weeks(daily):
    """Group daily rows into 7-day buckets from the window start."""
    return [daily[i:i + 7] for i in range(0, len(daily), 7)]


def build(d):
    m, hero, daily = d["meta"], d["hero"], d["daily"]
    tools = [t for t in m["tools"] if t.get("hasTokens")]
    wk = weeks(daily)
    labels = [dlabel(w[0]["date"]) for w in wk]
    part = [len(w) < 7 or (w[-1]["date"] == m["window"]["end"] and m["window"].get("lastDayFraction", 1) < 1) for w in wk]

    def known(f):
        return any(r.get(f) is not None for r in daily)

    def wsum(f):
        return [sum(r.get(f) or 0 for r in w) for w in wk]

    charts = []
    if known("prsMerged"):
        charts.append({"t": "Merged PRs per week", "u": "", "series": [{"n": "Merged PRs", "s": 1, "v": wsum("prsMerged")}]})
    elif known("commits"):
        charts.append({"t": "Work commits per week", "u": "", "series": [{"n": "Commits", "s": 1, "v": wsum("commits")}]})
    if tools:
        ser = []
        for t in tools:
            v = [round(sum(((r.get("value") or {}).get(t["key"]) or 0) for r in w)) for w in wk]
            e = [round(sum(((r.get("valueEst") or {}).get(t["key"]) or 0) for r in w)) for w in wk]
            x = {"n": t["label"], "s": t["slot"], "v": v}
            if any(e):
                x["e"] = e
            ser.append(x)
        charts.append({"t": "API-equivalent value per week, by tool", "u": "$", "series": ser, "est": any("e" in x for x in ser)})
    if known("typedMsgs") and len(charts) < 3:
        charts.append({"t": "Messages you typed per week", "u": "", "series": [{"n": "Typed messages", "s": 3 if len(tools) < 3 else 4, "v": wsum("typedMsgs")}]})
    for c in charts:
        c["weeks"], c["part"] = labels, part

    def tile(t, lead=False):
        return f'<div{" class=ld" if lead else ""}><small>{esc(t["label"])}</small><b>{esc(t["value"])}</b><small>{esc(t.get("sub"))}</small></div>'

    parts = [f'<div class="cw" id="cw"><h2>{esc(m["person"]["displayName"])}: {esc(m["title"])}</h2>',
             f'<p>{esc(m.get("valueLabel", ""))}</p>',
             '<div class="t">' + tile(hero["lead"], True) + "".join(tile(t) for t in hero["tiles"]) + "</div>"]
    for i, c in enumerate(charts):
        lg = ""
        if len(c["series"]) > 1 or c.get("est"):
            lg = '<div class="lg">' + "".join(f'<i style="background:var(--s{x["s"]})"></i>{esc(x["n"])}' for x in c["series"])
            lg += ('<i class="hx"></i>Estimated (hatched)' if c.get("est") else "") + "</div>"
        parts.append(f'<h3>{esc(c["t"])}</h3>{lg}<svg data-i="{i}" role="img" aria-label="{esc(c["t"])}"></svg>')
    if charts and part[-1]:
        n = len(wk[-1])
        cut = " The last day is partial." if m["window"].get("lastDayFraction", 1) < 1 else ""
        parts.append(f'<p class="nt">Lighter bar: the last week, {n} day{"s" if n != 1 else ""} only.{cut}</p>')
    aw = (d.get("awards") or [])[:6]
    if aw:
        parts.append('<div class="f">' + "".join(f'<div><b>{esc(a["big"])}</b><span>{esc(a["title"])}</span><small>{esc(a["text"])}</small></div>' for a in aw) + "</div>")
    parts.append("</div>")
    for c in charts:
        c.pop("t", None)
    blob = json.dumps({"charts": charts}, separators=(",", ":")).replace("</", "<\\/")
    return ("<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\">"
            f"<style>{CSS.strip()}</style></head><body>{''.join(parts)}"
            f'<script type="application/json" id="cd">{blob}</script><script>{JS.strip()}</script></body></html>\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("insights")
    ap.add_argument("-o", "--out", required=True)
    ap.add_argument("--max-kb", type=float, default=10.5)
    a = ap.parse_args()
    out = build(json.loads(pathlib.Path(a.insights).read_text()))
    kb = len(out.encode()) / 1024
    pathlib.Path(a.out).write_text(out)
    print(f"wrote {a.out} ({kb:.1f} KB)")
    if kb > a.max_kb:
        sys.exit(f"chat summary is {kb:.1f} KB; the limit is {a.max_kb} KB. Shorten award texts or drop a chart.")


if __name__ == "__main__":
    main()
