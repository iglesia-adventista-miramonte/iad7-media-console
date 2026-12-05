import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { chmod, rename, stat, unlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { CaptionTrack, YoutubeInfo, YoutubeOptions, YoutubeSource } from '../shared/types'
import { defaultYoutubeHeight, youtubeAddresses } from '../shared/youtube'
import { mainStrings } from './strings'

/**
 * YouTube download with yt-dlp (https://github.com/yt-dlp/yt-dlp).
 *
 * - yt-dlp is downloaded from its GitHub releases the first time it is used,
 *   into the user data folder. YouTube changes often and old versions stop
 *   working, so it updates itself (yt-dlp -U) when it is older than a week.
 * - ffmpeg comes with the app (the ffmpeg-static package). yt-dlp needs it to
 *   join the picture and the sound of a video, and to make MP3 files.
 * - yt-dlp needs a JavaScript program for YouTube. The app itself can run as
 *   Node.js (ELECTRON_RUN_AS_NODE), so nothing more is installed.
 */

const releaseBase = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'
const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux'
const updateAfterMs = 7 * 24 * 3600 * 1000

function toolsDir(): string {
  const dir = join(app.getPath('userData'), 'tools')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function ytDlpPath(): string {
  return join(toolsDir(), exeName)
}

/** The ffmpeg program that comes with the app, or null if it is missing. */
export function ffmpegPath(): string | null {
  try {
    const req = createRequire(__filename)
    const path = (req('ffmpeg-static') as string | null) ?? null
    // In the installed app the program is outside the app.asar archive.
    const real = path?.replace(`app.asar${process.platform === 'win32' ? '\\' : '/'}`, `app.asar.unpacked${process.platform === 'win32' ? '\\' : '/'}`)
    return real && existsSync(real) ? real : null
  } catch {
    return null
  }
}

let setupPromise: Promise<void> | null = null

/**
 * Make sure yt-dlp is there (download it the first time), and update it when it is old.
 * `onProgress` gets 0..1 while it downloads, and null at the end.
 */
export function ensureYtDlp(onProgress: (fraction: number | null) => void): Promise<void> {
  if (!setupPromise) {
    setupPromise = setup(onProgress).finally(() => {
      onProgress(null)
      setupPromise = null
    })
  }
  return setupPromise
}

async function setup(onProgress: (fraction: number | null) => void): Promise<void> {
  const exe = ytDlpPath()
  const info = await stat(exe).catch(() => null)
  if (!info) {
    await downloadFile(releaseBase + exeName, exe, onProgress)
    if (process.platform !== 'win32') await chmod(exe, 0o755)
    return
  }
  if (Date.now() - info.mtimeMs > updateAfterMs) {
    // Not fatal: without internet the old version is used.
    await run(['-U'], () => {}).catch(() => {})
  }
}

async function downloadFile(url: string, target: string, onProgress: (fraction: number) => void): Promise<void> {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(mainStrings.ytDownloaderFailed(res.status))
  const total = Number(res.headers.get('content-length')) || 0
  const tmp = `${target}.part`
  let done = 0
  let last = 0
  const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
  body.on('data', (chunk: Buffer) => {
    done += chunk.length
    if (total && Date.now() - last > 200) {
      last = Date.now()
      onProgress(done / total)
    }
  })
  try {
    await pipeline(body, createWriteStream(tmp))
    await rename(tmp, target)
  } catch (err) {
    await unlink(tmp).catch(() => {})
    throw err
  }
}

/** Start yt-dlp with the options every call needs. */
function start(args: string[]): ChildProcess {
  const ffmpeg = ffmpegPath()
  const common = ['--no-colors', '--no-playlist', '--js-runtimes', `node:${process.execPath}`]
  if (ffmpeg) common.push('--ffmpeg-location', ffmpeg)
  return spawn(ytDlpPath(), [...common, ...args], {
    // The app runs as Node.js when yt-dlp starts it for the YouTube JavaScript.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    windowsHide: true
  })
}

/** Run yt-dlp to the end. Returns what it wrote. Each line of output also goes to `onLine`. */
function run(args: string[], onLine: (line: string) => void, keep?: (p: ChildProcess) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = start(args)
    keep?.(p)
    let out = ''
    let err = ''
    let partial = ''
    p.stdout!.setEncoding('utf8')
    p.stderr!.setEncoding('utf8')
    p.stdout!.on('data', (text: string) => {
      out += text
      partial += text
      const lines = partial.split(/\r?\n/)
      partial = lines.pop() ?? ''
      for (const line of lines) onLine(line)
    })
    p.stderr!.on('data', (text: string) => (err += text))
    p.on('error', reject)
    p.on('close', (code, signal) => {
      if (partial) onLine(partial)
      if (code === 0) return resolve(out)
      if (signal) return reject(new Error(mainStrings.ytStopped))
      reject(new Error(errorMessage(err) || mainStrings.ytFailed(code)))
    })
  })
}

