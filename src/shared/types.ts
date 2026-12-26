// Types shared by the main process, the preload script and the renderer.

/** One physical screen as Electron reports it, plus our stable key. */
export interface ScreenInfo {
  electronId: number
  /** label + resolution + position. Used to find the same screen again later. */
  displayKey: string
  label: string
  width: number
  height: number
  x: number
  y: number
  scaleFactor: number
  isPrimary: boolean
}

/** One physical screen that the team uses for output (SPEC section 4). */
export interface Output {
  id: string
  displayKey: string
  name: string
}

/** A file used by the app itself (logo, idle background), with its cached copy. */
export interface MediaRef {
  path: string
  type: 'image' | 'video' | 'audio'
  cachedPath?: string
  /** media:// URL of the cached copy, when it is ready. */
  url?: string
}

/**
 * What a group shows when nothing is live (SPEC section 8).
 * - black: black screen
 * - logo: the church logo (Settings.logo)
 * - background: the group's first idle file (image, or video in a loop)
 * - loop: all idle files one after the other (announcements)
 */
export type IdleKind = 'black' | 'logo' | 'background' | 'loop'

/** A group of screens that show the same content (SPEC section 4). */
export interface GroupConfig {
  id: string
  name: string
  outputIds: string[]
  idle: IdleKind
  idleMedia: MediaRef[]
  /** Seconds each image shows in an idle loop. */
  idleInterval: number
  /**
   * Stage view (SPEC 7): the screens show clock, timer, now, next and
   * messages for the people on the platform, with a copy of what the audience sees.
   */
  stageView?: boolean
  /** Stage view only: show the program of the service (now, time left, next). Default on. */
  showProgram?: boolean
  /** Stage view only: show what the audience sees on the whole screen (for example a lyric video), instead of the stage layout. */
  stageFull?: boolean
}

/** A lower-third message the team saved (name and role, notices). */
export interface SavedMessage {
  id: string
  line1: string
  line2: string
}

export interface Settings {
  outputs: Output[]
  groups: GroupConfig[]
  logo?: MediaRef
  currentServiceId?: string
  /** The watched shared folder, for example \\MEDIA-PC\Compartida. */
  sharedFolder?: string
  audio?: AudioSettings
  messages?: SavedMessage[]
  /** Library root folders (Himnario, Videos, Fondos, …). */
  library?: LibraryFolder[]
  favorites?: Favorite[]
  /** How Bible text and song text look on the screens. */
  textStyles?: TextStyles
  bibleOptions?: BibleOptions
  /** The program that new services start with. */
  programTemplate?: ProgramPart[]
  /** Saved orders that a new service can start from (SPEC 5.7). */
  presets?: Preset[]
  remote?: RemoteSettings
  /** The hymnal folder (pictures and music). Not set: the default folder. */
  hymnalFolder?: string
  /** The folder of the old hymnal (Himnario antiguo: PowerPoint and music per hymn). Not set: no old hymnal. */
  hymnalOldFolder?: string
  /** The paired presenter clicker (SPEC 5.8). */
  clicker?: ClickerSettings
  /** The last choices in the YouTube dialog, so the next download starts with them. */
  youtube?: YoutubeChoices
  /** The language of the app's buttons and messages. Not set: Spanish. */
  language?: Language
  /** The corner clock above everything on one screen (SPEC 7.1). */
  clock?: ClockSettings
  /** Bible text for the live stream, for example vMix (SPEC 14). */
  stream?: StreamSettings
}

// ---- Corner clock (SPEC 7.1) ----

export type ClockCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface ClockSettings {
  /** Show the clock now. */
  enabled: boolean
  /** The output screen that shows the clock. */
  outputId: string | null
  corner: ClockCorner
  /** Height of the clock in % of the screen height (3..40). */
  size: number
  /** Show seconds too ("10:42:05"). */
  seconds: boolean
  /** A dark box behind the numbers, so they can be read on any slide. */
  background: boolean
}

/** What the clock window must show. */
export interface ClockRender {
  seconds: boolean
  background: boolean
}

/** The languages of the app's buttons and messages. */
export type Language = 'es' | 'en'

// ---- YouTube download (yt-dlp) ----

/**
 * Video (MP4) or only the sound (MP3), both downloaded; or "stream": play the
 * video from YouTube without a download (SPEC 13).
 */
export type YoutubeMode = 'video' | 'audio' | 'stream'

export interface YoutubeChoices {
  mode: YoutubeMode
  /** Largest picture height for videos, for example 1080. */
  height: number
  /** The folder the files are saved in. */
  folder: string
}

/** What the YouTube dialog shows after it looked up a link. */
export interface YoutubeInfo {
  id: string
  /** The link of the video page. */
  url: string
  title: string
  channel: string
  /** Seconds, or 0 when not known (a live stream). */
  duration: number
  /** A small picture of the video, as a data: URL. */
  thumbnail?: string
  /** Picture heights that can be downloaded, largest first, with the size of the file in bytes (0 = not known). */
  heights: { height: number; bytes: number }[]
  /** Size of the MP3 source in bytes (0 = not known). */
  audioBytes: number
}

/** A playlist item that comes from YouTube: what to download, or what to play from YouTube ("stream"). */
export interface YoutubeSource {
  url: string
  mode: YoutubeMode
  height: number
  /** The download folder ('' for "stream"). */
  folder: string
}

/**
 * What the operator chose for one YouTube video that plays from the internet
 * (SPEC 13, "Picture size and captions"). Missing = the default.
 */
export interface YoutubeView {
  /** Largest picture height, for example 720. */
  height?: number
  /** The caption track shown (`CaptionTrack.id`), or null/missing for no captions. */
  captions?: string | null
}

/** One caption track of a YouTube video. */
export interface CaptionTrack {
  /** "<kind>:<YouTube language key>", for example "sub:es" or "auto:en-orig". */
  id: string
  /** Language code, for example "es" or "en-US". */
  lang: string
  /** Written by the channel, made by YouTube from the speech, or made by YouTube and translated. */
  kind: 'sub' | 'auto' | 'translated'
  /** The name YouTube gives the track, when it has one. */
  name?: string
}

/** What can be chosen for a YouTube video: the picture sizes and the caption tracks. */
export interface YoutubeOptions {
  /** Picture heights, largest first. */
  heights: number[]
  captions: CaptionTrack[]
}

/** One caption on the screen: from `start` to `end` (seconds in the video). */
export interface Caption {
  start: number
  end: number
  text: string
}

/** What the YouTube dialog asks for. */
export interface YoutubeRequest extends YoutubeSource {
  title: string
  duration: number
}

/** The window capture dialog: one window of another program. */
export interface CaptureSource {
  /** desktopCapturer id, for example "window:12345:0". It changes when the program is opened again. */
  id: string
  name: string
  /** Small picture of the window (data: URL). */
  thumbnail: string
  /** Icon of the program (data: URL), when Windows gives one. */
  appIcon?: string
}

