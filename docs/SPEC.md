# Church Media Console — Specification (v0.1)

This file records the decisions from the design session (October 2026).
The design mockups are in `docs/design/`. Read `docs/design/README.md` first.

## 1. Goal

A free, simple desktop app for the church media team. It replaces the current
work method: a folder of files in order, PowerPoint, a video player, and
BibleShow, used one after the other.

The app must:
- Show an ordered list of items for one service (videos, slides, songs, Bible,
  images, countdowns).
- Send each item to one or more screens.
- Show a preview before an item goes live.
- Never show the Windows desktop on a screen during the service.

Non-goals for v1: song database with chords, live streaming, cloud sync.
A remote control from a phone or another computer on the church network is
planned as the last step (section 11).

## 2. Hardware and screens

The church computer has 3 screens:
- **Control monitor (back):** the app window. No output goes here.
- **Projector:** output group "Main".
- **Participant monitor (front):** output group "Stage".

Today Windows "duplicates" the projector and the participant monitor. With this
app, Windows must "extend" to all 3 screens. The app does the duplicate when it
is necessary (put both screens in the same group).

Requirements:
- Detect screens with Electron `screen` API. Listen for `display-added`,
  `display-removed`, `display-metrics-changed`.
- Save each screen assignment by display label + resolution + position, not
  only by id. Show a warning if a saved screen is missing.
- Each output content must scale to the resolution of its screen.
- Output windows: frameless, fullscreen, always on top, mouse pointer hidden.
  They stay open for the full session.

## 3. Stack

- Electron + TypeScript + React (renderer).
- One main process holds the full state. Output windows only render the state
  they receive over IPC.
- Media: HTML `<video>`, `<img>`, `<audio>`.
- PDF pages: `pdf.js` (or pre-render to PNG).
- PowerPoint: convert .pptx to PDF, then show it as PDF pages. On Windows use
  Microsoft PowerPoint when it is installed (through PowerShell, without a
  window). Otherwise use LibreOffice in headless mode
  (`soffice --headless --convert-to pdf`). Do not try
  to render .pptx directly. Animations in .pptx are not
  supported. Videos on the slides play over the slide pictures (section 6,
  "Videos in PowerPoint").
- Folder watching: `chokidar`.
- Storage: JSON files for services and settings. SQLite (or a JSON index) for
  the search index of large folders (hymns, Bible).

## 4. Data model (first version)

```ts
type ItemType = 'video' | 'slides' | 'song' | 'bible' | 'image' | 'audio' | 'countdown' | 'folder' | 'capture';

interface Output {        // one physical screen
  id: string;
  displayKey: string;     // label + resolution + position
  name: string;           // "Projector", "Participant monitor"
}

interface Group {
  id: string;
  name: string;           // "Main", "Stage", "Lobby"
  outputIds: string[];
  idle: 'logo' | 'background' | 'black' | 'loop';   // shown when nothing is live
  idleMediaPath?: string;
  live?: LiveState;       // current item, slide/verse index, play state
  layers: { background?: string; content?: string; text?: string; audio?: string };
}

interface ServiceItem {
  id: string;
  type: ItemType;
  title: string;
  path?: string;          // source file (original)
  localCopyPath?: string; // cached copy used for playback
  section?: string;       // "Before service", "Culto"
  notes?: string;        // a note for the operator, see 5.3
  status: 'pending' | 'live' | 'done';
  settings: Record<string, unknown>;  // per type, see section 6
  folderChoice?: string;  // for type 'folder': chosen file inside the folder
}

interface Service {
  id: string;
  name: string;           // "Culto Divino · Sáb 31 Oct"
  date: string;
  sourceFolder?: string;
  items: ServiceItem[];
}
```

## 5. Main screen layout

See `docs/design/Main.dc.html`. Dark theme (dim room).

### 5.1 Top bar
- Left: Service / Setup tabs (Setup was called Screens before). Center: app name. Right: clock and elapsed
  time, the "No output screen" chip when it applies, and the buttons.
- Button: **Hide screens**, the only one in the top bar. Logo, Clear text
  and Black screen are not there: during a service they are used by key or
  by hotkey (`.` or B for the black screen, Esc for the text, F1-F8 for a
  favorite), and they also stay on the remote control and on the Setup
  page (per group).
- **Hide screens** hides all output windows (it does not close them), so the
  output screens show the Windows desktop: a Zoom window, a browser, another
  program. This is the only case where a screen may show the desktop, and only
  the operator turns it on. While it is on, the button is yellow and says
  "Screens are HIDDEN — click to show". Items stay live and sound keeps
  playing. Output windows that open while it is on stay hidden. It is not
  saved: when the app starts, the screens show.

### 5.2 Left panel: Order / Bible / Library tabs

The Order tab is labeled "Playlist" in the app. This document and the code still call it the order.
- Tab order: Order, Bible, Library, Hymnal. **Ctrl+1** to **Ctrl+4** open them
  (from anywhere, also from an input). Each tab shows its key next to its name.

**Order tab**
- Items grouped by section. Each row: status, type icon, title, length or count.
- Status: done (check, gray, strike-through), LIVE (red), NEXT (blue).
- Progress bar "4 of 10 done".
- An item is marked done automatically when it ends (setting per item), or by
  the "Mark done" button.
- Drop files or folders to add them. Default order is by file name (01, 02…).
- The **Add** menu has: Files…, Folder…, **YouTube video…** and **Window
  capture…** (section 13).

**Folder items in the order (for example the hymnal, 613 files)**
- The folder row opens in place.
- Subfolders (up to 3 levels, the same limit as the Resource folder) open in
  place inside the list, above the files of their level, with the number of
  files. Only subfolders that have a media file inside are shown. Search looks
  in all subfolders and shows the subfolder of each result.
- A dropped folder becomes one folder item when it has more than 30 media files
  or has media files in subfolders. A smaller folder adds its files to the
  order. The index stops at 5000 files.
- It has a search input and a list with a fixed height (about 168 px) that
  scrolls inside.
- Search by number (a number alone puts that item first), by title, and by
  words in the lyrics. Ignore accents and case
  (`str.normalize('NFD').replace(/[̀-ͯ]/g, '')`).
- Build the search index once when the folder is added; update it when the
  folder changes. For .pptx, extract the text during conversion.