/** The useful part of what yt-dlp wrote when it failed: the ERROR lines. */
function errorMessage(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR:'))
  const text = (lines.at(-1) ?? '').replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '')
  if (/Unsupported URL|is not a valid URL/i.test(text)) return mainStrings.ytNotVideoLink
  if (/unavailable|Private video|been removed/i.test(text)) return mainStrings.ytUnavailable
  if (/Sign in to confirm your age/i.test(text)) return mainStrings.ytAgeLimit
  if (/getaddrinfo|Failed to resolve|Unable to download webpage|timed out/i.test(text)) return mainStrings.ytNoInternet
  return text
}

interface Format {
  format_id: string
  vcodec?: string
  acodec?: string
  height?: number | null
  filesize?: number | null
  filesize_approx?: number | null
  tbr?: number | null
  protocol?: string
}

/** Look up a link: title, length, and the picture sizes that can be downloaded. */
export async function lookup(url: string, onSetup: (fraction: number | null) => void): Promise<YoutubeInfo> {
  await ensureYtDlp(onSetup)
  const out = await run(['-J', '--no-warnings', url.trim()], () => {})
  const data = JSON.parse(out) as {
    id: string
    webpage_url?: string
    title?: string
    channel?: string
    uploader?: string
    duration?: number
    thumbnail?: string
    thumbnails?: { url: string; width?: number; preference?: number }[]
    formats?: Format[]
    is_live?: boolean
  }
  if (data.is_live) throw new Error(mainStrings.ytLiveStream)
  const formats = data.formats ?? []
  const size = (f: Format) => f.filesize ?? f.filesize_approx ?? 0
  const audio = formats.filter((f) => f.vcodec === 'none' && f.acodec && f.acodec !== 'none')
  const audioBytes = Math.max(0, ...audio.map(size))
  // One entry per height: the size of the h264 file (the one the download prefers) plus the sound.
  const byHeight = new Map<number, number>()
  for (const f of formats) {
    if (!f.height || !f.vcodec || f.vcodec === 'none' || f.protocol?.startsWith('m3u8')) continue
    const isH264 = f.vcodec.startsWith('avc1')
    const bytes = size(f)
    const known = byHeight.get(f.height)
    if (known === undefined || (isH264 && bytes)) byHeight.set(f.height, bytes)
  }
  const heights = [...byHeight]
    .sort((a, b) => b[0] - a[0])
    .map(([height, bytes]) => ({ height, bytes: bytes ? bytes + audioBytes : 0 }))
  return {
    id: data.id,
    url: data.webpage_url ?? url.trim(),
    title: data.title ?? data.id,
    channel: data.channel ?? data.uploader ?? '',
    duration: data.duration ?? 0,
    thumbnail: await thumbnailData(data),
    heights,
    audioBytes
  }
}

/** A small picture of the video as a data: URL (the app pages only show local pictures). */
async function thumbnailData(data: { thumbnail?: string; thumbnails?: { url: string; width?: number }[] }): Promise<string | undefined> {
  const small = (data.thumbnails ?? []).filter((t) => t.width && t.width >= 300 && t.width <= 700 && /\.jpe?g/.test(t.url))
  const url = small.at(-1)?.url ?? data.thumbnail
  if (!url) return undefined
  try {
    const res = await fetch(url)
    if (!res.ok) return undefined
    const type = res.headers.get('content-type') ?? 'image/jpeg'
    if (!type.startsWith('image/')) return undefined
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
  } catch {
    return undefined
  }
}