// ---- Hymnal (pictures and music of each hymn, from a folder) ----

/** The music of a hymn: sung, track only, or no music (the people sing alone). */
export type HymnAudio = 'sung' | 'instrumental' | 'none'

/**
 * Which hymnal a hymn is from: the new one (Himnario Adventista, pictures and
 * music) or the old one (Himnario antiguo, PowerPoint and music). Numbers are
 * the same in both, so a hymn is known by its book and its number.
 */
export type HymnBook = 'nuevo' | 'antiguo'

/** One hymn in the hymnal folder. */
export interface HymnInfo {
  book: HymnBook
  number: number
  title: string
  /** One picture per slide (media:// URLs). */
  pageUrls: string[]
  /** Names of the sung music files. Most hymns have one. */
  sung: string[]
  /** Names of the track-only music files. */
  instrumental: string[]
  /** Seconds in the music when slide 2, 3, … starts. Empty: not known. */
  times: number[]
  /**
   * Old hymnal only: the PowerPoint (or PDF) of the hymn. Its slides become
   * pictures in the media cache the first time the hymn is used, so pageUrls
   * is empty until then (pages: 'converting', then 'ready' or 'error').
   */
  presentation?: string
  pages?: 'converting' | 'ready' | 'error'
  pagesError?: string
}

/** Everything the Hymnal tab shows. */
export interface HymnalState {
  /** The folder the app reads. */
  root: string
  /** The folder has a "Letra" folder with hymns. */
  found: boolean
  hymns: HymnInfo[]
  /** The old hymnal (Himnario antiguo): its folder (empty when none is chosen) and its number of hymns. */
  old: { root: string; count: number }
  /** The folder is the old "Himnario Adventista" program itself (better: import it). */
  oldProgram: boolean
  /** The folder an import copies to. */
  importTarget: string
  /** An import from the old program runs now: files done and total. */
  importing: { done: number; total: number; target: string } | null
  /** How the last import ended (until the folder is changed). */
  importResult: { copied: number; kept: number; error: string | null } | null
}

/** A hymn in the order: which hymn, and which music plays with it. */
export interface HymnChoice {
  /** Not set: the new hymnal (hymn items saved before the old hymnal existed). */
  book?: HymnBook
  number: number
  audio: HymnAudio
  /** Index in the list of music files of that kind (0 = the first). */
  track?: number
  /** Only when a hymn item is made: false = the slides do not change by themselves (ItemSettings.hymnSync). */
  sync?: boolean
}

/** How Bible verses go on the screens (SPEC 5.5). */
export interface BibleOptions {
  /** A full-screen verse covers the slide or video but keeps it, so clearing the verse shows it again. */
  overlay: boolean
  /** After a verse is cleared, open the Order tab and select the live item. */
  backToOrder: boolean
}

// ---- Presenter clicker in the background (SPEC 5.8) ----

export type ClickerAction = 'next' | 'previous' | 'black'

export interface ClickerSettings {
  /** USB maker and model, for example 046d:c538. */
  deviceKey: string
  name: string
  /** Off: the clicker works only when Media Console is in front. */
  enabled: boolean
  /** On: the clicker keys do not reach the program in front (clickerGuard.ts). */
  block?: boolean
}

export interface ClickerStatus {
  /** False on macOS and Linux, or when Windows did not allow it (see error). */
  supported: boolean
  error: string | null
  /** Waiting for a button press on the clicker. */
  pairing: boolean
  paired: { name: string; enabled: boolean; block: boolean } | null
  /** Why the clicker keys cannot be kept away from other programs, or null. */
  blockError: string | null
  /** The last button pressed on the paired clicker, to test it. "other": a button the app does not use. */
  lastPress: { action: ClickerAction | 'other'; at: number } | null
}

// ---- Remote control (SPEC section 11) ----

export interface RemoteSettings {
  enabled: boolean
  port: number
  /** 4 to 8 digits. */
  pin: string
}

/** What the Screens page shows about the remote control. */
export interface RemoteStatus extends RemoteSettings {
  /** Addresses to open on the remote device, for example http://192.168.1.20:5050. */
  addresses: string[]
  /** Remotes connected now. */
  clients: number
  /** For example: the port is in use. */
  error: string | null
}

// ---- Text for the live stream (SPEC 14) ----

/** A band at the bottom or top of the picture, or the whole picture. */
export type StreamMode = 'bar' | 'full'

export interface StreamStyle {
  font: 'serif' | 'sans'
  /** Largest text size in % of the normal size (smaller when the text does not fit). */
  size: number
  color: string
  align: 'left' | 'center'
  shadow: boolean
  uppercase: boolean
  /** Show the reference ("Juan 3:16"), and its color. */
  showRef: boolean
  refColor: string
  /** Background color, and how much of it shows: 0 (transparent) to 1. */
  background: string
  opacity: number
  // Only the bar:
  position: 'bottom' | 'top'
  /** Space to the edge of the picture, in % of its height. */
  margin: number
  /** Width in % of the picture. */
  width: number
  /** Round corners, in % of the picture height. */
  radius: number
}

export interface StreamSettings {
  enabled: boolean
  port: number
  /** Also songs and typed text, not only the Bible. */
  songs: boolean
  bar: StreamStyle
  full: StreamStyle
}

/** What the Setup page shows. */
export interface StreamStatus extends StreamSettings {
  /** The first one works only on this computer; the others on the local network. */
  addresses: string[]
  /** Pages open now. */
  clients: Record<StreamMode, number>
  /** For example: the port is in use. */
  error: string | null
}

export interface StreamVerse {
  text: string
  second?: string
  /** '' when the reference is hidden. */
  ref: string
}

/** What the stream pages get. */
export interface StreamState {
  text: StreamVerse | null
  bar: StreamStyle
  full: StreamStyle
}

/** Updates over the internet (SPEC 12). */
export interface UpdateStatus {
  /** The version that runs now, for example 1.2.0. */
  current: string
  /** A newer version that is downloading or downloaded. */
  available: string | null
  /** Download progress 0–100, while it downloads. */
  percent: number | null
  /** Downloaded: it installs when the app closes. */
  ready: boolean
}

/** One group, as the remote page shows it. */
export interface RemoteGroup {
  id: string
  name: string
  /** "Next slide" and "Go live" act on this group (it is in the target). */
  inTarget: boolean
  content: {
    itemId: string
    title: string
    type: ItemType
    take: number
    playing: boolean
    /** Slides: page now (0 = first) and the number of pages. */
    page?: number
    pageCount?: number
    /** A picture of what shows (image, or slide page), as a /media/… URL. */
    pictureUrl?: string
    /** Slides: the picture of the next page. Not set on the last page (unless the slides loop). */
    nextPictureUrl?: string
    /** Slides, last page only: what "next" does there. */
    atEnd?: 'loop' | 'stay' | 'clear'
    /** Slides: the speaker notes of this page (PowerPoint). */
    speakerNotes?: string
    /** The operator's note on this item. */
    note?: string
  } | null
  text: {
    title: string
    index: number
    count: number
    /** The text on the screen now, and the one after it. */
    now: string
    next?: string
    /** "Next" and "Previous" page change this text (not for a message). */
    steps: boolean
  } | null
}

