# Changes

## 2.7.1 – 2026-12-26

- Fixed: clicking an on/off switch in Setup (the text for vMix, the corner clock, the remote control) could move the whole window away, so the screen looked empty, most of all on a small screen. The window now stays in its place.

## 2.7.0 – 2026-12-26

- New: the Bible verse in vMix, for the live stream. It shows as a bar over the camera, or full screen, with a transparent background. The main screen in the church still shows the verse full screen. Turn it on in Setup → "Bible for the live stream (vMix)", copy the two addresses, and add each one in vMix as a "Web Browser" input (1920 × 1080). No NDI and no other program is needed. The bar shows only while there is a verse, so it can stay on in an overlay channel. Open Media Console before vMix.
- "Edit the look…" changes the text for the stream, separately for the bar and for full screen: letter type, size, colors, alignment, shadow, reference, background and its opacity, and for the bar its place, width and round corners. The changes show in vMix at once. The text on the church screens keeps its own look.
- Songs and typed text can go to vMix too (an option, off at first).

## 2.6.1 – 2026-12-26

- Videos that are a different kind of file inside, even with a name that ends in .mp4 (for example an MPEG-TS file from a TV recorder or an editing program, which VLC plays), now get ready in a few seconds and with no quality loss. The app copies the same picture and sound into a real MP4 file, checks that it plays, and plays that copy. Before, it made the whole video again, which took minutes on a slow computer. The preview says "The screens cannot open this kind of file (mpegts)…". The original file does not change.

## 2.6.0 – 2026-12-21

- The phone remote is made for slides now. It shows the live slide, the next slide, "3 / 12", and the notes, with big buttons for the previous and next slide always at the bottom. You can also swipe on the slide, or tap a slide in "All slides" to jump to it.
- The remote shows the speaker notes of a PowerPoint file (.pptx), also for presentations that are already in the playlist. A− and A+ change the text size. Your own note on an item shows there too. Notes never show on the screens. PDF files have no notes.
- "Next slide" and the "Next" of the playlist are not next to each other any more, so a wrong tap cannot start a song. On the last slide the button says "Finish", because it takes the slides off the screens.
- The remote has three tabs: Live, Playlist and Music. It fits a phone (also on its side) and a tablet. For songs and the Bible it shows the text now and the text after it. Videos have +10 s.
- The remote is faster: slide changes show at once, and the pictures are much smaller. After the phone sleeps it connects again by itself, and it says clearly when there is no connection.
- Setup has a QR code for the remote: scan it with the camera of the phone and enter the PIN. Nobody has to type the address.
- Setup shows only the address that a phone on the same Wi-Fi can open. Addresses of a VPN (Tailscale) or of virtual networks inside the computer are left out. The page is also about a third of the size, so it opens faster.
- Fixed: while a message (a name and role, a notice) was on top of the slides, the arrow keys, the clicker and the remote could not change the slide. Now they can.

## 2.5.1 – 2026-12-12

- The Add (Agregar) menu in the playlist opens on top of the other panels again. Before, it was hidden behind them and could not be clicked.

## 2.5.0 – 2026-12-10

- Presets take the place of past services. A service started from a preset has the preset's name. The new save button in the bottom bar (a floppy disk) writes the playlist and program back into that preset; "Save as…" makes a new preset. A new service starts from the start screen. "+ New" and the list of past services are gone.
- Important: the app now keeps only the 5 newest service files. The first time a new service starts after this update, older services are deleted. Past services cannot be opened in this version: to keep one, open it in the version you have now and use "Save as preset" before you install this update.
- The Library tab lists the presets: copy a preset's playlist to this service, or start a service with it.
- While an item is on the screens, the preview follows the live slide, Bible verse or song stanza, so the arrow keys move both. Click another page to look at it without touching the screens; "Back to what is live" returns. "Go live" turns into "Take off the screens" while the item is live.
- The preview is simpler: the operator note is one line under the picture (it never shows on the stage screen), and the options are small buttons with the full sentence in their tooltip. Cues open with "+ Cues". New "?" buttons explain how things work.
- The top bar keeps only "Hide screens". Logo, Clear text and Black screen are used by key (. or B for black, Esc for the text, F1–F8 for favorites), on the remote, and per group on the Setup page.
- The Undo button left the playlist toolbar; Ctrl+Z still undoes. The Add button stays in its place when the panel is narrow.