export interface DownloadJob {
  /** Ends with the path of the downloaded file. */
  done: Promise<string>
  cancel: () => void
}

/**
 * Download a video (MP4, at most `height` lines, h264 when there is one, so
 * older computers play it smoothly) or only the sound as MP3.
 * `onState` gets the progress of the download (0..1), then "converting" while
 * ffmpeg joins the picture and the sound, or makes the MP3.
 */
export function download(
  source: YoutubeSource,
  onState: (state: 'downloading' | 'converting', fraction?: number) => void
): DownloadJob {
  let child: ChildProcess | null = null
  let cancelled = false
  const done = (async () => {
    onState('downloading', 0)
    await ensureYtDlp(() => {})
    if (cancelled) throw new Error(mainStrings.ytStopped)
    if (!existsSync(source.folder)) mkdirSync(source.folder, { recursive: true })
    const hasFfmpeg = !!ffmpegPath()
    const formatArgs =
      source.mode === 'audio'
        ? hasFfmpeg
          ? ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0']
          : ['-f', 'ba[ext=m4a]/ba']
        : hasFfmpeg
          ? ['-f', 'bv*+ba/b', '-S', `res:${source.height},vcodec:h264,acodec:aac`, '--merge-output-format', 'mp4']
          : ['-f', `b[height<=${source.height}][ext=mp4]/b`]
    const args = [
      ...formatArgs,
      '--newline',
      '--progress',
      '--continue',
      '--no-mtime',
      '--progress-template',
      'download:MCPROG %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s',
      '--print',
      'post_process:MCPOST',
      '--print',
      'after_move:MCFILE %(filepath)s',
      // Windows file names: no characters that Windows does not allow, and a title of at most 80 characters.
      '--windows-filenames',
      '-o',
      join(source.folder, '%(title).80s [%(id)s].%(ext)s'),
      source.url
    ]
    // A video and its sound are two downloads, one after the other. The picture is most of the size.
    let part = 0
    let lastBytes = 0
    let file = ''
    await run(
      args,
      (line) => {
        if (line.startsWith('MCPROG ')) {
          const [bytes, total, estimate] = line.slice(7).split(' ').map(Number)
          const size = total || estimate
          if (!Number.isFinite(bytes) || !size) return
          if (bytes < lastBytes) part++
          lastBytes = bytes
          const f = Math.min(1, bytes / size)
          const overall = source.mode === 'audio' ? f : part === 0 ? f * 0.85 : 0.85 + Math.min(1, f) * 0.15
          onState('downloading', overall)
        } else if (line.startsWith('MCPOST')) {
          onState('converting')
        } else if (line.startsWith('MCFILE ')) {
          file = line.slice(7).trim()
        }
      },
      (p) => (child = p)
    )
    if (!file || !existsSync(file)) throw new Error(mainStrings.ytFileMissing)
    return file
  })()
  return {
    done,
    cancel: () => {
      cancelled = true
      child?.kill()
    }
  }
}

// ---- Play from YouTube without a download ("stream", SPEC 13) ----
//
// yt-dlp gives the addresses of the picture and of the sound (YouTube sends
// them as two files above 360 lines). The pages do not load those addresses
// themselves: they load media://youtube/video?… and media://youtube/audio?…,
// and `serveStream` passes on the bytes from YouTube. So:
// - the addresses from YouTube stop working after about 6 hours, and then the
//   app asks yt-dlp again; the pages keep the same media:// address.
// - the level meter and the sound copy for vMix can read the sound (the
//   media:// answers allow it, YouTube's answers do not).

interface StreamPart {
  url: string
  headers: Record<string, string>
  type: string
}

interface StreamInfo {
  video: StreamPart
  /** null when YouTube has one file with picture and sound. */
  audio: StreamPart | null
  /** When the addresses stop working (ms). */
  expires: number
}

const streams = new Map<string, StreamInfo>()
const resolving = new Map<string, Promise<StreamInfo>>()