/** Everything the remote page shows (a small part of the service state). */
export interface RemoteState {
  serviceName: string
  items: { id: string; title: string; type: ItemType; status: ItemStatus; ready: boolean; note?: string }[]
  nextItemId: string | null
  target: Target
  groups: RemoteGroup[]
  /** By take, for the video time. */
  playback: Record<number, { time: number; duration: number; playing: boolean }>
  overlays: Overlays
  hasLogo: boolean
  music: { title: string | null; playing: boolean; hasPlaylist: boolean }
  audioItem: { title: string; playing: boolean } | null
  /** The language of the app, so the remote page uses the same one. */
  language: Language
}

/** The commands a remote may send. Nothing else is accepted. */
export type RemoteCommand =
  | { name: 'next' }
  | { name: 'previous' }
  | { name: 'goLive'; itemId: string }
  | { name: 'setTarget'; target: Target }
  | { name: 'pageStep'; delta: 1 | -1 }
  | { name: 'showPage'; itemId: string; page: number }
  | { name: 'clear'; groupId?: string }
  | { name: 'clearText' }
  | { name: 'overlay'; overlay: keyof Overlays; on: boolean }
  | { name: 'setPlaying'; take: number; playing: boolean }
  | { name: 'seekBy'; take: number; seconds: number }
  | { name: 'musicPlay' }
  | { name: 'musicPause' }
  | { name: 'musicNext' }
  | { name: 'musicFadeOut' }
  | { name: 'audioItemPlaying'; playing: boolean }

// ---- Text styles (Bible, songs) ----

/**
 * What is behind full-screen text:
 * - idle: the idle background of the group (picture or video), if it has one
 * - black: black
 * - color: one color
 * - media: a picture or a video (in a loop)
 */
export type TextBackground = 'idle' | 'black' | 'color' | 'media'

export interface TextStyle {
  font: 'serif' | 'sans'
  /** Largest text size in % of the normal size (the text is made smaller when it does not fit). */
  size: number
  /** Text color, for example "#ffffff". */
  color: string
  align: 'center' | 'left'
  /** A soft shadow behind the letters, so they are easy to read over pictures. */
  shadow: boolean
  uppercase: boolean
  background: TextBackground
  backgroundColor: string
  backgroundMedia?: MediaRef
  /** Darken the background picture or video: 0 (not darker) to 0.9. */
  dim: number
}

/** Bible: Bible passages and lower-third messages. Song: songs and typed text (announcements). */
export type TextStyleKind = 'bible' | 'song'

export type TextStyles = Record<TextStyleKind, TextStyle>

/** The style that a text layer uses now: the saved style, with the item's own background if it has one. */
export interface ShownTextStyle extends TextStyle {
  /** media:// URL and type of the background picture or video. */
  media?: { type: 'image' | 'video'; url: string }
}

// ---- Library (SPEC 5.2) and hotkeys (SPEC 5.6) ----

export interface LibraryFolder {
  path: string
  name: string
}

/**
 * A favorite: a file, or an action. Favorites with a hotkey (1 = F1 … 8 = F8)
 * go live with one press.
 */
export interface Favorite {
  id: string
  kind: 'file' | 'logo' | 'black' | 'countdown'
  title: string
  path?: string
  type?: ItemType
  hotkey?: number
  /** Countdown: seconds. */
  seconds?: number
}

/** One file or folder in the library browser. */
export interface LibEntry {
  name: string
  path: string
  dir: boolean
  type: ItemType | null
  size: number
  /** Last change time (ms). */
  mtime: number
  /** How often and when it went live. */
  used?: { count: number; last: number }
  /** Folders: number of files inside. */
  files?: number
}

/** A saved service, for the selector and "past services". */
export interface ServiceSummary {
  id: string
  name: string
  date: string
  items: number
}

/** The name of a preset and when it is usually used. */
export interface PresetInfo {
  name: string
  /** Days of the week: 0 is Sunday, 6 is Saturday. */
  days: number[]
  /** Usual start time as HH:MM, or empty. */
  time: string
}

/** A saved copy of an order and its program. */
export interface Preset extends PresetInfo {
  id: string
  items: ServiceItem[]
  program: ProgramPart[]
}

/** A preset for the start screen. `items` is the number of items in its order. */
export interface PresetSummary extends PresetInfo {
  id: string
  items: number
}

// ---- Stage (SPEC 7) ----

/** The participant countdown ("Sermón 30:00"). */
export interface StageTimer {
  label: string
  /** Seconds set for the timer. */
  duration: number
  running: boolean
  /** While running: the time (ms) when it reaches 0:00. */
  endsAt: number | null
  /** While stopped: seconds left (negative = over time). */
  remaining: number
}

export interface StageRender {
  /** Full screen: only what the audience sees, with Stage messages on top. */
  full: boolean
  timer: StageTimer
  /** A countdown item that is live and set to "also show on Stage". */
  countdown: { label: string; endsAt: number } | null
  message: string | null
  now: { title: string; detail?: string } | null
  next: { title: string } | null
  /** What the audience sees now (the main group). */
  mirror: { content: ContentLayer | null; text: TextLayer | null; idle: OutputRender['idle'] }
  /** The program of the service, when this group shows it. The screen works out now and next from the clock. */
  program?: ProgramPart[]
}

// ---- Audio (SPEC 5.6) ----

export interface AudioSettings {
  playlist: MediaRef[]
  shuffle: boolean
  /** 0..1 */
  musicVolume: number
  /** Volume of videos and audio items. 0..1 */
  itemsVolume: number
  /** Audio output device id ('' = the system default). */
  device: string
  /**
   * A second output device that gets a copy of all the sound (music, audio
   * items, videos), for example a virtual audio cable that vMix uses as an
   * audio input for the live stream. '' or missing = no copy.
   */
  streamDevice?: string
  /** Lower the background music when a video plays. */
  autoDuck: boolean
  /** Start the background music when the last item of the order ends. */
  startAfterLast: boolean
}

/** What the control window shows in the Audio tab. */
export interface AudioState {
  settings: AudioSettings
  /** Index in the playlist of the track now (or next). */
  index: number
  playing: boolean
  /** Music is lower because a video plays. */
  ducked: boolean
  position: { time: number; duration: number } | null
  /** An audio item from the order that plays now. */
  item: {
    itemId: string
    title: string
    playing: boolean
    time: number
    duration: number
    volume: number
    /** A hymn whose slides change by themselves: seconds until the next slide, or null. */
    nextSlideIn?: number | null
    /** The media:// address of the sound, for the waveform. */
    url: string
  } | null
  /** Output level, 0..1 for left and right. */
  levels: { l: number; r: number }
}

/**
 * How loud the sound of a file is over time, for the waveform under the time bar.
 * `peaks[i]` is the loudest sample (0..1) from i×step to (i+1)×step seconds.
 */
