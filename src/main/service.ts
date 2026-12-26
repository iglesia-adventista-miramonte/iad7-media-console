import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { byFileName, itemType } from './fileTypes'
import { folderStatus, mediaFiles, openFolderIndex } from './folderIndex'
import { refLabel } from '../shared/bibleBooks'
import type {
  AddFilesResult,
  BibleRef,
  BibleScreen,
  ContentLayer,
  PageVideo,
  GroupConfig,
  GroupLive,
  HymnAudio,
  HymnBook,
  HymnChoice,
  LiveBlock,
  ItemSettings,
  ItemStatus,
  ItemType,
  Overlays,
  PlaybackInfo,
  ProgramPart,
  Service,
  ServiceItem,
  ServiceState,
  ShownTextStyle,
  Target,
  TextLayer,
  UndoKind,
  YoutubeRequest
} from '../shared/types'
import { sortedParts } from '../shared/program'
import { bibleDefaults, buildScreens, getChapter, listBibles } from './bible'
import { mediaUrl } from './cache'
import { refreshMedia } from './groups'
import { findHymn, hymnAudioUrl, hymnalState, prepareOldHymn } from './hymnal'
import { bibleOptions, shownStyle } from './textStyles'
import { prepareFile } from './prepare'
import { isPptx, slideNotes } from './slideVideos'
import { saveService } from './serviceStore'
import * as youtube from './youtube'
import { mainStrings } from './strings'

// The service order and the live state of each group. The main process owns
// this state; windows only show it and send commands.

let service: Service
/** Live state by group id. */
const live = new Map<string, GroupLive>()
const playback = new Map<number, PlaybackInfo>()
let target: Target = 'all'
const overlays: Overlays = { black: false, logo: false }
let take = 0
let seekId = 0
/** Timers for images with "next item after N s", by take. */
const autoNextTimers = new Map<number, NodeJS.Timeout>()
/** PowerPoint slide timings: the timer of the page shown now, by take. */
const pageTimers = new Map<number, NodeJS.Timeout>()

/**
 * The audio layer: an audio item from the order that plays now (one for all groups).
 * `hymn`: the music of a hymn. It stops when the slides of the hymn leave the screens.
 * `syncPage`: the slide that the time of the music asked for last.
 * `time`: the last time the music reported, in seconds.
 * `offset`: seconds added to the music time to find the slide. It is 0 while
 * the slides follow the music. When the operator changes the slide by hand,
 * the offset makes that slide start now, and the next slides follow after
 * their own times.
 */
let audioLayer: { itemId: string; take: number; hymn?: boolean; syncPage?: number; time?: number; offset?: number } | null = null
let audioHooks: {
  playItem: (itemId: string, title: string, url: string, volume: number) => void
  stopItem: () => void
  /** Jump to a time (seconds) in the audio item that plays now. */
  seekItem: (seconds: number) => void
  stopMusic: () => void
  orderEnded: () => void
} = { playItem: () => {}, stopItem: () => {}, seekItem: () => {}, stopMusic: () => {}, orderEnded: () => {} }

/** Earlier versions of the order, for "Undo" (newest last). The items are the same objects, not copies. */
const undoStack: { kind: UndoKind; items: ServiceItem[] }[] = []
const undoLimit = 30

/** Hotkey files: prepared items that are not in the order. */
const extraItems: ServiceItem[] = []
let onUsed: (path: string) => void = () => {}

export function connectUsage(callback: (path: string) => void): void {
  onUsed = callback
}

let getGroups: () => GroupConfig[] = () => []
let logoUrl: () => string | undefined = () => undefined
let notify: (outputsChanged: boolean) => void = () => {}
let saveTimer: NodeJS.Timeout | null = null

export function connectAudioHooks(hooks: typeof audioHooks): void {
  audioHooks = hooks
}

/** A video plays now in some group (for auto duck). Also a video on a PowerPoint slide. */
export function videoPlaying(): boolean {
  for (const g of live.values()) {
    const c = g.content
    const isVideo = c?.type === 'video' || (c?.type === 'slides' && !!pageVideoOf(c))
    if (c && isVideo && c.playing && !c.ended && (c.settings.volume ?? 1) > 0) return true
  }
  return false
}

/** The video on the page of the slides that shows now, if there is one (PowerPoint). */
export function pageVideoOf(c: ContentLayer): PageVideo | undefined {
  return c.type === 'slides' ? c.pageVideos?.find((v) => v.page === (c.page ?? 0)) : undefined
}

/**
 * The page of slides changed: its video (if any) starts from the beginning.
 * Old seek and end marks must not reach the new video, and the time of the
 * video of the old page is gone.
 */
function pageChanged(c: ContentLayer): void {
  c.playing = true
  c.ended = undefined
  c.seekTo = undefined
  c.seekId = undefined
  playback.delete(c.take)
}

/**
 * PowerPoint slide timings are used for this item (SPEC 6, "Slide timings"):
 * it has times, the operator did not turn them off, and did not choose
 * "Next page every N s" (that one wins). Hymns follow their music instead.
 */
function slideTimingsOn(item: ServiceItem): boolean {
  return (
    item.type === 'slides' &&
    !item.hymn &&
    !!item.pageTimings?.some((t) => t !== null) &&
    item.settings.slideTimings !== false &&
    !item.settings.autoAdvance
  )
}

/** After the last page: start again (the operator's "Repeat", or a PowerPoint show that loops). */
export function slidesLoop(item: ServiceItem): boolean {
  return !!item.settings.loop || (slideTimingsOn(item) && !!item.showLoops)
}

/** Start the timer of the page that one take shows now (or stop it when that page has no time). */
function schedulePageTimer(t: number): void {
  const old = pageTimers.get(t)
  if (old) clearTimeout(old)
  pageTimers.delete(t)
  const groupIds = groupsWithTake(t)
  const content = groupIds.length ? live.get(groupIds[0])!.content : null
  const item = content && findItem(content.itemId)
  if (!content || !item || !slideTimingsOn(item)) {
    for (const id of groupIds) live.get(id)!.content!.nextPageAt = undefined
    return
  }
  const page = content.page ?? 0
  const seconds = item.pageTimings?.[page] ?? null
  const count = item.pageUrls?.length ?? 1
  // No time on this page, or the last page of a show that does not loop: wait (as PowerPoint does).
  const waits = seconds === null || (page >= count - 1 && !slidesLoop(item))
  const at = waits ? undefined : Date.now() + seconds * 1000
  for (const id of groupIds) live.get(id)!.content!.nextPageAt = at
  if (waits) return
  pageTimers.set(
    t,
    setTimeout(() => {
      pageTimers.delete(t)
      stepTake(t, 1, 'idle')
    }, seconds * 1000)
  )
}

export function connectService(options: {
  groups: () => GroupConfig[]
  logoUrl: () => string | undefined
  onChange: (outputsChanged: boolean) => void
}): void {
  getGroups = options.groups
  logoUrl = options.logoUrl
  notify = options.onChange
}

/** Call after the outputs, groups, logo or idle files change. */
export function groupsChanged(): void {
  const ids = new Set(getGroups().map((g) => g.id))
  for (const id of [...live.keys()]) if (!ids.has(id)) clearGroups([id], true)
  if (target !== 'all' && !ids.has(target)) target = 'all'
  // A background file may be ready now.
  refreshTextStyles()
}

function changed(options: { save?: boolean; outputs?: boolean } = {}): void {
  if (options.save !== false) {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => saveService(service), 300)
  }
  notify(options.outputs !== false)
}

export function flushSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  if (service) saveService(service)
}

