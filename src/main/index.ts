import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, screen, session, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import appIcon from '../../build/icon.png?asset'
import type {
  Language,
  LiveBlock,
  BibleOptions,
  BibleRef,
  ClickerAction,
  ClockSettings,
  GroupConfig,
  HymnAudio,
  HymnChoice,
  ItemSettings,
  ItemStatus,
  OutputStatus,
  Overlays,
  PlaybackInfo,
  PresetInfo,
  ProgramPart,
  RemoteCommand,
  RemoteSettings,
  StreamMode,
  StreamSettings,
  StreamStyle,
  ScreensState,
  Service,
  ServiceState,
  Settings,
  Target,
  TextStyle,
  TextStyleKind,
  CaptureSource,
  YoutubeChoices,
  YoutubeRequest
} from '../shared/types'
import * as audio from './audio'
import * as bible from './bible'
import { bibleCatalog, downloadBible } from './bibleCatalog'
import { listScreens, matchOutputs } from './displays'
import * as groups from './groups'
import * as hymnal from './hymnal'
import {
  allowOutputWindowsToClose,
  onOutputWindowLost,
  openOutputIds,
  outputPageReady,
  outputsHidden,
  sendRender,
  setOutputsHidden,
  syncOutputWindows
} from './outputWindows'
import { loadPage, preloadPath } from './pages'
import { handleMediaScheme, registerMediaScheme } from './protocol'
import { onFolderIndexChanged, searchFolder } from './folderIndex'
import { closePdfWindow } from './pdfPages'
import * as shared from './sharedFolder'
import * as stage from './stage'
import * as library from './library'
import { listServices } from './serviceStore'
import { outputRenders } from './render'
import * as remote from './remote'
import * as stream from './stream'
import * as svc from './service'
import * as clicker from './clicker'
import { closePlayCheckWindow } from './playCheck'
import { closeClock, defaultClockSettings, raiseClock, syncClock } from './clockWindow'
import * as presets from './presets'
import { createService, loadService, pruneServices, withUniqueName } from './serviceStore'
import { loadSettings, saveSettings } from './settings'
import * as textStyles from './textStyles'
import { connectUpdater, installUpdateNow, updateStatus } from './updater'
import * as youtube from './youtube'
import { loadCaptions } from './captions'
import {
  closeTestWindows,
  onTestWindowsChanged,
  openTestIds,
  openTestWindow,
  syncTestWindows
} from './testWindows'
import { mainStrings, setMainLanguage } from './strings'
import { waveform } from './waveform'

// The main process holds the state. Windows only show what we send them.
let settings: Settings
let controlWindow: BrowserWindow | null = null
/** The Service page is shown, so the control window handles the clicker keys itself when it is in front. */
let liveKeysActive = false
/** The app is closing on purpose: the control window closes without asking. */
let quitting = false

const mediaExtensions = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']
const orderExtensions = [...mediaExtensions, 'pdf', 'pptx', 'ppt', 'ppsx', 'pps', 'odp', 'txt']
const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']

registerMediaScheme()

/** Electron id of the screen that shows most of the control window. */
function consoleScreenId(): number | null {
  if (!controlWindow || controlWindow.isDestroyed()) return null
  return screen.getDisplayMatching(controlWindow.getBounds()).id
}

/**
 * The saved outputs that get a window now. An output on the console screen
 * gets no window: a fullscreen window that is always on top would cover the
 * control window, and then nobody can use the app.
 */
function openableOutputs(): OutputStatus[] {
  const consoleId = consoleScreenId()
  return matchOutputs(settings.outputs, listScreens()).map((s) =>
    s.screen && s.screen.electronId === consoleId ? { ...s, screen: null } : s
  )
}

function screensState(): ScreensState {
  const screens = listScreens()
  return {
    screens,
    outputs: matchOutputs(settings.outputs, screens),
    testOpen: openTestIds(),
    groups: settings.groups,
    logo: settings.logo,
    consoleScreen: consoleScreenId()
  }
}

function sendScreensState(): void {
  controlWindow?.webContents.send('screens:changed', screensState())
}

/** The service state, with the stage parts (timer, messages, stage screens). */
function serviceStateFull(): ServiceState {
  const state = svc.serviceState()
  return {
    ...state,
    groups: state.groups.map((g) => (g.config.stageView ? { ...g, stage: stage.stageRender(g.config, settings.groups) } : g)),
    stageTimer: stage.stageTimer(),
    stageMessage: stage.stageMessage(),
    messages: stage.savedMessages(),
    programTemplate: stage.programTemplate(),
    presets: presets.presetSummaries(),
    services: listServices(),
    library: library.libraryFolders(),
    favorites: library.favorites(),
    textStyles: textStyles.textStyles(),
    bibleOptions: textStyles.bibleOptions(),
    screensHidden: outputsHidden()
  }
}