export interface Waveform {
  step: number
  peaks: number[]
  /** Seconds until the first sound that is not quiet, or null if the whole file is quiet. */
  firstSound: number | null
  /** The file has no sound track at all (a video without sound). */
  noAudio: boolean
}

/** What the hidden audio window must play. */
export interface AudioRender {
  device: string
  /** The device that gets a copy of the sound ('' = none). */
  streamDevice: string
  music: { url: string; take: number; playing: boolean; volume: number; fadeOutId?: number } | null
  item: { url: string; take: number; playing: boolean; volume: number; seekTo?: number; seekId?: number } | null
}

/** A saved output, and the screen it matches now (if any). */
export interface OutputStatus {
  output: Output
  screen: ScreenInfo | null
}

/** Everything the screens page shows. */
export interface ScreensState {
  screens: ScreenInfo[]
  outputs: OutputStatus[]
  testOpen: number[]
  groups: GroupConfig[]
  logo?: MediaRef
  /** Electron id of the screen that shows the control window. No output window opens there. */
  consoleScreen: number | null
}

/** Data the main process sends to a test window. */
export interface TestInfo {
  index: number
  screen: ScreenInfo
  outputName: string | null
}

// ---- Service order (SPEC section 4) ----

/** Item types supported so far. More types come in later steps. */
export type ItemType = 'video' | 'image' | 'slides' | 'bible' | 'song' | 'folder' | 'audio' | 'countdown' | 'capture'

export type ItemStatus = 'pending' | 'live' | 'done'

/** What happens when a video ends (SPEC section 6). Default: go to the idle screen. */
export type EndAction = 'next' | 'idle' | 'black' | 'hold' | 'loop'

/** How an image fills the screen. */
export type ImageFit = 'fit' | 'fill' | 'blur'

export interface Cue {
  time: number
  label: string
}

/** Options per item. Fields that do not apply to the item type are not used. */
export interface ItemSettings {
  /** Mark the item done when it ends. */
  autoDone: boolean
  // Video
  start?: number
  end?: number
  cues?: Cue[]
  /** 0..1 */
  volume?: number
  endAction?: EndAction
  /** Fade picture and sound in and out (1 s). */
  fade?: boolean
  /** Stop the background music when this video goes live. */
  stopMusic?: boolean
  /** Audio output device for this video ('' or missing = the main output device). */
  audioDevice?: string
  // Image
  fit?: ImageFit
  /** Go to the next item after this many seconds. */
  autoNext?: number | null
  // Slides
  /** Go to the next page every N seconds. */
  autoAdvance?: number | null
  /** After the last page, start again at the first page. */
  loop?: boolean
  /** PowerPoint: change the pages at the times saved in the presentation. Missing = on. */
  slideTimings?: boolean
  // Bible (SPEC section 6)
  /** Verses on one screen. 0 = as many as fit. */
  versesPerScreen?: number
  /** Split a long verse into more screens, with "…". */
  splitLong?: boolean
  refPosition?: 'below' | 'above' | 'hide'
  showVersion?: boolean
  /** Full screen, or lower third over video. */
  mode?: 'full' | 'lower'
  /** Show the same verses in a second version (bilingual services). */
  secondBibleId?: string | null
  // Window capture
  /** desktopCapturer id of the window to show. */
  captureId?: string
  /** The title of the window when it was chosen. */
  captureName?: string
  /** Cut off this part of the window (in % of its width or height), for example the tabs and address bar of a browser. */
  cropTop?: number
  cropBottom?: number
  cropLeft?: number
  cropRight?: number
  // Countdown (SPEC 6)
  /** Count a duration, or count to a clock time. */
  countdownMode?: 'duration' | 'until'
  /** Seconds, for "duration". */
  countdownSeconds?: number
  /** "HH:MM", for "until". */
  untilTime?: string
  /** Text above the time, for example "El culto inicia en". */
  textAbove?: string
  /** At 0:00: go to the next item, show the logo, or stay at 0:00. */
  atZero?: 'next' | 'logo' | 'stay'
  showOnStage?: boolean
  // Song and Bible text
  /** A background picture or video only for this item (instead of the style background). */
  background?: MediaRef | null
  // Hymn
  /** The slides follow the music (when the hymnal has the slide times). Default on. */
  hymnSync?: boolean
  // YouTube (SPEC 13, "Picture size and captions")
  /** A YouTube item that plays from the internet: the picture size and captions. */
  youtube?: YoutubeView
  /** PowerPoint: the same for the YouTube video on a page (key: the page number, 0 = first). */
  slideYoutube?: Record<string, YoutubeView>
}

// ---- Bible ----

/** An imported Bible version. */
export interface BibleVersion {
  id: string
  name: string
  abbrev: string
  /** Number of verses: verseCounts[book - 1][chapter - 1]. */
  verseCounts: number[][]
}

/** A passage: one chapter, verses `from` to `to`. */
export interface BibleRef {
  bibleId: string
  book: number
  chapter: number
  from: number
  to: number
}

/** One screen of Bible text. */
export interface BibleScreen {
  text: string
  /** Second version, for bilingual services. */
  second?: string
  /** Reference on screen: "Salmos 23:4 · RV1909". */
  ref: string
  /** Short label for lists: "23:4 (1/2)". */
  label: string
  verse: number
}

export interface BibleHit {
  book: number
  chapter: number
  verse: number
  text: string
}

/** A version in the online catalog (getbible.net). */
export interface BibleCatalogEntry {
  /** Catalog id, for example "valera". */
  id: string
  name: string
  /** Short name in the version selector, for example "RV1909". */
  abbrev: string
  /** Language code ("es") and name ("Spanish"). */
  lang: string
  language: string
  /** License text from the catalog, for example "Public Domain". */
  license: string
  about: string
  installed: boolean
}

export type BibleSearchResult =
  | { kind: 'ref'; book: number; chapter?: number; from?: number; to?: number }
  | { kind: 'words'; hits: BibleHit[]; more: boolean }
  | { kind: 'none' }

/**
 * State of the local cached copy of an item's file. Slides also go through
 * "converting" (.pptx to PDF) and "rendering" (PDF pages to pictures).
 * YouTube items first go through "downloading" (and "converting": joining
 * picture and sound, or making the MP3).
 */
export type CacheState = 'downloading' | 'copying' | 'checking' | 'converting' | 'rendering' | 'ready' | 'error'