/** Ask for new addresses when the old ones work for less time than this. */
const refreshBeforeMs = 20 * 60 * 1000
/**
 * The bytes from YouTube are fetched in pieces of this size. Each answer to a
 * player is one piece, so a jump in the video starts quickly.
 */
const pieceBytes = 2 * 1024 * 1024
/**
 * Pieces are kept in memory, up to this many bytes, and every player uses them:
 * the preview, the small copies and all output screens load the same video,
 * but each piece comes from YouTube only once.
 */
const keepBytes = 320 * 1024 * 1024

interface Piece {
  bytes: Buffer
  /** Size of the whole file. */
  total: number
}

/** Pieces by "<height> <link> <video|audio> <number>", oldest first (Map order). */
const pieces = new Map<string, Promise<Piece>>()
const pieceSizes = new Map<string, number>()
let keptBytes = 0

class StreamError extends Error {
  constructor(readonly status: number) {
    super(`YouTube answered ${status}`)
  }
}

/** One piece of the picture or the sound, from memory or from YouTube. */
function getPiece(link: string, height: number, kind: 'video' | 'audio', index: number): Promise<Piece> {
  const key = `${streamKey(link, height)} ${kind} ${index}`
  const known = pieces.get(key)
  if (known) {
    // Used now: move it to the end, so the oldest pieces are dropped first.
    pieces.delete(key)
    pieces.set(key, known)
    return known
  }
  const pending = fetchPiece(link, height, kind, index).then((piece) => {
    pieceSizes.set(key, piece.bytes.length)
    keptBytes += piece.bytes.length
    dropOldPieces(key)
    return piece
  })
  // A failed piece is not kept: the next request tries again.
  pending.catch(() => pieces.get(key) === pending && pieces.delete(key))
  pieces.set(key, pending)
  return pending
}

function dropOldPieces(keep: string): void {
  for (const [key] of pieces) {
    if (keptBytes <= keepBytes) return
    if (key === keep) continue
    const size = pieceSizes.get(key)
    if (size === undefined) continue // Still loading.
    pieces.delete(key)
    pieceSizes.delete(key)
    keptBytes -= size
  }
}

async function fetchPiece(link: string, height: number, kind: 'video' | 'audio', index: number): Promise<Piece> {
  const from = index * pieceBytes
  const to = from + pieceBytes - 1
  const once = async (fresh: boolean): Promise<Response> => {
    const info = await streamInfo(link, height, fresh)
    const part = kind === 'audio' ? info.audio : info.video
    if (!part) throw new StreamError(404)
    return fetch(part.url, { headers: { ...part.headers, Range: `bytes=${from}-${to}` } })
  }
  let res = await once(false)
  // The addresses stopped working (too old, or YouTube changed them): ask yt-dlp again, once.
  if (res.status === 403 || res.status === 404 || res.status === 410) {
    void res.body?.cancel()
    res = await once(true)
  }
  if (res.status !== 206 && res.status !== 200) {
    void res.body?.cancel()
    throw new StreamError(res.status)
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]) || (res.status === 200 ? bytes.length : 0)
  return { bytes, total }
}

function streamKey(link: string, height: number): string {
  return `${height} ${link}`
}

/** The media:// addresses of the picture and the sound of a "stream" item. */
export function streamAddresses(link: string, height: number): { video: string; audio: string } {
  return youtubeAddresses(link, height)
}

/**
 * The picture and sound addresses at YouTube for a link, at most `height`
 * lines. H.264 picture and AAC stereo sound when there are, so older
 * computers play them smoothly. `fresh`: ask again even if the known addresses still work.
 */
export function streamInfo(link: string, height: number, fresh = false): Promise<StreamInfo> {
  const key = streamKey(link, height)
  const known = streams.get(key)
  if (known && !fresh && known.expires - Date.now() > refreshBeforeMs) return Promise.resolve(known)
  let pending = resolving.get(key)
  if (!pending) {
    pending = resolveStream(link, height)
      .then((info) => {
        streams.set(key, info)
        return info
      })
      .finally(() => resolving.delete(key))
    resolving.set(key, pending)
  }
  return pending
}