export function defaultSettings(type: ItemType): ItemSettings {
  if (type === 'video') return { autoDone: true, volume: 1, endAction: 'idle', fade: true, stopMusic: true, cues: [] }
  if (type === 'slides') return { autoDone: true, autoAdvance: null, loop: false }
  if (type === 'bible') return bibleDefaults()
  if (type === 'song') return { ...bibleDefaults(), refPosition: 'hide', versesPerScreen: 1, background: null }
  if (type === 'folder') return { autoDone: true }
  if (type === 'audio') return { autoDone: true, volume: 1 }
  if (type === 'countdown')
    return { autoDone: true, countdownMode: 'duration', countdownSeconds: 300, untilTime: '', textAbove: '', atZero: 'next', showOnStage: true }
  if (type === 'capture') return { autoDone: false, cropTop: 0, cropBottom: 0, cropLeft: 0, cropRight: 0 }
  return { autoDone: true, fit: 'fit', autoNext: null }
}

export function initService(loaded: Service): void {
  service = loaded
  for (const item of service.items) {
    // Services from steps 2 and 3 have no settings yet.
    item.settings = { ...defaultSettings(item.type), ...item.settings }
    // Nothing is live when the app starts.
    if (item.status === 'live') item.status = 'pending'
    if (item.settings.background) refreshMedia(item.settings.background)
    if (item.hymn) {
      applyHymn(item)
      continue
    }
    if (item.youtube) {
      restoreItem(item)
      continue
    }
    if (!needsFile(item)) continue
    if (item.type === 'folder') {
      openFolderIndex(item.path)
      if (item.child) restoreItem(item.child)
      continue
    }
    restoreItem(item)
  }
}

/** Bible, countdown, window capture and typed text items have no file to copy. */
function needsFile(item: ServiceItem): boolean {
  return item.type !== 'bible' && item.type !== 'countdown' && item.type !== 'capture' && !!item.path
}

/** Copy again if the app stopped during a copy, or the cache was cleared. */
function restoreItem(item: ServiceItem): void {
  item.settings = { ...defaultSettings(item.type), ...item.settings }
  if (item.status === 'live') item.status = 'pending'
  // A YouTube item that plays from the internet has no file: check the link again.
  if (item.youtube?.mode === 'stream') return startStream(item)
  // A YouTube item whose file is not there (the app closed during the download, or the file was deleted): download again.
  if (item.youtube && (!item.path || !existsSync(item.path))) return startDownload(item)
  const pagesMissing = item.type === 'slides' && !item.pageUrls?.length
  if (item.cache !== 'ready' || !item.localCopyPath || !existsSync(item.localCopyPath) || pagesMissing) startCopy(item)
  else if (item.type !== 'slides') item.url = mediaUrl(item.localCopyPath)
  // Made ready by a version of the app that did not read the speaker notes yet.
  else if (!item.pageNotes && isPptx(item.localCopyPath)) {
    void slideNotes(item.localCopyPath, item.pageUrls!.length).then((notes) => {
      item.pageNotes = notes
      changed({ outputs: false })
    })
  }
}

export function groupLive(groupId: string): GroupLive {
  return live.get(groupId) ?? { content: null, text: null }
}

export function getOverlays(): Overlays {
  return overlays
}

/** An item of the order, or the chosen file of a folder item. */
export function findItem(itemId: string): ServiceItem | undefined {
  for (const i of service.items) {
    if (i.id === itemId) return i
    if (i.child?.id === itemId) return i.child
  }
  return extraItems.find((i) => i.id === itemId)
}

/** Position in the order. The chosen file of a folder has the position of its folder. */
function orderIndex(itemId: string): number {
  return service.items.findIndex((i) => i.id === itemId || i.child?.id === itemId)
}

/** What goes live for an order item: the item itself, or the chosen file of a folder. */
function playable(item: ServiceItem): ServiceItem | undefined {
  return item.type === 'folder' ? item.child : item
}

/** Set the status of an item; a chosen file also sets its folder. */
function setStatus(itemId: string, status: ItemStatus): void {
  for (const i of service.items) {
    if (i.id === itemId) i.status = status
    if (i.child?.id === itemId) {
      i.child.status = status
      i.status = status
    }
  }
}

/** The service state without the stage and library parts (index.ts adds them). */
export function serviceState(): Omit<
  ServiceState,
  | 'stageTimer'
  | 'stageMessage'
  | 'messages'
  | 'programTemplate'
  | 'presets'
  | 'services'
  | 'library'
  | 'favorites'
  | 'textStyles'
  | 'bibleOptions'
  | 'screensHidden'
> {
  refreshFolders()
  const next = nextIndex()
  return {
    service,
    groups: getGroups().map((config) => ({ config, live: groupLive(config.id) })),
    target,
    playback: Object.fromEntries(playback),
    nextItemId: next >= 0 ? service.items[next].id : null,
    overlays,
    undo: undoStack.at(-1)?.kind ?? null,
    logoUrl: logoUrl(),
    bibles: listBibles(),
    bibleHistory: service.bibleHistory ?? []
  }
}

// ---- Adding and changing items ----

/** A dropped folder with more files than this becomes one searchable folder item. */
const folderItemThreshold = 30

/**
 * Add files. A small folder adds the files inside it, in file-name order. A big
 * folder, or a folder with media files in subfolders, becomes one folder item,
 * unless `asFiles` is set.
 */
export async function addFiles(paths: string[], asFiles = false): Promise<AddFilesResult> {
  // Files and folder items, in file-name order.
  const units: { path: string; folder: boolean }[] = []
  for (const p of [...paths].sort(byFileName)) {
    const info = await stat(p).catch(() => null)
    if (!info) continue
    if (info.isDirectory()) {
      const entries = await readdir(p, { withFileTypes: true })
      const inside = entries.filter((e) => e.isFile()).map((e) => join(p, e.name)).sort(byFileName)
      // A big folder (the hymnal) is one item with search; a small folder adds its files.
      const big = inside.filter((f) => itemType(f)).length > folderItemThreshold
      if (!asFiles && (big || (await mediaFiles(p)).some((f) => f.includes('/')))) units.push({ path: p, folder: true })
      else units.push(...inside.map((f) => ({ path: f, folder: false })))
    } else {
      units.push({ path: p, folder: false })
    }
  }

  const result: AddFilesResult = { added: 0, skipped: [] }
  if (units.length) saveUndo('add')
  for (const { path, folder } of units) {
    if (folder) {
      addFolder(path, false)
      result.added++
      continue
    }
    const type = itemType(path)
    if (!type) {
      result.skipped.push(basename(path))
      continue
    }
    const item: ServiceItem = {
      id: randomUUID(),
      type,
      title: basename(path, extname(path)),
      path,
      cache: 'copying',
      cacheProgress: 0,
      status: 'pending',
      settings: defaultSettings(type)
    }
    service.items.push(item)
    startCopy(item)
    result.added++
  }
  changed()
  return result
}

/** A folder as one item: pick one file from it with a search (SPEC 5.2). */
export function addFolder(folder: string, undo = true): void {
  if (undo) saveUndo('add')
  service.items.push({
    id: randomUUID(),
    type: 'folder',
    title: basename(folder),
    path: folder,
    cache: 'ready',
    status: 'pending',
    settings: defaultSettings('folder')
  })
  openFolderIndex(folder)
  changed()
}

/** Choose the file of a folder item. It is copied (and converted) like any other item. */
export function chooseInFolder(itemId: string, path: string): void {
  const folder = findItem(itemId)
  const type = itemType(path)
  if (!folder || folder.type !== 'folder' || !type || type === 'folder') return
  if (folder.folderChoice === path) return
  const child: ServiceItem = {
    id: randomUUID(),
    type,
    title: basename(path, extname(path)),
    path,
    cache: 'copying',
    cacheProgress: 0,
    status: 'pending',
    settings: defaultSettings(type)
  }
  folder.folderChoice = path
  folder.child = child
  folder.status = 'pending'
  startCopy(child)
  changed()
}