## 2.4.2 – 2026-12-05

- PowerPoint slide timings work. When a slide has an "After" time in PowerPoint (Transitions), the slide changes by itself after that time when it is live. Slides with no time wait for you, like "on click". If the show is set to "Loop continuously", it goes back to the first slide after the last one. The thumbnails show each slide's time ("⏱ 5 s"), and the Live panel shows the seconds to the next slide. Changing the slide by hand starts the time of the new slide. You can turn this off for one presentation ("Change pages with the presentation's timings"). Animations inside a slide still do not play.
- YouTube videos (items that play from YouTube, and YouTube videos in PowerPoint) have "Quality" and "Captions (CC)". Quality chooses the picture size. Captions are off, or one of the video's captions: written by the channel (any language), generated by YouTube from the speech, or YouTube's translation into Spanish or English. The captions show on the screens over the video, at the bottom. Both are in the preview and, smaller, in the Live panel, and you can change them while the video plays: it goes on at the same time.
- When the preview shows a slide with a video, a new "Video on this slide" part says where the video comes from, has a play button for the preview, and has the YouTube choices. It also says that the video controls are in the Live panel when the slide is live.
- Adding two PowerPoint files at the same time no longer makes one of them fail (on computers that convert with LibreOffice).

## 2.4.1 – 2026-12-05

- PowerPoint videos now play. A video that is inside the .pptx, a video file that the presentation links to, and a YouTube video added with "Online Video" in PowerPoint all play on the screens when their slide shows, at the same place and size as in PowerPoint. The video starts by itself and keeps its last picture at the end. The Live panel then has play/pause, −10 s, +10 s, the time bar and the volume, like a normal video. In the preview, slides with a video have a "▶ Video" mark. Videos in a format the screens cannot play (for example .wmv) are converted once. A YouTube video needs internet.
- Videos that do not play are fixed by themselves. When a video is added, the app plays it for a moment, without sound, to check it ("checking that it plays…"). Only if the picture or the sound does not play on this computer (for example an iPhone video in HEVC, or Dolby sound), the app makes a playable copy once ("making a playable copy 40%"). The original file does not change. The preview says what did not play and why. A damaged file shows the reason as its error. If a video does not play on a live screen, the Live panel shows the reason.

## 2.4.0 – 2026-12-04

- New in "YouTube video…": "Play from YouTube (no download)". Paste the link, choose the picture size, and click Add. The video plays from YouTube during the service, without ads and without the YouTube buttons, title or "More videos". Volume, fades, start and end points, the time bar, the sound device and the sound copy for vMix work like for a downloaded video. Nothing is saved on the computer, so it needs internet the whole time: if the internet is slow or stops, the video waits or stops. For an important video, download it instead. The row shows "· YouTube"; if the link does not work (no internet, a private video), the row says "YouTube problem" and the preview has "Try again".

## 2.3.0 – 2026-11-28

- New corner clock: a small clock with the time now, in a corner of one screen, for the person in front who can see only that screen. It stays above everything, also above a PowerPoint or a browser after "Hide screens". Set it up on the Setup tab under "Corner clock": the screen, the corner, the size, seconds, and a dark box behind the numbers. The Stage drawer has a quick on/off. While it shows, the preview of that screen in the Screens column shows it too, and the screen has a "Clock" tag.
- New "Copy of the sound for the stream (vMix)" in the Audio tab: all the sound of the app (music, audio items, videos) also plays on a second device, with the same volume and fades. Choose a virtual audio cable there and use it as an audio input in vMix. The sound in the room does not change.

## 2.2.0 – 2026-11-23

- The app is now in Spanish. On the Setup tab, "Idioma / Language" switches between Español and English. The change shows at once on every screen, also on the output screens and the phone remote, and a video that is live keeps playing. Hymns and the Bible do not change.
- Nothing stops the live screens by accident. While something is on a screen (or an audio item plays), "+ New", opening another service, starting a preset and "Restart now" for an update are not done: a message says to click "Clear all" first. The same for removing the live item, or an Undo that would remove it. Closing the app while something is live asks first.
- Waveforms: the time bars of a video or audio item, in the preview and in the Live panel, show the sound of the file. A note says when the sound starts later in the file ("Sound starts at 0:42"), so a quiet start is not taken for a speaker problem. It also says when a video has no sound at all. Audio items now show their waveform in the preview.

