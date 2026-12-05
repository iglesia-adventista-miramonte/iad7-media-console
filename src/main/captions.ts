import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Caption } from '../shared/types'
import { cacheDir } from './cache'
import { captionSource } from './youtube'

/**
 * Captions of YouTube videos that play from the internet (SPEC 13, "Picture
 * size and captions"). The pages load media://youtube/captions?track=…&link=…
 * and get the captions as JSON (`Caption[]`). The app shows them itself, over
 * the video, so they look the same on every screen and their size follows the
 * size of the video.
 *
 * The captions are read from YouTube once (WebVTT) and saved in the media
 * cache, so a screen that opens later, or the next service, does not need
 * YouTube for them.
 */

const loaded = new Map<string, Promise<Caption[]>>()

function savedPath(link: string, track: string): string {
  const name = createHash('sha1').update(`${link}\n${track}`).digest('hex').slice(0, 20)
  return join(cacheDir(), 'youtube-captions', `${name}.json`)
}

/** The captions of a track: from memory, from the media cache, or from YouTube. */
export function loadCaptions(link: string, track: string): Promise<Caption[]> {
  const key = `${track} ${link}`
  let pending = loaded.get(key)
  if (!pending) {
    pending = readOrFetch(link, track)
    // A failure is not kept: the next request tries again.
    pending.catch(() => loaded.get(key) === pending && loaded.delete(key))
    loaded.set(key, pending)
  }
  return pending
}

async function readOrFetch(link: string, track: string): Promise<Caption[]> {
  const file = savedPath(link, track)
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Caption[]
  } catch {
    // Not saved yet.
  }
  const get = async (fresh: boolean) => fetch(await captionSource(link, track, fresh))
  let res = await get(false)
  // The address stopped working: ask yt-dlp for new addresses, once.
  if (!res.ok) {
    void res.body?.cancel()
    res = await get(true)
  }
  if (!res.ok) throw new Error(`YouTube answered ${res.status}`)
  const captions = parseVtt(await res.text())
  mkdirSync(join(cacheDir(), 'youtube-captions'), { recursive: true })
  writeFileSync(file, JSON.stringify(captions))
  return captions
}

/** Answer media://youtube/captions?track=…&link=… */
export async function serveCaptions(request: Request, cors: Record<string, string>): Promise<Response> {
  const address = new URL(request.url)
  const link = address.searchParams.get('link')
  const track = address.searchParams.get('track')
  if (!link || !track) return new Response('Not found', { status: 404, headers: cors })
  try {
    const captions = await loadCaptions(link, track)
    return new Response(JSON.stringify(captions), { headers: { 'Content-Type': 'application/json', ...cors } })
  } catch {
    return new Response(null, { status: 502, headers: cors })
  }
}

/** "00:01:02.500" or "01:02.500" → seconds. */
function seconds(time: string): number {
  const parts = time.trim().split(':').map(Number)
  return parts.reduce((total, part) => total * 60 + part, 0)
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function plainText(line: string): string {
  return line
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        return Number.isFinite(code) ? String.fromCodePoint(code) : all
      }
      return entities[name.toLowerCase()] ?? all
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Read a WebVTT file into captions. YouTube's captions made from the speech
 * show two lines that move up: each line comes in a caption of a few
 * milliseconds and again in a long one with the next line. The short ones are
 * left out, and captions with the same text one after the other are joined,
 * so the lines change only when the text changes.
 */
export function parseVtt(text: string): Caption[] {
  const captions: Caption[] = []
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    const m = /^\s*([\d:.]+)\s+-->\s+([\d:.]+)/.exec(lines[at])
    if (!m) continue
    const start = seconds(m[1])
    const end = seconds(m[2])
    if (!(end - start >= 0.05)) continue
    const body = lines
      .slice(at + 1)
      .map(plainText)
      .filter(Boolean)
      .join('\n')
    if (!body) continue
    const last = captions[captions.length - 1]
    if (last && last.text === body && start - last.end < 0.5) last.end = Math.max(last.end, end)
    else captions.push({ start, end, text: body })
  }
  return captions.sort((a, b) => a.start - b.start)
}
