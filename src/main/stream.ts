import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { ServiceState, Settings, StreamMode, StreamSettings, StreamState, StreamStatus, StreamStyle } from '../shared/types'
import { networkAddresses, servePage } from './remote'
import { saveSettings } from './settings'

/**
 * Bible text for the live stream (SPEC 14): a small web server with two pages,
 * /bar (a band at the bottom or top) and /full (the whole picture). vMix opens
 * them with its "Web Browser" input, which keeps the transparent background.
 *
 * It is not the server of the remote control: these pages have no PIN,
 * because they only show text that is on the screens anyway, and they accept
 * no commands. So the remote can stay off.
 */

const modes: StreamMode[] = ['bar', 'full']

let settings: Settings
let hooks: {
  state: () => Pick<ServiceState, 'groups' | 'overlays'>
  onStatus: (status: StreamStatus) => void
}
let server: Server | null = null
let error: string | null = null
/** Open pages, and which page each one is. */
const clients = new Map<ServerResponse, StreamMode>()
let lastJson = ''

export function defaultStreamStyle(mode: StreamMode): StreamStyle {
  const common = { size: 100, color: '#ffffff', shadow: true, uppercase: false, showRef: true, refColor: '#ffd166' }
  return mode === 'bar'
    ? { ...common, font: 'sans', align: 'left', background: '#0b1626', opacity: 0.85, position: 'bottom', margin: 5, width: 90, radius: 1 }
    : { ...common, font: 'serif', align: 'center', background: '#0b1626', opacity: 1, position: 'bottom', margin: 0, width: 100, radius: 0 }
}

function current(): StreamSettings {
  return settings.stream!
}

export function connectStream(s: Settings, h: typeof hooks): void {
  settings = s
  hooks = h
  const saved = settings.stream
  settings.stream = {
    enabled: false,
    port: 5051,
    songs: false,
    ...saved,
    bar: { ...defaultStreamStyle('bar'), ...saved?.bar },
    full: { ...defaultStreamStyle('full'), ...saved?.full }
  }
  if (current().enabled) start()
}

export function streamStatus(): StreamStatus {
  const s = current()
  const count = (mode: StreamMode) => [...clients.values()].filter((m) => m === mode).length
  return {
    ...s,
    // The address inside this computer first: it works without the firewall.
    addresses: ['127.0.0.1', ...networkAddresses()].map((a) => `http://${a}:${s.port}`),
    clients: { bar: count('bar'), full: count('full') },
    error
  }
}

export function updateStream(change: Partial<Pick<StreamSettings, 'enabled' | 'port' | 'songs'>>): StreamStatus {
  const before = current()
  const next = { ...before }
  if (typeof change.enabled === 'boolean') next.enabled = change.enabled
  if (typeof change.songs === 'boolean') next.songs = change.songs
  if (Number.isInteger(change.port) && change.port! >= 1024 && change.port! <= 65535) next.port = change.port!
  settings.stream = next
  saveSettings(settings)
  if (!next.enabled) stopStream()
  else if (!server || next.port !== before.port) {
    stopStream()
    start()
  }
  streamStateChanged()
  statusChanged()
  return streamStatus()
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

export function setStreamStyle(mode: StreamMode, change: Partial<StreamStyle>): StreamStatus {
  if (modes.includes(mode)) {
    const s = { ...current()[mode], ...change }
    s.size = clamp(s.size, 40, 200)
    s.opacity = clamp(s.opacity, 0, 1)
    s.margin = clamp(s.margin, 0, 30)
    s.width = clamp(s.width, 40, 100)
    s.radius = clamp(s.radius, 0, 5)
    settings.stream = { ...current(), [mode]: s }
    saveSettings(settings)
    streamStateChanged()
    statusChanged()
  }
  return streamStatus()
}

export function resetStreamStyle(mode: StreamMode): StreamStatus {
  return modes.includes(mode) ? setStreamStyle(mode, defaultStreamStyle(mode)) : streamStatus()
}

function statusChanged(): void {
  hooks.onStatus(streamStatus())
}

function start(): void {
  error = null
  const s = createServer((req, res) => {
    try {
      handle(req, res)
    } catch (err) {
      console.error('Stream page request failed:', err)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  s.on('error', (err: NodeJS.ErrnoException) => {
    if (server !== s) return
    error = err.code === 'EADDRINUSE' ? 'EADDRINUSE' : err.message
    server = null
    statusChanged()
  })
  server = s
  s.listen(current().port, () => statusChanged())
}

export function stopStream(): void {
  for (const c of clients.keys()) c.end()
  clients.clear()
  server?.close()
  server?.closeAllConnections()
  server = null
  error = null
}

/**
 * The text for the stream: the text on the first group that is not a stage
 * screen. Nothing while the black screen or the logo covers the screens.
 */
export function streamState(): StreamState {
  const { groups, overlays } = hooks.state()
  const { songs, bar, full } = current()
  const layer = groups
    .filter((g) => !g.config.stageView)
    .map((g) => g.live.text)
    .find((t) => t && (t.ref || songs))
  const screen = overlays.black || overlays.logo ? undefined : layer?.screens[layer.index]
  return {
    text: layer && screen ? { text: screen.text, second: screen.second, ref: layer.settings.refPosition === 'hide' ? '' : screen.ref } : null,
    bar,
    full
  }
}

/** Call after any change of the service. The pages get it at once, and only when something changed. */
export function streamStateChanged(): void {
  if (!clients.size) return
  const json = JSON.stringify(streamState())
  if (json === lastJson) return
  lastJson = json
  for (const c of clients.keys()) c.write(`data: ${json}\n\n`)
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://stream')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end()
    return
  }
  if (url.pathname === '/events') return events(req, res, url.searchParams.get('mode') === 'full' ? 'full' : 'bar')
  const isPage = modes.some((m) => url.pathname === `/${m}` || url.pathname === `/${m}/`)
  servePage(req, res, isPage ? '/stream.html' : url.pathname, '/stream.html')
}

function events(req: IncomingMessage, res: ServerResponse, mode: StreamMode): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  lastJson = JSON.stringify(streamState())
  // "retry": after a lost connection the page tries again every second.
  res.write(`retry: 1000\ndata: ${lastJson}\n\n`)
  const ping = setInterval(() => res.write('event: ping\ndata:1\n\n'), 10_000)
  clients.set(res, mode)
  statusChanged()
  req.on('close', () => {
    clearInterval(ping)
    if (clients.delete(res)) statusChanged()
  })
}
