import { useEffect, useState } from 'react'
import type { CaptionTrack, YoutubeOptions, YoutubeView } from '../../../shared/types'
import { strings } from '../strings'

const api = window.mediaConsole

/** The options of each link, asked once per run of the app (yt-dlp takes a few seconds). */
const known = new Map<string, Promise<{ options?: YoutubeOptions; error?: string }>>()

function optionsOf(link: string): Promise<{ options?: YoutubeOptions; error?: string }> {
  let pending = known.get(link)
  if (!pending) {
    pending = api.youtubeOptions(link)
    // A failure (no internet) is asked again next time.
    void pending.then((r) => r.error && known.delete(link))
    known.set(link, pending)
  }
  return pending
}

/** "Español (traducción automática)". */
export function captionLabel(track: CaptionTrack): string {
  let name = track.name ?? track.lang
  try {
    const shown = new Intl.DisplayNames([strings.langCode], { type: 'language' }).of(track.lang)
    if (shown) name = shown.charAt(0).toUpperCase() + shown.slice(1)
  } catch {
    // An unknown code: keep YouTube's name.
  }
  return `${name}${strings.ytCaptionKind[track.kind]}`
}

/**
 * The picture size and the captions of a YouTube video that plays from the
 * internet (SPEC 13, "Picture size and captions"). Used in the preview and,
 * smaller, in the live bar. A change goes to the live screens at once.
 */
export function YoutubeViewControls(props: {
  link: string
  view: YoutubeView | undefined
  /** The size it plays at when nothing is chosen. */
  defaultHeight: number
  onChange: (view: YoutubeView) => void
  compact?: boolean
}) {
  const { link, view, defaultHeight, onChange, compact } = props
  const [result, setResult] = useState<{ options?: YoutubeOptions; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let gone = false
    setResult(null)
    void optionsOf(link).then((r) => !gone && setResult(r))
    return () => {
      gone = true
    }
  }, [link])

  const height = view?.height ?? defaultHeight
  const captions = view?.captions ?? ''
  // Get the new addresses (and captions) first, so the live screens change quickly.
  const choose = async (next: YoutubeView) => {
    setBusy(true)
    setError('')
    const r = await api.youtubePrepare(link, next.height ?? defaultHeight, next.captions)
    setBusy(false)
    if (r.error) setError(r.error)
    else onChange(next)
  }

  if (!result) return <span className="dim small">{strings.ytOptionsLoading}</span>
  if (!result.options) return <span className="warn small">{strings.ytOptionsError(result.error ?? '')}</span>
  const { heights, captions: tracks } = result.options
  // The size it plays at may not be in the list (for example 1080 for a video of 720): show the nearest one below.
  const shownHeight = heights.find((h) => h <= height) ?? heights[heights.length - 1] ?? height

  return (
    <div className={compact ? 'yt-view compact' : 'yt-view'}>
      <label className="yt-choice" title={strings.ytQualityHint}>
        {!compact && <span className="label-inline">{strings.ytViewQuality}</span>}
        <select
          className="input select"
          aria-label={strings.ytViewQuality}
          disabled={busy || heights.length < 2}
          value={shownHeight}
          onChange={(e) => void choose({ ...view, height: Number(e.target.value) })}
        >
          {(heights.length ? heights : [height]).map((h) => (
            <option key={h} value={h}>
              {strings.ytHeight(h)}
            </option>
          ))}
        </select>
      </label>
      <label className="yt-choice" title={strings.ytCaptionsHint}>
        <span className={compact ? 'yt-cc' : 'label-inline'}>{compact ? 'CC' : strings.ytCaptions}</span>
        <select
          className="input select"
          aria-label={strings.ytCaptions}
          disabled={busy || !tracks.length}
          value={captions}
          onChange={(e) => void choose({ ...view, captions: e.target.value || null })}
        >
          <option value="">{tracks.length ? strings.ytCaptionsOff : strings.ytCaptionsNone}</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {captionLabel(t)}
            </option>
          ))}
        </select>
      </label>
      {busy && <span className="dim small">{strings.ytPreparing}</span>}
      {error && (
        <span className="warn small" title={error}>
          {strings.ytOptionsError(error)}
        </span>
      )}
    </div>
  )
}
