import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PageVideo } from '../shared/types'
import { cacheDir, cacheFile, mediaUrl } from './cache'
import { ffmpegPath, streamAddresses } from './youtube'
import { extractZipEntry, readZipTexts } from './zip'

/**
 * Videos in PowerPoint files (SPEC 6, "Videos in PowerPoint"). The PDF of a
 * .pptx has only a still picture of each video. This module reads the slides
 * of the .pptx and finds:
 * - video files inside the .pptx: copied out to the media cache;
 * - video files linked from the .pptx: copied to the media cache;
 * - YouTube videos ("Online video"): played from YouTube like a YouTube
 *   "stream" item (SPEC 13).
 * Each video keeps its page and its place on the slide, so the screens can
 * play it over the slide picture, where PowerPoint shows it.
 * A video that cannot be found or read is left out: the slide still shows
 * its still picture.
 */

/** Picture height for YouTube videos on slides. */
const youtubeHeight = 1080

/** Video files that the screens (Chromium) can play. Other files are converted to MP4 with ffmpeg. */
const playable = new Set(['.mp4', '.m4v', '.mov', '.webm', '.ogv'])

interface Relationship {
  /** The last part of the type address, for example "notesSlide". */
  type: string
  target: string
  external: boolean
}

/** The attributes of one XML tag, by name. */
function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) out.set(m[1], decodeXml(m[2]))
  return out
}

function decodeXml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (all, hex?: string, dec?: string) => {
      const code = hex ? parseInt(hex, 16) : Number(dec)
      return code <= 0x10ffff ? String.fromCodePoint(code) : all
    })
    .replace(/&amp;/g, '&')
}

/** The relationships of one part (a .rels file), by id. */
function relationships(xml: string | undefined): Map<string, Relationship> {
  const out = new Map<string, Relationship>()
  for (const m of (xml ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const a = attributes(m[0])
    const id = a.get('Id')
    const target = a.get('Target')
    if (id && target) out.set(id, { type: (a.get('Type') ?? '').split('/').pop()!, target, external: a.get('TargetMode') === 'External' })
  }
  return out
}

/** The name of a part in the zip, from a target relative to the folder of another part. */
function partName(fromFolder: string, target: string): string {
  return target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(fromFolder, target))
}

/** "https://www.youtube.com/watch?v=…" for a YouTube link in any form (embed, short), or null. */
export function youtubeWatchLink(url: string): { link: string; start?: number } | null {
  const m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:.*&)?v=|v\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i)
  if (!m) return null
  const start = Number(url.match(/[?&#](?:start|t)=(\d+)/)?.[1])
  return { link: `https://www.youtube.com/watch?v=${m[1]}`, ...(start > 0 ? { start } : {}) }
}

/** One video found on a slide, before its file is ready. */
export interface FoundVideo {
  /** Index of the slide among all slides (0 = first), and among the slides that are not hidden. */
  slide: number
  shownSlide: number | null
  rect: PageVideo['rect']
  slideAspect: number
  /** Where the video is: a part in the zip, a link to a file, or a YouTube link. */
  where: { kind: 'embedded'; part: string } | { kind: 'linked'; target: string } | { kind: 'youtube'; link: string; start?: number }
}

/** The "advance after" time of one slide (PowerPoint: Transitions › After). */
export interface FoundTiming {
  slide: number
  shownSlide: number | null
  /** Seconds, or null when the slide waits for a click. */
  seconds: number | null
}

/** The speaker notes of one slide ('' = no notes). */
export interface FoundNotes {
  slide: number
  shownSlide: number | null
  text: string
}

/** The text a person typed in the notes of a slide, from its notesSlide XML. */
export function notesText(xml: string): string {
  // The notes page also has the slide picture, the date and the page number: only the "body" box is the notes.
  const body = (xml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) ?? []).find((sp) => /<p:ph\b[^>]*\btype="body"/.test(sp))
  if (!body) return ''
  return [...body.matchAll(/<a:p(?:\s[^>]*[^/])?>([\s\S]*?)<\/a:p>|<a:p\s*\/>/g)]
    .map((p) => [...(p[1] ?? '').matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b/g)].map((t) => (t[1] === undefined ? '\n' : decodeXml(t[1]))).join(''))
    .join('\n')
    .replace(/\v/g, '\n')
    .trim()
}

/**
 * Read the slides of a .pptx: the speaker notes, the videos, in slide order (only the first
 * video of each slide), the "advance after" time of each slide, whether the
 * show loops ("Loop continuously until Esc"), and the number of slides.
 */