## 2.1.0 – 2026-11-15

- New "Window capture…" in the Add menu of the playlist: show a window of another program on the screens, live. For example Brave, when the preacher wants to show a web page or a YouTube video that is not downloaded (Brave blocks the ads). "Cut off edges" hides the tabs and the address bar. The sound plays from that program. Keep the window open and not minimized.
- New "YouTube video…" in the Add menu: paste a link, choose video (MP4, with the picture size) or sound only (MP3), and the folder (Downloads the first time). The item is added to the playlist at once, and its row shows the download. It can go live when it is ready. The first time, the app gets the YouTube downloader (about 23 MB), so it needs internet.
- Hymnal: the old hymnal (Himnario antiguo) can be added. Choose its folder in the Hymnal tab: one PowerPoint (or PDF) and the music of each hymn, by number. Three buttons under the search choose Nuevo (N), Antiguo (A) or both, and each hymn shows (N) or (A) after its title.
- Hymnal: "Import from the old program…" copies the pictures, music and slide times of the old "Himnario Adventista" program into the hymnal folder. Run it again at any time to repair the folder; files already there are not copied again. When "Change folder…" picks the old program's folder, the app asks if it should import it.
- Hymnal: when you change a slide by hand (arrow keys or clicker), the slides keep changing by themselves: that slide starts its own time, and the next slides follow after their own times. Before, they waited for the music to reach the next slide.
- Hymnal: the switch "Slides change by themselves (slide times)" is also in the Hymnal tab. Turn it off to change every slide by hand.
- Hymnal: each slide shows its start time in the music and how long it stays, and the live row shows the seconds until the next slide.
- Fixed: when the Hymnal tab used the folder of the old "Himnario Adventista" program, the slides did not follow the music ("The slide times of this hymn are not known"). The app now reads the slide times from that program's own files.
- Fixed: after "Hide screens" was turned off, an output screen could stay black (the test screen worked, but not the live content) until the app was restarted.
- Fixed: when an output screen was connected again (for example a projector turned off and on), it could stay empty until the next change, such as the next slide.
- The output screens no longer leave and enter fullscreen each time Windows reports a display change.
- Presenter clicker: new switch "Keep the clicker keys away from other programs" on the Setup tab. When it is on, the program in front (for example Chrome or Zoom) does not get the clicker keys, so it does not scroll or type when you press Next or Previous. The same keys on the keyboard still work in that program. The switch is off by default. It is new: test it before a service, and turn it off if the clicker or the keyboard acts wrong. It does not work in programs that run as administrator.

## 2.0.1 – 2026-11-14

- Updates now come from the church's GitHub: github.com/iglesia-adventista-miramonte/iad7-media-console. Computers with version 1.5.0 or older update to this version by themselves, like any other update; no installer is needed. After that they update from the new place.
- This version has everything from version 2.0.0: the Hymnal tab (Ctrl+4, or Ctrl+H to search), where a hymn's music starts when it goes live and the slides follow the music, and the "Hide screens" button in the top bar, which shows the Windows desktop on the output screens (for Zoom, a browser or another program) while items stay live.
- It also has everything from version 1.5.0: the presenter clicker that works when another program is in front (Setup tab), and the Stage / Full screen switch on the Stage card.

## 2.0.0 – 2026-11-14

- This version has all changes of version 1.5.0 (below), and adds the Hymnal tab and the "Hide screens" button.
- New Hymnal tab (Ctrl+4, or Ctrl+H to open it and search): the hymns of the Himnario Adventista, from a folder of pictures and music. Search by number or title, choose "Sung", "Track only" or "No music", then add the hymn to the playlist or show it now.
- When a hymn goes live, its music starts and the slides follow the music. The arrow keys still change the slide. A double-click on a slide makes the music jump to that slide. The music stops when the hymn leaves the screens.
- The hymn files are not part of the app. Copy them into the hymnal folder (`Documents\Himnario`, or a folder chosen in the Hymnal tab). `npm run himnario` copies them from the old "Himnario Adventista" program.
- The music of a hymn is "Track only" unless you choose another kind. The app remembers the last choice on that computer.
- New "Hide screens" button in the top bar: it takes this app off the output screens, so they show the Windows desktop (Zoom, a browser, another program). The button is yellow while the screens are hidden; click it again to show the screens. Items stay live and sound keeps playing while the screens are hidden.
- The project is now at `github.com/iglesia-adventista-miramonte/iad7-media-console`, and updates come from its GitHub releases. A computer that has version 1.5.0 or older needs the 2.0.0 installer once; after that it updates itself from the new place.