async function resolveStream(link: string, height: number): Promise<StreamInfo> {
  await ensureYtDlp(() => {})
  const h = Math.max(144, Math.round(height) || 1080)
  // Only plain https files (no m3u8 or dash pieces): the video player asks for parts of them.
  const format = [
    `bv*[vcodec^=avc1][height<=${h}][protocol=https]+ba[ext=m4a][audio_channels<=2][protocol=https]`,
    `bv*[vcodec^=avc1][height<=${h}][protocol=https]+ba[ext=m4a][protocol=https]`,
    `bv*[height<=${h}][protocol=https]+ba[protocol=https]`,
    'b[protocol=https]'
  ].join('/')
  const out = await run(['-J', '--no-warnings', '-f', format, link], () => {})
  const data = JSON.parse(out) as {
    is_live?: boolean
    requested_formats?: StreamFormat[]
  } & StreamFormat &
    LinkData
  if (data.is_live) throw new Error(mainStrings.ytLiveStream)
  extras.set(link, linkExtras(data))
  const parts = data.requested_formats?.length ? data.requested_formats : [data]
  const video = parts.find((f) => f.vcodec && f.vcodec !== 'none')
  const audio = parts.find((f) => f !== video && f.acodec && f.acodec !== 'none') ?? null
  if (!video?.url) throw new Error(mainStrings.ytNoStream)
  const toPart = (f: StreamFormat, kind: 'video' | 'audio'): StreamPart => ({
    url: f.url!,
    headers: f.http_headers ?? {},
    type: `${kind}/${f.ext === 'webm' ? 'webm' : 'mp4'}`
  })
  const expireAt = (f: StreamFormat) => Number(new URL(f.url!).searchParams.get('expire')) * 1000 || Date.now() + 3600 * 1000
  return {
    video: toPart(video, 'video'),
    audio: audio?.url ? toPart(audio, 'audio') : null,
    expires: Math.min(expireAt(video), audio?.url ? expireAt(audio) : Infinity)
  }
}

// ---- Picture sizes and captions (SPEC 13, "Picture size and captions") ----

/** The parts of yt-dlp's answer about the sizes and the captions. */
interface LinkData {
  language?: string | null
  formats?: { height?: number | null; vcodec?: string; protocol?: string }[]
  subtitles?: Record<string, CaptionFile[]>
  automatic_captions?: Record<string, CaptionFile[]>
}

interface CaptionFile {
  ext?: string
  url?: string
  name?: string
}

interface LinkExtras {
  options: YoutubeOptions
  /** The address of each caption track at YouTube (WebVTT), by track id. */
  captionUrls: Map<string, string>
}

/** By link, from the last time yt-dlp was asked about it. */
const extras = new Map<string, LinkExtras>()

/** The languages YouTube's own translation is offered in, when the video has no captions written in them. */
const translateTo = ['es', 'en']

function linkExtras(data: LinkData): LinkExtras {
  // Only sizes that the player can load (plain https files, see resolveStream).
  const heights = [
    ...new Set(
      (data.formats ?? [])
        .filter((f) => f.height && f.vcodec && f.vcodec !== 'none' && f.protocol === 'https')
        .map((f) => f.height!)
    )
  ].sort((a, b) => b - a)
  const captions: CaptionTrack[] = []
  const captionUrls = new Map<string, string>()
  const add = (kind: CaptionTrack['kind'], key: string, lang: string, files: CaptionFile[] | undefined) => {
    const vtt = files?.find((f) => f.ext === 'vtt' && f.url)
    if (!vtt?.url) return
    const id = `${kind}:${key}`
    captions.push({ id, lang, kind, ...(vtt.name ? { name: vtt.name } : {}) })
    captionUrls.set(id, vtt.url)
  }
  // Written by the channel: every language.
  const subtitles = data.subtitles ?? {}
  for (const key of Object.keys(subtitles)) if (key !== 'live_chat') add('sub', key, key, subtitles[key])
  // Made by YouTube from the speech: the language spoken ("en-orig"), and translations of it.
  const auto = data.automatic_captions ?? {}
  const origKey = Object.keys(auto).find((k) => k.endsWith('-orig')) ?? (data.language && auto[data.language] ? data.language : undefined)
  const spoken = origKey?.replace(/-orig$/, '') ?? data.language ?? ''
  if (origKey) add('auto', origKey, spoken, auto[origKey])
  const base = (code: string) => code.split('-')[0].toLowerCase()
  for (const lang of translateTo) {
    if (base(spoken) === lang) continue
    if (captions.some((c) => c.kind === 'sub' && base(c.lang) === lang)) continue
    if (auto[lang]) add('translated', lang, lang, auto[lang])
  }
  return { options: { heights, captions }, captionUrls }
}