/** Folder counts and index progress, for the order list. */
function refreshFolders(): void {
  for (const item of service.items) if (item.type === 'folder') item.folder = folderStatus(item.path)
}


function startCopy(item: ServiceItem): void {
  item.cache = 'copying'
  item.cacheProgress = 0
  item.cacheError = undefined
  item.url = undefined
  prepareFile(item.path, item.type, (state, fraction) => {
    item.cache = state
    item.cacheProgress = fraction
    changed({ save: false, outputs: false })
  })
    .then((p) => {
      Object.assign(item, p)
      item.cache = 'ready'
      item.cacheProgress = undefined
      changed()
    })
    .catch((err: Error) => {
      item.cache = 'error'
      item.cacheProgress = undefined
      item.cacheError = err.message
      changed()
    })
}

export function retryCopy(itemId: string): void {
  const item = findItem(itemId)
  if (item?.hymn) applyHymn(item)
  else if (item?.youtube?.mode === 'stream' && item.cache === 'error') startStream(item)
  else if (item?.youtube && item.cache === 'error' && (!item.path || !existsSync(item.path))) startDownload(item)
  else if (item && item.cache === 'error') startCopy(item)
  changed()
}

// ---- YouTube ----

/** Downloads that run now, by item id. */
const downloads = new Map<string, youtube.DownloadJob>()

/**
 * Add a YouTube video or song to the order. It downloads now; the row shows
 * the progress. A "stream" video is not downloaded: it plays from YouTube.
 */
export function addYoutube(request: YoutubeRequest): string {
  saveUndo('add')
  const type = request.mode === 'audio' ? 'audio' : 'video'
  const stream = request.mode === 'stream'
  const item: ServiceItem = {
    id: randomUUID(),
    type,
    title: request.title.trim() || 'YouTube',
    path: '',
    cache: 'downloading',
    cacheProgress: 0,
    status: 'pending',
    duration: request.duration || undefined,
    settings: defaultSettings(type),
    youtube: { url: request.url, mode: request.mode, height: request.height, folder: stream ? '' : request.folder }
  }
  service.items.push(item)
  if (stream) startStream(item)
  else startDownload(item)
  changed()
  return item.id
}

/**
 * A YouTube video that plays from the internet (SPEC 13): get its addresses
 * now, so a problem (no internet, a private video) shows in the row before
 * the service. The screens load the media:// addresses; the main process gets
 * new addresses from YouTube when the old ones get too old.
 */
function startStream(item: ServiceItem): void {
  const source = item.youtube
  if (!source) return
  item.path = ''
  item.localCopyPath = undefined
  item.cache = 'downloading'
  item.cacheProgress = undefined
  item.cacheError = undefined
  item.url = undefined
  item.audioUrl = undefined
  youtube
    .checkStream(source.url, source.height)
    .then(() => {
      // The item may have been removed or changed in the meantime.
      if (item.youtube !== source) return
      const addresses = youtube.streamAddresses(source.url, source.height)
      item.url = addresses.video
      item.audioUrl = addresses.audio
      item.cache = 'ready'
    })
    .catch((err: Error) => {
      if (item.youtube !== source) return
      item.cache = 'error'
      item.cacheError = err.message
    })
    .finally(() => changed())
}

/** Download the file of a YouTube item, then copy it to the media cache like any other file. */
function startDownload(item: ServiceItem): void {
  if (!item.youtube || downloads.has(item.id)) return
  item.path = ''
  item.cache = 'downloading'
  item.cacheProgress = 0
  item.cacheError = undefined
  item.url = undefined
  const job = youtube.download(item.youtube, (state, fraction) => {
    item.cache = state
    item.cacheProgress = fraction
    changed({ save: false, outputs: false })
  })
  downloads.set(item.id, job)
  job.done
    .then((file) => {
      item.path = file
      startCopy(item)
    })
    .catch((err: Error) => {
      item.cache = 'error'
      item.cacheProgress = undefined
      item.cacheError = err.message
    })
    .finally(() => {
      downloads.delete(item.id)
      changed()
    })
}

/** Stop the downloads of items that are not in the order any more. */
function stopRemovedDownloads(): void {
  const ids = new Set(service.items.map((i) => i.id))
  for (const [id, job] of downloads) {
    if (ids.has(id)) continue
    job.cancel()
    downloads.delete(id)
  }
}

/** Items that came back with Undo: a download that was stopped starts again. */
function resumeDownloads(): void {
  for (const item of service.items) {
    if (item.youtube && item.youtube.mode !== 'stream' && !item.path && !downloads.has(item.id)) startDownload(item)
  }
}

// ---- Window capture ----

/** A window of another program (a browser, for example) as an item. */
export function addCapture(source: { id: string; name: string }): string {
  saveUndo('add')
  const item: ServiceItem = {
    id: randomUUID(),
    type: 'capture',
    title: source.name.trim() || 'Window',
    path: '',
    cache: 'ready',
    status: 'pending',
    settings: { ...defaultSettings('capture'), captureId: source.id, captureName: source.name }
  }
  service.items.push(item)
  changed()
  return item.id
}

export function removeItem(itemId: string): LiveBlock {
  if (orderIndex(itemId) < 0) return null
  // The item on the screens stays: removing it would take it off the screens.
  if (showsNow(itemId)) return 'live'
  saveUndo('remove')
  clearGroups(groupsShowing(itemId), false, 'both')
  service.items = service.items.filter((i) => i.id !== itemId)
  stopRemovedDownloads()
  changed()
  return null
}

/** Mark every done item as not done again. The live item stays live. */
export function resetProgress(): void {
  let any = false
  for (const item of service.items) {
    if (item.status !== 'done') continue
    item.status = 'pending'
    any = true
  }
  if (any) changed()
}

export function moveItem(itemId: string, toIndex: number): void {
  const from = service.items.findIndex((i) => i.id === itemId)
  if (from < 0 || from === toIndex) return
  saveUndo('move')
  const [item] = service.items.splice(from, 1)
  service.items.splice(Math.max(0, Math.min(toIndex, service.items.length)), 0, item)
  changed()
}

export function setItemStatus(itemId: string, status: ItemStatus): void {
  const item = findItem(itemId)
  if (!item) return
  if (status === 'live') return goLive(itemId)
  clearGroups(groupsShowing(itemId), false, 'both')
  item.status = status
  changed()
}

export function updateItem(
  itemId: string,
  change: { title?: string; notes?: string; settings?: Partial<ItemSettings>; width?: number; height?: number; stanzas?: string[] }
): void {
  const item = findItem(itemId)
  if (!item) return
  if (change.title?.trim()) item.title = change.title.trim()
  if (change.stanzas && item.type === 'song') {
    item.stanzas = cleanStanzas(change.stanzas)
    // A song that is live shows the new text at once, at the same screen.
    for (const g of live.values()) {
      if (g.text?.itemId !== itemId) continue
      g.text.screens = songScreens(item)
      g.text.index = Math.min(g.text.index, Math.max(0, g.text.screens.length - 1))
    }
  }
  if (change.notes !== undefined) item.notes = change.notes
  if (change.width) item.width = change.width
  if (change.height) item.height = change.height
  if (change.settings) {
    item.settings = { ...item.settings, ...change.settings }
    // Groups that show the item use the new settings at once.
    for (const g of live.values()) if (g.content?.itemId === itemId) g.content.settings = item.settings
    // PowerPoint slide timings turned on or off while the slides are live: start or stop the timer now.
    if (item.type === 'slides') {
      const takes = new Set([...live.values()].filter((g) => g.content?.itemId === itemId).map((g) => g.content!.take))
      for (const t of takes) schedulePageTimer(t)
    }
    // Bible text: make the screens again with the new settings, at the same verse.
    for (const g of live.values()) {
      if (g.text?.itemId !== itemId) continue
      if (!item.bible) {
        g.text.settings = item.settings
        continue
      }
      const verse = g.text.screens[g.text.index]?.verse
      g.text.settings = item.settings
      g.text.screens = buildScreens(item.bible, item.settings)
      g.text.index = Math.max(0, g.text.screens.findIndex((s) => s.verse === verse))
    }
    for (const g of live.values()) if (g.text?.itemId === itemId) g.text.style = textStyleOf(itemId)
  }
  changed({ outputs: !!change.settings || !!change.stanzas })
}