export interface ServiceItem {
  id: string
  type: ItemType
  title: string
  /** Source file (original). */
  path: string
  /** Cached copy used for playback. */
  localCopyPath?: string
  /** media:// URL of the cached copy, when it is ready. */
  url?: string
  /**
   * A YouTube "stream" item: the picture is `url` and the sound is this
   * address, because YouTube sends them separately (SPEC 13).
   */
  audioUrl?: string
  cache: CacheState
  /** 0..1 while copying. */
  cacheProgress?: number
  cacheError?: string
  /**
   * A video that did not play on this computer, so the app made a playable
   * copy (SPEC 6, "Videos that do not play"). Says what did not play.
   */
  playFix?: PlayFix
  status: ItemStatus
  /** Video length in seconds, when known. */
  duration?: number
  /** Width and height of the picture, when known. */
  width?: number
  height?: number
  /** A note for the operator of this app ("start at minute 2", "skip slide 3").
   *  It is shown in the preview panel and on the remote; it never goes to a screen. */
  notes?: string
  settings: ItemSettings
  /** Slides: one picture per page (media:// URLs), and the text of each page. */
  pageUrls?: string[]
  pageTexts?: string[]
  /** PowerPoint: the videos on the slides (SPEC 6, "Videos in PowerPoint"). */
  pageVideos?: PageVideo[]
  /**
   * PowerPoint: seconds until the next page, per page (null = waits for a
   * click), from Transitions › "After" (SPEC 6, "Slide timings").
   */
  pageTimings?: (number | null)[]
  /**
   * PowerPoint: the speaker notes, per page ('' = none; an empty list = no
   * notes at all). Only the remote control shows them. Not set: not read yet.
   */
  pageNotes?: string[]
  /** PowerPoint with slide timings: the show loops ("Loop continuously until Esc"). */
  showLoops?: boolean
  /** Bible: the passage. */
  bible?: BibleRef
  /** Song (.txt): the stanzas, one per screen. */
  stanzas?: string[]
  /** A hymn from the hymnal folder: a slides item (the pictures) with music. */
  hymn?: HymnChoice
  /** A video or audio item downloaded from YouTube. `path` is the downloaded file (empty until the download ends). */
  youtube?: YoutubeSource
  /** Folder: the chosen file, and that file as an item (copied and converted like any item). */
  folderChoice?: string
  child?: ServiceItem
  /** Folder: number of files and index progress (0..1 while indexing, null when ready). */
  folder?: { count: number; progress: number | null }
}

/** One file or subfolder in the shared folder. */
export interface SharedEntry {
  /** Path inside the shared folder, with "/". */
  rel: string
  path: string
  name: string
  /** rel of the folder it is in ('' = the shared folder itself). */
  parent: string
  dir: boolean
  type: ItemType | null
  /** Not seen yet by the team (dot, "N NEW"). */
  isNew: boolean
  /** Last change time of the file (ms). */
  mtime?: number
  /** Files: waiting, copying, converting, rendering, ready or error. */
  state: 'waiting' | CacheState
  progress?: number
  error?: string
  /** Folders: true when nothing inside changed for a few seconds. */
  ready?: boolean
}

export interface SharedState {
  root: string | null
  /** scanning: the first look at the folder. tooBig: too many media files, not watched. */
  status: 'off' | 'scanning' | 'watching' | 'unreachable' | 'tooBig'
  error?: string
  entries: SharedEntry[]
}

/** One file in a folder item (for example one hymn). */
export interface FolderEntry {
  path: string
  name: string
  /** The subfolder the file is in, with "/" ("Navidad/Niños"). "" = the top of the folder. */
  dir: string
  /** The number at the start of the file name ("045 Santo.pptx" → 45). */
  number: number | null
  title: string
  type: ItemType
  /** The first line of text in the file. */
  snippet: string
}

export interface Service {
  id: string
  name: string
  date: string
  items: ServiceItem[]
  /** Bible passages shown in this service ("Today" chips). */
  bibleHistory?: BibleRef[]
  /** When the first item went live (ms), for the elapsed time in the top bar. */
  startedAt?: number
  /** The parts of the service by clock time, for the Stage screen. */
  program?: ProgramPart[]
  /** The preset this service was started from or last saved to. */
  presetId?: string
}

/** One part of the service program, for example 9:10 Prayer (Elder). It ends when the next part starts. */
export interface ProgramPart {
  id: string
  /** Start time "HH:MM" (24 hours). */
  start: string
  title: string
  who?: string
}

// ---- Live state ----

/** The item on the content layer of a group. */
export interface ContentLayer {
  itemId: string
  type: ItemType
  /** The title of the item (items that are not in the order have no other name on the control window). */
  title?: string
  url: string
  /** A YouTube "stream" video: its sound, which plays next to the picture (SPEC 13). */
  audioUrl?: string
  /** A YouTube "stream" video: the link of the video page (for the picture size and captions). */
  youtubeLink?: string
  settings: ItemSettings
  /** Slides: the page shown now (0 = first) and the pictures of all pages. */
  page?: number
  pageUrls?: string[]
  /** Slides: the videos on the pages; the one on the page shown now plays. */
  pageVideos?: PageVideo[]
  /** PowerPoint slide timings: when the next page shows by itself (ms since 1970). */
  nextPageAt?: number
  /**
   * Changes every time something goes live. Groups that got the same item in
   * one "Go live" share the take, so their video is the same playback.
   */
  take: number
  playing: boolean
  /** Ask outputs to jump to this time (seconds). Changes with seekId. */
  seekTo?: number
  seekId?: number
  /** The video ended and the end action is "black" or "hold". */
  ended?: boolean
  /** Countdown: the time (ms) when it reaches 0:00. */
  endsAt?: number
}

/**
 * A video on a PowerPoint slide: a video file inside the .pptx (or linked to
 * it), or a YouTube video. It plays over the slide picture, at its place.
 */
export interface PageVideo {
  /** The page (0 = first) of the slides item. */
  page: number
  /** Where it came from: a file in the presentation, a linked file, or YouTube. */
  source: 'embedded' | 'linked' | 'youtube'
  /** media:// address of the video (for YouTube: the picture). */
  url: string
  /** YouTube: the sound, which plays next to the picture. */
  audioUrl?: string
  /** YouTube: the link of the video page. */
  link?: string
  /** YouTube: the start time (seconds) from the link, if it has one. */
  start?: number
  /** Its place on the slide, as parts of the slide width and height (0..1). */
  rect: { x: number; y: number; width: number; height: number }
  /** Width / height of the slide, to place the video on the slide picture. */
  slideAspect: number
}

/** Text over everything else of the group (Bible verses now; messages later). */
export interface TextLayer {
  /** The order item, or null for "Show now" from the Bible panel. */
  itemId: string | null
  take: number
  title: string
  /** Bible text only. */
  ref?: BibleRef
  screens: BibleScreen[]
  /** The screen shown now. */
  index: number
  settings: ItemSettings
  /** How the text looks (font, color, background). */
  style?: ShownTextStyle
}

/** What a group shows now, by layer (SPEC section 4). More layers come later. */
export interface GroupLive {
  content: ContentLayer | null
  text: TextLayer | null
}

/** Where "Go live" sends an item: one group, or all groups. */
export type Target = 'all' | string

/** Playback position, reported by the output that plays the sound. */
export interface PlaybackInfo {
  take: number
  currentTime: number
  duration: number
  playing: boolean
  /** The screen could not play the video: the reason from the player. */
  error?: string
}