/** The picture sizes and caption tracks of a link (asks yt-dlp the first time). */
export async function streamOptions(link: string): Promise<YoutubeOptions> {
  if (!extras.has(link)) await streamInfo(link, defaultYoutubeHeight)
  return extras.get(link)?.options ?? { heights: [], captions: [] }
}

/** The address at YouTube of a caption track. `fresh`: ask yt-dlp again (the address stopped working). */
export async function captionSource(link: string, track: string, fresh = false): Promise<string> {
  if (fresh || !extras.has(link)) await streamInfo(link, defaultYoutubeHeight, fresh)
  const url = extras.get(link)?.captionUrls.get(track)
  if (!url) throw new Error(mainStrings.ytNoCaptions)
  return url
}

interface StreamFormat {
  url?: string
  ext?: string
  vcodec?: string
  acodec?: string
  http_headers?: Record<string, string>
}

/**
 * Answer a media://youtube/video?h=…&link=… (or /audio) request with the
 * bytes from YouTube. The video player asks for a part of the file
 * ("Range", usually from a point to the end). The answer is that whole part,
 * like for a file on disk: the player treats a shorter answer as the end of
 * the file. The body is filled piece by piece while the player reads it, and
 * the next piece is fetched ahead. When the player jumps, it stops reading
 * and asks again from the new point.
 */
export async function serveStream(request: Request, cors: Record<string, string>): Promise<Response> {
  const address = new URL(request.url)
  const kind = address.pathname.replace(/^\/+/, '')
  const link = address.searchParams.get('link')
  const height = Number(address.searchParams.get('h')) || 1080
  if (!link || (kind !== 'video' && kind !== 'audio')) return new Response('Not found', { status: 404, headers: cors })

  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.get('range') ?? '')
  const start = range ? Number(range[1]) : 0
  const asked = range?.[2] ? Number(range[2]) : Infinity

  try {
    const info = await streamInfo(link, height)
    const part = kind === 'audio' ? info.audio : info.video
    if (!part) return new Response('Not found', { status: 404, headers: cors })
    // The first piece also tells the size of the whole file.
    const first = await getPiece(link, height, kind, Math.floor(start / pieceBytes))
    const total = first.total
    if (!total || start >= total) return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${total}` } })
    const end = Math.min(asked, total - 1)

    let pos = start
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (pos > end) return controller.close()
        const index = Math.floor(pos / pieceBytes)
        const pieceStart = index * pieceBytes
        const piece = await getPiece(link, height, kind, index)
        // Read ahead: the player reads the next piece soon.
        if (pieceStart + pieceBytes <= end) void getPiece(link, height, kind, index + 1).catch(() => {})
        const until = Math.min(piece.bytes.length, end - pieceStart + 1)
        if (until <= pos - pieceStart) return controller.error(new Error('short piece'))
        // A copy: the piece stays in memory for the other players.
        controller.enqueue(Uint8Array.from(piece.bytes.subarray(pos - pieceStart, until)))
        pos = pieceStart + until
      }
    })
    return new Response(body, {
      status: 206,
      headers: {
        'Content-Type': part.type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        ...cors
      }
    })
  } catch {
    // No internet, or yt-dlp failed: the player shows black. The row and the preview say why (see `checkStream`).
    return new Response(null, { status: 502, headers: cors })
  }
}

/** Check that a link can be played now (gets the addresses). Throws with a message for the operator. */
export async function checkStream(link: string, height: number): Promise<void> {
  await streamInfo(link, height)
}