export function setDuration(itemId: string, seconds: number): void {
  const item = findItem(itemId)
  if (!item || !Number.isFinite(seconds) || item.duration === seconds) return
  item.duration = seconds
  changed({ outputs: false })
}

// ---- Live ----

export function isReady(item: ServiceItem): boolean {
  if (item.type === 'countdown') return true
  if (item.type === 'capture') return !!item.settings.captureId
  if (item.type === 'folder') return !!item.child && isReady(item.child)
  if (item.type === 'song') return item.cache === 'ready' && !!item.stanzas?.length
  if (item.type === 'bible') return !!item.bible && listBibles().some((b) => b.id === item.bible!.bibleId)
  if (item.type === 'slides' && !item.pageUrls?.length) return false
  return item.cache === 'ready' && !!item.url
}

function liveItemIds(): Set<string> {
  const ids = new Set<string>()
  for (const g of live.values()) {
    if (g.content) ids.add(g.content.itemId)
    if (g.text?.itemId) ids.add(g.text.itemId)
  }
  if (audioLayer) ids.add(audioLayer.itemId)
  return ids
}

function groupsShowing(itemId: string): string[] {
  return [...live].filter(([, g]) => g.content?.itemId === itemId || g.text?.itemId === itemId).map(([id]) => id)
}

/** Items that were live and are not live in any group now get "done" (or "pending"). */
function updateStatuses(before: Set<string>, markDone: boolean): void {
  // The music of a hymn stops when its slides are not on any screen.
  if (audioLayer?.hymn && groupsShowing(audioLayer.itemId).length === 0) {
    audioLayer = null
    audioHooks.stopItem()
  }
  const now = liveItemIds()
  for (const id of now) setStatus(id, 'live')
  for (const id of before) {
    const item = findItem(id)
    if (item && !now.has(id)) setStatus(id, markDone && item.settings.autoDone ? 'done' : 'pending')
  }
  // Forget playback of takes that no group shows.
  const takes = new Set([...live.values()].flatMap((g) => [g.content?.take, g.text?.take]))
  for (const t of [...playback.keys()]) if (!takes.has(t)) playback.delete(t)
  for (const [t, timer] of autoNextTimers) {
    if (takes.has(t)) continue
    clearTimeout(timer)
    autoNextTimers.delete(t)
  }
  for (const [t, timer] of pageTimers) {
    if (takes.has(t)) continue
    clearTimeout(timer)
    pageTimers.delete(t)
  }
}

export function targetGroupIds(t: Target = target): string[] {
  const groups = getGroups()
  if (t !== 'all') return groups.filter((g) => g.id === t).map((g) => g.id)
  // "All" means the groups that have screens (or all groups, if none has one yet).
  const withScreens = groups.filter((g) => g.outputIds.length > 0)
  return (withScreens.length ? withScreens : groups).map((g) => g.id)
}

/**
 * The group that "Next" and "Previous" follow: the target group, or, for
 * "all", the first group that shows something.
 */
function referenceLive(): GroupLive | undefined {
  const ids = targetGroupIds()
  const showing = ids.find((id) => currentItemId(groupLive(id)))
  return groupLive(showing ?? ids[0] ?? '')
}

/** The order item a group shows: the one that went live last (content or text layer). */
function currentItemId(g: GroupLive): string | null {
  const text = g.text?.itemId ? g.text : null
  if (g.content && (!text || g.content.take > text.take)) return g.content.itemId
  return text?.itemId ?? null
}

function liveIndex(): number {
  const g = referenceLive()
  let id = g ? currentItemId(g) : null
  // An audio item that went live after the screens' item is the current item.
  if (audioLayer) {
    const takes = g ? [g.content?.take ?? 0, g.text?.itemId ? g.text.take : 0] : [0]
    if (!id || audioLayer.take > Math.max(...takes)) id = audioLayer.itemId
  }
  return id ? orderIndex(id) : -1
}

/**
 * The item that "Next" makes live: the item after the live one, or,
 * when nothing is live, the first pending item. Items that are not copied yet are skipped.
 */
function nextIndex(): number {
  const current = liveIndex()
  const items = service.items
  for (let i = current >= 0 ? current + 1 : 0; i < items.length; i++) {
    if (!isReady(items[i])) continue
    if (current >= 0 || items[i].status === 'pending') return i
  }
  return -1
}

export function setTarget(t: Target): void {
  target = t === 'all' || getGroups().some((g) => g.id === t) ? t : 'all'
  changed({ save: false, outputs: false })
}

export function goLive(itemId: string, t?: Target, page = 0): void {
  goLiveIn(targetGroupIds(t), itemId, page)
}

function goLiveIn(groupIds: string[], itemId: string, page = 0): void {
  const found = findItem(itemId)
  const item = found && playable(found)
  if (!item || !isReady(item) || groupIds.length === 0) return
  if (item.path) onUsed(item.path)
  if (!service.startedAt) service.startedAt = Date.now()
  if (item.type === 'bible') return showText(groupIds, item.id, buildScreens(item.bible!, item.settings), item.settings, item.title, item.bible)
  if (item.type === 'song') return showText(groupIds, item.id, songScreens(item), item.settings, item.title)
  if (item.type === 'audio') return playAudioItem(item)
  if (item.type === 'countdown') return showCountdown(groupIds, item)
  if (item.type === 'video' && item.settings.stopMusic) audioHooks.stopMusic()
  const before = liveItemIds()
  const t = ++take
  for (const id of groupIds) {
    const g = groupLive(id)
    live.set(id, {
      ...g,
      // New content replaces Bible text from the order, and full-screen text.
      text: g.text && (g.text.itemId || g.text.settings.mode !== 'lower') ? null : g.text,
      content: {
        itemId: item.id,
        type: item.type,
        title: item.title,
        url: item.url ?? '',
        ...(item.audioUrl ? { audioUrl: item.audioUrl } : {}),
        ...(item.youtube?.mode === 'stream' ? { youtubeLink: item.youtube.url } : {}),
        settings: item.settings,
        take: t,
        playing: true,
        ...(item.type === 'slides'
          ? { page: clampPage(item, page), pageUrls: item.pageUrls, ...(item.pageVideos ? { pageVideos: item.pageVideos } : {}) }
          : {})
      }
    })
  }
  if (item.hymn) startHymnAudio(item, t, clampPage(item, page))
  updateStatuses(before, true)
  if (item.type === 'image' && item.settings.autoNext) {
    autoNextTimers.set(t, setTimeout(() => advanceFrom(t), item.settings.autoNext * 1000))
  }
  if (item.type === 'slides' && item.settings.autoAdvance) {
    autoNextTimers.set(t, setInterval(() => stepTake(t, 1), item.settings.autoAdvance * 1000))
  }
  if (item.type === 'slides') schedulePageTimer(t)
  changed()
}

function clampPage(item: ServiceItem, page: number): number {
  return Math.max(0, Math.min(page, (item.pageUrls?.length ?? 1) - 1))
}

