import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  AudioRender,
  AudioState,
  ClockRender,
  ClockSettings,
  HymnalState,
  Language,
  MediaConsoleApi,
  OutputRender,
  PdfJob,
  RemoteStatus,
  StreamStatus,
  ClickerStatus,
  ScreensState,
  ServiceState,
  SharedState,
  TestInfo,
  UpdateStatus
} from '../shared/types'

function listen<T>(channel: string, callback: (value: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

const api: MediaConsoleApi = {
  // Screens and groups
  getScreens: () => invoke('screens:get'),
  onScreensChanged: (cb) => listen<ScreensState>('screens:changed', cb),
  saveOutput: (displayKey, name) => invoke('outputs:save', displayKey, name),
  removeOutput: (outputId) => invoke('outputs:remove', outputId),
  openTest: (electronIds) => invoke('test:open', electronIds),
  closeTests: (electronIds) => invoke('test:close', electronIds),
  onTestInfo: (cb) => listen<TestInfo>('test:info', cb),
  addGroup: (name) => invoke('groups:add', name),
  removeGroup: (id) => invoke('groups:remove', id),
  updateGroup: (id, change) => invoke('groups:update', id, change),
  assignOutput: (outputId, groupId) => invoke('groups:assign', outputId, groupId),
  pickIdleMedia: (id) => invoke('groups:pickIdle', id),
  clearIdleMedia: (id) => invoke('groups:clearIdle', id),
  pickLogo: () => invoke('groups:pickLogo'),

  // Service order
  getService: () => invoke('service:get'),
  onServiceChanged: (cb) => listen<ServiceState>('service:changed', cb),
  pickFiles: () => invoke('service:pickFiles'),
  addFiles: (paths) => invoke('service:addFiles', paths),
  pickFolder: () => invoke('service:pickFolder'),
  searchFolder: (id, query) => invoke('service:searchFolder', id, query),
  chooseInFolder: (id, path) => invoke('service:chooseInFolder', id, path),
  pathForFile: (file) => webUtils.getPathForFile(file),
  removeItem: (id) => invoke('service:removeItem', id),
  resetProgress: () => invoke('service:resetProgress'),
  retryCopy: (id) => invoke('service:retryCopy', id),
  setDuration: (id, seconds) => invoke('service:setDuration', id, seconds),
  moveItem: (id, toIndex) => invoke('service:moveItem', id, toIndex),
  setItemStatus: (id, status) => invoke('service:setItemStatus', id, status),
  updateItem: (id, change) => invoke('service:updateItem', id, change),
  newTextItem: () => invoke('service:newTextItem'),
  pickItemBackground: (id) => invoke('service:pickItemBackground', id),
  undo: () => invoke('service:undo'),
  setTextStyle: (kind, change) => invoke('textStyles:set', kind, change),
  pickTextBackground: (kind) => invoke('textStyles:pickBackground', kind),
  resetTextStyle: (kind) => invoke('textStyles:reset', kind),
  setBibleOptions: (change) => invoke('bible:setOptions', change),

  // Services
  newService: () => invoke('services:new'),
  renameService: (name) => invoke('services:rename', name),
  startPreset: (id) => invoke('presets:start', id),
  saveAsPreset: (info) => invoke('presets:save', info),
  savePreset: () => invoke('presets:saveNow'),
  presetItems: (id) => invoke('presets:items', id),
  copyPresetOrder: (id) => invoke('presets:copy', id),
  updatePreset: (id, info) => invoke('presets:update', id, info),
  deletePreset: (id) => invoke('presets:delete', id),
  setProgram: (parts) => invoke('program:set', parts),
  saveProgramTemplate: () => invoke('program:saveTemplate'),
  useProgramTemplate: () => invoke('program:useTemplate'),

  // Library, favorites, hotkeys
  pickLibraryFolder: () => invoke('library:pick'),
  removeLibraryFolder: (path) => invoke('library:remove', path),
  listLibrary: (path) => invoke('library:list', path),
  searchLibrary: (path, query) => invoke('library:search', path, query),
  addFavorite: (path) => invoke('favorites:add', path),
  addFavoriteAction: (kind) => invoke('favorites:addAction', kind),
  removeFavorite: (id) => invoke('favorites:remove', id),
  setHotkey: (id, key) => invoke('favorites:hotkey', id, key),
  triggerHotkey: (key) => invoke('hotkey:trigger', key),

  // Stage and messages
  stageTimerSet: (label, seconds) => invoke('stage:timerSet', label, seconds),
  stageTimerStart: () => invoke('stage:timerStart'),
  stageTimerPause: () => invoke('stage:timerPause'),
  stageTimerReset: () => invoke('stage:timerReset'),
  stageMessage: (text) => invoke('stage:message', text),
  showMessage: (line1, line2, target) => invoke('message:show', line1, line2, target),
  saveMessage: (line1, line2) => invoke('message:save', line1, line2),
  deleteMessage: (id) => invoke('message:delete', id),
  addCountdown: () => invoke('service:addCountdown'),

  // Window capture
  captureSources: () => invoke('capture:sources'),
  addCapture: (source) => invoke('capture:add', source),
  setCaptureSource: (id, source) => invoke('capture:setSource', id, source),

  // YouTube download
  youtubeLookup: (url) => invoke('youtube:lookup', url),
  onYoutubeSetup: (cb) => listen<number | null>('youtube:setup', cb),
  youtubeChoices: () => invoke('youtube:choices'),
  youtubePickFolder: (current) => invoke('youtube:pickFolder', current),
  youtubeOptions: (link) => invoke('youtube:options', link),
  youtubePrepare: (link, height, captions) => invoke('youtube:prepare', link, height, captions),
  addYoutube: (request) => invoke('youtube:add', request),

  // Shared folder
  getShared: () => invoke('shared:get'),
  onSharedChanged: (cb) => listen<SharedState>('shared:changed', cb),
  pickSharedFolder: () => invoke('shared:pick'),
  setSharedFolder: (path) => invoke('shared:set', path),
  addSharedToOrder: (paths) => invoke('shared:add', paths),
  markSharedSeen: (paths) => invoke('shared:seen', paths),

  // Video play check
  onCheckRun: (cb) => {
    const handler = (_e: IpcRendererEvent, id: number, url: string): void => cb(id, url)
    ipcRenderer.on('check:run', handler)
    return () => ipcRenderer.removeListener('check:run', handler)
  },
  checkResult: (id, result) => ipcRenderer.send('check:result', id, result),
  // Corner clock
  getClock: () => invoke('clock:get'),
  updateClock: (change) => invoke('clock:update', change),
  onClockChanged: (cb) => listen<ClockSettings>('clock:changed', cb),
  onClockRender: (cb) => listen<ClockRender>('clock:render', cb),
  // Remote control
  getRemote: () => invoke('remote:get'),
  onRemoteChanged: (cb) => listen<RemoteStatus>('remote:changed', cb),
  updateRemote: (change) => invoke('remote:update', change),
  getStream: () => invoke('stream:get'),
  onStreamChanged: (cb) => listen<StreamStatus>('stream:changed', cb),
  updateStream: (change) => invoke('stream:update', change),
  setStreamStyle: (mode, change) => invoke('stream:setStyle', mode, change),
  resetStreamStyle: (mode) => invoke('stream:resetStyle', mode),

  // Presenter clicker
  getClicker: () => invoke('clicker:get'),
  onClickerChanged: (cb) => listen<ClickerStatus>('clicker:changed', cb),
  pairClicker: () => invoke('clicker:pair'),
  cancelClickerPairing: () => invoke('clicker:cancelPairing'),
  forgetClicker: () => invoke('clicker:forget'),
  setClickerEnabled: (enabled) => invoke('clicker:setEnabled', enabled),
  setClickerBlock: (block) => invoke('clicker:setBlock', block),
  setLiveKeysActive: (active) => invoke('clicker:liveKeys', active),

  // Updates
  getUpdate: () => invoke('update:get'),
  onUpdateChanged: (cb) => listen<UpdateStatus>('update:changed', cb),
  installUpdate: () => invoke('update:install'),
  waveform: (url) => invoke('media:waveform', url),
  initialLanguage: ipcRenderer.sendSync('language:get'),
  onLanguageChanged: (cb) => listen<Language>('language:changed', cb),
  setLanguage: (language) => invoke('language:set', language),
  onCloseBlocked: (cb) => listen<void>('app:closeBlocked', cb),
  quitApp: () => invoke('app:quit'),

  // Live
  setTarget: (target) => invoke('live:target', target),
  goLive: (id, target, page) => invoke('live:go', id, target, page),
  pageStep: (delta) => invoke('live:pageStep', delta),
  showPage: (id, page) => invoke('live:showPage', id, page),
  next: () => invoke('live:next'),
  previous: () => invoke('live:previous'),
  clear: (groupId) => invoke('live:clear', groupId),
  setPlaying: (take, playing) => invoke('live:setPlaying', take, playing),
  seek: (take, seconds) => invoke('live:seek', take, seconds),
  setOverlay: (name, on) => invoke('live:overlay', name, on),
  clearText: (groupId) => invoke('live:clearText', groupId),
  setScreensHidden: (hidden) => invoke('live:hideScreens', hidden),

  // Bible
  importBible: () => invoke('bible:import'),
  importBibleFrom: (path) => invoke('bible:importFrom', path),
  removeBible: (id) => invoke('bible:remove', id),
  bibleCatalog: (refresh) => invoke('bible:catalog', refresh),
  downloadBible: (id) => invoke('bible:download', id),
  onBibleDownload: (cb) => listen<{ id: string; fraction: number }>('bible:downloadProgress', cb),
  getChapter: (id, book, chapter) => invoke('bible:chapter', id, book, chapter),
  searchBible: (id, query) => invoke('bible:search', id, query),
  addBibleToOrder: (ref) => invoke('bible:addToOrder', ref),
  showBibleNow: (ref, startVerse) => invoke('bible:showNow', ref, startVerse),
  showVerse: (verse) => invoke('bible:showVerse', verse),
  bibleScreens: (ref, settings) => invoke('bible:screens', ref, settings),

  // Hymnal
  getHymnal: () => invoke('hymnal:get'),
  onHymnalChanged: (cb) => listen<HymnalState>('hymnal:changed', cb),
  pickHymnalFolder: () => invoke('hymnal:pick'),
  useHymnalFolder: (path) => invoke('hymnal:use', path),
  pickOldHymnalFolder: () => invoke('hymnal:pickOld'),
  openOldHymnalFolder: () => invoke('hymnal:openOld'),
  prepareOldHymn: (number) => invoke('hymnal:prepareOld', number),
  importHymnal: (source) => invoke('hymnal:import', source),
  openHymnalFolder: () => invoke('hymnal:open'),
  rescanHymnal: () => invoke('hymnal:rescan'),
  addHymnToOrder: (choice) => invoke('hymnal:add', choice),
  showHymnNow: (choice) => invoke('hymnal:showNow', choice),
  setHymnAudio: (id, audio, track) => invoke('hymnal:setAudio', id, audio, track),

  // Audio
  getAudio: () => invoke('audio:get'),
  onAudioChanged: (cb) => listen<AudioState>('audio:changed', cb),
  updateAudio: (change) => invoke('audio:update', change),
  pickMusic: (folder) => invoke('audio:pickMusic', folder),
  addMusic: (paths) => invoke('audio:addMusic', paths),
  clearPlaylist: () => invoke('audio:clearPlaylist'),
  musicPlay: (index) => invoke('audio:play', index),
  musicPause: () => invoke('audio:pause'),
  musicNext: () => invoke('audio:next'),
  musicPrevious: () => invoke('audio:previous'),
  musicFadeOut: () => invoke('audio:fadeOut'),
  stopItemAudio: () => invoke('audio:stopItem'),
  controlItemAudio: (change) => invoke('audio:controlItem', change),
  onAudioRender: (cb) => listen<AudioRender>('audio:render', cb),
  audioReport: (r) => ipcRenderer.send('audio:report', r),
  audioLevels: (source, l, r) => ipcRenderer.send('audio:levels', source, l, r),

  // Output windows
  onOutputRender: (cb) => listen<OutputRender>('output:render', cb),
  outputReady: () => ipcRenderer.send('output:ready'),
  reportPlayback: (info) => ipcRenderer.send('output:playback', info),

  // Hidden PDF window
  onPdfJob: (cb) => listen<PdfJob>('pdf:job', cb),
  pdfPage: (id, index, count, png, text) => ipcRenderer.send('pdf:page', id, index, count, png, text),
  pdfDone: (id, error) => ipcRenderer.send('pdf:done', id, error),
  pdfReady: () => ipcRenderer.send('pdf:ready')
}

contextBridge.exposeInMainWorld('mediaConsole', api)
