#!/usr/bin/env node
// Render the Wrapped story video from an insights.json (docs/INSIGHTS.md).
//
//   node kit/video.mjs <insights.json> -o <out.mp4> [--poster <out.png>] [--stills <dir>]
//                      [--story <story.json>] [--landscape] [--fps 30] [--crf 22] [--no-check]
//   node kit/video.mjs --deps      say whether ffmpeg and a browser are found, and where; exit code 1 when one is missing
//
// How: kit/video.js builds the scenes in one local HTML file. Headless Chromium draws each frame at an
// exact time (stage.seek), this script takes a screenshot of it over the DevTools protocol and pipes the
// frames to ffmpeg. Nothing plays in real time, so a slow or busy machine gives the same frames.
// No npm packages. No network: the page has a Content-Security-Policy that blocks every request and the
// browser runs with its background networking off. No audio.
//
// Needs: node 22 or later, ffmpeg, python3 (for the insights check) and Chrome or Chromium
// (set CHROME_PATH when it is not found; FFMPEG_PATH for ffmpeg).
//   --stills <dir>   also write one PNG per scene (its finished state), for a quick look at every scene.
//                    It first removes the stills of an earlier run from <dir> (files named NN-<scene>.png).
//   --poster <png>   also write one poster frame (the lead number; --poster-at <seconds> picks another)
//   --story <json>   story options: {"awards":[0,4,7],"kicker":"...","outro":"...","skip":["work"]}.
//                    A file that does not exist yet means no options.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
    else if (k === '--deps') a.deps = true
    else if (k === '-h' || k === '--help') a.help = true
    else if (k.startsWith('-')) fail(`unknown option ${k}`)
    else rest.push(k)
  }
  a.insights = rest[0]
  return a
}
function fail(msg) { console.error(`video: ${msg}`); process.exit(1) }