- ↑ ↓ move in the list, Enter chooses a file or opens a subfolder. The chosen
  file is saved in `folderChoice`. When a service is copied, the folder stays and the choice is
  cleared.

**Resource folder section (fixed at the bottom of the Order tab)**
- Called "shared folder" in the code (`sharedFolder`, `SharedSection`).
- Stays at the bottom while the order list scrolls above it. Its own file list
  scrolls, so it takes at most half of the column.
- Click the title to hide or show the list. When it is hidden, the "N NEW"
  count still shows in the title row. Drag the top edge to change the height;
  double-click the edge to go back to the normal size. Both are remembered on
  this computer.
- Watches any folder: on this computer or on the network, for example
  `\\MEDIA-PC\Compartida`.
- A **⋯** button in the header opens a small menu (it opens upward):
  **Change folder…** opens a folder dialog (at the current folder) to watch
  another folder. **Clear** (after a confirm) stops watching the folder
  and shows the "choose a folder" form again. Items already in the order stay.
- Shows files and subfolders. New items have a dot and a "N NEW" count.
- Subfolders open in place (option 1) and have an **All** button that adds all
  their files to the order in file-name order (option 2).
- Status per file: copying / converting (with progress) / ready / in order.
- Rules:
  - `chokidar` with `usePolling: true` for network folders, `awaitWriteFinish`,
    and a `depth` limit (3).
  - A folder is "ready" only when no file inside it changed for a few seconds.
  - Ignore `Thumbs.db`, `desktop.ini`, `.DS_Store`, files that start with `~$`.
  - Skip folders that start with "." (`.git`), `node_modules`, `$RECYCLE.BIN`
    and `System Volume Information`. Files of types the app cannot show are not
    watched at all.
  - First look at the folder: the status says "Looking…" and nothing is copied
    until it ends.
  - More than 1000 media files: stop watching, copy nothing, and say "Too many
    files" (someone chose a big folder such as Documents by mistake).
  - Show only subfolders that have a media file inside.
  - Copy each file to a local cache before playback.
  - Start .pptx → PDF conversion immediately.
  - Rename/move = delete + new. Do not remove items already in the order.
- The source computer name is not reliable from a share. Do not depend on it.

**Library tab** — see `docs/design/Library.dc.html`
- Library root folders (Himnario, Videos, Fondos, Anuncios, Música de fondo,
  Compartida) and the saved presets.
- Path bar, type filters, sort, file tiles (type, length, last used).
- Details panel: Add to order, Open in preview, Add to Favorites.
- A preset shows its playlist, with "Copy the playlist to this service" and
  "Start a service with this preset". Past services are not listed anywhere:
  the app keeps what the operator saves on purpose, which are the presets.
- "★ Favorites" is a library folder. It replaces the old Bookmarks panel.

### 5.3 Center: Preview
- Shows the selected item. Nothing goes on screens until **Go live**.
- **The preview follows what is live.** While the item in the preview is the
  one on the screens, the preview picture shows the live page, so the arrow
  keys move both together. This covers slides (PowerPoint pages and hymn
  pictures), Bible verses and song stanzas.
  A click on another page or verse stops the following and shows that one,
  without touching the screens; a chip over the picture, "Back to what is
  live", goes back. The following starts again by itself when the item
  leaves the screens or goes live again. Video time does not follow: the
  live copy in the Screens column shows it.
- "Send to" selector: a group or all screens.
- The **Go live** button becomes **Take off the screens** while the item is
  on the screens: it clears only the groups that show this item, and they go
  back to their idle screen. The item stays in the list. The button is an
  outline, not a filled red one, so the two are never taken for each other.
  The Enter key always means "go live".
- Keys: ← → slides or verses (also ↓ ↑ while slides are live in the target, and in the Bible tab while text is live), Space next item, Esc twice (within 1.5 s) clear all.
  Presenter clickers: Page Down / Page Up = next / previous slide, B or . =
  black screen on/off, Shift+F5 is ignored. F5 stays hotkey 5, so the
  slideshow button of a clicker can trigger it. One Esc alone does not blank
  the screens: it only removes a Bible verse that is live (see 5.5).
- A key press after the last slide takes the slides off the screens and shows the idle screen. It never starts the next item, so a clicker cannot start a song by accident. Slides with loop start again. Auto-advance still goes to the next item.
- Operator note and options (loop, auto-advance).
- The row with the item name holds the actions on the item: "copy again" when
  the copy failed, a check mark that marks it done or not done, "Send to", and
  "Go live" / "Take off the screens". Removing the item is not there: its row in
  the playlist has its own X, and the Delete key does it too.
- "Mark done by itself at the end" is a chip next to the note, with the other
  things that happen by themselves.
