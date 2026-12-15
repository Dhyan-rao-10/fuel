// Answers Fuel's AI requests with Claude Code on this laptop, signed in with your own Claude plan.
// It opens one outgoing connection to your Worker and waits; nothing on the laptop is opened to the
// internet. When this isn't running, the Worker uses its other AI providers.
//
// Install with laptop/install.ps1, or run directly: node laptop/fuel-laptop.mjs
// Settings come from config.json next to this file ({ "url", "token" }) or FUEL_URL and FUEL_TOKEN.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const here = import.meta.dirname
const LOG = path.join(here, 'fuel-laptop.log')
const WORK = path.join(here, 'work') // an empty folder for Claude to start in
const MAX_JOBS = 3
const PING_MS = 30_000
const PONG_MS = 10_000
const MODEL = /^(opus|sonnet|haiku|fable|claude-[a-z0-9-]+)$/

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`
  process.stdout.write(line)
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 500_000) fs.renameSync(LOG, `${LOG}.old`)
    fs.appendFileSync(LOG, line)
  } catch { /* logging must never stop the helper */ }
}

function loadConfig() {
  let file = {}
  // Windows PowerShell may save the file with a byte-order mark.
  try { file = JSON.parse(fs.readFileSync(path.join(here, 'config.json'), 'utf8').replace(/^\uFEFF/, '')) } catch { /* use the environment */ }
  const url = process.env.FUEL_URL || file.url
  const token = process.env.FUEL_TOKEN || file.token
  if (!url || !token) {
    log('No server address or token. Run laptop/install.ps1 first.')
    process.exit(1)
  }
  return { url: `${url.replace(/\/+$/, '').replace(/^http/, 'ws')}/api/laptop/connect`, token }
}

function findClaude() {
  const { FUEL_CLAUDE, APPDATA, USERPROFILE, HOME, PATH = '' } = process.env
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude'
  return [
    FUEL_CLAUDE,
    path.join(USERPROFILE ?? HOME ?? '', '.local', 'bin', exe),
    APPDATA && path.join(APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exe),
    ...PATH.split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe)),
  ].find((p) => p && fs.existsSync(p))
}

// Without these, Claude Code uses its own saved sign-in: never an API key that bills separately.
const claudeEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|FUEL_)/i.test(k)))

/**
 * One request, one answer. Claude gets no tools, files, settings or plugins: only the prompt and photo.
 * Returns { promise, cancel }; the promise gives { text } or { kind, error, retryAt }.
 */
function askClaude({ model, system, text, image }) {
  if (!MODEL.test(model)) return { promise: Promise.resolve({ kind: 'error', error: `unknown model ${model}` }), cancel() {} }
  const exe = findClaude()
  if (!exe) return { promise: Promise.resolve({ kind: 'error', error: 'Claude Code is not installed on the laptop' }), cancel() {} }
  const child = spawn(exe, [
    '-p', '--safe-mode', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--tools', '',
    '--no-session-persistence', '--permission-prompts', 'none',
    '--model', model, '--effort', 'low', '--system-prompt', system,
    '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  ], { cwd: WORK, env: claudeEnv, windowsHide: true })

  const promise = new Promise((resolve) => {
    let out = '', err = ''
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d })
    child.stderr.setEncoding('utf8').on('data', (d) => { err += d })
    child.stdin.on('error', () => {})
    child.on('error', (e) => resolve({ kind: 'error', error: `could not start Claude Code: ${e.message}` }))
    child.on('close', (code) => {
      const events = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
      const result = events.findLast((e) => e.type === 'result')
      if (result && !result.is_error && result.subtype === 'success' && result.result) return resolve({ text: result.result })
      const error = String(result?.result || err || `Claude Code stopped with code ${code}`).trim().slice(0, 300)
      const limit = events.findLast((e) => e.type === 'rate_limit_event')?.rate_limit_info
      if (limit?.status === 'rejected') return resolve({ kind: 'limit', error, retryAt: limit.resetsAt ? limit.resetsAt * 1000 : Date.now() + 3_600_000 })
      resolve({ kind: 'error', error })
    })
  })
  const content = []
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } })
  content.push({ type: 'text', text })
  child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`)
  return { promise, cancel: () => child.kill() }
}

const config = loadConfig()
fs.mkdirSync(WORK, { recursive: true })

const jobs = new Map()
let socket // the current connection; events from older ones are ignored
let retryMs = 2_000
let retryTimer
let pongTimer

function connect() {
  clearTimeout(retryTimer)
  clearTimeout(pongTimer)
  const ws = new WebSocket(config.url, { headers: { Authorization: `Bearer ${config.token}` } })
  socket = ws
  ws.addEventListener('open', () => {
    if (ws !== socket) return ws.close()
    retryMs = 2_000
    log('connected')
    ping()
  })
  ws.addEventListener('message', ({ data }) => {
    if (ws !== socket) return
    if (data === 'pong') return clearTimeout(pongTimer)
    void handle(ws, data)
  })
  ws.addEventListener('close', ({ code }) => {
    if (ws !== socket) return
    if (code === 4000) {
      log('another copy of this helper connected, so this one is stopping')
      process.exit(0)
    }
    retry(`disconnected (${code})`)
  })
  ws.addEventListener('error', () => { if (ws === socket) retry('could not connect: offline, or a wrong address or token') })
}

function retry(why) {
  const old = socket
  socket = undefined
  clearTimeout(pongTimer)
  clearTimeout(retryTimer)
  try { old?.close() } catch { /* already closed */ }
  log(`${why}; trying again in ${retryMs / 1000} s`)
  retryTimer = setTimeout(connect, retryMs)
  retryMs = Math.min(retryMs * 2, 60_000)
}

function ping() {
  if (socket?.readyState !== WebSocket.OPEN) return
  clearTimeout(pongTimer)
  socket.send('ping')
  pongTimer = setTimeout(() => retry('connection lost'), PONG_MS)
}
setInterval(ping, PING_MS)

// After the laptop wakes up the old connection is usually dead: reconnect at once.
let last = Date.now()
setInterval(() => {
  const gap = Date.now() - last
  last = Date.now()
  if (gap > 20_000) {
    retryMs = 2_000
    retry('woke up')
  }
}, 5_000)

async function handle(ws, data) {
  let job
  try { job = JSON.parse(data) } catch { return }
  if (job.cancel) return jobs.get(job.id)?.cancel()
  const reply = (r) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: job.id, ...r })) }
  reply({ ack: true })
  if (jobs.size >= MAX_JOBS) return reply({ kind: 'error', error: 'the laptop is busy with other requests' })
  const started = Date.now()
  const run = askClaude(job)
  jobs.set(job.id, run)
  const r = await run.promise
  jobs.delete(job.id)
  reply(r)
  // What you ate stays out of the log.
  log(`${job.model}${job.image ? ' with photo' : ''}: ${r.text ? 'answered' : `${r.kind}: ${r.error}`} in ${((Date.now() - started) / 1000).toFixed(1)} s`)
}

log(`starting; Claude Code: ${findClaude() ?? 'not found'}`)
connect()
