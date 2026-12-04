#!/usr/bin/env node
// Render the Wrapped story video from an insights.json (docs/INSIGHTS.md).
//
//   node kit/video.mjs <insights.json> -o <out.mp4> [--poster <out.png>] [--stills <dir>]
//                      [--story <story.json>] [--landscape] [--fps 30] [--crf 22] [--no-check]
//
// How: kit/video.js builds the scenes in one local HTML file. Headless Chromium draws each frame at an
// exact time (stage.seek), this script takes a screenshot of it over the DevTools protocol and pipes the
// frames to ffmpeg. Nothing plays in real time, so a slow or busy machine gives the same frames.
// No npm packages. No network: the page has a Content-Security-Policy that blocks every request and the
// browser runs with its background networking off. No audio.
//
// Needs: node 22 or later, ffmpeg, python3 (for the insights check) and Chrome or Chromium
// (set CHROME_PATH when it is not found; FFMPEG_PATH for ffmpeg).
//   --stills <dir>   also write one PNG per scene (its finished state), for a quick look at every scene
//   --poster <png>   also write one poster frame (the lead number; --poster-at <seconds> picks another)
//   --story <json>   story options: {"awards":[0,4,7],"kicker":"...","outro":"...","skip":["work"]}
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const KIT = dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const a = { fps: 30, crf: 22, check: true, landscape: false }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k === '-o' || k === '--out') a.out = argv[++i]
    else if (k === '--poster') a.poster = argv[++i]
    else if (k === '--poster-at') a.posterAt = Number(argv[++i])
    else if (k === '--stills') a.stills = argv[++i]
    else if (k === '--story') a.story = argv[++i]
    else if (k === '--fps') a.fps = Number(argv[++i])
    else if (k === '--crf') a.crf = Number(argv[++i])
    else if (k === '--landscape') a.landscape = true
    else if (k === '--no-check') a.check = false
    else if (k === '-h' || k === '--help') a.help = true
    else if (k.startsWith('-')) fail(`unknown option ${k}`)
    else rest.push(k)
  }
  a.insights = rest[0]
  return a
}
function fail(msg) { console.error(`video: ${msg}`); process.exit(1) }