- The note is for the person at this computer ("start at minute 2", "skip
  slide 3"). It is one line under the preview picture; a click opens the
  field. It never goes to any screen, the stage screen included.
- Layout changes by item type, see section 6.

### 5.4 Right: Screens
- One card per group with small live copies of its screens.
- Layer clear buttons per group (Background, Text, Audio).
- Stage card shows: now, next, clock.
- New screens appear at the bottom with "add to a group".
- When no output screen is connected, a yellow box at the top says "Nothing
  goes to a screen", tells why (none set up, or none connected) and has a button
  to open the Setup tab. The top bar also shows a "No output screen" chip.
- "Edit groups" opens the group settings (screens per group, idle screen).

### 5.5 Bible tab
- The second tab, between Order and Library. Like Library, it uses the left column
  (search, version, picker, "Today" chips, Text style / Download / Import) and
  the center (location bar, Add to order, Show now, verse list). The Live panel
  and the Screens column stay visible.
- **Ctrl+B** opens the tab and puts the cursor in the search input, from
  anywhere.
- The Bible state (passage, selection, search) stays the same when the operator
  switches tabs.
- The Live panel row of live text has ‹ › buttons (same as ← →), so the
  operator can move verse by verse from the Order tab too.
- Search input: "jn 3 16", "sal 23:1-4", or words. Spanish short book names.
- Version selector. Use only public-domain or licensed versions (RV1909 is
  public domain).
- Location bar: "Libros › Salmos › 23 › 1", with previous/next chapter buttons.
  Each part is clickable and goes back to that step.
- "Today" chips: references already used in this service.
- **Picker in one area with a fixed height (300 px)**, one step at a time:
  1. Libro: 66 books, AT and NT, colored by type (Ley, Historia, Poesía,
     Profetas, Evangelios, Cartas y Apocalipsis).
  2. Capítulo: chapter numbers of the selected book.
  3. Versículo: verse numbers. Shift+click selects a range.
  - Books with 1 chapter go directly to the verse step.
- Search and picker share one state.
- Verse list on the right with LIVE and NEXT marks. ↑ ↓ move verse by verse.
- Buttons: Add to order, Show now.
- **Verse over a slide (option "Bible as overlay", on by default).** A
  full-screen verse covers the slide or video that is live, but does not remove
  it. A video keeps playing (with sound) under the verse. While the verse is up,
  ← → move through verses. When the verse is removed (one Esc, Clear text, or
  the next item), the same slide shows again and ← → move through slides. With
  the option off, a full-screen verse replaces the content (the old behavior).
  Lower-third verses always stay over the content. Songs always replace it.
- **Option "Back to Order after verse"** (off by default):
  when a verse leaves the screens, the Order tab opens with the live item
  selected.
- Both options are check boxes under the Bible tools and are saved in the
  settings (`bibleOptions`).

### 5.5b Hymnal tab
- The fourth tab (**Ctrl+4**; **Ctrl+H** opens it and puts the cursor in the
  search input). Left column: search, list of hymns, the hymnal folder. Center:
  the slides of the chosen hymn, the music choice, Add to playlist, Show now.
- **Hymnal folder.** The team copies the files into one folder; the app only
  reads it. `Letra/<number - title>/01.jpg…` (one picture per slide),
  `Musica/Cantado/<number - title>.mp3` (sung), `Musica/Instrumental/…` (track
  only), and an optional `himnos.json` (titles with accents, slide times). A
  hymn is found by the number at the start of the name. Default folder:
  `himnario/` in the project (dev copy) or `Documents\Himnario` (installed
  app); "Change folder…" chooses another one. See `himnario/README.md`.
- **Import from the old program.** "Import from the old program…" (Hymnal
  folder area) asks for the folder of the old "Himnario Adventista" program
  (it has `Letra` and `Resources\index.html`). It copies the pictures and the
  music into the hymnal folder and writes `himnos.json` from the old program's
  page, then the app reads the hymnal folder. Files already there with the same
  size are not copied again, so the import can run again to repair the folder.
  Progress and the result show under the folder path. If the hymnal folder is
  the old program itself, the import goes to the default folder.
- When "Change folder…" picks the old program's folder, the app asks: Import
  (recommended), Use this folder as it is, or Cancel. Used as it is, the titles
  and slide times come from its `Resources\index.html`.
- The hymn files play from the hymnal folder itself, as `media://hymnal/…`.
  They are not copied to the media cache: the folder is on this computer and
  is about 3.8 GB.
- Search by number (that hymn first, then numbers that start with it) or by
  words of the title. Accents and case do not matter. ↑ ↓ choose, Enter adds
  to the playlist, Ctrl+Enter shows now.
- A hymn in the playlist is a slides item (`ServiceItem.hymn`) with a music
  choice: Sung, Track only, No music. Track only is the default; another
  choice in the Hymnal tab is remembered on that computer. When it goes live the music starts on
  the audio layer and the background music fades out. The music stops when
  the slides of the hymn leave the screens.
- **Slides change by themselves (slide times)** (on by default, when the
  slide times are known): each slide has a start time in the music. When the
  music passes the start time of a slide, the screens show that slide.
  - A change by hand (arrow keys, clicker, remote) does not stop this: that
    slide starts its own time at that moment, and the next slides follow after
    their own times. The music does not move. (How: the main process adds an
    offset to the music time; pausing the music pauses the slides too. If the
    music jumps, for example someone moves it in the player, the offset is
    cleared and the slides follow the music again.)
  - A double-click on a slide makes the music jump to the start of that slide,
    and the slides follow the music again.
  - Off: every slide changes only by hand. The switch is in the hymn's preview
    (playlist) and in the Hymnal tab. The Hymnal tab choice is remembered on
    that computer, is used for hymns added or shown from there, and also
    changes the hymn that is live.
- Under each slide thumbnail: its start time in the music and how long it
  stays (`0:48 · 39 s`; the last slide: `2:06 → end`).
- The live row shows the seconds until the next slide (`next slide in 12 s`)
  while the slides change by themselves.
- A key press after the last slide of a hymn does nothing (the last slide
  stays). Esc Esc or the next item takes the hymn off.
- **Old hymnal (Himnario antiguo).** A second folder, chosen in the Hymnal tab
  ("Old hymnal (Antiguo)" › Choose folder…; `Settings.hymnalOldFolder`). It is
  not imported: the app reads it as it is. Every PowerPoint (`.pptx`, `.ppt`,
  `.ppsx`, `.pps`, `.odp`) or PDF whose name starts with a number is a hymn;
  music files with the same number are its music. Subfolders are read (4
  levels). Music in a folder whose name has "cant", "voz", "vocal" or "sung"
  is Sung; all other music is Track only.
  - Numbers are the same in both hymnals, so a hymn is known by book and number
    (`HymnInfo.book`, `HymnChoice.book`; no book = the new hymnal).
  - The PowerPoint becomes pictures in the media cache (PowerPoint or
    LibreOffice, like any PowerPoint in the playlist) the first time the hymn
    is chosen in the Hymnal tab or added. Until then the tab says "Making the
    slides from the PowerPoint…" and Show now waits.
  - The old hymnal has no slide times: its slides change by hand.
  - Its music plays from its folder, as `media://hymnal-old/…`.
- **Nuevo / Antiguo / Both.** When there is an old hymnal, three buttons under
  the search choose which hymnal the search shows (only one is on; the choice
  is remembered on that computer). Each hymn in the list has (N) or (A) after
  its title. A number search shows that number from both hymnals first.
  Playlist titles get " (A)" or " (N)" too.
- Later: hymns as real text over a background that can be changed, so the
  pictures are not needed. The song text layer (section 6, Song) is the base
  for that.

### 5.6 Bottom: Hotkeys + Audio / Message / Stage tabs
- **One slim bar (about 44 px), always visible.** From left to right:
  the name of this service (a click renames it), a **save** button (a floppy
  disk picture), **Save as…**, **Start screen**, hotkeys, music summary, and
  the Audio / Message / Stage buttons.
- A service started from a preset has the **name of that preset**, with no date
  added, the way a document opened from a template in Word keeps the template's
  name. Two services from the same preset have the same name; they are
  different services.
- The **save** button writes this playlist and program into that preset,
  keeping its name, days and time; it turns into a green ✓ for a moment. Its
  tooltip names the preset it writes to. **Save as…** asks for a name and makes
  another preset. With no preset yet, only "Save as…" shows.
- There is no "+ New" in this bar: a new service is started from the **start
  screen**, and "Save as…" is how a new preset is made.
- **Nothing stops the live screens by accident.** While something is on a
  screen (or an audio item plays), a new service, starting a preset, "Restart now" for an update, removing the live item, and an Undo that
  would remove the live item are not done: a message says to clear the screens
  first. Closing the control window asks "Close anyway?".
- A button opens its **drawer** above the bar (max 300 px, closed by default).
  A second click closes it. The drawer pushes the content up; it never covers
  the Live panel or the preview. Esc does not close it (Esc twice clears the screens).
- A **red dot** on Message or Stage while something from that tab is on a
  screen (a lower-third message; a stage message or a running countdown).
- **Hotkeys:** F1–F8 (logo, prayer background, offering video…). One press =
  live now. Only keys with a favorite show, as small chips. "+" opens
  Library › ★ Favorites, where hotkeys are edited.
- **Music summary:** play/pause, track name, time, **Fade out 3 s**,
  background volume.
- **Audio tab:**
  - Background music player (playlist, shuffle, now playing, time bar).
  - Previous, pause, next, **Fade out 3 s**.
  - Separate volume: background music and video/items.
  - Output level meter (L/R).
  - Output device selector (`setSinkId`).
  - **Copy of the sound for the stream (vMix).** A second device selector
    ("Off" by default). All the sound of the app (background music, audio
    items, video sound) also plays on this device, with the same volume, fades
    and auto duck. The sound on the main device does not change. Use: choose a
    virtual audio cable (for example VB-Audio Virtual Cable, "CABLE Input"),
    and in vMix add the other end ("CABLE Output") as an audio input. How: each
    player takes a copy of its sound (`captureStream`), applies its own volume
    (the copy does not include the element volume) and plays it on a hidden
    `<audio>` element with `setSinkId`. No copy when the second device is the
    same as the device the sound already plays on.
  - Auto duck: lower background music when a video plays.
  - Start background music after the last item.
- **Message tab:** lower-third text (name and role, urgent notice). Saved
  messages. Choose target group.
- **Stage tab:** messages only for the Stage screen ("5 min", "Wrap up", "Video
  ready", free text). Participant countdown controls (see 7).

### 5.7 Start screen and presets
- The start screen shows each time the app opens, and from "Start screen" in the bottom bar. It shows: Continue (the last service), the presets, and Empty service. Output windows stay on the idle screen while it is open.
- "Save as preset" in the bottom bar saves a copy of the order and the program, with a name, usual days (one or more) and a usual time. The same name replaces that preset. A service started from a preset opens this window with that preset filled in.
- The app saves the service it is working on, so a crash or a power cut cannot
  lose it, but it keeps no history: only the last few service files stay, and
  they are not listed anywhere. What the operator saves on purpose are the
  presets.
- Starting a preset always makes a new service, named after the preset. Items start as not done, and a folder keeps the folder but not the chosen file. Changes in that service never change the preset until the operator presses the save button in the bottom bar.
- Suggested preset: among the presets for today, the one with the usual time closest to now.
- Enter continues the last service if it is from today, if nothing is suggested, or if something is on the screens. Otherwise Enter starts the suggested preset.
- Screens and groups are not part of a preset.

### 5.8 Presenter clicker in the background (Windows)
- Setup tab, "Presenter clicker": "Pair clicker", then press the Next button on the clicker. The app remembers the device by its USB maker and model (VID and PID), so another USB port works too. Only a next or previous key pairs, and a key typed by a program never pairs.
- When Media Console is not in front, or another tab than Service is shown, the paired clicker still works: next and previous (→ ↓ Page Down, ← ↑ Page Up) step the slides or verse in the target, and B or . switches the black screen. Other keys from the clicker are ignored. Nothing can start an item from the playlist or clear the screens.
- When the Service page is in front, the clicker works through the normal keys (5.3), so a press never counts twice.
- Keys from other devices (the keyboard) are never used in the background. Windows still gives the clicker key to the program in front too.
- "Last button" shows the last press of the paired clicker, to test it. If a keyboard arrow also shows there, the keyboard and clicker share a receiver and cannot be told apart.
- "Works when another program is in front" turns the background part off. "Forget" removes the pairing.
- "Keep the clicker keys away from other programs" (off by default, saved with the pairing): the program in front does not get the keys of the paired clicker (→ ↓ Page Down, ← ↑ Page Up, B, .), so it does not scroll or type. The same keys from another keyboard still go to that program. It is on only while the app acts on the clicker in the background (not while the Service page is in front). It does not work in programs that run as administrator, because Windows does not ask the app about their keys.
  - How: a small helper process (`src/main/clickerGuard.ts`, the app's own program run as plain Node) puts a low-level keyboard hook in Windows (SetWindowsHookEx, WH_KEYBOARD_LL) and listens to raw input too. The hook can take a key away but does not know its device; raw input knows the device. When raw input has already told the device, a clicker key is taken away and a keyboard key passes. When it has not, the key is held until raw input tells (at most 40 ms), then dropped or typed again with SendInput. Keys that come while a key is held are held too and typed again in the same order.
  - The helper is a separate process so that Windows always gets a fast answer about each key, also when the main process is busy, and so that a failure in it cannot stop the app. It stops with the app.
  - If Windows does not tell the device for 4 keys in a row, the helper stops and the Setup tab says so. Keys then work as with the switch off.
  - MEDIA_CONSOLE_CLICKER_LOG=1 also prints what the helper does with each clicker key. MEDIA_CONSOLE_CLICKER_TEST=clicker, keyboard or silent makes the helper treat keys typed by a program as keys from the clicker, from a keyboard, or from a device that raw input never reports (for tests without a clicker).
- How: Windows raw input (RegisterRawInputDevices with RIDEV_INPUTSINK on the control window), called through koffi. MEDIA_CONSOLE_CLICKER_LOG=1 prints every key with its device.

## 6. Preview by item type

See `docs/design/Preview-*.dc.html`.

- **Video:** player, time bar with start/end points and cue markers, −10 s,
  +10 s, jump to cue, volume. When it ends: go to next item / go to idle screen
  (default) / black / hold last frame / loop. Audio output device, fade in/out
  (on by default), stop background music (on by default).
  All of that is one row under the time bar: what happens at the end, the
  volume, the output device, a chip for the fade and one for the background
  music, and "+ Cues". The cue name field opens only when "+ Cues" is clicked,
  and the cues are listed under the row when there are any. "Set start" and
  "set end" are arrows on the time bar row, with the time next to the arrow
  when a point is set.
- **Song:** verse order chips (drag, repeat, skip; chorus support), verse
  thumbnails, background (video loop), text size and position, max lines,
  optional instrumental track.
- **Bible:** verse on screen with reference; long verses split into screens with
  "…"; verses per screen; reference position; version name; full screen or
  lower third; optional second version.
- **Countdown:** duration or until a clock time; text above; action at 0:00;
  also show on Stage.
- **Image:** Fit / Fill (crop) / Blur sides; background; auto next after N s;
  rotate by EXIF.
- **Slides (PDF from .pptx):** page view, page thumbnails, and one row under
  the picture: the operator note, then the pages that change by themselves
  (auto-advance with its seconds, loop, PowerPoint times), then back,
  "3 / 12", forward. Each of those is one small button with an icon; the
  whole sentence is in its tooltip.
- **Videos that do not play.** An .mp4 can have a picture or sound format
  that the screens (Chromium) cannot play on this computer, for example HEVC
  (H.265) without the Windows decoder, or Dolby (AC-3) sound. So each video
  file, after the copy to the media cache, is tried once in a hidden window
  with the same player as the screens (`src/main/playCheck.ts`): it plays for
  1.5 s at volume 0, and the app checks that pictures came out and that the
  sound was decoded. The row shows "checking that it plays…".
  - Only when the picture or the sound does not play, ffmpeg (which comes with
    the app) makes a playable copy in the media cache: H.264 picture and AAC
    sound. When only the sound does not play, the picture is copied as it is
    (fast). The row shows the progress. The original file does not change.
  - When the player cannot open the file at all, but ffmpeg sees a picture
    and a sound in formats the player knows (H.264, VP8, VP9, AV1; AAC, MP3,
    Opus, Vorbis, FLAC), only the kind of file is wrong: for example an
    MPEG-TS file (from a TV recorder or some editors) named .mp4, which VLC
    plays but Chromium cannot open. Then the picture and the sound are first
    copied as they are into an MP4 file (a few seconds, no loss), and that
    copy is tried in the player. Only if it still does not play are the
    picture and the sound made again. The preview says "The screens cannot
    open this kind of file (mpegts)…".
  - The preview then says what did not play and its format, and the player's
    message; the info line shows "playable copy".
  - The result is saved next to the cached file, so a video is tried only once.
  - A file that does not play and cannot be copied (for example a damaged
    file) shows an error with the reason in the row and the preview.
  - When a video does not play on a live screen anyway, the live row shows
    the player's error ("Does not play: …").
- **Videos in PowerPoint.** The PDF of a .pptx has only a still picture of
  each video, so the app also reads the slides of the .pptx
  (`src/main/slideVideos.ts`) and finds the first video of each slide:
  - a video file inside the .pptx: copied out to the media cache;
  - a video file linked from the .pptx: copied to the media cache (a missing
    file is left out);
  - a YouTube "Online video": plays from YouTube like a YouTube item that
    plays from the internet (section 13), at 1080 lines at most, from the start
    time of the link if it has one. Other websites are left out.
  - Files that the screens cannot play (for example .wmv, .avi) are converted
    to MP4 once, with the ffmpeg that comes with the app.
  - Hidden slides are not in the PDF, so their videos are skipped.
  When a slide with a video shows, its video plays over the slide picture, at
  its place on the slide, from the start. It starts by itself (not on a
  click, as PowerPoint can do) and keeps its last picture at the end; the
  slide stays. The live row then has the video controls (play/pause, −10 s,
  +10 s, time bar, volume), and the sound follows the usual rules (one output
  plays it, sound device, vMix copy, auto duck). The thumbnails mark slides
  with a video ("▶ Video"), and the info line counts them. When the preview
  shows a slide with a video, a "Video on this slide" part says where the
  video comes from, has a button to play it in the preview (no sound), and
  for YouTube has the picture size and captions (section 13, "Picture size
  and captions"), chosen per slide. It also says that the video controls are
  in the live bar when the slide is live. A video that
  cannot be read is left out, and the slide shows its still picture. Not
  supported: more than one video on a slide, videos inside a group of shapes
  (placed at the group's place), sound-only files on slides, and animations.
- **Slide timings in PowerPoint.** A .pptx can change slides by itself
  ("After" time on a slide transition, `advTm`), and a slide show can be set
  to loop ("Loop continuously until Esc", `presProps.xml`). The PDF does not
  keep these, so the app reads them from the .pptx (`src/main/slideVideos.ts`,
  `slideShow()`), together with the videos:
  - Each page gets the time of its slide, or no time.
  - When the item is live, a page with a time goes to the next page by itself
    after that time; a page with no time waits for the operator (the same as
    "on click" in PowerPoint). The live row shows the countdown.
  - On the last page: if the show loops, it goes back to page 1; if not, it
    stays.
  - Changing the page by hand starts the time of the new page.
  - The thumbnails show each page's time ("⏱ 5 s"). The option "Change pages
    with the presentation's timings" is on by default and can be turned off
    for one item. The item's own "Next page every N s" replaces the
    presentation's timings while it is on.
  - Not kept: animations and transition effects inside a slide, and the
    "after" time of an animation (only the slide's own time).
  Why still a PDF: the pictures work in every part of the app (preview,
  thumbnails, platform screen, remote control, Bible text and logo over the
  slides) and do not need PowerPoint on the computer. The other ways were
  looked at: pictures straight from PowerPoint (same result, needs
  PowerPoint), a video made by PowerPoint (keeps animations, but takes minutes
  per file), and running the PowerPoint slide show itself on the projector
  (keeps everything, but it is outside the app's windows, so no preview,
  no text over it, and only on Windows with PowerPoint). The last one is an
  open question (section 10).
- **Window capture:** the live window, "Change window…", and "Cut off edges"
  (top, bottom, left, right, in % of the window). See section 13.

## 7. Stage screen (participant monitor)

It never shows the item notes or the speaker notes of a PowerPoint: those are for the operator (5.3). To say
something to the people on the platform, use a Stage tab message.

- Large clock.
- Participant countdown: for example "Sermón 30:00". Yellow at 5 min, red at 0,
  then counts up ("+2:15").
- Current item and next item.
- Messages from the Stage tab.
- Controlled from the Stage tab: start, pause, reset, set time.
- Program of the service: parts with a start time (for example 9:00 Welcome,
  9:10 Prayer, 9:45 Sermon) and an optional "who". A part ends when the next
  part starts. It follows the clock only (no button, not linked to the order).
  The stage screen shows the part now, its time left (yellow at 5 min, red in
  the last minute) and the next part; the bottom bar of the control window
  shows the part now and its time left. Never on the main screen.
- The program is edited in the Stage drawer and saved with the service. "Save
  as template" keeps it for new services; "Use template" copies it into this
  service. Each stage group has a "Show the program times" option (default on).

- Layout switch on the Stage card in the Screens column: **Stage** (the layout above) or **Full screen** (only what the audience sees, on the whole screen, for example a lyric video for the singers). Stage messages show on top in both. The choice is saved with the group.

### 7.1 Corner clock (above everything)

- A small clock with the time now (24-hour, optional seconds) in one corner
  of one output screen. For the presenter, for example over a presentation.
- It is above everything: above the app's output windows and above other
  programs, also after "Hide screens" (for example a guest's PowerPoint slide
  show on the projector).
- Setup page, "Corner clock": on/off, the screen (a named output), the corner,
  the size (3–40 % of the screen height), seconds, and a dark box behind the
  numbers. The Stage drawer has a quick on/off. Saved in settings.
- While the clock shows, the preview of its group in the Screens column
  shows it too (same corner and size), and its screen has a "Clock" tag.
- How (`src/main/clockWindow.ts`): its own small window, frameless,
  transparent, always on top, takes no focus, mouse clicks pass through. It
  is put in front again every 2 s and after "Hide screens" changes, because on
  Windows the always-on-top window raised last is in front. It is not shown
  on the console screen, and it closes when its screen is not connected.

## 8. Idle screen (instead of the desktop wallpaper)

- Output windows never close during the service.
- When nothing is live, each group shows its idle screen:
  Main → logo or background; Lobby → announcements loop; Stage → clock + next.
- Set per group in "Edit groups".
- Default "when it ends" action for items: go to idle screen.

## 9. Build order

1. Electron app: list screens, open a test fullscreen window on each one,
   save screen assignments.
2. Service order with video and image items; next / previous; Go live to one
   group.
3. Groups (Main, Stage) with different content; idle screen.
4. Preview panel with "Go live".
5. PDF slides with `pdf.js`; .pptx → PDF conversion with PowerPoint or LibreOffice.
6. Bible: data import, search, picker.
7. Folder items with search (hymnal); search index.
8. Shared folder watching (the "Resource folder" in the UI).
9. Audio panel (background music, fade, duck, device).
10. Stage screen: clock, countdown, messages.
11. Library tab, Favorites, hotkeys, past services.
12. Remote control on the local network (section 11).
13. Updates over the internet (section 12).

## 10. Open questions

- Which Bible versions does the church have a license for?
- Hymn source: .pptx files, text files, or both? Real numbering?
- Does the graphics card drive 3 separate (extended) screens? Test once.
- Is a Lobby screen needed (screen 4)?
- NDI output to vMix (each output screen as its own NDI source, with sound),
  instead of the vMix desktop capture? Needs a native NDI module and the NDI
  runtime on the church PC. Not started. Not needed for the Bible text: see
  section 14.
- A "Play in PowerPoint" mode for .pptx items that need animations: the app
  starts the PowerPoint slide show on the projector screen (Windows, through
  PowerPoint itself) and the operator's next/previous controls drive it.
  Text, logo and the preview would not show over it. Not started.

## 11. Remote control (local network)

A second person can control the service from a phone, a tablet or another
computer on the same network. The remote is a web page served by the app. No
app is installed on the remote device.

**Setup (Setup tab, "Remote control" section)**
- Off by default. A switch turns it on.
- A PIN of 4 to 8 digits. The app makes a random 4-digit PIN the first time.
  Changing the PIN signs out all remotes.
- The section shows a QR code to scan with the phone (it has the address, not the
  PIN), and the address to open (for example
  `http://192.168.1.20:5050`) and how many remotes are connected. Addresses of
  a VPN or of virtual networks (WSL, virtual machines) are left out, because a
  phone on the Wi-Fi cannot open them. They show only when there is no other.
- Port 5050 by default. If the port is in use, the section shows an error.
- The first time, Windows asks to allow the app through the firewall. Choose
  "Private networks".

**Security**
- The remote must enter the PIN once. The app then gives the browser a cookie,
  so the PIN is not asked again until the app restarts or the PIN changes.
- After 5 wrong PINs from one address, that address must wait 1 minute.
- The remote can only run the commands in the list below. It cannot read or
  change files, settings or the order.

**What the remote shows**
- Three tabs: Live, Playlist and Music.
- Live tab, for the group in the target that shows slides or text: the slide,
  "3 / 12", a small picture of the next slide, and the notes. For Bible and
  song text: the text now and the text after it. A bar at the bottom, always in
  reach of the thumb, has the previous and next slide buttons.
- **Notes:** the speaker notes of the slide, from the PowerPoint file (.pptx;
  a PDF and an old .ppt have none), and the operator's note on the item (5.3).
  A− and A+ change the text size; the device remembers it. Both kinds of notes
  show only on the remote (and the operator's note in the preview), never on a
  screen.
- The order (with LIVE and NEXT marks and the operator's note), and what each
  other group shows now: the title, the slide picture, and the video time.
- The background music: track, playing or paused.
- A dot that shows if the remote is connected to the app. Without a connection
  the buttons are off and a message says so. After the phone sleeps, the page
  connects again by itself.

**What the remote can do**
- Next, Previous.
- Go live with an item (tap the item, then "Go live"), to the target chosen
  on the remote (All or one group).
- Slides and Bible/song text: previous and next page, with the buttons, with a
  swipe on the slide, or with the arrow keys on a computer. On the last slide
  the button says "Finish", because it takes the slides off the screens. A swipe
  never does that. These controls do not start the next item: only "Next" of
  the playlist does.
- "All slides": small pictures of all slides; tap one to show it.
- Video: play, pause, back and forward 10 s.
- Clear a group. Black screen and Logo on and off. Clear text.
- Background music: play, pause, next, fade out.

The remote does not show video, only titles and pictures. It does not add,
remove or edit items, and it does not change screens or groups: those need the
main computer.

**Technical**
- The main process runs a Node `http` server. `GET /` serves the remote page
  (built by Vite as `remote.html`; in dev mode the request goes to the Vite
  dev server). `POST /api/login`, `POST /api/command`, `GET /api/events`
  (Server-Sent Events with the remote state, at most about 4 times a second),
  `GET /api/pages?item=…` (the pictures of all slides of an item),
  `GET /media/…` (pictures from the media cache; with `?w=320` or `?w=1080` a
  small JPEG, because the page pictures are too big for a phone on slow Wi-Fi).
- The first change is sent at once, the next ones at most every 250 ms. A small
  "ping" event every 10 s lets the page see that the connection still works.
- The commands call the same functions as the control window, so the control
  window and the remote always show the same state.

## 12. Updates over the internet

New versions are published on GitHub Releases
(`github.com/iglesia-adventista-miramonte/iad7-media-console`, a public repository). The installed
app updates itself from there. No server of our own is needed.

**On the church computer**
- The app looks for a new version once, when it starts. Without internet
  nothing happens and nothing is shown.
- A new version downloads quietly in the background. While it downloads, the
  top bar shows "Downloading version 1.3.0 (40%)".
- When it is downloaded, the top bar shows "Version 1.3.0 is ready" (green).
  It installs when the app closes. The next start is the new version.
- The app never restarts by itself, so an update never stops a service.
  Clicking the green notice asks first, then closes the app, installs the new
  version and opens it again.
- Nothing about updates is ever shown on an output screen or on the remote.
- Only the installed app updates. The dev copy and the portable .exe do not.
- Settings, services, the media cache and Bibles are in the user data folder,
  so an update keeps them.
- Hovering the app name in the top bar shows the version.

**Publishing a new version**
- Usually on GitHub: pushing a version tag (for example `v2.4.1`) starts the
  workflow `.github/workflows/release.yml`. On a Windows machine at GitHub it
  checks the code, takes the notes of that version from `CHANGELOG.md`, makes
  the release and runs `npm run release`, with GitHub's own token. So a
  release can be made from any computer (or a cloud session).
- On the developer computer (Windows), the same can be done by hand:
- `npm run release` builds the installer and uploads it to a new GitHub
  release, with `latest.yml` (the app reads it to find the new version) and the
  `.blockmap` (so the app downloads only the parts that changed).
- It needs a GitHub token with write access to the repository in the
  `GH_TOKEN` environment variable. The token is only on the developer
  computer, never in the app.
- The `ship` skill (`.claude/skills/ship/`) does all the steps.

## 13. Window capture, YouTube download and YouTube streaming

Both are in the **Add** menu of the playlist.

**Window capture** (item type `capture`)
- Shows a window of another program on the screens, live: for example Brave,
  when the preacher wants to show a web page, or a YouTube video that was not
  downloaded. Brave blocks the ads itself.
- "Window capture…" opens a list of the open windows with a small picture of
  each. The windows of this app are not in the list.
- Only the picture is taken. The sound plays from that program itself.
- The window must stay open and not minimized (Windows stops drawing a
  minimized window). It can be behind other windows.
- "Cut off edges" hides parts of the window, for example the tabs and the
  address bar of a browser. The part that stays fills the screen as much as it
  can, centered. F11 in the browser (full screen) also hides them.
- The window id changes when the program is opened again. Then the preview
  says that the window was not found, and "Change window…" chooses it again.
  The output screens show black in that case, never a message.
- The window is not a file, so it is not copied to the media cache. This is the
  only item type that depends on another program.
- How: `desktopCapturer.getSources` in the main process lists the windows; the
  screen pages show the window with `getUserMedia` (`chromeMediaSource:
  'desktop'`). The app allows this video-only request only for its own pages.
  Small copies in the Screens column use 8 pictures per second, the preview 15,
  the output screens 30.

**YouTube download** (a `video` or `audio` item with `ServiceItem.youtube`)
- "YouTube video…" opens a dialog: paste the link, and the app looks it up
  (title, channel, length, picture, sizes).
- Choose "Video (MP4)" or "Sound only (MP3)". For video, choose the picture size
  (144 to 4K, with the size of the file). The default is 1080 or the largest
  size below it. Choose the folder: the Downloads folder the first time. The
  app remembers the last choices (`Settings.youtube`).
- "Download and add" adds the item to the playlist at once. The row shows the
  download (a small bar and %), then "joining picture and sound…" or "making
  MP3…", then the normal copy to the media cache. It can go live when it is
  ready, like any other file.
- If the download fails, the row says "download failed" (the reason is in the
  preview and as a tooltip), and the preview has "Download again".
- Removing the item stops its download; Undo starts it again. If the app closes
  during a download, it continues the next time the service opens.
- Videos are MP4. The app prefers H.264 at the chosen size, so older computers
  play them smoothly; above 1080 YouTube has only VP9 or AV1.
- Download only videos that the church may show.
- How: `yt-dlp` (https://github.com/yt-dlp/yt-dlp). It is downloaded from its
  GitHub releases the first time (about 23 MB) into `<user data>/tools`, and it
  updates itself (`yt-dlp -U`) when it is older than a week, because YouTube
  changes often. `ffmpeg` comes with the app (`ffmpeg-static`, unpacked from
  app.asar). yt-dlp needs a JavaScript program for YouTube: the app itself runs
  as Node.js for that (`ELECTRON_RUN_AS_NODE=1`, `--js-runtimes node:<app>`).

**YouTube streaming** (a `video` item with `ServiceItem.youtube.mode = 'stream'`)
- The third choice in the same dialog: "Play from YouTube (no download)". It
  asks for the picture size, not for a folder. The button is "Add".
- The video plays from YouTube during the service: only the picture and the
  sound, in the app's own video player. No ads, no YouTube buttons, title or
  "More videos". Volume, fades, start and end points, the time bar, the sound
  device, the level meter and the sound copy for vMix work like for a file.
- This is the one exception to "play media from a local cached copy": nothing
  is saved, so it needs internet the whole time. If the internet is slow or
  stops, the video waits or stops. The dialog says so, and says to download an
  important video instead.
- When the item is added (and when the app starts again), the app checks the
  link: the row says "checking the link…", then shows the length and
  "· YouTube". A problem (no internet, a private video) shows in the row
  ("YouTube problem", the reason as a tooltip and in the preview) with "Try
  again". The preview line says "plays from YouTube (needs internet)".
- There is no waveform under the time bar (the app has no file to read).
- How:
  - yt-dlp gives the addresses of the picture and of the sound (`-J -f`). The
    app asks for H.264 at the chosen size and AAC stereo sound, so older
    computers play them smoothly; above 1080 it is VP9. YouTube sends the
    picture and the sound as two files.
  - The pages load `media://youtube/video?h=…&link=…` and
    `media://youtube/audio?…`. The main process gets the bytes from YouTube
    in pieces of 2 MB and keeps up to 320 MB of pieces in memory. All players
    (preview, small copies, every output screen) use the same pieces, so each
    piece comes from YouTube only once. The next piece is fetched ahead.
  - The answer to a player's request is the whole part it asked for (usually
    from a point to the end of the file), filled piece by piece while the
    player reads it. A shorter answer does not work: the player takes it as
    the end of the file and cannot jump.
  - YouTube's addresses stop working after about 6 hours. The main process
    asks yt-dlp again when they have less than 20 minutes left, or when
    YouTube refuses them (403/404/410). The pages keep the same media://
    address.
  - The output with the sound plays the picture (muted) in the `<video>` and
    the sound in a hidden `<audio>` element. The sound follows the picture:
    it starts, stops and jumps with it. A timer (5 times a second) checks the
    two: when one of them waits for data from the internet, the other one
    waits too. More than 0.3 s apart: the sound jumps to the picture. More
    than 0.08 s: the sound plays 3 % faster or slower until it is less than
    0.02 s apart. (Measured: about 0.05 s apart after the first seconds.)
    The other outputs and the small copies load only the picture.

**Picture size and captions** (YouTube items that play from the internet, and
YouTube videos in PowerPoint)
- In the preview, and smaller in the live bar while the video is live:
  - **Quality**: the largest picture size, from the sizes the video has. A
    YouTube item starts at the size chosen in the dialog; a video in
    PowerPoint at 1080. A smaller size needs less internet.
  - **Captions (CC)**: off (the default), or one of the video's caption
    tracks: the ones the channel wrote (every language), the ones YouTube
    made from the speech ("auto-generated", in the spoken language), and
    YouTube's own translation of those into Spanish and English ("auto-
    translated"), when there are no written captions in that language.
    Language names show in the app's language.
- The choice is saved with the item (`ItemSettings.youtube`, and
  `ItemSettings.slideYoutube` per page for PowerPoint) and goes to the live
  screens at once. Before it is saved, the app gets the new addresses and the
  captions ready ("loading…"), so the change on the screens is quick. A new
  picture size goes on at the same time in the video; the picture can stop
  for a moment.
- The captions show on every screen that shows the video (and in the preview
  and the small copies), over the video at the bottom, white text on a dark
  box, like on YouTube. Their size follows the size of the video (4.4 % of
  its height), so a small video on a slide has small captions.
- How:
  - yt-dlp's answer (`-J`) has the sizes (`formats`) and the caption tracks
    (`subtitles`, `automatic_captions`), so no other call is needed. The
    pages ask with `youtubeOptions(link)`.
  - The pages load `media://youtube/captions?track=…&link=…` (JSON). The main
    process gets the WebVTT file from YouTube once, reads it into captions
    (`src/main/captions.ts`), and saves them in the media cache. For the
    auto-generated captions, the very short captions YouTube adds between
    lines are left out, so the two lines move up like on YouTube.
  - The app shows the captions itself, not the player's own captions, so they
    look the same on every screen.

## 14. Bible text for the live stream (vMix)

The church streams with vMix. The people in the church see the verse full
screen on the main screen; the people at home see the preacher with the verse
in a bar, or the verse full screen.

- The app serves two web pages, and vMix opens them with its "Web Browser"
  input, which keeps a transparent background. No NDI and no extra program.
  - `/bar`: a band at the bottom (or top), over the camera.
  - `/full`: the text over the whole picture.
- Both show the text that is on the first group that is not a stage screen, at
  the same time as that screen. With no text the page is fully transparent, so
  the bar can stay on in a vMix overlay channel. The operator of vMix chooses
  what to show; the app does not control vMix.
- Bible only, or also songs and typed text (an option, off by default).
- The black screen and the logo hide the text here too.
- Look: its own style for each page, separate from the text on the church
  screens. Font, largest size, colors, alignment, shadow, capitals, reference,
  background color and opacity; for the bar also bottom or top, space to the
  edge, width and round corners. Long text gets smaller; the bar is never
  higher than 32 % of the picture. The editor has a preview, and changes show
  in vMix at once.
- Setup page: on/off (off by default), port (5051), the two addresses with a
  copy button, a dot that is green when vMix has the page open, and "Edit the
  look…".
- If the app closes, the text goes away after 4 s, so an old verse does not
  stay on the stream. The page connects again by itself when the app is back.
- Open the app before vMix: a page that vMix could not open must be reloaded in
  vMix.
- How: `src/main/stream.ts`, a server of its own, so the remote control can
  stay off. The pages have no PIN: they show only this text and take no
  commands. The text goes to them with Server-Sent Events. The page
  (`stream.html`, `StreamText.tsx`) uses only plain CSS, because the browser
  inside vMix can be some years old.