export async function findSlideVideos(
  pptxPath: string
): Promise<{ videos: FoundVideo[]; slideCount: number; timings: FoundTiming[]; notes: FoundNotes[]; loops: boolean }> {
  const texts = await readZipTexts(
    pptxPath,
    (n) =>
      n === 'ppt/presentation.xml' ||
      n === 'ppt/presProps.xml' ||
      n === 'ppt/_rels/presentation.xml.rels' ||
      /^ppt\/notesSlides\/[^/]+\.xml$/.test(n) ||
      /^ppt\/slides\/(_rels\/)?slide\d+\.xml(\.rels)?$/.test(n)
  )
  const presentation = texts.get('ppt/presentation.xml') ?? ''
  const size = presentation.match(/<p:sldSz\b[^>]*>/)?.[0]
  const sizeAttrs = attributes(size ?? '')
  const slideWidth = Number(sizeAttrs.get('cx')) || 12192000
  const slideHeight = Number(sizeAttrs.get('cy')) || 6858000
  const presentationRels = relationships(texts.get('ppt/_rels/presentation.xml.rels'))

  // The slides in show order (the list in presentation.xml, not the file names).
  const slideParts: string[] = []
  for (const m of presentation.matchAll(/<p:sldId\b[^>]*>/g)) {
    const rel = presentationRels.get(attributes(m[0]).get('r:id') ?? '')
    if (rel) slideParts.push(partName('ppt', rel.target))
  }

  const found: FoundVideo[] = []
  const timings: FoundTiming[] = []
  const notes: FoundNotes[] = []
  let shown = 0
  slideParts.forEach((part, slide) => {
    const xml = texts.get(part) ?? ''
    const hidden = /<p:sld\b[^>]*\bshow="(0|false)"/.test(xml)
    const shownSlide = hidden ? null : shown++
    // <p:transition advTm="5000"> = go to the next slide after 5 s (the same
    // transition can be written twice, for old and new PowerPoint: the first is enough).
    const advance = xml.match(/<p:transition\b[^>]*\badvTm="(\d+)"/)?.[1]
    timings.push({ slide, shownSlide, seconds: advance === undefined ? null : Number(advance) / 1000 })
    const rels = relationships(texts.get(part.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels')))
    const notesRel = [...rels.values()].find((r) => r.type === 'notesSlide' && !r.external)
    notes.push({ slide, shownSlide, text: notesRel ? notesText(texts.get(partName('ppt/slides', notesRel.target)) ?? '') : '' })
    for (const pic of xml.match(/<p:pic>[\s\S]*?<\/p:pic>/g) ?? []) {
      const embedId = pic.match(/<p14:media\b[^>]*\br:embed="([^"]+)"/)?.[1]
      const linkId = pic.match(/<a:(?:videoFile|quickTimeFile)\b[^>]*\br:link="([^"]+)"/)?.[1]
      if (!embedId && !linkId) continue
      const off = attributes(pic.match(/<a:off\b[^>]*>/)?.[0] ?? '')
      const ext = attributes(pic.match(/<a:ext\b[^>]*\bcx="[^>]*>/)?.[0] ?? '')
      const rect = {
        x: (Number(off.get('x')) || 0) / slideWidth,
        y: (Number(off.get('y')) || 0) / slideHeight,
        width: (Number(ext.get('cx')) || slideWidth) / slideWidth,
        height: (Number(ext.get('cy')) || slideHeight) / slideHeight
      }
      const base = { slide, shownSlide, rect, slideAspect: slideWidth / slideHeight }
      const embedded = embedId ? rels.get(embedId) : undefined
      const linked = linkId ? rels.get(linkId) : undefined
      if (embedded && !embedded.external) {
        found.push({ ...base, where: { kind: 'embedded', part: partName('ppt/slides', embedded.target) } })
      } else if (linked && !linked.external) {
        found.push({ ...base, where: { kind: 'embedded', part: partName('ppt/slides', linked.target) } })
      } else if (linked) {
        const yt = /^https?:/i.test(linked.target) ? youtubeWatchLink(linked.target) : null
        if (yt) found.push({ ...base, where: { kind: 'youtube', ...yt } })
        else if (!/^https?:/i.test(linked.target)) found.push({ ...base, where: { kind: 'linked', target: linked.target } })
      } else {
        continue
      }
      break // One video per slide.
    }
  })
  const loops = /<p:showPr\b[^>]*\bloop="(1|true)"/.test(texts.get('ppt/presProps.xml') ?? '')
  return { videos: found, slideCount: slideParts.length, timings, notes, loops }
}

/** Convert a video that the screens cannot play to MP4 (H.264 and AAC). */
function convertToMp4(input: string, output: string): Promise<void> {
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return Promise.reject(new Error('ffmpeg is missing'))
  const tmp = `${output}.part.mp4`
  const args = ['-y', '-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp]
  return new Promise((done, fail) => {
    execFile(ffmpeg, args, { timeout: 30 * 60_000, windowsHide: true }, (err) => {
      if (err) return fail(err)
      import('node:fs/promises').then((fs) => fs.rename(tmp, output)).then(done, fail)
    })
  })
}

/** Make the file of a video ready in the media cache, and return its path. */
async function videoFile(video: FoundVideo, index: number, pptxCopy: string, pptxOriginal: string): Promise<string | null> {
  let file: string
  if (video.where.kind === 'embedded') {
    const name = basename(pptxCopy, extname(pptxCopy))
    file = join(cacheDir(), `${name}.video${index + 1}${extname(video.where.part).toLowerCase()}`)
    if (!existsSync(file) && !(await extractZipEntry(pptxCopy, video.where.part, file))) return null
  } else if (video.where.kind === 'linked') {
    const target = video.where.target
    const source = /^file:/i.test(target) ? fileURLToPath(target) : resolve(dirname(pptxOriginal), target)
    if (!existsSync(source)) return null
    file = await cacheFile(source, () => {})
  } else {
    return null
  }
  if (playable.has(extname(file).toLowerCase())) return file
  const mp4 = `${file}.mp4`
  if (!existsSync(mp4)) await convertToMp4(file, mp4)
  return mp4
}

/** What the app takes from the slides of a .pptx, besides the page pictures of its PDF. */
export interface SlideShowInfo {
  pageVideos: PageVideo[]
  /** Seconds until the next page, per page (null = waits for a click). Empty when no slide has a time. */
  pageTimings: (number | null)[]
  /** The speaker notes, per page ('' = none). Empty when no slide has notes. */
  pageNotes: string[]
  /** The show loops ("Loop continuously until Esc"). */
  loops: boolean
}

type SlidePlace = { slide: number; shownSlide: number | null }

/** The page of the PDF that shows a slide, or null (a hidden slide). */
function pageOfSlide(s: SlidePlace, slideCount: number, pageCount: number): number | null {
  const page = slideCount === pageCount ? s.slide : s.shownSlide
  return page === null || page >= pageCount ? null : page
}

function notesByPage(found: { notes: FoundNotes[]; slideCount: number }, pageCount: number): string[] {
  const out: string[] = Array.from({ length: pageCount }, () => '')
  for (const n of found.notes) {
    const page = pageOfSlide(n, found.slideCount, pageCount)
    if (page !== null) out[page] = n.text
  }
  return out.some(Boolean) ? out : []
}

/** PowerPoint files that are a zip of XML files (not the old .ppt). */
export function isPptx(path: string): boolean {
  return /\.(pptx|ppsx|pptm|ppsm)$/i.test(path)
}

/** Only the speaker notes, for a presentation that an older version of the app made ready without them. */
export async function slideNotes(pptxCopy: string, pageCount: number): Promise<string[]> {
  try {
    return notesByPage(await findSlideVideos(pptxCopy), pageCount)
  } catch (err) {
    console.warn('Could not read the notes of', pptxCopy, err)
    return []
  }
}

/**
 * The videos, the slide timings and the speaker notes of a .pptx, by page of its PDF.
 * `pageCount` is the number of pages of the PDF: hidden slides are usually
 * not in the PDF, but when the page count matches all slides, all slides are counted.
 */
export async function slideShow(pptxCopy: string, pptxOriginal: string, pageCount: number): Promise<SlideShowInfo> {
  let found: Awaited<ReturnType<typeof findSlideVideos>>
  try {
    found = await findSlideVideos(pptxCopy)
  } catch (err) {
    console.warn('Could not read the slides of', pptxOriginal, err)
    return { pageVideos: [], pageTimings: [], pageNotes: [], loops: false }
  }
  const pageOf = (s: SlidePlace) => pageOfSlide(s, found.slideCount, pageCount)

  const pageTimings: (number | null)[] = Array.from({ length: pageCount }, () => null)
  for (const t of found.timings) {
    const page = pageOf(t)
    if (page !== null) pageTimings[page] = t.seconds
  }

  const out: PageVideo[] = []
  for (const [i, video] of found.videos.entries()) {
    const page = pageOf(video)
    if (page === null) continue
    const base = { page, rect: video.rect, slideAspect: video.slideAspect }
    try {
      if (video.where.kind === 'youtube') {
        const addresses = streamAddresses(video.where.link, youtubeHeight)
        out.push({ ...base, source: 'youtube', url: addresses.video, audioUrl: addresses.audio, link: video.where.link, ...(video.where.start ? { start: video.where.start } : {}) })
        continue
      }
      const file = await videoFile(video, i, pptxCopy, pptxOriginal)
      if (file) out.push({ ...base, source: video.where.kind, url: mediaUrl(file) })
    } catch (err) {
      console.warn('Could not get a video of', pptxOriginal, err)
    }
  }
  return {
    pageVideos: out,
    pageTimings: pageTimings.some((t) => t !== null) ? pageTimings : [],
    pageNotes: notesByPage(found, pageCount),
    loops: found.loops
  }
}