// Each finder returns the program, or throws with what to do about it.
function findFfmpeg() {
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg'
  if (spawnSync(ffmpeg, ['-version']).status !== 0) throw new Error('ffmpeg not found. Install it, or set FFMPEG_PATH.')
  return ffmpeg
}
function findChrome() {
  const env = process.env.CHROME_PATH
  if (env) { if (existsSync(env)) return env; throw new Error(`CHROME_PATH ${env} does not exist`) }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome-headless-shell', 'microsoft-edge']
  for (const n of names) {
    const r = spawnSync('which', [n], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  const apps = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
  for (const p of apps) if (existsSync(p)) return p
  throw new Error('no Chrome or Chromium found. Install one, or set CHROME_PATH to its binary.')
}

// The stage page: the kit files of kit/manifest.json that are not for the page only, in its order, the data and
// nothing else. The CSP blocks every network request.
export function stageHtml(data, story, landscape) {
  const list = JSON.parse(readFileSync(join(KIT, 'manifest.json'), 'utf8'))
  const kit = (ext, wrap) => list.kit.filter(n => n.endsWith(ext) && !list.pageOnly.includes(n)).map(n => wrap(readFileSync(join(KIT, n), 'utf8'))).join('\n')
  const blob = v => JSON.stringify(v).replace(/<\//g, '<\\/')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>agent-wrapped story</title>
<style>html,body{margin:0;background:#101013;overflow:hidden}
${kit('.css', t => t)}</style></head><body>
<script>var DATA = ${blob(data)}; var STORY = ${blob(story || {})};</script>
${kit('.js', t => `<script>${t}</script>`)}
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
    // When the socket fails or closes, every request that still waits fails, and the listeners hear 'closed'.
    const drop = why => {
      bad(new Error(why))
      for (const w of waits.values()) w.rej(new Error(`${w.method}: ${why}`))
      waits.clear()
      events.forEach(fn => fn({ method: 'closed' }))
    }
    ws.onerror = () => drop(ws.readyState === WebSocket.CONNECTING ? 'cannot connect to the browser' : 'the browser closed the connection')
    ws.onclose = () => drop('the browser closed the connection')
    ws.onopen = () => ok({
      send(method, params = {}, sessionId) {
        return new Promise((res, rej) => {
          if (ws.readyState !== WebSocket.OPEN) return rej(new Error(`${method}: the browser closed the connection`))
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
    proc.on('error', e => { clearTimeout(timer); bad(new Error(`cannot start the browser ${chrome}: ${e.message}`)) })
  }).catch(e => { proc.kill('SIGKILL'); throw e })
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
  if (a.deps) {
    let missing = 0
    for (const find of [findFfmpeg, findChrome]) {
      try { console.log(`video: found ${find()}`) } catch (e) { missing++; console.log(`video: ${e.message}`) }
    }
    process.exit(missing ? 1 : 0)
  }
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
  const story = a.story && existsSync(a.story) ? JSON.parse(readFileSync(a.story, 'utf8')) : {}
  let ffmpeg, chrome
  try { ffmpeg = a.out && findFfmpeg(); chrome = findChrome() } catch (e) { fail(e.message) }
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
    await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable')
    const loaded = new Promise((ok, bad) => c.on(m => {
      if (m.method === 'Page.loadEventFired') ok()
      if (m.method === 'closed') bad(new Error('the browser closed before the stage page loaded'))
    }))
    await send('Page.navigate', { url: pathToFileURL(page).href })
    await loaded
    const evalJs = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    }
    if (errors.length) throw new Error(`the stage page failed:\n${errors.join('\n')}`)
    // The stage has a fixed size of its own; the capture takes exactly that.
    const info = await evalJs('({duration: STAGE.duration, scenes: STAGE.scenes, width: STAGE.width, height: STAGE.height, tight: STAGE.tight()})')
    await send('Emulation.setDeviceMetricsOverride', { width: info.width, height: info.height, deviceScaleFactor: 1, mobile: false })
    const frames = Math.round(info.duration * a.fps)
    // Draw time t, then wait until the browser has put that state on screen (a timer covers a tab with no frames).
    const SEEK = t => `new Promise(ok => { STAGE.seek(${t}); let done = false; const go = () => { if (!done) { done = true; ok(1) } }; requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 250) })`
    const shot = async (t, format) => {
      await evalJs(SEEK(t))
      const r = await send('Page.captureScreenshot', format === 'png' ? { format: 'png' } : { format: 'jpeg', quality: 96 })
      return Buffer.from(r.data, 'base64')
    }
    for (const k of info.tight) console.log(`video: WARNING scene '${k}' holds more than fits the frame; shorten its text in insights.json or skip the scene with --story`)
    console.log(`video: ${info.scenes.length} scenes (${info.scenes.map(s => s.key).join(', ')}), ${info.duration.toFixed(1)} s, ${info.width}x${info.height}`)

    if (a.stills) {
      mkdirSync(a.stills, { recursive: true })
      // The number in a name changes when a scene is left out, so the stills of an earlier run would stay beside the new ones.
      for (const f of readdirSync(a.stills)) if (/^\d\d-[a-z0-9-]+\.png$/.test(f)) rmSync(join(a.stills, f))
      for (const [i, s] of info.scenes.entries()) {
        const f = join(a.stills, `${String(i + 1).padStart(2, '0')}-${s.key}.png`)
        writeFileSync(f, await shot(s.end, 'png'))
      }
      console.log(`video: wrote ${info.scenes.length} stills to ${a.stills}`)
    }
    if (a.poster) {
      const lead = info.scenes.find(s => s.key === 'lead') || info.scenes[0]
      const at = Number.isFinite(a.posterAt) ? a.posterAt : lead.end
      mkdirSync(dirname(resolve(a.poster)), { recursive: true })
      writeFileSync(a.poster, await shot(at, 'png'))
      console.log(`video: wrote poster ${a.poster} (${at.toFixed(2)} s)`)
    }
    if (a.out) {
      mkdirSync(dirname(resolve(a.out)), { recursive: true })
      ff = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(a.fps), '-i', '-',
        ...encoderArgs(ffmpeg, a.crf), '-vf', 'scale=in_range=pc:out_range=tv', '-color_range', 'tv', '-r', String(a.fps), '-an', '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', a.out],
      { stdio: ['pipe', 'inherit', 'inherit'] })
      // The encoder can fail at any frame. Its first failure is kept, and the loop stops on it.
      let encodeError = null
      const failed = e => { encodeError ??= e }
      const done = new Promise(ok => {
        ff.on('exit', code => { if (code !== 0) failed(new Error(`ffmpeg stopped with code ${code}`)); ok() })
        ff.on('error', e => { failed(new Error(`cannot run ffmpeg: ${e.message}`)); ok() })
      })
      ff.stdin.on('error', e => failed(new Error(`ffmpeg closed its input: ${e.message}`)))
      for (let f = 0; f < frames && !encodeError; f++) {
        const buf = await shot(f / a.fps, 'jpeg')
        if (!ff.stdin.write(buf)) await Promise.race([new Promise(ok => ff.stdin.once('drain', ok)), done])
        if (f % 150 === 0 && process.stderr.isTTY) process.stderr.write(`\rvideo: frame ${f}/${frames}`)
      }
      ff.stdin.end()
      await done
      if (encodeError) throw encodeError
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