/**
 * Move the slides of one take forward or back. After the last page: start
 * again (loop), or do the `atEnd` action. Before the first page: stay.
 * A person pressing a key uses 'idle', so a clicker can never start the next
 * item (a song, for example). Only the auto-advance timer uses 'next'.
 */
function stepTake(t: number, delta: number, atEnd: 'next' | 'idle' = 'next'): void {
  const groupIds = groupsWithTake(t)
  const content = groupIds.length ? live.get(groupIds[0])!.content : null
  const item = content && findItem(content.itemId)
  if (!content || !item || content.type !== 'slides') return
  const count = item.pageUrls?.length ?? 1
  let page = (content.page ?? 0) + delta
  if (page >= count) {
    // A key press after the last slide of a hymn does nothing: the last slide
    // stays while the people sing. Esc or the next item takes it off.
    if (item.hymn && !item.settings.loop && atEnd === 'idle') return
    if (!slidesLoop(item)) return atEnd === 'next' ? advanceFrom(t) : clearGroups(groupIds, true, 'content')
    page = 0
  }
  page = Math.max(0, page)
  for (const id of groupIds) {
    const c = live.get(id)!.content!
    if (c.page !== page) pageChanged(c)
    c.page = page
  }
  schedulePageTimer(t)
  if (item.hymn) hymnPageByHand(item, page)
  changed({ save: false })
}

/** A message (name and role, a notice) has no pages: ← → keep changing the slides under it. */
export function textSteps(text: TextLayer): boolean {
  return !!text.itemId || !!text.ref || text.screens.length > 1
}

/** ← → keys: change the Bible screen, or the page of the slides, live in the target. */
export function pageStep(delta: number): void {
  const textTakes = new Set(
    targetGroupIds()
      .map((id) => groupLive(id).text)
      .filter((t) => t && textSteps(t))
      .map((t) => t!.take)
  )
  if (textTakes.size) {
    for (const t of textTakes) stepText(t, delta)
    return
  }
  const takes = new Set(
    targetGroupIds()
      .map((id) => groupLive(id).content)
      .filter((c) => c?.type === 'slides')
      .map((c) => c!.take)
  )
  for (const t of takes) stepTake(t, delta, 'idle')
}

/** Show one page. If the slides are not live in the target, they go live at that page. */
export function showPage(itemId: string, page: number): void {
  const item = findItem(itemId)
  if (!item) return
  const ids = targetGroupIds().filter((id) => groupLive(id).content?.itemId === itemId)
  if (ids.length === 0) return goLive(itemId, undefined, page)
  for (const id of ids) {
    const c = live.get(id)!.content!
    const to = clampPage(item, page)
    if (c.page !== to) pageChanged(c)
    c.page = to
  }
  for (const t of new Set(ids.map((id) => live.get(id)!.content!.take))) schedulePageTimer(t)
  // A hymn with music: the music jumps to the start of this slide.
  if (item.hymn && audioLayer?.hymn && audioLayer.itemId === item.id) seekHymnTo(item, clampPage(item, page))
  changed({ save: false })
}

function groupsWithTake(t: number): string[] {
  return [...live].filter(([, g]) => g.content?.take === t).map(([id]) => id)
}

function groupsWithTextTake(t: number): string[] {
  return [...live].filter(([, g]) => g.text?.take === t).map(([id]) => id)
}

/** The groups that show this take go to the item after it (or to idle after the last item). */
function advanceFrom(t: number): void {
  let groupIds = groupsWithTake(t)
  let itemId = groupIds.length ? live.get(groupIds[0])!.content!.itemId : null
  if (!itemId) {
    groupIds = groupsWithTextTake(t)
    itemId = groupIds.length ? live.get(groupIds[0])!.text!.itemId : null
  }
  if (!itemId) return
  const items = service.items
  const from = orderIndex(itemId)
  const nextItem = items.slice(from + 1).find(isReady)
  if (nextItem) goLiveIn(groupIds, nextItem.id)
  else {
    clearGroups(groupIds, true, 'both')
    audioHooks.orderEnded()
  }
}

export function next(): void {
  const i = nextIndex()
  if (i >= 0) goLive(service.items[i].id)
  else {
    // The last item ended: go to idle.
    clearGroups(targetGroupIds(), true, 'both')
    audioHooks.orderEnded()
  }
}

export function previous(): void {
  const items = service.items
  const current = liveIndex()
  const nextI = nextIndex()
  const anchor = current >= 0 ? current : nextI >= 0 ? nextI : items.length
  for (let i = anchor - 1; i >= 0; i--) {
    if (isReady(items[i])) return goLive(items[i].id)
  }
}

/** Remove a layer in these groups. With nothing left, a group shows its idle screen. */
function clearGroups(groupIds: string[], markDone: boolean, layer: 'content' | 'text' | 'both' = 'content'): void {
  const before = liveItemIds()
  let any = false
  for (const id of groupIds) {
    const g = live.get(id)
    if (!g) continue
    const content = layer === 'text' ? g.content : null
    const text = layer === 'content' ? g.text : null
    if (content !== g.content || text !== g.text) {
      live.set(id, { content, text })
      any = true
    }
  }
  if (!any) return
  updateStatuses(before, markDone)
  changed()
}

/** Esc: clear the target (content and text), or the content of one group. */
export function clear(groupId?: string): void {
  if (groupId) clearGroups([groupId], true, 'content')
  else clearGroups(targetGroupIds(), true, 'both')
}

// ---- Countdown ----

/** When a countdown reaches 0:00 (ms): a duration from now, or the next time the clock shows HH:MM. */
function countdownEnd(s: ItemSettings): number {
  if (s.countdownMode === 'until' && /^\d{1,2}:\d{2}$/.test(s.untilTime ?? '')) {
    const [h, m] = s.untilTime!.split(':').map(Number)
    const end = new Date()
    end.setHours(h, m, 0, 0)
    if (end.getTime() <= Date.now()) end.setDate(end.getDate() + 1)
    return end.getTime()
  }
  return Date.now() + (s.countdownSeconds ?? 300) * 1000
}

function showCountdown(groupIds: string[], item: ServiceItem): void {
  const before = liveItemIds()
  const t = ++take
  const endsAt = countdownEnd(item.settings)
  for (const id of groupIds) {
    const g = groupLive(id)
    live.set(id, {
      text: g.text && g.text.settings.mode === 'lower' && !g.text.itemId ? g.text : null,
      content: { itemId: item.id, type: 'countdown', url: '', settings: item.settings, take: t, playing: true, endsAt }
    })
  }
  updateStatuses(before, true)
  // At 0:00: go to the next item, or show the logo, or stay at 0:00.
  autoNextTimers.set(
    t,
    setTimeout(() => {
      const ids = groupsWithTake(t)
      if (ids.length === 0) return
      if (item.settings.atZero === 'next') return advanceFrom(t)
      for (const id of ids) live.get(id)!.content!.ended = true
      if (item.settings.autoDone) setStatus(item.id, 'done')
      changed({ save: false })
    }, Math.max(0, endsAt - Date.now()))
  )
  changed()
}

export function addCountdown(): void {
  saveUndo('add')
  service.items.push({
    id: randomUUID(),
    type: 'countdown',
    title: mainStrings.newCountdown,
    path: '',
    cache: 'ready',
    status: 'pending',
    settings: defaultSettings('countdown')
  })
  changed()
}

// ---- Services ----

/**
 * Something is on the screens now (a picture, video, slide, text or countdown
 * in any group), or an audio item of the order plays. Actions that would stop
 * it (a new service, opening another service, an update restart) are not done.
 * Black and the logo do not count: they are not stopped by those actions.
 */
export function isLive(): boolean {
  for (const g of live.values()) if (g.content || g.text) return true
  return audioLayer !== null
}

