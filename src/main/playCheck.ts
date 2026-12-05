import { BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import type { PlayCheckResult, PlayFix } from '../shared/types'
import { mediaUrl } from './cache'
import { loadPage, preloadPath } from './pages'
import { mainStrings } from './strings'
import { ffmpegPath } from './youtube'

/**
 * Videos that do not play (SPEC 6, "Videos that do not play"). A file can be
 * an .mp4 and still have a picture or sound format that the screens
 * (Chromium) cannot play on this computer, for example HEVC (H.265) without
 * the Windows decoder, or Dolby (AC-3) sound.
 *
 * Each video in the media cache is tried once in a hidden window, with the
 * same player as the screens. Only when the picture or the sound does not
 * play, ffmpeg makes a playable copy (H.264 picture, AAC sound). When only the
 * sound does not play, the picture is copied as it is, which is fast.
 * The result is saved next to the cached file, so it is not tried again.
 */

/** What ffmpeg says about a file. */
interface Probe {
  /** For example "hevc Main 10". */
  video?: string
  audio?: string
  /** Seconds, or 0 when not known. */
  duration: number
}

/** The saved result of the check, next to the cached file. */
interface Saved {
  ok: boolean
  fix?: PlayFix
}

/** Read the formats of the picture and the sound with ffmpeg (ffmpeg with only an input prints them). */
function probe(ffmpeg: string, file: string): Promise<Probe> {
  return new Promise((done) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-i', file], { windowsHide: true })
    let text = ''
    p.stderr.on('data', (d: Buffer) => (text += d.toString()))
    p.on('error', () => done({ duration: 0 }))
    p.on('close', () => {
      // "Stream #0:0[0x1](und): Video: hevc (Main 10) (hvc1 / 0x31637668), yuv420p10le…"
      const stream = (kind: string) => {
        const m = text.match(new RegExp(`Stream #\\d+:\\d+[^:]*: ${kind}: ([^,\\n]+)`))
        // Keep the name and the profile; leave out the "(hvc1 / 0x…)" tag.
        return m
          ? m[1]
              .replace(/\s*\([^()]{1,8} \/ 0x[0-9a-f]+\)/i, '')
              .replace(/[()]/g, '')
              .trim()
          : undefined
      }
      const d = text.match(/Duration: (\d+):(\d+):([\d.]+)/)
      const duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0
      // A cover picture (attached_pic) in a music file is not a video.
      const video = /Video: [^\n]*\(attached pic\)/.test(text) ? undefined : stream('Video')
      done({ video, audio: stream('Audio'), duration })
    })
  })
}

// ---- The hidden test window ----

let win: BrowserWindow | null = null
let ready: Promise<void> | null = null
const waiting = new Map<number, (r: PlayCheckResult) => void>()
let nextId = 0
/** One check at a time (each one plays a video for a moment). */
let queue: Promise<unknown> = Promise.resolve()

ipcMain.on('check:result', (_e, id: number, r: PlayCheckResult) => {
  waiting.get(id)?.(r)
  waiting.delete(id)
})