function sendServiceState(): void {
  controlWindow?.webContents.send('service:changed', serviceStateFull())
  remote.remoteStateChanged()
  stream.streamStateChanged()
}

/** A command from a remote (phone or other computer): the same functions as the control window. */
function runRemoteCommand(cmd: RemoteCommand): void {
  switch (cmd.name) {
    case 'next':
      return svc.next()
    case 'previous':
      return svc.previous()
    case 'goLive':
      return svc.goLive(cmd.itemId)
    case 'setTarget':
      return svc.setTarget(cmd.target)
    case 'pageStep':
      return svc.pageStep(cmd.delta)
    case 'showPage':
      // Only slides that are live: a phone with an old picture must not start them again.
      if (svc.serviceState().groups.some((g) => g.live.content?.itemId === cmd.itemId)) svc.showPage(cmd.itemId, cmd.page)
      return
    case 'clear':
      return svc.clear(cmd.groupId)
    case 'clearText':
      return svc.clearText('all')
    case 'overlay':
      if (cmd.overlay === 'logo' && cmd.on && !settings.logo?.url) return
      return svc.setOverlay(cmd.overlay, cmd.on)
    case 'setPlaying':
      return svc.setPlaying(cmd.take, cmd.playing)
    case 'seekBy': {
      const p = svc.serviceState().playback[cmd.take]
      if (p) svc.seek(cmd.take, Math.max(0, Math.min(p.currentTime + cmd.seconds, p.duration || Infinity)))
      return
    }
    case 'musicPlay':
      return audio.play()
    case 'musicPause':
      return audio.pause()
    case 'musicNext':
      return audio.next()
    case 'musicFadeOut':
      return audio.fadeOut()
    case 'audioItemPlaying':
      return audio.controlItem({ playing: cmd.playing })
  }
}

function renderOutputs(): void {
  const ids = openOutputIds(openableOutputs())
  for (const [id, render] of outputRenders(settings, ids)) sendRender(id, render)
}

/** Open, move or close output windows to match the saved outputs and the connected screens. */
function syncOutputs(): void {
  syncOutputWindows(openableOutputs(), () => renderOutputs())
  renderOutputs()
  // The clock follows its screen (and stays in front of the output windows).
  syncClock(settings.clock, openableOutputs())
}

/** After outputs, groups, idle files or the logo change. */
function setupChanged(): void {
  syncOutputs()
  svc.groupsChanged()
  sendScreensState()
}

function createControlWindow(): void {
  controlWindow = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#101215',
    title: 'Media Console',
    icon: appIcon,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: preloadPath(), sandbox: true }
  })
  // The control monitor is only for this app: use all of it.
  controlWindow.once('ready-to-show', () => {
    controlWindow?.maximize()
    controlWindow?.show()
  })
  // If the control window moves to another screen, the output there closes
  // and the output on the old console screen opens.
  let lastScreen: number | null = null
  const moved = (): void => {
    const id = consoleScreenId()
    if (id === lastScreen) return
    lastScreen = id
    syncOutputs()
    sendScreensState()
  }
  controlWindow.on('moved', moved)
  controlWindow.on('maximize', moved)
  controlWindow.on('show', moved)
  // Closing the control window ends the app, and with it all screen windows.
  // While something is live, the window asks the operator first (it calls app:quit on yes).
  controlWindow.on('close', (event) => {
    if (quitting || !svc.isLive()) return
    event.preventDefault()
    controlWindow?.webContents.send('app:closeBlocked')
  })
  // Windows shuts down or the user signs out: close without asking.
  controlWindow.on('session-end', () => {
    quitting = true
  })
  controlWindow.on('closed', () => {
    controlWindow = null
    app.quit()
  })
  loadPage(controlWindow, 'index')
}

async function pickPaths(options: { multi: boolean; extensions: string[]; name: string }): Promise<string[]> {
  if (!controlWindow) return []
  const result = await dialog.showOpenDialog(controlWindow, {
    properties: options.multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [
      { name: options.name, extensions: options.extensions },
      { name: mainStrings.filterAllFiles, extensions: ['*'] }
    ]
  })
  return result.canceled ? [] : result.filePaths
}