## 1.5.0 – 2026-11-14

- Presenter clicker in the background: on the Setup tab, click "Pair clicker" and press the Next button on the clicker. Then its next, previous and black screen buttons work even when another program (for example Chrome) is in front. Only the clicker does this; the keyboard keeps working as normal. "Last button" shows each press, so you can test it.
- Stage screen: a new Stage / Full screen switch on the Stage card. Full screen shows what the audience sees on the whole stage screen, for example a lyric video for the singers. Stage messages still show on top.
- The Screens tab is now called "Setup".

## 1.4.0 – 2026-11-10

- New start screen when the app opens: continue the last service, start a new service from a preset, open a recent service, or start an empty one. "Start screen" in the bottom bar opens it again.
- Presets: "Save as preset" in the bottom bar saves the playlist and the program times with a name, the usual days (for example Monday and Wednesday) and the usual time. The app suggests the preset for today with the closest time. Enter continues the last service if it is from today, and otherwise starts the suggested preset.
- The Order tab is now called "Playlist".
- Presenter clickers: while slides are live, ↓ and ↑ go to the next and previous slide (before, they only moved the selection in the playlist).
- After the last slide, the next slide key now shows the idle screen. It no longer starts the next item, so a clicker cannot start a song by accident. Slides with Loop or Auto-advance work as before.

## 1.3.1 – 2026-11-04

- Bible tab: the verse list now scrolls by itself to keep the selected verse in view, for example with the arrow keys, a typed number or a search.
- Bible tab: the number grid on the left now scrolls to the selected verse or chapter.
- Fixed: the Bible tab could stop working the first time a Bible was added on a computer that had none.

## 1.3.0 – 2026-11-04

- Folders in the order now show their subfolders, up to 3 levels deep. Click a subfolder to open it. Search looks in all subfolders and shows where each file is.
- A folder that has media files in subfolders now becomes one folder item when you drop it on the order. Before, the files in its subfolders were left out.
- The file list of a big folder now shows all files, not only the first 200.
- Fixed: after a click on a checkbox, the keyboard and the clicker stopped working until you clicked somewhere else, and Space changed the checkbox instead of going to the next item.

## 1.2.0 – 2026-11-03

- The shared folder is now called "Resource folder". It can be any folder, on this computer or on the network.
- New "⋯" button on the Resource folder: "Change folder…" picks another folder, and "Clear" stops watching the folder. Items already in the order stay.
- The Resource folder title row now fits in the column, also with a long status like "Too many files".

## 1.1.0 – 2026-11-03

- Bible verses now cover the live slide or video instead of removing it. A video keeps playing under the verse. Press Esc once to remove the verse and show the slide again. You can turn this off in the Bible options.
- New Bible option "Back to Order after verse": when a verse leaves the screens, the Order tab opens with the live item selected. It is off by default.
- The left tabs are now Order, Bible and Library. Press Ctrl+1, Ctrl+2 or Ctrl+3 to open them.
- Shared folder: click its title to close or open it. Drag its top edge to change its height. Double-click the edge to go back to the normal size.
- The app has its own icon: a gold play button with a cross.

## 1.0.0 – 2026-10-29

- Service order with videos, pictures, PDF slides, PowerPoint files, songs and typed text. Preview, then "Go live".
- Output to several screens in groups (for example Main for the projector, Stage for the participant monitor). Idle screen with the church logo when nothing is live.
- Bible: search, picker, and download of free versions. Import of other versions from a file.
- Hymnal and other folders with search. Watching of the shared folder for new files.
- Background music with fade, and an audio output device.
- Stage screen: clock, countdown, messages, and the program of the service with the time left for each part.
- Library, favorites, hotkeys F1–F8, and past services.
- Keys for presenter clickers. Esc twice clears all screens.
- Remote control from a phone or another computer on the church network, with a PIN.
- Updates over the internet: a new version downloads by itself and installs when the app closes.