/** What the hidden test window found when it played a video for a moment. */
export interface PlayCheckResult {
  /** The player's error ("CODE: message"), if it gave one. */
  error?: string
  /** Width of the picture (0 = no picture). */
  width?: number
  /** Pictures decoded. */
  frames?: number
  /** Bytes of sound decoded; -1 when the player does not tell. */
  audioBytes?: number
}

/** What did not play in a video file, before the app made a playable copy. */
export interface PlayFix {
  /**
   * The kind of file could not be opened, but its picture and sound can play
   * (for example an MPEG-TS file named .mp4): its kind, as ffmpeg names it
   * ("mpegts"). The copy has the same picture and sound in an MP4 file.
   */
  container?: string
  /** The picture did not play: its format, as ffmpeg names it (for example "hevc Main 10"). */
  picture?: string
  /** The sound did not play: its format (for example "ac3"). */
  sound?: string
  /** The message of the player (Chromium), when it gave one. */
  message?: string
}

/** Overlays over all screens, from the top bar buttons. */
export interface Overlays {
  black: boolean
  logo: boolean
}

export interface GroupView {
  config: GroupConfig
  live: GroupLive
  /** Groups with stage view: what their screens show. */
  stage?: StageRender
}

/** Changes to the order that "Undo" can take back. */
export type UndoKind = 'add' | 'remove' | 'move' | 'copy'

/** Everything the control window shows about the service. */
export interface ServiceState {
  service: Service
  groups: GroupView[]
  target: Target
  /** By take. */
  playback: Record<number, PlaybackInfo>
  /** The item that "Next" makes live (blue NEXT mark). */
  nextItemId: string | null
  overlays: Overlays
  bibles: BibleVersion[]
  /** Bible passages shown in this service ("Today" chips). */
  bibleHistory: BibleRef[]
  stageTimer: StageTimer
  stageMessage: string | null
  messages: SavedMessage[]
  programTemplate: ProgramPart[]
  presets: PresetSummary[]
  services: ServiceSummary[]
  library: LibraryFolder[]
  favorites: Favorite[]
  logoUrl?: string
  textStyles: TextStyles
  bibleOptions: BibleOptions
  /** "Hide screens" is on: the output windows are hidden and the screens show the Windows desktop. */
  screensHidden: boolean
  /** The change that "Undo" takes back, or null when there is nothing to undo. */
  undo: UndoKind | null
}

export interface AddFilesResult {
  added: number
  /** Names of files that are not a supported type. */
  skipped: string[]
}

/** What one output window must render. */
export interface OutputRender {
  outputName: string
  groupName: string | null
  /** Only one output plays the sound of each take, so the audio is not doubled. */
  audioTakes: number[]
  /** Sound of videos: master volume (0..1) and output device. */
  itemsVolume: number
  audioDevice: string
  /** The device that gets a copy of the video sound ('' = none). */
  streamDevice: string
  content: ContentLayer | null
  text: TextLayer | null
  idle: { kind: IdleKind; media: { type: 'image' | 'video'; url: string }[]; interval: number }
  logoUrl?: string
  overlays: Overlays
  /** Groups with stage view: the stage layout instead of the normal picture. */
  stage?: StageRender
}

export interface MediaConsoleApi {
  // Screens and groups
  getScreens(): Promise<ScreensState>
  onScreensChanged(callback: (state: ScreensState) => void): () => void
  saveOutput(displayKey: string, name: string): Promise<ScreensState>
  removeOutput(outputId: string): Promise<ScreensState>
  openTest(electronIds: number[]): Promise<ScreensState>
  /** Close the test windows on these screens, or all of them when no ids are given. */
  closeTests(electronIds?: number[]): Promise<ScreensState>
  onTestInfo(callback: (info: TestInfo) => void): () => void
  addGroup(name: string): Promise<void>
  removeGroup(groupId: string): Promise<void>
  updateGroup(groupId: string, change: Partial<Pick<GroupConfig, 'name' | 'idle' | 'idleInterval' | 'stageView' | 'showProgram' | 'stageFull'>>): Promise<void>
  /** Put an output in a group (null: no group). An output is in one group at most. */
  assignOutput(outputId: string, groupId: string | null): Promise<void>
  /** Show a file dialog and set the group's idle files. */
  pickIdleMedia(groupId: string): Promise<void>
  clearIdleMedia(groupId: string): Promise<void>
  pickLogo(): Promise<void>

  // Service order
  getService(): Promise<ServiceState>
  onServiceChanged(callback: (state: ServiceState) => void): () => void
  /** Show a file dialog and add the chosen files. */
  pickFiles(): Promise<AddFilesResult>
  /** Show a folder dialog and add the folder as one searchable item (for example the hymnal). */
  pickFolder(): Promise<void>
  /** Search the files of a folder item: a number, a title, or words in the lyrics. */
  searchFolder(itemId: string, query: string): Promise<FolderEntry[]>
  /** Choose the file of a folder item that goes live. */
  chooseInFolder(itemId: string, path: string): Promise<void>
  /** Add files dropped on the window. */
  addFiles(paths: string[]): Promise<AddFilesResult>
  /** Path of a dropped File (Electron no longer gives File.path). */
  pathForFile(file: File): string
  /** Not the item that is on the screens now: returns 'live' and changes nothing. */
  removeItem(itemId: string): Promise<LiveBlock>
  /** Mark all done items as not done. */
  resetProgress(): Promise<void>
  retryCopy(itemId: string): Promise<void>
  /** The control window reads video length from the file and reports it. */
  setDuration(itemId: string, seconds: number): Promise<void>
  moveItem(itemId: string, toIndex: number): Promise<void>
  setItemStatus(itemId: string, status: ItemStatus): Promise<void>
  updateItem(
    itemId: string,
    change: { title?: string; notes?: string; settings?: Partial<ItemSettings>; width?: number; height?: number; stanzas?: string[] }
  ): Promise<void>
  /** Add a song or text item that is typed in the app (not from a file). Returns its id. */
  newTextItem(): Promise<string>
  /** Show a file dialog and choose a background picture or video for one song or Bible item. */
  pickItemBackground(itemId: string): Promise<void>
  /** Undo the last change to the order (add, remove, move, copy). */
  /** Returns 'live' and changes nothing when the undo would take the item on the screens out of the order. */
  undo(): Promise<LiveBlock>

  // Text styles
  setTextStyle(kind: TextStyleKind, change: Partial<Omit<TextStyle, 'backgroundMedia'>>): Promise<void>
  /** Show a file dialog and choose the background picture or video of a text style. */
  pickTextBackground(kind: TextStyleKind): Promise<void>
  resetTextStyle(kind: TextStyleKind): Promise<void>
  setBibleOptions(change: Partial<BibleOptions>): Promise<void>