function registerIpc(): void {
  // ---- Screens ----
  ipcMain.handle('screens:get', () => screensState())

  ipcMain.handle('outputs:save', (_e, displayKey: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return screensState()
    // If a saved output already matches this screen, rename it and update its key.
    const match = matchOutputs(settings.outputs, listScreens()).find(
      (o) => o.screen?.displayKey === displayKey
    )
    if (match) {
      match.output.name = trimmed
      match.output.displayKey = displayKey
    } else {
      const output = { id: randomUUID(), displayKey, name: trimmed }
      settings.outputs.push(output)
      groups.placeNewOutput(output.id)
    }
    saveSettings(settings)
    setupChanged()
    return screensState()
  })

  ipcMain.handle('outputs:remove', (_e, outputId: string) => {
    settings.outputs = settings.outputs.filter((o) => o.id !== outputId)
    groups.forgetOutput(outputId)
    saveSettings(settings)
    setupChanged()
    return screensState()
  })

  ipcMain.handle('test:open', (_e, electronIds: number[]) => {
    const state = screensState()
    state.screens.forEach((s, i) => {
      if (!electronIds.includes(s.electronId)) return
      const output = state.outputs.find((o) => o.screen?.electronId === s.electronId)
      openTestWindow(s, i + 1, output?.output.name ?? null)
    })
    return screensState()
  })

  ipcMain.handle('test:close', (_e, electronIds?: number[]) => {
    closeTestWindows(electronIds)
    return screensState()
  })

  // ---- Groups ----
  ipcMain.handle('groups:add', (_e, name: string) => groups.addGroup(name))
  ipcMain.handle('groups:remove', (_e, id: string) => groups.removeGroup(id))
  ipcMain.handle('groups:update', (_e, id: string, change: Partial<GroupConfig>) => groups.updateGroup(id, change))
  ipcMain.handle('groups:assign', (_e, outputId: string, groupId: string | null) =>
    groups.assignOutput(outputId, groupId)
  )
  ipcMain.handle('groups:pickIdle', async (_e, id: string) => {
    const paths = await pickPaths({ multi: true, extensions: mediaExtensions, name: mainStrings.filterMedia })
    if (paths.length) groups.setIdleMedia(id, paths)
  })
  ipcMain.handle('groups:clearIdle', (_e, id: string) => groups.setIdleMedia(id, []))
  ipcMain.handle('groups:pickLogo', async () => {
    const [path] = await pickPaths({ multi: false, extensions: imageExtensions, name: mainStrings.filterImages })
    if (path) groups.setLogo(path)
  })

  // ---- Service order ----
  ipcMain.handle('service:get', () => serviceStateFull())
  ipcMain.handle('service:addCountdown', () => svc.addCountdown())

  // ---- Window capture ----
  ipcMain.handle('capture:sources', () => captureSources())
  ipcMain.handle('capture:add', (_e, source: { id: string; name: string }) => svc.addCapture(source))
  ipcMain.handle('capture:setSource', (_e, id: string, source: { id: string; name: string }) =>
    svc.updateItem(id, { settings: { captureId: source.id, captureName: source.name } })
  )

  // ---- YouTube download ----
  ipcMain.handle('youtube:options', async (_e, link: string) => {
    try {
      return { options: await youtube.streamOptions(link) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('youtube:prepare', async (_e, link: string, height: number, captions?: string | null) => {
    try {
      await youtube.streamInfo(link, height)
      if (captions) await loadCaptions(link, captions)
      return {}
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('youtube:lookup', async (_e, url: string) => {
    try {
      const info = await youtube.lookup(url, (fraction) => controlWindow?.webContents.send('youtube:setup', fraction))
      return { info }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('youtube:choices', () => youtubeChoices())
  ipcMain.handle('youtube:pickFolder', async (_e, current: string) => {
    if (!controlWindow) return null
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory', 'createDirectory'], defaultPath: current })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  ipcMain.handle('youtube:add', (_e, request: YoutubeRequest) => {
    // A typed folder that is not a full path (for example "videos"): use the Downloads folder.
    if (!isAbsolute(request.folder.trim())) request = { ...request, folder: app.getPath('downloads') }
    else request = { ...request, folder: request.folder.trim() }
    settings.youtube = { mode: request.mode, height: request.height, folder: request.folder }
    saveSettings(settings)
    return svc.addYoutube(request)
  })

  // ---- Services ----
  // New, open and start-preset replace the service, and that takes everything off
  // the screens. While something is live they do nothing and return 'live'.
  ipcMain.handle('services:new', (): LiveBlock => {
    if (svc.isLive()) return 'live'
    const s = withUniqueName(createService(stage.programTemplate()))
    openService(s)
    pruneServices(s.id)
    return null
  })
  ipcMain.handle('presets:start', (_e, id: string): LiveBlock => {
    if (svc.isLive()) return 'live'
    const s = presets.serviceFromPreset(id)
    if (!s) return null
    // No "(2)": a service started from a preset keeps the preset's name.
    openService(s)
    pruneServices(s.id)
    return null
  })
  ipcMain.handle('presets:save', (_e, info: PresetInfo) => presets.saveAsPreset(info))
  ipcMain.handle('presets:saveNow', () => presets.saveToPreset())
  ipcMain.handle('presets:items', (_e, id: string) => presets.presetItems(id))
  ipcMain.handle('presets:copy', (_e, id: string) => presets.copyPresetOrder(id))
  ipcMain.handle('presets:update', (_e, id: string, info: PresetInfo) => presets.updatePreset(id, info))
  ipcMain.handle('presets:delete', (_e, id: string) => presets.deletePreset(id))
  ipcMain.handle('services:rename', (_e, name: string) => svc.renameService(name))
  ipcMain.handle('program:set', (_e, parts: ProgramPart[]) => svc.setProgram(parts))
  ipcMain.handle('program:saveTemplate', () => stage.saveProgramTemplate())
  ipcMain.handle('program:useTemplate', () => stage.useProgramTemplate())

  // ---- Library, favorites, hotkeys ----
  ipcMain.handle('library:pick', async () => {
    if (!controlWindow) return
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'] })
    if (!result.canceled && result.filePaths[0]) library.addLibraryFolder(result.filePaths[0])
  })
  ipcMain.handle('library:remove', (_e, path: string) => library.removeLibraryFolder(path))
  ipcMain.handle('library:list', (_e, path: string) => library.listLibrary(path))
  ipcMain.handle('library:search', (_e, path: string, query: string) => library.searchLibrary(path, query))
  ipcMain.handle('favorites:add', (_e, path: string) => {
    library.addFavorite(path)
    prepareHotkeyFiles()
  })
  ipcMain.handle('favorites:addAction', (_e, kind: 'logo' | 'black' | 'countdown') => library.addFavoriteAction(kind))
  ipcMain.handle('favorites:remove', (_e, id: string) => library.removeFavorite(id))
  ipcMain.handle('favorites:hotkey', (_e, id: string, key: number | null) => {
    library.setHotkey(id, key)
    prepareHotkeyFiles()
  })
  ipcMain.handle('hotkey:trigger', (_e, key: number) => triggerHotkey(key))

  // ---- Stage and messages ----
  ipcMain.handle('stage:timerSet', (_e, label: string, seconds: number) => stage.timerSet(label, seconds))
  ipcMain.handle('stage:timerStart', () => stage.timerStart())
  ipcMain.handle('stage:timerPause', () => stage.timerPause())
  ipcMain.handle('stage:timerReset', () => stage.timerReset())
  ipcMain.handle('stage:message', (_e, text: string | null) => stage.setStageMessage(text))
  ipcMain.handle('message:show', (_e, line1: string, line2: string, target: Target) => svc.showMessage(line1, line2, target))
  ipcMain.handle('message:save', (_e, line1: string, line2: string) => stage.saveMessage(line1, line2))
  ipcMain.handle('message:delete', (_e, id: string) => stage.deleteMessage(id))
  ipcMain.handle('service:pickFiles', async () => {
    const paths = await pickPaths({ multi: true, extensions: orderExtensions, name: mainStrings.filterOrder })
    return paths.length ? svc.addFiles(paths) : { added: 0, skipped: [] }
  })
  ipcMain.handle('service:addFiles', (_e, paths: string[]) => svc.addFiles(paths))
  ipcMain.handle('service:pickFolder', async () => {
    if (!controlWindow) return
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'] })
    if (!result.canceled && result.filePaths[0]) svc.addFolder(result.filePaths[0])
  })
  ipcMain.handle('service:searchFolder', (_e, id: string, query: string) => {
    const item = svc.findItem(id)
    return item?.type === 'folder' ? searchFolder(item.path, query) : []
  })
  ipcMain.handle('service:chooseInFolder', (_e, id: string, path: string) => svc.chooseInFolder(id, path))
  ipcMain.handle('service:removeItem', (_e, id: string) => svc.removeItem(id))
  ipcMain.handle('service:resetProgress', () => svc.resetProgress())
  ipcMain.handle('service:retryCopy', (_e, id: string) => svc.retryCopy(id))
  ipcMain.handle('service:setDuration', (_e, id: string, seconds: number) => svc.setDuration(id, seconds))
  ipcMain.handle('service:moveItem', (_e, id: string, toIndex: number) => svc.moveItem(id, toIndex))
  ipcMain.handle('service:setItemStatus', (_e, id: string, status: ItemStatus) => svc.setItemStatus(id, status))
  ipcMain.handle('service:updateItem', (_e, id: string, change: Parameters<typeof svc.updateItem>[1]) =>
    svc.updateItem(id, change)
  )
  ipcMain.handle('service:newTextItem', () => svc.newTextItem())
  ipcMain.handle('service:undo', () => svc.undo())
  ipcMain.handle('service:pickItemBackground', async (_e, id: string) => {
    const [path] = await pickPaths({ multi: false, extensions: mediaExtensions, name: mainStrings.filterMedia })
    const ref = path ? groups.mediaRef(path) : null
    if (ref && ref.type !== 'audio') svc.updateItem(id, { settings: { background: ref } })
  })

  // ---- Text styles ----
  ipcMain.handle('textStyles:set', (_e, kind: TextStyleKind, change: Partial<TextStyle>) => {
    const { backgroundMedia: _ignored, ...rest } = change
    textStyles.setTextStyle(kind, rest)
  })
  ipcMain.handle('textStyles:pickBackground', async (_e, kind: TextStyleKind) => {
    const [path] = await pickPaths({ multi: false, extensions: mediaExtensions, name: mainStrings.filterMedia })
    if (path) textStyles.setTextBackground(kind, path)
  })
  ipcMain.handle('textStyles:reset', (_e, kind: TextStyleKind) => textStyles.resetTextStyle(kind))
  ipcMain.handle('bible:setOptions', (_e, change: Partial<BibleOptions>) => textStyles.setBibleOptions(change))

  // ---- Shared folder ----
  ipcMain.handle('shared:get', () => shared.sharedState())
  ipcMain.handle('shared:pick', async () => {
    if (!controlWindow) return
    // Open at the folder watched now, so changing it starts from there.
    const current = shared.sharedState().root ?? undefined
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'], defaultPath: current })
    if (!result.canceled && result.filePaths[0]) setShared(result.filePaths[0])
  })
  ipcMain.handle('shared:set', (_e, path: string | null) => setShared(path))
  ipcMain.handle('shared:add', async (_e, paths: string[]) => {
    // A folder of the share adds its files one by one ("All"), in file-name order.
    const files = paths.flatMap((p) => {
      const entry = shared.sharedState().entries.find((e) => e.path === p)
      return entry?.dir ? shared.sharedFilesIn(entry.rel) : [p]
    })
    await svc.addFiles(files, true)
    shared.markSeen(files)
  })
  ipcMain.handle('shared:seen', (_e, paths?: string[]) => shared.markSeen(paths))

  // ---- Audio ----
  ipcMain.handle('audio:get', () => audio.audioState())
  ipcMain.handle('audio:update', (_e, change: Parameters<typeof audio.updateAudio>[0]) => {
    audio.updateAudio(change)
    renderOutputs() // Video volume and device.
  })
  ipcMain.handle('audio:pickMusic', async (_e, folder: boolean) => {
    if (!controlWindow) return
    const result = await dialog.showOpenDialog(controlWindow, {
      properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
      filters: folder ? undefined : [{ name: mainStrings.filterMusic, extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac'] }]
    })
    if (!result.canceled) await audio.addMusic(result.filePaths)
  })
  ipcMain.handle('audio:addMusic', (_e, paths: string[]) => audio.addMusic(paths))
  ipcMain.handle('audio:clearPlaylist', () => audio.clearPlaylist())
  ipcMain.handle('audio:play', (_e, index?: number) => audio.play(index))
  ipcMain.handle('audio:pause', () => audio.pause())
  ipcMain.handle('audio:next', () => audio.next())
  ipcMain.handle('audio:previous', () => audio.previous())
  ipcMain.handle('audio:fadeOut', () => audio.fadeOut())
  ipcMain.handle('audio:stopItem', () => svc.clearAudio())
  ipcMain.handle('audio:controlItem', (_e, change: Parameters<typeof audio.controlItem>[0]) => audio.controlItem(change))
  ipcMain.on('audio:report', (_e, r: Parameters<typeof audio.report>[0]) => audio.report(r))
  ipcMain.on('audio:levels', (e, source: string, l: number, r: number) => audio.setLevels(`${source}:${e.sender.id}`, l, r))

  // ---- Live ----
  ipcMain.handle('live:target', (_e, target: Target) => svc.setTarget(target))
  ipcMain.handle('live:go', (_e, id: string, target?: Target, page?: number) => svc.goLive(id, target, page))
  ipcMain.handle('live:pageStep', (_e, delta: number) => svc.pageStep(delta))
  ipcMain.handle('live:showPage', (_e, id: string, page: number) => svc.showPage(id, page))
  ipcMain.handle('live:next', () => svc.next())
  ipcMain.handle('live:previous', () => svc.previous())
  ipcMain.handle('live:clear', (_e, groupId?: string) => svc.clear(groupId))
  ipcMain.handle('live:setPlaying', (_e, take: number, playing: boolean) => svc.setPlaying(take, playing))
  ipcMain.handle('live:seek', (_e, take: number, seconds: number) => svc.seek(take, seconds))
  ipcMain.handle('live:overlay', (_e, name: keyof Overlays, on: boolean) => svc.setOverlay(name, on))
  ipcMain.handle('live:clearText', (_e, groupId?: string) => svc.clearText(groupId))
  ipcMain.handle('live:hideScreens', (_e, hidden: boolean) => {
    setOutputsHidden(!!hidden)
    raiseClock()
    sendServiceState()
  })

  // ---- Corner clock (SPEC 7.1) ----
  const clockSettings = (): ClockSettings => ({ ...defaultClockSettings(), ...settings.clock })
  ipcMain.handle('clock:get', () => clockSettings())
  ipcMain.handle('clock:update', (_e, change: Partial<ClockSettings>) => {
    settings.clock = { ...clockSettings(), ...change }
    saveSettings(settings)
    syncClock(settings.clock, openableOutputs())
    // The Setup page, the Stage drawer and the screen previews show the clock settings.
    controlWindow?.webContents.send('clock:changed', clockSettings())
    return clockSettings()
  })

  // ---- Bible ----
  const importBibleFile = async (path: string): Promise<string | null> => {
    try {
      await bible.importBible(path)
      sendServiceState()
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }
  ipcMain.handle('bible:import', async () => {
    const [path] = await pickPaths({ multi: false, extensions: ['xml', 'json', 'txt', 'csv', 'tsv'], name: mainStrings.filterBible })
    return path ? importBibleFile(path) : null
  })
  ipcMain.handle('bible:importFrom', (_e, path: string) => importBibleFile(path))
  ipcMain.handle('bible:catalog', (_e, refresh?: boolean) => bibleCatalog(refresh))
  ipcMain.handle('bible:download', async (_e, id: string) => {
    try {
      await downloadBible(id, (fraction) => controlWindow?.webContents.send('bible:downloadProgress', { id, fraction }))
      sendServiceState()
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  })
  ipcMain.handle('bible:remove', (_e, id: string) => {
    bible.removeBible(id)
    sendServiceState()
  })
  ipcMain.handle('bible:chapter', (_e, id: string, book: number, chapter: number) => bible.getChapter(id, book, chapter))
  ipcMain.handle('bible:search', (_e, id: string, query: string) => bible.search(id, query))
  ipcMain.handle('bible:addToOrder', (_e, ref: BibleRef) => svc.addBibleToOrder(ref))
  ipcMain.handle('bible:showNow', (_e, ref: BibleRef, startVerse?: number) => svc.showBibleNow(ref, startVerse))
  ipcMain.handle('bible:showVerse', (_e, verse: number) => svc.showVerse(verse))
  ipcMain.handle('bible:screens', (_e, ref: BibleRef, settings: Partial<ItemSettings>) => svc.bibleScreens(ref, settings))

  // ---- Hymnal ----
  ipcMain.handle('hymnal:get', () => hymnal.hymnalState())
  ipcMain.handle('hymnal:pick', async () => {
    if (!controlWindow) return
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'], defaultPath: hymnal.hymnalRoot() })
    const folder = result.canceled ? undefined : result.filePaths[0]
    if (!folder) return null
    // The old program itself: the control window asks if it should be imported instead.
    if (hymnal.isOldProgramFolder(folder)) return { oldProgram: folder }
    hymnal.setHymnalFolder(folder)
    return null
  })
  ipcMain.handle('hymnal:use', (_e, folder: string) => hymnal.setHymnalFolder(folder))
  ipcMain.handle('hymnal:pickOld', async () => {
    if (!controlWindow) return
    const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'], defaultPath: hymnal.oldHymnalRoot() || undefined })
    if (!result.canceled && result.filePaths[0]) hymnal.setOldHymnalFolder(result.filePaths[0])
  })
  ipcMain.handle('hymnal:openOld', async () => {
    if (hymnal.oldHymnalRoot()) await shell.openPath(hymnal.oldHymnalRoot())
  })
  ipcMain.handle('hymnal:prepareOld', (_e, number: number) => hymnal.prepareOldHymn(number))
  ipcMain.handle('hymnal:import', async (_e, source?: string) => {
    if (!source) {
      if (!controlWindow) return null
      const result = await dialog.showOpenDialog(controlWindow, { properties: ['openDirectory'] })
      source = result.canceled ? undefined : result.filePaths[0]
      if (!source) return null
    }
    if (!hymnal.isOldProgramFolder(source)) return 'not-old-program'
    void hymnal.importOldProgram(source)
    return null
  })
  ipcMain.handle('hymnal:open', async () => {
    await shell.openPath(hymnal.ensureHymnalFolder())
  })
  ipcMain.handle('hymnal:rescan', () => hymnal.rescanHymnal())
  ipcMain.handle('hymnal:add', (_e, choice: HymnChoice) => svc.addHymn(choice))
  ipcMain.handle('hymnal:showNow', (_e, choice: HymnChoice) => svc.showHymnNow(choice))
  ipcMain.handle('hymnal:setAudio', (_e, id: string, audio: HymnAudio, track?: number) => svc.setHymnAudio(id, audio, track))

  // ---- Remote control ----
  ipcMain.handle('clicker:get', () => clicker.clickerStatus())
  ipcMain.handle('clicker:pair', () => clicker.startPairing())
  ipcMain.handle('clicker:cancelPairing', () => clicker.cancelPairing())
  ipcMain.handle('clicker:forget', () => clicker.forgetClicker())
  ipcMain.handle('clicker:setEnabled', (_e, enabled: boolean) => clicker.setClickerEnabled(enabled))
  ipcMain.handle('clicker:setBlock', (_e, block: boolean) => clicker.setClickerBlock(block))
  ipcMain.handle('clicker:liveKeys', (_e, active: boolean) => {
    liveKeysActive = active
    clicker.setLiveKeys(active)
  })
  ipcMain.handle('remote:get', () => remote.remoteStatus())
  ipcMain.handle('remote:update', (_e, change: Partial<RemoteSettings>) => remote.updateRemote(change))
  ipcMain.handle('stream:get', () => stream.streamStatus())
  ipcMain.handle('stream:update', (_e, change: Partial<StreamSettings>) => stream.updateStream(change))
  ipcMain.handle('stream:setStyle', (_e, mode: StreamMode, change: Partial<StreamStyle>) => stream.setStreamStyle(mode, change))
  ipcMain.handle('stream:resetStyle', (_e, mode: StreamMode) => stream.resetStreamStyle(mode))
  ipcMain.handle('update:get', () => updateStatus())
  // The restart closes the screens: not while something is live.
  ipcMain.handle('update:install', (): LiveBlock => {
    if (svc.isLive()) return 'live'
    installUpdateNow()
    return null
  })
  // The operator picked another language: save it and tell every window (also the output screens, without a reload).
  ipcMain.handle('language:set', (_e, language: Language) => {
    if (language !== 'es' && language !== 'en') return
    settings.language = language
    saveSettings(settings)
    setMainLanguage(language)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('language:changed', language)
    remote.remoteStateChanged()
  })
  ipcMain.handle('media:waveform', (_e, url: string) => waveform(url))
  ipcMain.handle('app:quit', () => {
    quitting = true
    app.quit()
  })

  ipcMain.on('output:playback', (_e, info: PlaybackInfo & { ended: boolean }) => svc.reportPlayback(info))
  ipcMain.on('output:ready', (e) => outputPageReady(e.sender))
}

/**
 * Let the app windows list the audio output devices with their names and
 * choose one (setSinkId), and show the picture of another program's window
 * (window capture items). Only the app's own pages ask for this. Camera and
 * microphone are never allowed.
 */
function allowAudioDevices(): void {
  const ownPage = (url: string) => url.startsWith('file://') || url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1')
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission === 'media' || permission === 'speaker-selection') return ownPage(origin)
    return true
  })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    if (permission === 'speaker-selection') return callback(ownPage(details.requestingUrl))
    if (permission === 'media') {
      // A window capture asks for video only (no sound). This is a picture of a window, not the camera.
      const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
      return callback(ownPage(details.requestingUrl) && types.length > 0 && types.every((t) => t === 'video'))
    }
    callback(true)
  })
}

/**
 * The windows of other programs that a window capture item can show. The
 * windows of this app are not in the list (a screen that shows itself).
 */
async function captureSources(): Promise<CaptureSource[]> {
  const own = new Set(
    BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed())
      .map((w) => w.getMediaSourceId().split(':').slice(0, 2).join(':'))
  )
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true })
  return sources
    .filter((s) => !own.has(s.id.split(':').slice(0, 2).join(':')) && s.name.trim())
    .map((s) => ({
      id: s.id,
      name: s.name,
      thumbnail: s.thumbnail.toDataURL(),
      appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : undefined
    }))
}

/** The choices of the last YouTube download. The first time: video, 1080 lines, the Downloads folder. */
function youtubeChoices(): YoutubeChoices {
  return { mode: 'video', height: 1080, folder: app.getPath('downloads'), ...settings.youtube }
}

function setShared(path: string | null): void {
  settings.sharedFolder = path?.trim() || undefined
  saveSettings(settings)
  shared.setSharedFolder(settings.sharedFolder ?? null)
}

function watchScreens(): void {
  const changed = (): void => {
    syncTestWindows(listScreens())
    syncOutputs()
    sendScreensState()
  }
  screen.on('display-added', changed)
  screen.on('display-removed', changed)
  screen.on('display-metrics-changed', changed)
}

function openService(s: Service): void {
  settings.currentServiceId = s.id
  saveSettings(settings)
  svc.switchService(s)
}

/** Hotkey files are copied and converted before they are needed. */
function prepareHotkeyFiles(): void {
  for (const f of library.favorites()) if (f.kind === 'file' && f.path && f.hotkey) svc.prepareExtra(f.path)
}

/** One press = live now (SPEC 5.6). Logo and black are switched on and off. */
function triggerHotkey(key: number): void {
  const f = library.favoriteForKey(key)
  if (!f) return
  const overlays = svc.getOverlays()
  if (f.kind === 'logo') svc.setOverlay('logo', !overlays.logo)
  else if (f.kind === 'black') svc.setOverlay('black', !overlays.black)
  else if (f.kind === 'countdown') svc.goLiveCountdown(f.seconds ?? 300, f.title)
  else if (f.path) svc.goLiveFile(f.path)
}

/** A button of the paired clicker while Media Console is not in front (SPEC 5.8). */
function clickerAction(action: ClickerAction): void {
  if (action === 'black') svc.setOverlay('black', !svc.getOverlays().black)
  else svc.pageStep(action === 'next' ? 1 : -1)
}

function openCurrentService(): void {
  let service = settings.currentServiceId ? loadService(settings.currentServiceId) : null
  if (!service) {
    service = createService(settings.programTemplate)
    settings.currentServiceId = service.id
    saveSettings(settings)
  }
  svc.connectService({
    groups: () => settings.groups,
    logoUrl: () => settings.logo?.url,
    onChange: (outputsChanged) => {
      sendServiceState()
      if (outputsChanged) renderOutputs()
      audio.videoStateChanged()
    }
  })
  svc.initService(service)
}

// Only one copy of the app may run, so two apps never fight over the screens.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (controlWindow?.isMinimized()) controlWindow.restore()
    controlWindow?.focus()
  })

  app.whenReady().then(() => {
    // No menu: its shortcuts (for example Ctrl+R = reload) must not act during a service.
    // macOS keeps its menu, which has copy and paste.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    handleMediaScheme()
    allowAudioDevices()
    settings = loadSettings()
    setMainLanguage(settings.language ?? 'es')
    // Each window reads the language when its page loads (before any window opens).
    ipcMain.on('language:get', (e) => {
      e.returnValue = settings.language ?? 'es'
    })
    // Connect all modules first: opening the service starts copies, and their
    // progress already updates the screens (which read audio and stage state).
    groups.connectGroups(settings, setupChanged)
    textStyles.connectTextStyles(settings, () => svc.refreshTextStyles())
    audio.connectAudio(settings, {
      videoPlaying: svc.videoPlaying,
      onChange: () => {
        controlWindow?.webContents.send('audio:changed', audio.audioState())
        remote.remoteStateChanged()
      },
      onItemEnded: svc.audioItemEnded,
      onItemTime: svc.audioItemTime,
      nextSlideIn: svc.hymnNextSlideIn
    })
    // Read the hymnal folder before the service opens: hymn items need their pictures.
    hymnal.connectHymnal(settings, () => {
      svc.hymnalChanged()
      controlWindow?.webContents.send('hymnal:changed', hymnal.hymnalState())
    })
    stage.connectStage(settings, () => {
      sendServiceState()
      renderOutputs()
    })
    library.connectLibrary(settings, sendServiceState)
    presets.connectPresets(settings, sendServiceState)
    clicker.connectClicker(settings, {
      onAction: clickerAction,
      onStatus: (status) => controlWindow?.webContents.send('clicker:changed', status),
      // In front, on the Service page, the control window's own keys move the slides.
      shouldAct: () => !(controlWindow?.isFocused() && liveKeysActive)
    })
    svc.connectUsage(library.markUsed)
    svc.connectAudioHooks({
      playItem: audio.playItem,
      stopItem: audio.stopItem,
      seekItem: (seconds) => audio.controlItem({ seekTo: seconds }),
      stopMusic: audio.fadeOut,
      orderEnded: audio.orderEnded
    })
    openCurrentService()
    prepareHotkeyFiles()
    registerIpc()
    onTestWindowsChanged(sendScreensState)
    watchScreens()
    onOutputWindowLost(syncOutputs)
    onFolderIndexChanged(() => sendServiceState())
    shared.onSharedChanged(() => controlWindow?.webContents.send('shared:changed', shared.sharedState()))
    if (settings.sharedFolder) shared.setSharedFolder(settings.sharedFolder)
    createControlWindow()
    if (controlWindow) clicker.startClicker(controlWindow)
    syncOutputs()
    remote.connectRemote(settings, {
      state: () => remote.buildRemoteState(svc.serviceState(), audio.audioState(), svc, settings.language ?? 'es'),
      pages: (itemId) => svc.findItem(itemId)?.pageUrls ?? [],
      run: runRemoteCommand,
      onStatus: (status) => controlWindow?.webContents.send('remote:changed', status)
    })
    stream.connectStream(settings, {
      state: () => svc.serviceState(),
      onStatus: (status) => controlWindow?.webContents.send('stream:changed', status)
    })
    connectUpdater((status) => controlWindow?.webContents.send('update:changed', status))
  })

  app.on('before-quit', () => {
    // app.quit() (for example Windows shuts down): the control window does not ask.
    quitting = true
    allowOutputWindowsToClose()
    closePdfWindow()
    audio.closeAudioWindow()
    closeClock()
    closePlayCheckWindow()
    shared.stopShared()
    clicker.stopClicker()
    remote.stopRemote()
    stream.stopStream()
    svc.flushSave()
  })

  app.on('window-all-closed', () => app.quit())
}
