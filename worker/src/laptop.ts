// The link between Fuel and Claude Code on your own laptop. The laptop helper (laptop/fuel-laptop.mjs)
// keeps one outgoing WebSocket open to this Durable Object; AI requests go down it and answers come back.
// It is deployed as its own Worker (wrangler.laptop.jsonc) with no public address, so the main Worker
// has no Durable Object migrations and can still be rolled back to any version.

export interface LaptopJob {
  model: string
  system: string
  text: string
  image?: { mime: string; data: string }
  timeoutMs: number
}

export type LaptopReply =
  | { ok: true; text: string }
  /** offline: no laptop connected. limit: the Claude plan's limit is used up until `retryAt` (ms). */
  | { ok: false; kind: 'offline' | 'limit' | 'error'; error: string; retryAt?: number }

const OFFLINE: LaptopReply = { ok: false, kind: 'offline', error: 'laptop is off or asleep' }
/** The helper confirms each job at once. No confirmation means the laptop went to sleep mid-connection. */
const ACK_MS = 4_000
/** The helper pings every 30 s. */
const STALE_MS = 75_000

interface Waiting {
  ws: WebSocket
  ack: () => void
  finish: (r: LaptopReply) => void
}

export class Laptop {
  private waiting = new Map<string, Waiting>()

  constructor(private state: DurableObjectState) {
    // Answered by Cloudflare without waking this object, so an idle connection costs nothing.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(req: Request): Promise<Response> {
    switch (new URL(req.url).pathname) {
      case '/connect': return this.connect()
      case '/status': return Response.json({ online: !!this.socket() })
      case '/ask': return Response.json(await this.ask(await req.json<LaptopJob>()))
      default: return new Response('Not found', { status: 404 })
    }
  }

  private connect(): Response {
    const { 0: client, 1: server } = new WebSocketPair()
    for (const old of this.state.getWebSockets()) old.close(4000, 'replaced by a newer connection')
    this.state.acceptWebSocket(server)
    server.serializeAttachment({ since: Date.now() })
    return new Response(null, { status: 101, webSocket: client })
  }

  private socket(): WebSocket | undefined {
    return this.state.getWebSockets().find((ws) => {
      if (ws.readyState !== WebSocket.OPEN) return false
      const since = (ws.deserializeAttachment() as { since?: number } | null)?.since ?? 0
      const ping = this.state.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0
      return Date.now() - Math.max(since, ping) < STALE_MS
    })
  }

  async ask({ timeoutMs, ...job }: LaptopJob): Promise<LaptopReply> {
    const ws = this.socket()
    if (!ws) return OFFLINE
    const id = crypto.randomUUID()
    return new Promise((resolve) => {
      const finish = (r: LaptopReply) => {
        clearTimeout(ackTimer)
        clearTimeout(timer)
        if (this.waiting.delete(id)) resolve(r)
      }
      const ackTimer = setTimeout(() => {
        finish(OFFLINE)
        ws.close(4001, 'no answer')
      }, ACK_MS)
      const timer = setTimeout(() => {
        finish({ ok: false, kind: 'error', error: `timed out after ${Math.round(timeoutMs / 1000)} s` })
        try { ws.send(JSON.stringify({ id, cancel: true })) } catch { /* already gone */ }
      }, timeoutMs)
      this.waiting.set(id, { ws, ack: () => clearTimeout(ackTimer), finish })
      try {
        ws.send(JSON.stringify({ id, ...job }))
      } catch {
        finish(OFFLINE)
      }
    })
  }

  webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string') return
    let m: { id?: string; ack?: boolean; text?: string; kind?: string; error?: string; retryAt?: number }
    try { m = JSON.parse(message) } catch { return }
    const w = this.waiting.get(m.id ?? '')
    if (!w) return
    w.ack()
    if (m.ack) return
    if (typeof m.text === 'string') w.finish({ ok: true, text: m.text })
    else w.finish({ ok: false, kind: m.kind === 'limit' ? 'limit' : 'error', error: String(m.error ?? 'no answer'), retryAt: m.retryAt })
  }

  webSocketClose(ws: WebSocket) {
    for (const w of this.waiting.values()) if (w.ws === ws) w.finish(OFFLINE)
  }

  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws)
  }
}

export default {
  fetch: () => new Response('Not found', { status: 404 }),
}