/** The item (or the chosen file of this folder item) is on the screens, or plays as audio. */
function showsNow(itemId: string): boolean {
  const item = service.items.find((i) => i.id === itemId)
  const ids = [itemId, item?.child?.id].filter(Boolean)
  return ids.some((id) => groupsShowing(id!).length > 0 || audioLayer?.itemId === id)
}

/** Stop everything that is live (when the service changes). Screens show their idle screen. */
function clearAllLive(): void {
  for (const id of [...live.keys()]) live.set(id, { content: null, text: null })
  if (audioLayer) audioHooks.stopItem()
  audioLayer = null
  playback.clear()
  for (const timer of autoNextTimers.values()) clearTimeout(timer)
  autoNextTimers.clear()
  for (const timer of pageTimers.values()) clearTimeout(timer)
  pageTimers.clear()
}

/** Open another service (a new one, or a past one). */
export function switchService(next: Service): void {
  flushSave()
  clearAllLive()
  for (const job of downloads.values()) job.cancel()
  downloads.clear()
  undoStack.length = 0
  initService(next)
  // Save at once, so the new service is in the list of services.
  saveService(service)
  changed()
}

export function currentServiceId(): string {
  return service.id
}

export function renameService(name: string): void {
  if (!name.trim()) return
  service.name = name.trim()
  changed()
}

// ---- Program (parts of the service by clock time) ----

export function program(): ProgramPart[] {
  return service.program ?? []
}

export function setProgram(parts: ProgramPart[]): void {
  service.program = sortedParts(parts.map((p) => ({ ...p, title: p.title.trim(), who: p.who?.trim() || undefined })))
  changed()
}

/** A copy of an item to use again: "not done"; a folder keeps the folder, not the chosen file (SPEC 5.2). */
export function freshItem(old: ServiceItem): ServiceItem {
  return {
    ...structuredClone(old),
    id: randomUUID(),
    status: 'pending',
    child: undefined,
    folderChoice: undefined,
    cacheProgress: undefined
  }
}

/** A clean copy of this order, to save in a preset. */
export function orderSnapshot(): ServiceItem[] {
  return service.items.map(freshItem)
}

/** The preset this service was started from or last saved to, if any. */
export function presetId(): string | undefined {
  return service.presetId
}

/** Remember the preset of this service, so "Save" writes to it. */
export function setPresetId(id: string): void {
  service.presetId = id
  changed()
}

/** Copy items of a past service to the end of this one. */
export function copyOrder(from: Service): void {
  if (from.items.length) saveUndo('copy')
  for (const old of from.items) {
    const item = freshItem(old)
    service.items.push(item)
    if (item.hymn) applyHymn(item)
    else if (item.type === 'folder') openFolderIndex(item.path)
    else if (needsFile(item) || item.youtube) restoreItem(item)
  }
  changed()
}

// ---- Hotkeys ----

/** A hotkey file: prepared now (copied, converted), so one press shows it at once. */
export function prepareExtra(path: string): ServiceItem | null {
  const known = extraItems.find((i) => i.path === path)
  if (known) return known
  const type = itemType(path)
  if (!type || type === 'folder') return null
  const item: ServiceItem = {
    id: randomUUID(),
    type,
    title: basename(path, extname(path)),
    path,
    cache: 'copying',
    status: 'pending',
    settings: { ...defaultSettings(type), autoDone: false }
  }
  extraItems.push(item)
  startCopy(item)
  return item
}

/** Hotkey: a file goes live now on the target (it is not added to the order). */
export function goLiveFile(path: string): void {
  const item = prepareExtra(path)
  if (item) goLive(item.id)
}

/** Hotkey: a countdown of N seconds goes live now on the target. */
export function goLiveCountdown(seconds: number, title: string): void {
  let item = extraItems.find((i) => i.type === 'countdown' && i.settings.countdownSeconds === seconds)
  if (!item) {
    item = {
      id: randomUUID(),
      type: 'countdown',
      title,
      path: '',
      cache: 'ready',
      status: 'pending',
      settings: { ...defaultSettings('countdown'), countdownSeconds: seconds, atZero: 'stay', autoDone: false }
    }
    extraItems.push(item)
  }
  goLive(item.id)
}

// ---- Hymnal ----
// A hymn is a slides item: its pages are the pictures in the hymnal folder
// (not copied to the cache). Its music plays on the audio layer.

/** Set the pictures of a hymn item from the hymnal folder. The hymn may be missing (folder moved or empty). */
function applyHymn(item: ServiceItem): void {
  if (!item.hymn) return
  item.settings = { ...defaultSettings('slides'), volume: 1, ...item.settings }
  const hymn = findHymn(item.hymn.number, item.hymn.book)
  item.cacheProgress = undefined
  if (!hymn) {
    item.pageUrls = []
    item.url = undefined
    item.cache = 'error'
    item.cacheError = mainStrings.hymnMissing(item.hymn.number, item.hymn.book === 'antiguo')
    return
  }
  // An old hymn: its PowerPoint becomes pictures first (the hymnal tells when they are ready).
  if (hymn.book === 'antiguo' && hymn.pages !== 'ready') {
    if (hymn.pages === undefined) prepareOldHymn(hymn.number)
    item.pageUrls = []
    item.url = undefined
    item.cache = hymn.pages === 'error' ? 'error' : 'converting'
    item.cacheError = hymn.pagesError
    return
  }
  item.pageUrls = hymn.pageUrls
  item.url = hymn.pageUrls[0]
  item.cache = 'ready'
  item.cacheError = undefined
}

function newHymnItem(choice: HymnChoice): ServiceItem | null {
  const hymn = findHymn(choice.number, choice.book)
  if (!hymn) return null
  const item: ServiceItem = {
    id: randomUUID(),
    type: 'slides',
    title: `${hymn.number} · ${hymn.title}${bookMark(hymn.book)}`,
    path: '',
    cache: 'ready',
    status: 'pending',
    settings: { ...defaultSettings('slides'), volume: 1 },
    hymn: { book: choice.book, number: choice.number, audio: choice.audio, track: choice.track }
  }
  if (choice.sync === false) item.settings.hymnSync = false
  applyHymn(item)
  return item
}

/** Add a hymn to the order. Returns the id of the new item. */
export function addHymn(choice: HymnChoice): string | null {
  const item = newHymnItem(choice)
  if (!item) return null
  saveUndo('add')
  service.items.push(item)
  changed()
  return item.id
}

/** "Show now" in the Hymnal tab: live on the target, not added to the order. */
export function showHymnNow(choice: HymnChoice): void {
  let item = extraItems.find((i) => i.hymn?.number === choice.number && (i.hymn.book ?? 'nuevo') === (choice.book ?? 'nuevo'))
  if (item) {
    item.hymn = { book: choice.book, number: choice.number, audio: choice.audio, track: choice.track }
    item.settings.hymnSync = choice.sync === false ? false : undefined
    applyHymn(item)
  } else {
    item = newHymnItem(choice) ?? undefined
    if (!item) return
    item.settings.autoDone = false
    extraItems.push(item)
  }
  // An old hymn whose PowerPoint is still being made into pictures: the Hymnal tab shows that; try again then.
  if (item.cache !== 'ready') return changed({ save: false })
  goLive(item.id)
}

/** " (A)" for the old hymnal; " (N)" for the new one when there is an old hymnal too. */
function bookMark(book: HymnBook): string {
  if (book === 'antiguo') return ' (A)'
  return hymnalState().old.count > 0 ? ' (N)' : ''
}

/** Change the music of a hymn item. A hymn that is live gets the new music at the slide it shows. */
export function setHymnAudio(itemId: string, audio: HymnAudio, track?: number): void {
  const item = findItem(itemId)
  if (!item?.hymn) return
  item.hymn = { book: item.hymn.book, number: item.hymn.number, audio, track }
  const content = [...live.values()].map((g) => g.content).find((c) => c?.itemId === itemId)
  if (content) {
    const before = liveItemIds()
    startHymnAudio(item, content.take, content.page ?? 0)
    updateStatuses(before, true)
  }
  changed()
}

