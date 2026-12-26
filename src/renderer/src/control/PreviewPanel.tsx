import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ContentLayer, EndAction, ImageFit, ItemSettings, ServiceItem, ServiceState } from '../../../shared/types'
import { formatTime, strings } from '../strings'
import { ScreenView, type PlaybackReport } from '../view/ScreenView'
import { useAudioDevices } from './AudioTab'
import { BiblePreview, SongPreview } from './BiblePreview'
import { CapturePreview } from './CaptureItem'
import { useHymnalState } from './hooks'
import { hymnKey, HymnMusicOptions, playableAudio, SlideTime } from './HymnalView'
import { MediaButton } from './MediaIcons'
import { useWaveform, WaveNote, WaveTrack } from './Waveform'
import { YoutubeViewControls } from './YoutubeViewControls'
import { defaultYoutubeHeight } from '../../../shared/youtube'
import { InfoTip } from './InfoTip'

const api = window.mediaConsole

const endActions: EndAction[] = ['next', 'idle', 'black', 'hold', 'loop']
const fits: ImageFit[] = ['fit', 'fill', 'blur']
const noOverlays = { black: false, logo: false }
const blackIdle = { kind: 'black' as const, media: [], interval: 8 }

/**
 * Preview of the selected item (SPEC 5.3). Nothing goes on the screens until
 * "Go live". The picture uses the same view as the output windows.
 */
export function PreviewPanel({ state, item }: { state: ServiceState; item: ServiceItem | null }) {
  if (!item)
    return (
      <section className="panel preview">
        <div className="preview-head">
          <h2 className="label">{strings.previewLabel}</h2>
          <TargetSelect state={state} />
        </div>
        <div className="preview-box preview-empty">
          <span className="dim">{strings.noSelection}</span>
        </div>
      </section>
    )
  if (item.type === 'bible') return <BiblePreview key={item.id} state={state} item={item} />
  // A folder shows its chosen file.
  if (item.type === 'folder') {
    if (!item.child)
      return (
        <section className="panel preview">
          <div className="preview-head">
            <div className="preview-title">
              <span className="title-row">
                <span className="selected-title">{item.title}</span>
                <ItemActions item={item} />
              </span>
              <span className="dim mono">{strings.fileCount(item.folder?.count ?? 0)}</span>
            </div>
            <TargetSelect state={state} />
          </div>
          <div className="preview-box preview-empty">
            <span className="dim">{strings.folderChooseHint}</span>
          </div>
        </section>
      )
    return <PreviewPanel state={state} item={item.child} />
  }
  if (item.type === 'song') return <SongPreview key={item.id} state={state} item={item} />
  if (item.type === 'countdown') return <CountdownPreview key={item.id} state={state} item={item} />
  if (item.type === 'capture') return <CapturePreview key={item.id} state={state} item={item} />
  return <ItemPreview key={item.id} state={state} item={item} />
}

