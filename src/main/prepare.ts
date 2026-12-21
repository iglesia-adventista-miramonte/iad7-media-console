import type { CacheState, ItemType, PageVideo, PlayFix } from '../shared/types'
import { cacheFile, mediaUrl } from './cache'
import { readTextFile } from './fileText'
import { renderPdfPages } from './pdfPages'
import { ensurePlayable } from './playCheck'
import { convertToPdf } from './pptx'
import { isPptx, slideShow } from './slideVideos'

/**
 * Make a file ready to show: copy it to the local cache, then (by type)
 * convert .pptx to PDF and make page pictures, or read the song text.
 * Every step reuses earlier results, so calling it again is fast.
 * Used by order items and by the shared folder (which prepares files early).
 */

export interface Prepared {
  localCopyPath: string
  url: string
  pageUrls?: string[]
  pageTexts?: string[]
  pageVideos?: PageVideo[]
  pageTimings?: (number | null)[]
  pageNotes?: string[]
  showLoops?: boolean
  stanzas?: string[]
  playFix?: PlayFix
}

export type PrepareState = Exclude<CacheState, 'ready' | 'error'>

/** Split song text into stanzas at empty lines. */
export function stanzas(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export async function prepareFile(
  path: string,
  type: ItemType,
  onState: (state: PrepareState, fraction?: number) => void
): Promise<Prepared> {
  onState('copying', 0)
  const cached = await cacheFile(path, (f) => onState('copying', f))
  if (type === 'song') {
    return { localCopyPath: cached, url: mediaUrl(cached), stanzas: stanzas(await readTextFile(cached)) }
  }
  if (type === 'slides') {
    // .pptx: convert to PDF first. Then make one picture per page.
    let pdf = cached
    if (!cached.toLowerCase().endsWith('.pdf')) {
      onState('converting')
      pdf = await convertToPdf(cached)
    }
    onState('rendering', 0)
    const pages = await renderPdfPages(pdf, (f) => onState('rendering', f))
    // PowerPoint: the PDF has only still pictures of the videos; get the videos too.
    if (isPptx(cached)) onState('converting')
    const show = isPptx(cached) ? await slideShow(cached, path, pages.pageUrls.length) : null
    return {
      localCopyPath: cached,
      url: pages.pageUrls[0],
      pageUrls: pages.pageUrls,
      pageTexts: pages.texts,
      // Also when there are none now, so videos or times from an older version of the file do not stay.
      pageVideos: show?.pageVideos.length ? show.pageVideos : undefined,
      pageTimings: show?.pageTimings.length ? show.pageTimings : undefined,
      // An empty list says "read, and there are none".
      pageNotes: show?.pageNotes,
      showLoops: show?.pageTimings.length ? show.loops : undefined
    }
  }
  if (type === 'video') {
    // Try it in the same player as the screens; make a playable copy only if it does not play.
    const playable = await ensurePlayable(cached, onState)
    // playFix also when there is none now, so an old note does not stay.
    return { localCopyPath: cached, url: mediaUrl(playable.file), playFix: playable.fix }
  }
  return { localCopyPath: cached, url: mediaUrl(cached) }
}