  // Shared folder
  getShared(): Promise<SharedState>
  onSharedChanged(callback: (state: SharedState) => void): () => void
  /** Show a folder dialog and watch the chosen folder. */
  pickSharedFolder(): Promise<void>
  /** Watch this folder (a network path like \\PC\Share works), or stop watching (null). */
  setSharedFolder(path: string | null): Promise<void>
  /** Add files to the order. A folder path adds all files directly in it ("All"). */
  addSharedToOrder(paths: string[]): Promise<void>
  /** Remove the "new" mark. No list: all files. */
  markSharedSeen(paths?: string[]): Promise<void>

  // Live
  setTarget(target: Target): Promise<void>
  /** Send an item to the current target (or one group). Slides start at `page`. */
  goLive(itemId: string, target?: Target, page?: number): Promise<void>
  /** Slides live in the target: go forward (+1) or back (-1) one page. */
  pageStep(delta: number): Promise<void>
  /** Slides live in the target: show this page. */
  showPage(itemId: string, page: number): Promise<void>
  next(): Promise<void>
  previous(): Promise<void>
  /** Clear the content of the current target, or of one group. */
  clear(groupId?: string): Promise<void>
  setPlaying(take: number, playing: boolean): Promise<void>
  seek(take: number, seconds: number): Promise<void>
  setOverlay(name: keyof Overlays, on: boolean): Promise<void>
  /** Remove the text layer of the target, of one group, or of all groups ("Clear text"). */
  clearText(groupId?: string | 'all'): Promise<void>
  /**
   * "Hide screens": hide the output windows, so the screens show the Windows desktop
   * (Zoom, a browser…), or show them again. Items stay live and sound keeps playing.
   */
  setScreensHidden(hidden: boolean): Promise<void>

  // Services
  /** New and start-preset change nothing and return 'live' while something is on the screens. */
  newService(): Promise<LiveBlock>
  renameService(name: string): Promise<void>
  /** Make a new service from this preset and open it. */
  startPreset(presetId: string): Promise<LiveBlock>
  /** Save this service's order and program as a preset. The same name replaces that preset. */
  saveAsPreset(info: PresetInfo): Promise<void>
  /**
   * "Save": write this service's order and program into the preset it came
   * from. False when this service has no preset yet.
   */
  savePreset(): Promise<boolean>
  /** The items of a preset (to look at before copying). */
  presetItems(presetId: string): Promise<ServiceItem[]>
  /** Copy the order of a preset to the end of this service. */
  copyPresetOrder(presetId: string): Promise<void>
  /** Change the name, days or time of a preset. */
  updatePreset(presetId: string, info: PresetInfo): Promise<void>
  deletePreset(presetId: string): Promise<void>
  /** Replace the program of this service. */
  setProgram(parts: ProgramPart[]): Promise<void>
  /** Save this service's program as the template for new services. */
  saveProgramTemplate(): Promise<void>
  /** Replace this service's program with the template. */
  useProgramTemplate(): Promise<void>

  // Library, favorites, hotkeys
  pickLibraryFolder(): Promise<void>
  removeLibraryFolder(path: string): Promise<void>
  listLibrary(path: string): Promise<LibEntry[]>
  /** Files whose name has all the words, in a folder and its subfolders. */
  searchLibrary(path: string, query: string): Promise<LibEntry[]>
  addFavorite(path: string): Promise<void>
  addFavoriteAction(kind: 'logo' | 'black' | 'countdown'): Promise<void>
  removeFavorite(id: string): Promise<void>
  /** Give a favorite a hotkey (1–8 = F1–F8), or remove it (null). */
  setHotkey(favoriteId: string, key: number | null): Promise<void>
  /** One press: the favorite goes live now on the target. */
  triggerHotkey(key: number): Promise<void>

  // Stage and messages
  stageTimerSet(label: string, seconds: number): Promise<void>
  stageTimerStart(): Promise<void>
  stageTimerPause(): Promise<void>
  stageTimerReset(): Promise<void>
  /** A message only for the Stage screens (null: remove it). */
  stageMessage(text: string | null): Promise<void>
  /** A lower-third message on a group (or all screens). */
  showMessage(line1: string, line2: string, target: Target): Promise<void>
  saveMessage(line1: string, line2: string): Promise<void>
  deleteMessage(id: string): Promise<void>
  /** Add a countdown item to the order (5:00). */
  addCountdown(): Promise<void>

  // Window capture
  /** The windows of other programs that can be shown on the screens. */
  captureSources(): Promise<CaptureSource[]>
  /** Add a window capture item to the order. Returns its id. */
  addCapture(source: { id: string; name: string }): Promise<string>
  /** Show another window in a window capture item. */
  setCaptureSource(itemId: string, source: { id: string; name: string }): Promise<void>

  // YouTube download
  /** Look up a YouTube link: title, length and the sizes that can be downloaded. Gets the downloader first if needed. */
  youtubeLookup(url: string): Promise<{ info?: YoutubeInfo; error?: string }>
  /** Progress (0..1) while the downloader is being set up (only the first time). */
  onYoutubeSetup(callback: (fraction: number | null) => void): () => void
  /** The choices of the last download (mode, size, folder). */
  youtubeChoices(): Promise<YoutubeChoices>
  /** Show a folder dialog. Returns the chosen folder, or null. */
  youtubePickFolder(current: string): Promise<string | null>
  /** A YouTube video that plays from the internet: the picture sizes and caption tracks it has. */
  youtubeOptions(link: string): Promise<{ options?: YoutubeOptions; error?: string }>
  /** Get the addresses of a picture size ready, so changing to it on a live screen is quick. */
  youtubePrepare(link: string, height: number, captions?: string | null): Promise<{ error?: string }>
  /** Add the item to the order and start the download. Returns its id. */
  addYoutube(request: YoutubeRequest): Promise<string>

  // Bible
  /** Show a file dialog and import a Bible file. Returns an error text, or null. */
  importBible(): Promise<string | null>
  /** Import a Bible file dropped on the Bible panel. Returns an error text, or null. */
  importBibleFrom(path: string): Promise<string | null>
  removeBible(bibleId: string): Promise<void>
  /** The online list of versions to download (saved for one day; `refresh` asks the server again). */
  bibleCatalog(refresh?: boolean): Promise<{ entries: BibleCatalogEntry[]; error?: string }>
  /** Download a version from the catalog and add it. Returns an error text, or null. */
  downloadBible(catalogId: string): Promise<string | null>
  onBibleDownload(callback: (p: { id: string; fraction: number }) => void): () => void
  getChapter(bibleId: string, book: number, chapter: number): Promise<string[]>
  searchBible(bibleId: string, query: string): Promise<BibleSearchResult>
  addBibleToOrder(ref: BibleRef): Promise<void>
  /** Show the passage now on the target, without adding it to the order. Starts at verse `startVerse`. */
  showBibleNow(ref: BibleRef, startVerse?: number): Promise<void>
  /** Bible text live in the target: show the screen of this verse. */
  showVerse(verse: number): Promise<void>
  /** Screens for a passage with the given settings (for the preview). */
  bibleScreens(ref: BibleRef, settings: Partial<ItemSettings>): Promise<BibleScreen[]>