export function TargetSelect({ state }: { state: ServiceState }) {
  return (
    <label className="target">
      <span className="label-inline">{strings.sendTo}</span>
      <select className="input select" value={state.target} onChange={(e) => void api.setTarget(e.target.value)}>
        <option value="all">{strings.allScreens}</option>
        {state.groups.map((g) => (
          <option key={g.config.id} value={g.config.id}>
            {g.config.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * "Go live" while the item is not on the screens, "Take off the screens" while
 * it is. Taking it off clears only the groups that show this item; the item
 * stays in the list and the group goes back to its idle screen.
 *
 * The "⏎" hint is only on "Go live", because the Enter key always means
 * "go live", also while the item is on the screens.
 */
export function GoLiveButton(props: {
  state: ServiceState
  item: ServiceItem
  layer?: 'content' | 'text'
  disabled?: boolean
  onGoLive: () => void
}) {
  const { state, item, layer = 'content', disabled, onGoLive } = props
  const live = state.groups.filter((g) => (layer === 'text' ? g.live.text?.itemId : g.live.content?.itemId) === item.id)
  if (live.length > 0)
    return (
      <button
        className="btn btn-take-off"
        title={strings.takeOffHint}
        onClick={() => live.forEach((g) => void (layer === 'text' ? api.clearText(g.config.id) : api.clear(g.config.id)))}
      >
        {strings.takeOff}
      </button>
    )
  return (
    <button className="btn btn-live" disabled={disabled} onClick={onGoLive}>
      {strings.goLive} ⏎
    </button>
  )
}

function ItemPreview({ state, item }: { state: ServiceState; item: ServiceItem }) {
  const ready = item.cache === 'ready' && !!item.url
  const [playing, setPlaying] = useState(false)
  const [seek, setSeek] = useState<{ to: number; id: number } | null>(null)
  const [time, setTime] = useState<PlaybackReport | null>(null)
  const seekCounter = useRef(0)
  const liveContent = state.groups.map((g) => g.live.content).find((c) => c?.itemId === item.id)
  const liveTake = liveContent?.take
  // The preview follows the live page while this item is on the screens.
  const nav = useLiveFollow(liveContent?.page, liveTake)
  const page = nav.page

  const set = (settings: Partial<ItemSettings>) => void api.updateItem(item.id, { settings })
  const jump = (to: number) => setSeek({ to: Math.max(0, to), id: ++seekCounter.current })

  // The preview never has sound and uses its own take number, so it never affects the live output.
  const content: ContentLayer | null = ready
    ? {
        itemId: item.id,
        type: item.type,
        url: item.url!,
        ...(item.audioUrl ? { audioUrl: item.audioUrl } : {}),
        ...(item.youtube?.mode === 'stream' ? { youtubeLink: item.youtube.url } : {}),
        settings: item.settings,
        take: -1,
        playing,
        seekTo: seek?.to,
        seekId: seek?.id,
        page,
        pageUrls: item.pageUrls,
        pageVideos: item.pageVideos
      }
    : null

  return (
    <section className="panel preview">
      <div className="preview-head">
        <div className="preview-title" title={item.youtube ? `${item.youtube.url}\n${item.path}` : item.path}>
          <span className="title-row">
            <span className="selected-title">{item.title}</span>
            <ItemActions item={item} />
          </span>
          <span className="dim mono">{metaLine(item)}</span>
        </div>
        <TargetSelect state={state} />
        <GoLiveButton state={state} item={item} disabled={!ready} onGoLive={() => void api.goLive(item.id, undefined, page)} />
      </div>

      <PreviewStage
        item={item}
        controls={
          item.type === 'slides' && ready ? (
            <>
              <SlideAutoControls item={item} set={set} />
              <PageNav
                page={page}
                count={item.pageUrls?.length ?? 0}
                hint={strings.slidesHelp}
                onPage={(p) => {
                  nav.show(p)
                  setPlaying(false)
                }}
              />
            </>
          ) : undefined
        }
      >
        <div className="preview-box">
          {content && (
            <ScreenView
              content={content}
              idle={blackIdle}
              overlays={noOverlays}
              onPlayback={(r) => {
                setTime(r)
                if (r.ended) setPlaying(false)
              }}
            />
          )}
          {!ready && (
            <span className="dim preview-wait">
              {item.cache === 'error'
                ? item.cacheError
                : item.youtube?.mode === 'stream'
                  ? strings.notReadyStream
                  : item.youtube && !item.path
                    ? `${strings.notReadyDownload} (${strings.cacheStates(item)})`
                    : strings.notReady}
            </span>
          )}
          {item.type === 'audio' && ready && <span className="preview-wait audio-preview">♪ {strings.audioItemNote}</span>}
          {item.type === 'video' && ready && <span className="preview-muted">{strings.previewMuted}</span>}
          <FollowLiveChip adrift={nav.adrift} onFollow={nav.followLive} />
        </div>
      </PreviewStage>

      {/* Every options block of this item type goes in one column, so they all
          keep the same left edge and the same space between them. */}
      <div className="options">
        {/* The video did not play on this computer: say why, and that a playable copy plays instead. */}
        {item.playFix && <p className="warn small play-fix">{strings.playFixNote(item.playFix)}</p>}

        {item.type === 'video' && ready && (
          <VideoOptions
            item={item}
            time={time}
            playing={playing}
            liveTake={liveTake}
            onPlay={() => setPlaying(!playing)}
            onJump={jump}
            set={set}
          />
        )}
        {item.type === 'audio' && ready && <AudioWave item={item} />}
        {item.type === 'image' && <ImageOptions item={item} set={set} />}
        {item.hymn && ready && <HymnOptions item={item} set={set} />}
        {item.type === 'slides' && ready && (
          <SlidesOptions
            item={item}
            page={page}
            livePage={liveContent?.page}
            onPage={(p) => {
              nav.show(p)
              setPlaying(false)
            }}
            playing={playing}
            onPlay={() => setPlaying(!playing)}
            set={set}
          />
        )}
        {/* A YouTube item that plays from the internet: picture size and captions (SPEC 13). */}
        {item.type === 'video' && ready && item.youtube?.mode === 'stream' && (
          <div className="option yt-options">
            <YoutubeViewControls
              link={item.youtube.url}
              view={item.settings.youtube}
              defaultHeight={item.youtube.height}
              onChange={(youtube) => set({ youtube })}
            />
          </div>
        )}
      </div>

    </section>
  )
}

/**
 * Which page (or Bible screen) the preview shows.
 *
 * While the item is on the screens the preview follows the live page, so the
 * big picture moves with the arrow keys and shows what the room sees. A click
 * on another page stops the following, and a chip over the picture brings it
 * back. The following starts again by itself when the item leaves the screens
 * or goes live again.
 */
export function useLiveFollow(livePage: number | undefined, liveTake: number | undefined) {
  const [page, setPage] = useState(0)
  const [follow, setFollow] = useState(true)
  // A new take: the item went live again, or it left the screens.
  useEffect(() => setFollow(true), [liveTake])
  const onScreens = livePage !== undefined && liveTake !== undefined
  const following = follow && onScreens
  return {
    page: following ? livePage : page,
    /** The item is on the screens and the preview is NOT following it. */
    adrift: onScreens && !follow,
    /** Look at another page, without touching the screens. */
    show: (p: number) => {
      setFollow(false)
      setPage(p)
    },
    followLive: () => setFollow(true),
    /** Keep the page inside the list when the list gets shorter. */
    clamp: (lastPage: number) => setPage((p) => Math.min(p, Math.max(0, lastPage)))
  }
}

/**
 * "Back to what is live": shown over the preview picture while the item is on
 * the screens and the preview is looking at another page.
 */
export function FollowLiveChip({ adrift, onFollow }: { adrift: boolean; onFollow: () => void }) {
  if (!adrift) return null
  return (
    <button className="follow-live" type="button" title={strings.followLiveHint} onClick={onFollow}>
      ↵ {strings.followLive}
    </button>
  )
}

/**
 * The preview picture with one line for the operator note under it. The same
 * for every item type. The picture takes the whole width: the note is one line
 * until it is clicked.
 */
export function PreviewStage({ item, children, controls }: { item: ServiceItem; children: ReactNode; controls?: ReactNode }) {
  return (
    <div className="preview-stage">
      {children}
      <div className="preview-under">
        <NotesLine item={item} />
        <div className="preview-controls">
          <AutoDoneChip item={item} />
          {controls}
        </div>
      </div>
    </div>
  )
}

/**
 * Slides: the pages that change by themselves, in the row under the picture.
 * Each control is one small button with an icon; the whole sentence is in its
 * tooltip. The seconds box shows only while the auto-advance is on.
 */
export function SlideAutoControls({ item, set }: { item: ServiceItem; set: (s: Partial<ItemSettings>) => void }) {
  const s = item.settings
  const on = !!s.autoAdvance
  // PowerPoint times: only when the file has them, and the auto-advance is off.
  const hasTimings = !item.hymn && item.pageTimings?.some((t) => t !== null)
  return (
    <div className="slide-auto">
      <button
        className={on ? 'chip is-on' : 'chip'}
        title={on ? strings.autoAdvanceChip(s.autoAdvance ?? 8) : strings.autoAdvanceOff}
        aria-label={strings.autoNextLabel}
        aria-pressed={on}
        onClick={() => set({ autoAdvance: on ? null : 8 })}
      >
        ⏱
      </button>
      {on && (
        <span className="slide-auto-secs">
          <input
            className="input input-num"
            type="number"
            min={1}
            value={s.autoAdvance ?? 8}
            aria-label={strings.autoAdvanceEvery}
            onChange={(e) => set({ autoAdvance: Math.max(1, Number(e.target.value)) })}
          />
          <span className="dim">{strings.secondsShort}</span>
        </span>
      )}
      <button
        className={s.loop ? 'chip is-on' : 'chip'}
        title={strings.loopChip}
        aria-label={strings.loopSlides}
        aria-pressed={!!s.loop}
        onClick={() => set({ loop: !s.loop })}
      >
        ⟳
      </button>
      {hasTimings && (
        <button
          className={s.slideTimings !== false && !on ? 'chip is-on' : 'chip'}
          disabled={on}
          title={on ? strings.slideTimingsOverridden : strings.slideTimingsChip}
          aria-label={strings.slideTimingsLabel}
          aria-pressed={s.slideTimings !== false && !on}
          onClick={() => set({ slideTimings: s.slideTimings === false })}
        >
          ⏲
        </button>
      )}
    </div>
  )
}

/**
 * The page controls under the preview picture: back, "3 / 12", forward. The
 * arrows here move the preview only; the arrow keys of the keyboard move the
 * live page (and the preview follows it).
 */
export function PageNav(props: { page: number; count: number; onPage: (page: number) => void; hint: string }) {
  const { page, count, onPage, hint } = props
  if (count < 2) return null
  return (
    <div className="page-nav">
      <button
        className="btn btn-small btn-icon"
        disabled={page === 0}
        title={strings.prevPage}
        aria-label={strings.prevPage}
        onClick={() => onPage(page - 1)}
      >
        ←
      </button>
      <span className="mono page-count">{strings.pageOfShort(page + 1, count)}</span>
      <button
        className="btn btn-small btn-icon"
        disabled={page >= count - 1}
        title={strings.nextPage}
        aria-label={strings.nextPage}
        onClick={() => onPage(page + 1)}
      >
        →
      </button>
      <InfoTip text={hint} align="right" />
    </div>
  )
}

/**
 * The actions on the item itself, in the row with its name: copy again when
 * the copy failed, and the check mark that says it is done.
 *
 * Removing the item is not here: its row in the playlist has its own ✕, and
 * the Delete key does it too. A second remove button next to "Go live" is too
 * easy to hit by mistake during a service.
 */
export function ItemActions({ item }: { item: ServiceItem }) {
  const done = item.status === 'done'
  return (
    <>
      {item.cache === 'error' && (
        <button className="btn btn-small" onClick={() => void api.retryCopy(item.id)}>
          {item.youtube?.mode === 'stream' ? strings.retryStream : item.youtube && !item.path ? strings.retryDownload : strings.retryCopy}
        </button>
      )}
      <button
        className={done ? 'done-btn is-done' : 'done-btn'}
        title={done ? strings.markPending : strings.markDone}
        aria-label={done ? strings.markPending : strings.markDone}
        aria-pressed={done}
        onClick={() => void api.setItemStatus(item.id, done ? 'pending' : 'done')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </button>
    </>
  )
}

/**
 * "Mark done by itself when it ends": one chip, next to the other things that
 * happen by themselves. The same for every item type.
 */
export function AutoDoneChip({ item }: { item: ServiceItem }) {
  const on = !!item.settings.autoDone
  return (
    <button
      className={on ? 'chip is-on auto-done' : 'chip auto-done'}
      title={strings.autoDoneHint}
      aria-label={strings.autoDone}
      aria-pressed={on}
      onClick={() => void api.updateItem(item.id, { settings: { autoDone: !on } })}
    >
      ✓⏱
    </button>
  )
}

function metaLine(item: ServiceItem): string {
  const parts: string[] = []
  if (item.width && item.height) parts.push(`${item.width}×${item.height}`)
  if (item.type === 'video') parts.push(formatTime(item.duration))
  if (item.playFix) parts.push(strings.playFixBadge)
  if (item.type === 'slides' && item.pageUrls) parts.push(strings.slideCount(item.pageUrls.length))
  if (item.pageVideos?.length) parts.push(strings.slideVideoCount(item.pageVideos.length))
  // A hymn plays from the hymnal folder: it has no local copy.
  if (item.hymn) parts.push(strings.hymnMusicNote(strings.hymnAudio[item.hymn.audio]))
  // A YouTube video that plays from the internet has no local copy.
  else if (item.youtube?.mode === 'stream') parts.push(item.cache === 'ready' ? strings.ytStreamMeta : strings.cacheStates(item))
  // A copy that is ready says nothing: the line is for what the operator still
  // has to know (how long it is, and anything that is not ready).
  else if (item.cache !== 'ready') parts.push(strings.cacheStates(item))
  return parts.join(' · ')
}

// ---- Hymn ----

/** A hymn from the hymnal: which music plays with the slides, and if the slides follow it. */
function HymnOptions({ item, set }: { item: ServiceItem; set: (s: Partial<ItemSettings>) => void }) {
  const hymnal = useHymnalState()
  const hymn = item.hymn ? hymnal?.hymns.find((h) => hymnKey(h) === hymnKey(item.hymn!)) : undefined
  if (!hymn || !item.hymn) return null
  const hasMusic = playableAudio(hymn, item.hymn.audio) !== 'none'
  return (
    <div className="hymn-options">
      <HymnMusicOptions
        hymn={hymn}
        audio={item.hymn.audio}
        track={item.hymn.track ?? 0}
        onAudio={(a) => void api.setHymnAudio(item.id, a)}
        onTrack={(t) => void api.setHymnAudio(item.id, item.hymn!.audio, t)}
      />
      {hymn.times.length > 0 ? (
        <label className="check" title={strings.hymnSyncHint}>
          <input
            type="checkbox"
            disabled={!hasMusic}
            checked={hasMusic && item.settings.hymnSync !== false}
            onChange={(e) => set({ hymnSync: e.target.checked })}
          />
          {strings.hymnSync}
        </label>
      ) : (
        hasMusic && <span className="dim small">{hymn.book === 'antiguo' ? strings.hymnOldNoTimes : strings.hymnNoTimes}</span>
      )}
    </div>
  )
}

/**
 * The operator note: one line under the picture. A click opens the field. It
 * is a note for the person at this computer ("start at minute 2", "skip slide
 * 3"); it never goes to a screen.
 */
function NotesLine({ item }: { item: ServiceItem }) {
  const [editing, setEditing] = useState(false)
  const note = (item.notes ?? '').trim()
  if (editing) return <NotesInput item={item} onDone={() => setEditing(false)} />
  return (
    <button className="notes-line" type="button" title={strings.notesHint} onClick={() => setEditing(true)}>
      <span className="notes-icon">✎</span>
      {note ? <span className="notes-text">{note}</span> : <span className="notes-add dim">{strings.addNote}</span>}
    </button>
  )
}

/** The note is saved when the field loses focus, not on every key. */
function NotesInput({ item, onDone }: { item: ServiceItem; onDone: () => void }) {
  const [text, setText] = useState(item.notes ?? '')
  useEffect(() => setText(item.notes ?? ''), [item.notes])
  return (
    <textarea
      className="input notes"
      value={text}
      aria-label={strings.notes}
      autoFocus
      rows={2}
      placeholder={strings.notesPlaceholder}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        // Escape leaves the field without saving what was typed.
        if (e.key === 'Escape') {
          setText(item.notes ?? '')
          onDone()
        }
      }}
      onBlur={() => {
        if (text !== (item.notes ?? '')) void api.updateItem(item.id, { notes: text })
        onDone()
      }}
    />
  )
}

// ---- Audio ----

/** An audio item: its waveform, so a quiet start (or no sound) shows before it goes live. The preview does not play sound. */
function AudioWave({ item }: { item: ServiceItem }) {
  const wave = useWaveform(item.url)
  const duration = item.duration || (wave ? wave.peaks.length * wave.step : 0)
  return (
    <div className="video-controls audio-wave">
      <span className="mono">{formatTime(0)}</span>
      <WaveTrack wave={wave} duration={duration} time={0} accent="preview" />
      <span className="mono dim">{formatTime(duration || undefined)}</span>
      <WaveNote wave={wave} time={0} />
    </div>
  )
}

// ---- Video ----

function VideoOptions(props: {
  item: ServiceItem
  time: PlaybackReport | null
  playing: boolean
  liveTake?: number
  onPlay: () => void
  onJump: (to: number) => void
  set: (s: Partial<ItemSettings>) => void
}) {
  const { item, time, playing, liveTake, onPlay, onJump, set } = props
  const s = item.settings
  const duration = time?.duration || item.duration || 0
  const now = time?.currentTime ?? s.start ?? 0
  const pct = (t: number) => `${duration ? (t / duration) * 100 : 0}%`
  const cues = s.cues ?? []
  const wave = useWaveform(item.url)

  return (
    <div className="video-options">
      <div className="video-controls">
        <MediaButton icon={playing ? 'pause' : 'play'} label={playing ? strings.pause : strings.play} onClick={onPlay} />
        <MediaButton icon="back10" label={strings.back10} quiet onClick={() => onJump(now - 10)} />
        <MediaButton icon="forward10" label={strings.forward10} quiet onClick={() => onJump(now + 10)} />
        <span className="mono">{formatTime(now)}</span>
        <WaveTrack wave={wave} duration={duration} time={now} accent="preview" className="timebar-wrap">
          <input
            className="timebar timebar-preview wave-input"
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={now}
            onChange={(e) => onJump(Number(e.target.value))}
          />
          {s.start ? <span className="marker marker-start" style={{ left: pct(s.start) }} title={strings.startPoint} /> : null}
          {s.end ? <span className="marker marker-end" style={{ left: pct(s.end) }} title={strings.endPoint} /> : null}
          {cues.map((c) => (
            <span key={c.time} className="marker marker-cue" style={{ left: pct(c.time) }} title={c.label} />
          ))}
        </WaveTrack>
        <span className="mono dim">{formatTime(duration || undefined)}</span>
        <WaveNote wave={wave} time={now} />
        <span className="tool-sep" />
        <button className="btn btn-small point-btn" title={strings.setStart} aria-label={strings.setStart} onClick={() => set({ start: now })}>
          ⇤ {s.start ? <span className="mono">{formatTime(s.start)}</span> : null}
        </button>
        <button
          className="btn btn-small point-btn"
          title={strings.setEnd}
          aria-label={strings.setEnd}
          onClick={() => set({ end: now > (s.start ?? 0) ? now : undefined })}
        >
          ⇥ {s.end ? <span className="mono">{formatTime(s.end)}</span> : null}
        </button>
        {(s.start || s.end) && (
          <button className="btn btn-small btn-quiet" title={strings.clearPoints} onClick={() => set({ start: undefined, end: undefined })}>
            ✕
          </button>
        )}
      </div>

      {/* One row: what happens at the end, the sound, and the cues. The whole
          sentence of each control is in its tooltip. */}
      <div className="video-row">
        <select
          className="input select end-action"
          title={strings.whenEnds}
          aria-label={strings.whenEnds}
          value={s.endAction ?? 'idle'}
          onChange={(e) => set({ endAction: e.target.value as EndAction })}
        >
          {endActions.map((a) => (
            <option key={a} value={a}>
              {strings.endActions[a]}
            </option>
          ))}
        </select>
        <span className="tool-sep" />
        <span className="volume-row" title={strings.volume}>
          <span className="volume-icon" aria-hidden="true">
            🔊
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={s.volume ?? 1}
            aria-label={strings.volume}
            onChange={(e) => set({ volume: Number(e.target.value) })}
          />
          <span className="mono">{Math.round((s.volume ?? 1) * 100)}%</span>
        </span>
        <VideoAudioOptions item={item} set={set} />
        <span className="tool-sep" />
        <AddCue time={now} onAdd={(label) => set({ cues: [...cues, { time: now, label }].sort((a, b) => a.time - b.time) })} />
      </div>
      {cues.length > 0 && (
        <div className="cue-list">
          {cues.map((c) => (
            <div key={c.time} className="cue-row">
              <span className="mono">{formatTime(c.time)}</span>
              <span className="cue-label">“{c.label}”</span>
              <button className="btn btn-small" onClick={() => onJump(c.time)}>
                {strings.jumpPreview}
              </button>
              {liveTake !== undefined && (
                <button className="btn btn-small btn-live-outline" onClick={() => void api.seek(liveTake, c.time)}>
                  {strings.jumpLive}
                </button>
              )}
              <button className="btn btn-small btn-quiet" onClick={() => set({ cues: cues.filter((x) => x !== c) })}>
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * "Add a cue": one button until it is clicked, then the name field. The name
 * can be left empty; then the cue is called by its time.
 */
function AddCue({ time, onAdd }: { time: number; onAdd: (label: string) => void }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  if (!open)
    return (
      <button className="btn btn-small" title={strings.cues} onClick={() => setOpen(true)}>
        + {strings.cues}
      </button>
    )
  return (
    <form
      className="cue-form"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd(label.trim() || formatTime(time))
        setLabel('')
        setOpen(false)
      }}
    >
      <input
        className="input input-cue"
        value={label}
        autoFocus
        placeholder={strings.cuePlaceholder}
        aria-label={strings.addCueHere}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      <button className="btn btn-small" type="submit" title={strings.addCue}>
        + {formatTime(time)}
      </button>
    </form>
  )
}

/** Sound of a video: stop the background music, and the output device (SPEC 6). */
function VideoAudioOptions({ item, set }: { item: ServiceItem; set: (s: Partial<ItemSettings>) => void }) {
  const devices = useAudioDevices()
  const s = item.settings
  return (
    <>
      <select className="input select" title={strings.audioLabel} value={s.audioDevice ?? ''} onChange={(e) => set({ audioDevice: e.target.value })}>
        <option value="">{strings.mainDevice}</option>
        {devices
          .filter((d) => d.deviceId !== 'default')
          .map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || d.deviceId.slice(0, 12)}
            </option>
          ))}
      </select>
      <button
        className={s.fade ? 'chip is-on' : 'chip'}
        title={strings.fade}
        aria-pressed={!!s.fade}
        onClick={() => set({ fade: !s.fade })}
      >
        {strings.fadeShort}
      </button>
      <button
        className={s.stopMusic ? 'chip is-on' : 'chip'}
        title={strings.stopMusic}
        aria-pressed={!!s.stopMusic}
        onClick={() => set({ stopMusic: !s.stopMusic })}
      >
        {strings.stopMusicShort}
      </button>
    </>
  )
}

// ---- Countdown ----

function CountdownPreview({ state, item }: { state: ServiceState; item: ServiceItem }) {
  const s = item.settings
  const set = (settings: Partial<ItemSettings>) => void api.updateItem(item.id, { settings })
  const [title, setTitle] = useState(item.title)
  const [minutes, setMinutes] = useState(String(Math.floor((s.countdownSeconds ?? 300) / 60)))
  const [secs, setSecs] = useState(String((s.countdownSeconds ?? 300) % 60))
  // The preview counts from the full time and does not move.
  const content: ContentLayer = {
    itemId: item.id,
    type: 'countdown',
    url: '',
    settings: s,
    take: -1,
    playing: false,
    endsAt: Date.now() + (s.countdownMode === 'until' ? 0 : (s.countdownSeconds ?? 300) * 1000)
  }
  const saveDuration = (m: string, sec: string) => set({ countdownSeconds: Math.max(0, Number(m) * 60 + Number(sec)) })

  return (
    <section className="panel preview">
      <div className="preview-head">
        <div className="preview-title">
          <span className="title-row">
            <input
              className="input title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title !== item.title && void api.updateItem(item.id, { title })}
            />
            <ItemActions item={item} />
          </span>
        </div>
        <TargetSelect state={state} />
        <GoLiveButton state={state} item={item} onGoLive={() => void api.goLive(item.id)} />
      </div>
      <PreviewStage item={item}>
        <div className="preview-box">
          <ScreenView content={content} idle={blackIdle} overlays={noOverlays} />
        </div>
      </PreviewStage>
      <div className="option-grid">
        <div className="option">
          <span className="label-inline">{strings.countdownMode}</span>
          <div className="chips">
            <button className={s.countdownMode !== 'until' ? 'chip is-on' : 'chip'} onClick={() => set({ countdownMode: 'duration' })}>
              {strings.countdownDuration}
            </button>
            <button className={s.countdownMode === 'until' ? 'chip is-on' : 'chip'} onClick={() => set({ countdownMode: 'until' })}>
              {strings.countdownUntil}
            </button>
          </div>
          {s.countdownMode === 'until' ? (
            <input className="input input-num" type="time" value={s.untilTime ?? ''} onChange={(e) => set({ untilTime: e.target.value })} />
          ) : (
            <div className="button-row tight">
              <input
                className="input input-num"
                type="number"
                min={0}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                onBlur={() => saveDuration(minutes, secs)}
              />
              <span className="dim small">{strings.minutes}</span>
              <input
                className="input input-num"
                type="number"
                min={0}
                max={59}
                value={secs}
                onChange={(e) => setSecs(e.target.value)}
                onBlur={() => saveDuration(minutes, secs)}
              />
              <span className="dim small">s</span>
            </div>
          )}
        </div>
        <div className="option">
          <span className="label-inline">{strings.textAbove}</span>
          <TextSetting value={s.textAbove ?? ''} placeholder={strings.textAbovePlaceholder} onSave={(v) => set({ textAbove: v })} />
        </div>
        <div className="option">
          <span className="label-inline">{strings.atZero}</span>
          <div className="chips">
            {(['next', 'logo', 'stay'] as const).map((a) => (
              <button key={a} className={(s.atZero ?? 'next') === a ? 'chip is-on' : 'chip'} onClick={() => set({ atZero: a })}>
                {strings.atZeroActions[a]}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={!!s.showOnStage} onChange={(e) => set({ showOnStage: e.target.checked })} />
            {strings.showOnStage}
          </label>
        </div>
      </div>
    </section>
  )
}

/** A text option that is saved when the field loses focus. */
function TextSetting({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <input
      className="input"
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onSave(text)}
    />
  )
}

// ---- Slides ----

function SlidesOptions(props: {
  item: ServiceItem
  page: number
  livePage?: number
  onPage: (page: number) => void
  /** The video on the page in the preview plays (without sound). */
  playing: boolean
  onPlay: () => void
  set: (s: Partial<ItemSettings>) => void
}) {
  const { item, page, livePage, onPage, set } = props
  const urls = item.pageUrls ?? []
  const s = item.settings
  // A hymn shows the time of each slide under it.
  const hymnal = useHymnalState()
  const hymnTimes = item.hymn ? hymnal?.hymns.find((h) => hymnKey(h) === hymnKey(item.hymn!))?.times : undefined
  return (
    <div className="slides-options">
      {/* The page buttons are under the picture (PageNav); here only the pages. */}
      <div className="thumbs">
        {urls.map((url, i) => (
          <button
            key={url}
            className={['thumb-page', i === page ? 'is-preview' : '', i === livePage ? 'is-live' : ''].join(' ')}
            onClick={() => onPage(i)}
            onDoubleClick={() => void api.showPage(item.id, i)}
            title={item.pageTexts?.[i]}
          >
            <img src={url} alt="" loading="lazy" />
            <span className="thumb-num mono">{i + 1}</span>
            {item.pageVideos?.some((v) => v.page === i) && (
              <span className="thumb-has-video" title={strings.slideVideoHint}>
                ▶ {strings.slideVideoBadge}
              </span>
            )}
            {hymnTimes && <SlideTime times={hymnTimes} index={i} />}
            {!hymnTimes && item.pageTimings?.[i] != null && (
              <span className="thumb-time mono" title={strings.slideTimingsHint}>
                ⏱ {strings.slideTimeBadge(item.pageTimings[i]!)}
              </span>
            )}
          </button>
        ))}
      </div>
      <SlideVideoOptions item={item} page={page} playing={props.playing} onPlay={props.onPlay} set={set} />
      {/* The pages that change by themselves are in the row under the picture
          (SlideAutoControls). Here only this note, which needs a sentence. */}
      {s.slideTimings !== false && !s.autoAdvance && item.showLoops && (
        <span className="dim small">{strings.slideTimingsLoops}</span>
      )}
    </div>
  )
}

/**
 * PowerPoint: the video on the page in the preview (SPEC 6, "Videos in
 * PowerPoint"). Where it comes from, play it in the preview, and for YouTube
 * the picture size and captions.
 */
function SlideVideoOptions(props: {
  item: ServiceItem
  page: number
  playing: boolean
  onPlay: () => void
  set: (s: Partial<ItemSettings>) => void
}) {
  const { item, page, playing, onPlay, set } = props
  const video = item.pageVideos?.find((v) => v.page === page)
  if (!video) return null
  const views = item.settings.slideYoutube ?? {}
  return (
    <div className="option slide-video-options">
      <span className="label-inline">▶ {strings.slideVideoLabel}</span>
      <div className="button-row tight">
        <MediaButton icon={playing ? 'pause' : 'play'} label={playing ? strings.pause : strings.play} onClick={onPlay} />
        <span className="small">{strings.slideVideoSource[video.source]}</span>
      </div>
      {video.source === 'youtube' && video.link && (
        <YoutubeViewControls
          link={video.link}
          view={views[String(page)]}
          defaultHeight={defaultYoutubeHeight}
          onChange={(view) => set({ slideYoutube: { ...views, [String(page)]: view } })}
        />
      )}
      <span className="dim small">{strings.slideVideoControlsHint}</span>
    </div>
  )
}

// ---- Image ----

function ImageOptions({ item, set }: { item: ServiceItem; set: (s: Partial<ItemSettings>) => void }) {
  const s = item.settings
  const vertical = item.width && item.height && item.height > item.width
  return (
    <div className="option-grid">
      <div className="option">
        <span className="label-inline">{strings.fitLabel}</span>
        <div className="chips">
          {fits.map((f) => (
            <button key={f} className={(s.fit ?? 'fit') === f ? 'chip is-on' : 'chip'} onClick={() => set({ fit: f })}>
              {strings.fits[f]}
            </button>
          ))}
        </div>
        {vertical && (s.fit ?? 'fit') === 'fit' && <span className="dim small">{strings.verticalNote}</span>}
      </div>
      <div className="option">
        <span className="label-inline">{strings.autoNextLabel}</span>
        <div className="button-row tight">
          <label className="check">
            <input
              type="checkbox"
              checked={!!s.autoNext}
              onChange={(e) => set({ autoNext: e.target.checked ? 8 : null })}
            />
            {strings.autoNextAfter}
          </label>
          <input
            className="input input-num"
            type="number"
            min={1}
            disabled={!s.autoNext}
            value={s.autoNext ?? 8}
            onChange={(e) => set({ autoNext: Math.max(1, Number(e.target.value)) })}
          />
          <span className="dim">s</span>
        </div>
      </div>
    </div>
  )
}