/** After the hymnal folder changes: hymn items get their pictures again. */
export function hymnalChanged(): void {
  if (!service) return
  for (const item of [...service.items, ...extraItems]) if (item.hymn) applyHymn(item)
  changed({ save: false })
}

/** Seconds in the music when this slide starts (0 for the first slide, or when the times are not known). */
function slideTime(item: ServiceItem, page: number): number {
  const times = item.hymn ? (findHymn(item.hymn.number, item.hymn.book)?.times ?? []) : []
  return page > 0 ? (times[page - 1] ?? 0) : 0
}

function hymnSyncOn(item: ServiceItem): boolean {
  return item.settings.hymnSync !== false && (findHymn(item.hymn?.number ?? -1, item.hymn?.book)?.times.length ?? 0) > 0
}

/** Start the music of a hymn that just went live at `page`. A hymn with no music stops the music of the hymn before it. */
function startHymnAudio(item: ServiceItem, t: number, page: number): void {
  const url = item.hymn ? hymnAudioUrl(item.hymn) : null
  if (audioLayer?.hymn) {
    audioLayer = null
    audioHooks.stopItem()
  }
  if (!url) return
  audioHooks.stopMusic()
  audioLayer = { itemId: item.id, take: t, hymn: true, syncPage: page, time: slideTime(item, page), offset: 0 }
  audioHooks.playItem(item.id, item.title, url, item.settings.volume ?? 1)
  if (hymnSyncOn(item) && slideTime(item, page) > 0) audioHooks.seekItem(slideTime(item, page))
}

/** The operator chose a slide of a live hymn: the music jumps to the start of that slide. */
function seekHymnTo(item: ServiceItem, page: number): void {
  if (!audioLayer || !hymnSyncOn(item)) return
  audioLayer.syncPage = page
  audioLayer.time = slideTime(item, page)
  audioLayer.offset = 0
  audioHooks.seekItem(slideTime(item, page))
}

/**
 * The operator changed the slide of a live hymn by hand (arrow keys, clicker,
 * remote). The music does not move. That slide starts its own time now, and
 * the next slides follow after their own times, as if the music were at that
 * slide. Pausing the music pauses the slides too.
 */
function hymnPageByHand(item: ServiceItem, page: number): void {
  if (!audioLayer?.hymn || audioLayer.itemId !== item.id || !hymnSyncOn(item)) return
  audioLayer.offset = slideTime(item, page) - (audioLayer.time ?? 0)
  audioLayer.syncPage = page
}

/**
 * The time of the audio item moved. The slides of a hymn follow its music:
 * when the music passes the start time of a slide, the screens show that
 * slide. After a change by hand, the slides follow the music time plus the
 * offset (see hymnPageByHand).
 */
export function audioItemTime(itemId: string, time: number): void {
  if (!audioLayer?.hymn || audioLayer.itemId !== itemId) return
  // The music jumped (someone moved it in the music player): the slides follow the music again.
  const last = audioLayer.time
  if (last !== undefined && (time < last - 1 || time > last + 3)) audioLayer.offset = 0
  audioLayer.time = time
  const item = findItem(itemId)
  if (!item?.hymn || !hymnSyncOn(item)) return
  const times = findHymn(item.hymn.number, item.hymn.book)?.times ?? []
  const clock = time + (audioLayer.offset ?? 0)
  let page = 0
  while (page < times.length && clock >= times[page]) page++
  page = clampPage(item, page)
  if (page === audioLayer.syncPage) return
  audioLayer.syncPage = page
  let any = false
  for (const g of live.values()) {
    if (g.content?.itemId !== itemId || g.content.page === page) continue
    g.content.page = page
    any = true
  }
  if (any) changed({ save: false })
}

/**
 * Seconds until the live hymn changes to its next slide by itself, or null
 * (no slide times, slide times off, or the last slide).
 */
export function hymnNextSlideIn(itemId: string): number | null {
  if (!audioLayer?.hymn || audioLayer.itemId !== itemId || audioLayer.time === undefined) return null
  const item = findItem(itemId)
  if (!item?.hymn || !hymnSyncOn(item)) return null
  const clock = audioLayer.time + (audioLayer.offset ?? 0)
  const next = (findHymn(item.hymn.number, item.hymn.book)?.times ?? []).find((t) => t > clock)
  return next === undefined ? null : next - clock
}

// ---- Stage screen ----

/** Now and next for the stage screens. The item notes are not sent: they are
 * for the operator of this app, not for the people on the platform. */
export function stageInfo(groupId: string): {
  now: { title: string; detail?: string } | null
  next: { title: string } | null
  countdownTitle?: string
} {
  const g = groupLive(groupId)
  const id = currentItemId(g)
  const item = id ? findItem(id) : undefined
  let detail: string | undefined
  if (g.text && g.text.itemId === id) detail = g.text.screens[g.text.index]?.label
  else if (g.content?.type === 'slides') detail = `${(g.content.page ?? 0) + 1} / ${g.content.pageUrls?.length ?? 1}`
  // A chosen file inside a folder shows as "Folder › File".
  const parent = service.items.find((i) => i.child?.id === id)
  const n = nextIndex()
  const nextItem = n >= 0 ? service.items[n] : undefined
  return {
    now: item ? { title: parent ? `${parent.title} › ${item.title}` : item.title, detail } : null,
    next: nextItem ? { title: nextItem.child ? `${nextItem.title} › ${nextItem.child.title}` : nextItem.title } : null,
    countdownTitle: g.content?.type === 'countdown' ? item?.title : undefined
  }
}

// ---- Audio layer ----

function playAudioItem(item: ServiceItem): void {
  const before = liveItemIds()
  audioLayer = { itemId: item.id, take: ++take }
  audioHooks.playItem(item.id, item.title, item.url!, item.settings.volume ?? 1)
  updateStatuses(before, true)
  changed()
}

/** "Audio ✕", or the audio item ended (`ended`: then go on to the next item if it is set to). */
export function clearAudio(): void {
  if (!audioLayer) return
  const before = liveItemIds()
  audioLayer = null
  audioHooks.stopItem()
  updateStatuses(before, true)
  changed()
}

export function audioItemEnded(itemId: string): void {
  if (audioLayer?.itemId !== itemId) return
  const before = liveItemIds()
  audioLayer = null
  updateStatuses(before, true)
  changed()
}

/** A lower-third message (name and role, notices) on the target: the Message tab. */
export function showMessage(line1: string, line2: string, t: Target): void {
  const settings: ItemSettings = { ...bibleDefaults(), mode: 'lower', refPosition: 'hide' }
  const screens: BibleScreen[] = [{ text: line1, second: line2 || undefined, ref: '', label: line1, verse: 1 }]
  showText(targetGroupIds(t), null, screens, settings, line1)
}

/** "Clear text": the target, one group, or all groups. */
export function clearText(groupId?: string): void {
  const ids = groupId === 'all' ? getGroups().map((g) => g.id) : groupId ? [groupId] : targetGroupIds()
  clearGroups(ids, true, 'text')
}

// ---- Bible text ----

/**
 * Put text screens (Bible, song) on the text layer of these groups. Full screen also removes
 * the content, except a Bible passage with the "overlay" option: it covers the content and keeps it.
 */