function testWindow(): Promise<void> {
  if (win && !win.isDestroyed() && ready) return ready
  const w = new BrowserWindow({
    show: false,
    webPreferences: { preload: preloadPath(), sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  })
  win = w
  w.on('closed', () => {
    if (win === w) {
      win = null
      ready = null
    }
  })
  ready = new Promise((done) => w.webContents.once('did-finish-load', () => done()))
  loadPage(w, 'output', { mode: 'check' })
  return ready
}

/** Try a media:// address in the hidden window: does a picture come out, and is sound decoded? */
function tryInPlayer(url: string): Promise<PlayCheckResult> {
  const run = async (): Promise<PlayCheckResult> => {
    await testWindow()
    const id = ++nextId
    return new Promise((done) => {
      // The page gives up after 20 s; this is only in case the page itself is gone.
      const timer = setTimeout(() => {
        waiting.delete(id)
        done({ error: 'no answer from the test window' })
      }, 40_000)
      waiting.set(id, (r) => {
        clearTimeout(timer)
        done(r)
      })
      win?.webContents.send('check:run', id, url)
    })
  }
  const job = queue.then(run, run)
  queue = job.catch(() => undefined)
  return job
}

export function closePlayCheckWindow(): void {
  const w = win
  win = null
  ready = null
  if (w && !w.isDestroyed()) w.destroy()
}

// ---- Making a playable copy ----

/** Convert with ffmpeg; `onProgress` gets 0..1. */
function convert(ffmpeg: string, input: string, output: string, fix: PlayFix, duration: number, onProgress: (f: number) => void): Promise<void> {
  const tmp = `${output}.part.mp4`
  const video = fix.picture ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'] : ['-c:v', 'copy']
  const args = [
    '-y',
    '-hide_banner',
    '-nostats',
    '-progress',
    'pipe:1',
    '-i',
    input,
    // The first picture and the first sound only (some files have more tracks).
    '-map',
    '0:v:0?',
    '-map',
    '0:a:0?',
    ...video,
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    tmp
  ]
  return new Promise((done, fail) => {
    const p = spawn(ffmpeg, args, { windowsHide: true })
    let errors = ''
    p.stdout.on('data', (d: Buffer) => {
      const m = d.toString().match(/out_time_us=(\d+)/g)
      if (m && duration > 0) onProgress(Math.min(1, Number(m[m.length - 1].split('=')[1]) / 1e6 / duration))
    })
    p.stderr.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-2000)))
    p.on('error', fail)
    p.on('close', (code) => {
      if (code === 0) rename(tmp, output).then(done, fail)
      else {
        void rm(tmp, { force: true })
        const last = errors.trim().split('\n').pop() ?? ''
        fail(new Error(last || `ffmpeg ${code}`))
      }
    })
  })
}

/** The text for the row when a video does not play and no copy could be made. */
function reason(fix: PlayFix): string {
  const parts: string[] = []
  if (fix.picture) parts.push(mainStrings.pictureDoesNotPlay(fix.picture))
  if (fix.sound) parts.push(mainStrings.soundDoesNotPlay(fix.sound))
  if (fix.message) parts.push(`(${fix.message})`)
  return parts.join(' ')
}

/**
 * Make sure a video in the media cache plays on this computer. Returns the
 * file to play (the cached file, or a playable copy) and what was wrong.
 * Throws an error with the reason when it does not play and no copy could be made.
 */
export async function ensurePlayable(
  cached: string,
  onState: (state: 'checking' | 'converting', fraction?: number) => void
): Promise<{ file: string; fix?: PlayFix }> {
  const savedPath = `${cached}.check.json`
  const playable = `${cached}.playable.mp4`
  let saved: Saved | null = null
  try {
    saved = JSON.parse(readFileSync(savedPath, 'utf8')) as Saved
  } catch {
    // Not checked yet.
  }
  if (saved?.ok) return { file: cached }
  if (saved?.fix && existsSync(playable)) return { file: playable, fix: saved.fix }

  // Without ffmpeg there is no way to read the formats or to make a copy: play the file as it is.
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return { file: cached }

  onState('checking')
  const info = await probe(ffmpeg, cached)
  const r = await tryInPlayer(mediaUrl(cached))
  const fix: PlayFix = {}
  if (info.video && (r.error || !r.width || !r.frames)) fix.picture = info.video
  // The sound: no decoded bytes after playing a moment. (When the picture
  // does not play, the copy makes new sound anyway, so this is not needed then.)
  if (info.audio && !fix.picture && !r.error && r.audioBytes === 0) fix.sound = info.audio
  // The player failed but ffmpeg sees no picture: say what the player said.
  if (r.error && !info.video && !info.audio) throw new Error(mainStrings.mediaNotReadable(r.error))
  if (r.error) fix.message = r.error

  if (!fix.picture && !fix.sound) {
    writeFileSync(savedPath, JSON.stringify({ ok: true } satisfies Saved))
    return { file: cached }
  }

  onState('converting', 0)
  try {
    await convert(ffmpeg, cached, playable, fix, info.duration, (f) => onState('converting', f))
  } catch (err) {
    throw new Error(`${reason(fix)} ${mainStrings.copyFailed((err as Error).message)}`)
  }
  writeFileSync(savedPath, JSON.stringify({ ok: false, fix } satisfies Saved))
  return { file: playable, fix }
}