  // Hymnal
  getHymnal(): Promise<HymnalState>
  onHymnalChanged(callback: (state: HymnalState) => void): () => void
  /** Show a folder dialog and read the hymnal from the chosen folder. */
  pickHymnalFolder(): Promise<{ oldProgram: string } | null>
  /** Choose the folder of the old hymnal (Himnario antiguo). */
  pickOldHymnalFolder(): Promise<void>
  /** Open the folder of the old hymnal in Explorer. */
  openOldHymnalFolder(): Promise<void>
  /** Make the slide pictures of an old hymn (its PowerPoint), so the Hymnal tab can show them. */
  prepareOldHymn(number: number): Promise<void>
  /** Read this folder as it is (also the folder of the old program). */
  useHymnalFolder(path: string): Promise<void>
  /** Copy the old program into the hymnal folder. No folder given: the app asks for it. Returns 'not-old-program' when the folder is not the old program. */
  importHymnal(source?: string): Promise<'not-old-program' | null>
  /** Open the hymnal folder in the file explorer (the folder is made if it is missing). */
  openHymnalFolder(): Promise<void>
  /** Read the hymnal folder again (after files were copied into it). */
  rescanHymnal(): Promise<void>
  /** Add a hymn to the order. Returns the id of the new item, or null. */
  addHymnToOrder(choice: HymnChoice): Promise<string | null>
  /** Show the hymn now on the target, without adding it to the order. */
  showHymnNow(choice: HymnChoice): Promise<void>
  /** Change the music of a hymn item. If the hymn is live, the new music starts at the slide shown. */
  setHymnAudio(itemId: string, audio: HymnAudio, track?: number): Promise<void>

  // Audio
  getAudio(): Promise<AudioState>
  onAudioChanged(callback: (state: AudioState) => void): () => void
  updateAudio(change: Partial<Omit<AudioSettings, 'playlist'>>): Promise<void>
  /** Show a file dialog; add music files (or a folder) to the playlist. */
  pickMusic(folder: boolean): Promise<void>
  /** Add music files or folders dropped on the playlist. */
  addMusic(paths: string[]): Promise<void>
  clearPlaylist(): Promise<void>
  musicPlay(index?: number): Promise<void>
  musicPause(): Promise<void>
  musicNext(): Promise<void>
  musicPrevious(): Promise<void>
  musicFadeOut(): Promise<void>
  /** Stop the audio item ("Audio ✕"). */
  stopItemAudio(): Promise<void>
  /** Pause, play, seek or change the volume of the audio item that plays now. */
  controlItemAudio(change: { playing?: boolean; seekTo?: number; volume?: number }): Promise<void>

  // Remote control
  getRemote(): Promise<RemoteStatus>
  onRemoteChanged(callback: (status: RemoteStatus) => void): () => void
  /** Turn the remote on or off, or change the PIN or the port. */
  updateRemote(change: Partial<RemoteSettings>): Promise<RemoteStatus>

  // Text for the live stream (SPEC 14)
  getStream(): Promise<StreamStatus>
  onStreamChanged(callback: (status: StreamStatus) => void): () => void
  updateStream(change: Partial<Pick<StreamSettings, 'enabled' | 'port' | 'songs'>>): Promise<StreamStatus>
  setStreamStyle(mode: StreamMode, change: Partial<StreamStyle>): Promise<StreamStatus>
  resetStreamStyle(mode: StreamMode): Promise<StreamStatus>

  // The hidden window that tries if a video plays (SPEC 6, "Videos that do not play")
  onCheckRun(callback: (id: number, url: string) => void): () => void
  checkResult(id: number, result: PlayCheckResult): void

  // Corner clock (SPEC 7.1)
  getClock(): Promise<ClockSettings>
  /** Turn the clock on or off, or change its screen, corner, size or look. */
  updateClock(change: Partial<ClockSettings>): Promise<ClockSettings>
  /** The clock settings changed (from the Setup page or the Stage drawer). */
  onClockChanged(callback: (settings: ClockSettings) => void): () => void
  /** The clock window: what to show. */
  onClockRender(callback: (render: ClockRender) => void): () => void

  // Presenter clicker
  getClicker(): Promise<ClickerStatus>
  onClickerChanged(callback: (status: ClickerStatus) => void): () => void
  /** Wait for the next or previous button of the clicker, and remember that device. */
  pairClicker(): Promise<void>
  cancelClickerPairing(): Promise<void>
  forgetClicker(): Promise<void>
  setClickerEnabled(enabled: boolean): Promise<void>
  /** Keep the clicker keys away from the program in front, or not. */
  setClickerBlock(block: boolean): Promise<void>
  /** The Service page is shown and handles the keys itself while the window is in front. */
  setLiveKeysActive(active: boolean): Promise<void>

  // Updates
  getUpdate(): Promise<UpdateStatus>
  onUpdateChanged(callback: (status: UpdateStatus) => void): () => void
  /** Close the app now and install the downloaded version. Returns 'live' (and does nothing) while something is on the screens. */
  installUpdate(): Promise<LiveBlock>
  /** The waveform of a media:// file (video or audio), or null when it cannot be read. Made once per file. */
  waveform(url: string): Promise<Waveform | null>
  /** The language chosen when this window opened. */
  initialLanguage: Language
  /** The operator chose another language: every window shows its text in it. */
  onLanguageChanged(callback: (language: Language) => void): () => void
  setLanguage(language: Language): Promise<void>
  /** The operator closed the control window while something is on the screens. The app did not close. */
  onCloseBlocked(callback: () => void): () => void
  /** Close the app, also while something is on the screens (after the operator said yes). */
  quitApp(): Promise<void>

  // Hidden audio window
  onAudioRender(callback: (render: AudioRender) => void): () => void
  audioReport(report: {
    musicTake?: number
    musicTime?: number
    musicDuration?: number
    musicEnded?: boolean
    itemTake?: number
    itemTime?: number
    itemDuration?: number
    itemEnded?: boolean
  }): void
  /** Output level from a player window, 0..1 left and right. */
  audioLevels(source: string, l: number, r: number): void

  // Output windows
  onOutputRender(callback: (render: OutputRender) => void): () => void
  /** The output page listens now: send it what it must show (a render sent before this was lost). */
  outputReady(): void
  reportPlayback(info: PlaybackInfo & { ended: boolean }): void

  // Hidden PDF window
  onPdfJob(callback: (job: PdfJob) => void): () => void
  pdfPage(jobId: number, index: number, count: number, png: Uint8Array, text: string): void
  pdfDone(jobId: number, error: string | null): void
  pdfReady(): void
}

/** One PDF for the hidden window to turn into page pictures. */
export interface PdfJob {
  id: number
  /** The PDF file. */
  data: Uint8Array
  width: number
  height: number
}

/**
 * 'live': the action was not done, because something is on the screens (or an
 * audio item plays) and the action would stop it. null: the action was done.
 */
export type LiveBlock = 'live' | null