function findChrome() {
  const env = process.env.CHROME_PATH
  if (env) return existsSync(env) ? env : fail(`CHROME_PATH ${env} does not exist`)
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome-headless-shell', 'microsoft-edge']
  for (const n of names) {
    const r = spawnSync('which', [n], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  const apps = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
  for (const p of apps) if (existsSync(p)) return p
  fail('no Chrome or Chromium found. Install one, or set CHROME_PATH to its binary.')
}

// The stage page: kit CSS and JS, the data and nothing else. The CSP blocks every network request.
export function stageHtml(data, story, landscape) {
  const css = readFileSync(join(KIT, 'video.css'), 'utf8')
  const js = readFileSync(join(KIT, 'video.js'), 'utf8')
  const blob = v => JSON.stringify(v).replace(/<\//g, '<\\/')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>agent-wrapped story</title>
<style>html,body{margin:0;background:#101013;overflow:hidden}
${css}</style></head><body>
<script>var DATA = ${blob(data)}; var STORY = ${blob(story || {})};</script>
<script>${js}</script>
<script>window.STAGE = AWV.mount(document.body, DATA, { landscape: ${landscape ? 'true' : 'false'}, story: STORY });</script>
</body></html>
`
}

// A minimal DevTools-protocol client on the WebSocket that node ships.
function cdp(wsUrl) {
  return new Promise((ok, bad) => {
    const ws = new WebSocket(wsUrl)
    const waits = new Map(), events = []
    let id = 0
    ws.onerror = () => bad(new Error('cannot connect to the browser'))
    ws.onopen = () => ok({
      send(method, params = {}, sessionId) {
        return new Promise((res, rej) => {
          waits.set(++id, { res, rej, method })
          ws.send(JSON.stringify({ id, method, params, sessionId }))
        })
      },
      on(fn) { events.push(fn) },
      close() { ws.close() },
    })
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data)
      if (m.id && waits.has(m.id)) {
        const w = waits.get(m.id); waits.delete(m.id)
        if (m.error) w.rej(new Error(`${w.method}: ${m.error.message}`)); else w.res(m.result)
      } else if (m.method) events.forEach(fn => fn(m))
    }
  })
}

async function launch(chrome, profile) {
  const proc = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-default-apps',
    '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability', '--metrics-recording-only',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb',
    '--force-device-scale-factor=1', '--font-render-hinting=none', '--disable-lcd-text', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const ws = await new Promise((ok, bad) => {
    let err = ''
    const timer = setTimeout(() => bad(new Error(`the browser did not start in 30 s.\n${err.slice(-600)}`)), 30000)
    proc.stderr.on('data', d => {
      err += d
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) { clearTimeout(timer); ok(m[1]) }
    })
    proc.on('exit', c => { clearTimeout(timer); bad(new Error(`the browser stopped (code ${c}).\n${err.slice(-600)}`)) })
  })
  return { proc, ws }
}

function encoderArgs(ffmpeg, crf) {
  const list = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout || ''
  if (/\blibx264\b/.test(list)) return ['-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p']
  if (/\blibopenh264\b/.test(list)) return ['-c:v', 'libopenh264', '-b:v', '6M', '-pix_fmt', 'yuv420p']
  if (/\bh264_videotoolbox\b/.test(list)) return ['-c:v', 'h264_videotoolbox', '-b:v', '6M', '-pix_fmt', 'yuv420p']
  return ['-c:v', 'mpeg4', '-q:v', '3', '-pix_fmt', 'yuv420p']
}

async function main() {
  const a = parseArgs(process.argv.slice(2))
  if (a.help || !a.insights || !(a.out || a.stills || a.poster)) {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'))
    process.exit(a.help ? 0 : 1)
  }
  const started = performance.now()
  const data = JSON.parse(readFileSync(a.insights, 'utf8'))
  if (a.check) {
    const r = spawnSync('python3', [join(KIT, 'check_insights.py'), a.insights], { encoding: 'utf8' })
    if (r.status !== 0) fail(`insights check failed:\n${r.stdout}${r.stderr}`)
  }
  const story = a.story ? JSON.parse(readFileSync(a.story, 'utf8')) : {}
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg'
  if (a.out && spawnSync(ffmpeg, ['-version']).status !== 0) fail('ffmpeg not found. Install it, or set FFMPEG_PATH.')
  const chrome = findChrome()
  const work = mkdtempSync(join(tmpdir(), 'agent-wrapped-video-'))
  const page = join(work, 'stage.html')
  writeFileSync(page, stageHtml(data, story, a.landscape))
  let browser = null, ff = null
  const cleanup = () => {
    try { if (browser) browser.proc.kill('SIGKILL') } catch {}
    try { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
  }
  process.on('SIGINT', () => { cleanup(); process.exit(130) })
  try {
    browser = await launch(chrome, join(work, 'profile'))
    const c = await cdp(browser.ws)
    const errors = [], requests = []
    c.on(m => {
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(x => x.value ?? x.description).join(' '))
      if (m.method === 'Network.requestWillBeSent' && !/^(file|data|about):/.test(m.params.request.url)) requests.push(m.params.request.url)
    })
    const { targetId } = await c.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true })
    const send = (method, params) => c.send(method, params, sessionId)
    const W = a.landscape ? 1920 : 1080, H = a.landscape ? 1080 : 1920
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
    await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable')
    const loaded = new Promise(ok => c.on(m => { if (m.method === 'Page.loadEventFired') ok() }))
    await send('Page.navigate', { url: pathToFileURL(page).href })
    await loaded
    const evalJs = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    }
    if (errors.length) throw new Error(`the stage page failed:\n${errors.join('\n')}`)
    const info = await evalJs('({duration: STAGE.duration, scenes: STAGE.scenes})')
    const frames = Math.round(info.duration * a.fps)
    // Draw time t, then wait until the browser has put that state on screen (a timer covers a tab with no frames).
    const SEEK = t => `new Promise(ok => { STAGE.seek(${t}); let done = false; const go = () => { if (!done) { done = true; ok(1) } }; requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 250) })`
    const shot = async (t, format) => {
      await evalJs(SEEK(t))
      const r = await send('Page.captureScreenshot', format === 'png' ? { format: 'png' } : { format: 'jpeg', quality: 96 })
      return Buffer.from(r.data, 'base64')
    }
    const tight = await evalJs(`[...document.querySelectorAll('.sc')].filter(s => { const i = s.querySelector('.in'); return i.scrollHeight > i.clientHeight + 2 || i.scrollWidth > i.clientWidth + 2 }).map(s => s.dataset.scene)`)
    for (const k of tight) console.log(`video: WARNING scene '${k}' holds more than fits the frame; shorten its text in insights.json or skip the scene with --story`)
    console.log(`video: ${info.scenes.length} scenes (${info.scenes.map(s => s.key).join(', ')}), ${info.duration.toFixed(1)} s, ${W}x${H}`)

    if (a.stills) {
      mkdirSync(a.stills, { recursive: true })
      for (const [i, s] of info.scenes.entries()) {
        const f = join(a.stills, `${String(i + 1).padStart(2, '0')}-${s.key}.png`)
        writeFileSync(f, await shot(s.start + s.dur - 0.02, 'png'))
      }
      console.log(`video: wrote ${info.scenes.length} stills to ${a.stills}`)
    }
    if (a.poster) {
      const lead = info.scenes.find(s => s.key === 'lead') || info.scenes[0]
      const at = Number.isFinite(a.posterAt) ? a.posterAt : lead.start + lead.dur - 0.02
      mkdirSync(dirname(resolve(a.poster)), { recursive: true })
      writeFileSync(a.poster, await shot(at, 'png'))
      console.log(`video: wrote poster ${a.poster} (${at.toFixed(2)} s)`)
    }
    if (a.out) {
      mkdirSync(dirname(resolve(a.out)), { recursive: true })
      ff = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(a.fps), '-i', '-',
        ...encoderArgs(ffmpeg, a.crf), '-vf', 'scale=in_range=pc:out_range=tv', '-color_range', 'tv', '-r', String(a.fps), '-an', '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', a.out],
      { stdio: ['pipe', 'inherit', 'inherit'] })
      const done = new Promise((ok, bad) => { ff.on('exit', code => code === 0 ? ok() : bad(new Error(`ffmpeg stopped with code ${code}`))); ff.on('error', bad) })
      ff.stdin.on('error', () => {})
      for (let f = 0; f < frames; f++) {
        const buf = await shot(f / a.fps, 'jpeg')
        if (!ff.stdin.write(buf)) await new Promise(ok => ff.stdin.once('drain', ok))
        if (f % 150 === 0 && process.stderr.isTTY) process.stderr.write(`\rvideo: frame ${f}/${frames}`)
      }
      ff.stdin.end()
      await done
      const mb = statSync(a.out).size / 1048576
      console.log(`video: wrote ${a.out} (${frames} frames, ${info.duration.toFixed(1)} s, ${mb.toFixed(2)} MB, ${((performance.now() - started) / 1000).toFixed(0)} s to render)`)
    }
    if (errors.length) throw new Error(`the stage page logged errors:\n${errors.join('\n')}`)
    if (requests.length) throw new Error(`the stage page made network requests:\n${requests.join('\n')}`)
    c.close()
  } catch (e) {
    try { if (ff) ff.kill('SIGKILL') } catch {}
    cleanup()
    fail(e.message)
  }
  cleanup()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