function showText(
  groupIds: string[],
  itemId: string | null,
  screens: BibleScreen[],
  settings: ItemSettings,
  title: string,
  ref?: BibleRef,
  startVerse?: number,
  historyRef = ref
): void {
  if (screens.length === 0 || groupIds.length === 0) return
  const before = liveItemIds()
  const t = ++take
  const index = startVerse ? Math.max(0, screens.findIndex((s) => s.verse >= startVerse)) : 0
  const text: TextLayer = { itemId, take: t, title, ref, screens, index, settings, style: textStyleOf(itemId) }
  const keepContent = settings.mode === 'lower' || (!!ref && bibleOptions().overlay)
  for (const id of groupIds) {
    const g = groupLive(id)
    live.set(id, { content: keepContent ? g.content : null, text: { ...text } })
  }
  if (historyRef) remember(historyRef)
  updateStatuses(before, true)
  changed()
}

/** Keep the passage in the "Today" list of this service (newest first, no doubles). */
function remember(ref: BibleRef): void {
  const label = refLabel(ref)
  service.bibleHistory = [ref, ...(service.bibleHistory ?? []).filter((r) => refLabel(r) !== label)].slice(0, 12)
}

function stepText(t: number, delta: number): void {
  const groupIds = groupsWithTextTake(t)
  const text = groupIds.length ? live.get(groupIds[0])!.text! : null
  if (!text) return
  const index = text.index + delta
  // After the last screen, Bible items from the order go to the next item.
  if (index >= text.screens.length) {
    if (text.itemId) advanceFrom(t)
    return
  }
  for (const id of groupIds) live.get(id)!.text!.index = Math.max(0, index)
  changed({ save: false })
}

export function addBibleToOrder(ref: BibleRef): void {
  saveUndo('add')
  service.items.push({
    id: randomUUID(),
    type: 'bible',
    title: refLabel(ref),
    path: '',
    cache: 'ready',
    status: 'pending',
    bible: ref,
    settings: bibleDefaults()
  })
  changed()
}

/** "Show now" in the Bible panel: live on the target, not added to the order. */
export function showBibleNow(ref: BibleRef, startVerse?: number): void {
  const settings = bibleDefaults()
  // The whole chapter goes live, starting at the chosen verse, so the next and
  // previous keys can go on to the verses around it.
  const chapter = { ...ref, from: 1, to: Math.max(ref.to, getChapter(ref.bibleId, ref.book, ref.chapter).length) }
  showText(targetGroupIds(), null, buildScreens(chapter, settings), settings, refLabel(ref), chapter, startVerse ?? ref.from, ref)
}

/** Songs and typed text use the song style; Bible passages and messages use the Bible style. */
function textStyleOf(itemId: string | null): ShownTextStyle {
  const item = itemId ? findItem(itemId) : undefined
  return shownStyle(item?.type === 'song' ? 'song' : 'bible', item?.settings)
}

/** After a text style changes, or a background file is ready: the live text uses the new style. */
export function refreshTextStyles(): void {
  for (const g of live.values()) if (g.text) g.text.style = textStyleOf(g.text.itemId)
  changed({ save: false })
}

/** Remove empty screens and spaces at the ends; keep the line breaks inside a screen. */
function cleanStanzas(list: string[]): string[] {
  return list.map((t) => t.replace(/[ \t]+$/gm, '').trim()).filter(Boolean)
}

/** A song or text item typed in the app (for example a new chorus or an announcement). */
export function newTextItem(): string {
  saveUndo('add')
  const item: ServiceItem = {
    id: randomUUID(),
    type: 'song',
    title: mainStrings.newText,
    path: '',
    cache: 'ready',
    status: 'pending',
    stanzas: [],
    settings: defaultSettings('song')
  }
  service.items.push(item)
  changed()
  return item.id
}

// ---- Undo ----

function saveUndo(kind: UndoKind): void {
  undoStack.push({ kind, items: [...service.items] })
  if (undoStack.length > undoLimit) undoStack.shift()
}

/** Take back the last add, remove, move or copy. Items that leave the order also go off the screens. */
export function undo(): LiveBlock {
  const last = undoStack.at(-1)
  if (!last) return null
  const keep = new Set(last.items.map((i) => i.id))
  // The item on the screens stays: an undo that takes it out of the order is not done.
  if (service.items.some((i) => !keep.has(i.id) && showsNow(i.id))) return 'live'
  undoStack.pop()
  service.items = last.items
  stopRemovedDownloads()
  resumeDownloads()
  changed()
  return null
}

/** One screen per stanza. */
function songScreens(item: ServiceItem): BibleScreen[] {
  const list = item.stanzas ?? []
  return list.map((text, i) => ({ text, ref: item.title, label: `${i + 1}/${list.length}`, verse: i + 1 }))
}

/** Show the screen of one verse in the Bible text that is live in the target. */
export function showVerse(verse: number): void {
  let any = false
  for (const id of targetGroupIds()) {
    const text = groupLive(id).text
    if (!text) continue
    const index = text.screens.findIndex((s) => s.verse >= verse)
    if (index >= 0) text.index = index
    any = true
  }
  if (any) changed({ save: false })
}

export function bibleScreens(ref: BibleRef, settings: Partial<ItemSettings>): BibleScreen[] {
  return buildScreens(ref, { ...bibleDefaults(), ...settings })
}

/** Change the content of every group that shows this take. */
function updateTake(t: number, change: (c: NonNullable<GroupLive['content']>) => void): void {
  for (const g of live.values()) if (g.content?.take === t) change(g.content)
  changed({ save: false })
}

export function setPlaying(t: number, playing: boolean): void {
  updateTake(t, (c) => (c.playing = playing))
}

export function seek(t: number, seconds: number): void {
  const id = ++seekId
  updateTake(t, (c) => {
    c.seekTo = Math.max(0, seconds)
    c.seekId = id
  })
}

export function setOverlay(name: keyof Overlays, on: boolean): void {
  overlays[name] = on
  changed({ save: false })
}

/** Called by the output that plays the sound of a take. */
export function reportPlayback(info: PlaybackInfo & { ended: boolean }): void {
  const groupIds = groupsWithTake(info.take)
  if (groupIds.length === 0) return
  const content = live.get(groupIds[0])!.content!
  // The screen could not play the file: keep the reason for the live row.
  if (info.error) {
    playback.set(info.take, { take: info.take, currentTime: 0, duration: 0, playing: false, error: info.error })
    return notify(false)
  }
  // A video on a slide: its length is not the length of the slides item, and
  // its end only stops it (the slide stays, with the last picture of the video).
  if (content.type === 'slides') {
    if (!pageVideoOf(content)) return
    if (info.ended) {
      for (const id of groupIds) live.get(id)!.content!.playing = false
      playback.delete(info.take)
      return changed({ save: false })
    }
    playback.set(info.take, { take: info.take, currentTime: info.currentTime, duration: info.duration, playing: info.playing })
    return notify(false)
  }
  if (info.duration) setDuration(content.itemId, info.duration)
  if (content.ended) return
  if (info.ended) return videoEnded(info.take, content.settings)
  playback.set(info.take, { take: info.take, currentTime: info.currentTime, duration: info.duration, playing: info.playing })
  notify(false)
}

/** Do the "when it ends" action of the item. */
function videoEnded(t: number, settings: ItemSettings): void {
  const groupIds = groupsWithTake(t)
  switch (settings.endAction ?? 'idle') {
    case 'next':
      return advanceFrom(t)
    case 'black':
    case 'hold': {
      // Keep the item on the content layer: the output shows black or the last frame.
      for (const id of groupIds) {
        const c = live.get(id)!.content!
        c.ended = true
        c.playing = false
      }
      const item = findItem(live.get(groupIds[0])!.content!.itemId)
      if (item && settings.autoDone) item.status = 'done'
      playback.delete(t)
      return changed({ save: false })
    }
    case 'loop':
      return // The output loops the video itself; it never reports the end.
    default:
      return clearGroups(groupIds, true)
  }
}
