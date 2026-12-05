import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { ContentLayer, OutputRender, Overlays, TextLayer } from '../../../shared/types'
import { formatCountdown, useNow } from './clock'
import { mediaErrorText } from './mediaError'
import { applyDevice, copySound, meterElement, wantsCopy } from './levelMeter'
import { TextView } from './TextView'
import { Captions, youtubeViewOf, youtubeWithView } from './Captions'
import { strings } from '../strings'
import './view.css'

// One screen picture: idle screen, content, overlays (from bottom to top).
// Used by the output windows, the preview and the small live copies, so all
// three look the same.

export interface PlaybackReport {
  take: number
  currentTime: number
  duration: number
  playing: boolean
  ended: boolean
  /** The player could not play the file: its error. */
  error?: string
}

export interface ScreenViewProps {
  content: ContentLayer | null
  text?: TextLayer | null
  idle: OutputRender['idle']
  logoUrl?: string
  overlays: Overlays
  /** This view plays the sound. Only one output per take does. */
  audio?: boolean
  /** Called with the video time (play, pause, end, and up to 4 times a second). */
  onPlayback?: (report: PlaybackReport) => void
  /** Small copies follow the time of the real output. */
  syncTime?: number
  /** Sound of videos: master volume (0..1) and output device. Only used with `audio`. */
  itemsVolume?: number
  audioDevice?: string
  streamDevice?: string
  /** Window capture: pictures per second. Small copies use fewer, so the computer does less work. */
  captureFps?: number
  /** Window capture: say on the picture when the window cannot be shown (preview only, never on a screen). */
  captureHint?: boolean
}

const fadeSeconds = 1

export function ScreenView(props: ScreenViewProps) {
  const { content, overlays, text } = props
  // Full-screen text shows over the idle background (not over the logo), when its style says so.
  const textFull = !!text && text.settings.mode !== 'lower'
  const textOverIdle = (text?.style?.background ?? 'idle') === 'idle'
  const idleIsMedia = props.idle.kind === 'background' || props.idle.kind === 'loop'
  const showIdle = !content && (!textFull || (textOverIdle && idleIsMedia))
  // A Bible verse over a slide or video ("overlay" option): the content stays (a video keeps
  // playing) but is covered, so the verse looks the same as without content.
  const coverContent = !!content && textFull && textOverIdle
  return (
    <div className="screen-view">
      {showIdle && <IdleScreen idle={props.idle} logoUrl={props.logoUrl} />}
      {content?.type === 'image' && <ImageContent key={content.take} content={content} />}
      {content?.type === 'slides' && <SlidesContent key={content.take} content={content} />}
      {content?.type === 'slides' && (
        <SlideVideo
          content={content}
          audio={!!props.audio}
          onPlayback={props.onPlayback}
          syncTime={props.syncTime}
          itemsVolume={props.itemsVolume ?? 1}
          audioDevice={props.audioDevice ?? ''}
          streamDevice={props.streamDevice ?? ''}
        />
      )}
      {content?.type === 'countdown' && <CountdownContent content={content} logoUrl={props.logoUrl} />}
      {content?.type === 'capture' && <CaptureContent content={content} fps={props.captureFps ?? 30} hint={!!props.captureHint} />}
      {content?.type === 'video' && (
        <YoutubeVideo
          key={content.take}
          content={content}
          audio={!!props.audio}
          onPlayback={props.onPlayback}
          syncTime={props.syncTime}
          itemsVolume={props.itemsVolume ?? 1}
          audioDevice={props.audioDevice ?? ''}
          streamDevice={props.streamDevice ?? ''}
        />
      )}
      {content?.ended && content.settings.endAction === 'black' && <div className="layer layer-black" />}
      {coverContent && <div className="layer layer-black" />}
      {coverContent && idleIsMedia && <IdleScreen idle={props.idle} logoUrl={props.logoUrl} />}
      {text && <TextView text={text} />}
      {overlays.logo && props.logoUrl && <LogoLayer url={props.logoUrl} />}
      {overlays.black && <div className="layer layer-black" />}
    </div>
  )
}

function LogoLayer({ url }: { url: string }) {
  return (
    <div className="layer layer-logo">
      <img src={url} alt="" />
    </div>
  )
}

// ---- Idle screen (SPEC section 8) ----

function IdleScreen({ idle, logoUrl }: { idle: OutputRender['idle']; logoUrl?: string }) {
  const { kind, media, interval } = idle
  if (kind === 'logo' && logoUrl) return <LogoLayer url={logoUrl} />
  if (kind === 'background' && media[0]) return <IdleMedia media={media[0]} loop />
  if (kind === 'loop' && media.length) return <IdleLoop media={media} interval={interval} />
  return null
}

function IdleMedia(props: { media: { type: string; url: string }; loop: boolean; onEnded?: () => void }) {
  if (props.media.type === 'image') return <img className="layer media-cover" src={props.media.url} alt="" />
  return <video className="layer media-cover" src={props.media.url} autoPlay muted loop={props.loop} onEnded={props.onEnded} />
}

/** Show the idle files one after the other: images for `interval` seconds, videos to the end. */
function IdleLoop({ media, interval }: { media: { type: string; url: string }[]; interval: number }) {
  const [index, setIndex] = useState(0)
  const current = media[index % media.length]
  const advance = () => setIndex((i) => (i + 1) % media.length)

  useEffect(() => {
    if (current.type !== 'image' || media.length < 2) return
    const timer = setTimeout(advance, interval * 1000)
    return () => clearTimeout(timer)
  }, [index, current.type, media.length, interval])

  return <IdleMedia key={`${index}-${current.url}`} media={current} loop={media.length === 1} onEnded={advance} />
}

// ---- Content ----

function ImageContent({ content }: { content: ContentLayer }) {
  const fit = content.settings.fit ?? 'fit'
  return (
    <>
      {fit === 'blur' && <img className="layer media-cover media-blur" src={content.url} alt="" />}
      <img className={fit === 'fill' ? 'layer media-cover' : 'layer media-contain'} src={content.url} alt="" />
    </>
  )
}

/** A countdown item (SPEC 6): text above and a large time. At 0:00 it may show the logo. */
function CountdownContent({ content, logoUrl }: { content: ContentLayer; logoUrl?: string }) {
  const now = useNow(250)
  if (content.ended && content.settings.atZero === 'logo' && logoUrl) return <LogoLayer url={logoUrl} />
  const seconds = Math.max(0, ((content.endsAt ?? now) - now) / 1000)
  return (
    <div className="layer countdown-layer">
      {content.settings.textAbove && <div className="countdown-above">{content.settings.textAbove}</div>}
      <div className="countdown-time">{formatCountdown(seconds)}</div>
    </div>
  )
}

/**
 * A window of another program (a browser, for example), live. The picture
 * comes from Windows (desktopCapturer); the sound is not taken, so it plays
 * from that program itself. When the window is closed or minimized, the
 * picture stops: the screen shows black, and the preview says why.
 */
function CaptureContent({ content, fps, hint }: { content: ContentLayer; fps: number; hint: boolean }) {
  const s = content.settings
  const ref = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<'missing' | 'closed' | null>(null)
  const id = s.captureId

  useEffect(() => {
    if (!id) return
    let stream: MediaStream | null = null
    let stopped = false
    setProblem(null)
    const constraints = {
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxFrameRate: fps, maxWidth: 3840, maxHeight: 2160 } }
    } as unknown as MediaStreamConstraints
    navigator.mediaDevices
      .getUserMedia(constraints)
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        stream = s
        const track = s.getVideoTracks()[0]
        track?.addEventListener('ended', () => setProblem('closed'))
        if (ref.current) {
          ref.current.srcObject = s
          void ref.current.play().catch(() => {})
        }
      })
      .catch(() => !stopped && setProblem('missing'))
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
      if (ref.current) ref.current.srcObject = null
    }
  }, [id, fps])

  // Cut off the edges (for example the tabs and address bar of a browser).
  // The part that stays is a box with its own width and height, centered on
  // the screen; the video inside it is bigger and moved, so the cut parts are outside.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const part = (v: number | undefined) => Math.max(0, Math.min(45, v ?? 0)) / 100
  const t = part(s.cropTop)
  const b = part(s.cropBottom)
  const l = part(s.cropLeft)
  const r = part(s.cropRight)
  const keepW = 1 - l - r
  const keepH = 1 - t - b
  const ratio = size ? (size.w * keepW) / (size.h * keepH) : 16 / 9
  return (
    <>
      <div className="layer capture-layer">
        <div className="capture-box" style={{ '--ratio': ratio, aspectRatio: String(ratio) } as CSSProperties}>
          <video
            ref={ref}
            style={{
              position: 'absolute',
              width: `${100 / keepW}%`,
              height: `${100 / keepH}%`,
              left: `${(-l / keepW) * 100}%`,
              top: `${(-t / keepH) * 100}%`
            }}
            muted
            autoPlay
            onLoadedMetadata={(e) => setSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
            onResize={(e) => setSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
          />
        </div>
      </div>
      {hint && problem && (
        <div className="layer capture-problem">
          <span>{problem === 'closed' ? strings.captureClosed : strings.captureMissing}</span>
        </div>
      )}
    </>
  )
}

/**
 * One page of the slides. All pages are loaded when the slides go live, so
 * the next page shows at once, without a black flash.
 */
function SlidesContent({ content }: { content: ContentLayer }) {
  const urls = content.pageUrls ?? [content.url]
  const page = Math.min(content.page ?? 0, urls.length - 1)
  useEffect(() => {
    const images = urls.map((url) => {
      const img = new Image()
      img.src = url
      return img
    })
    return () => images.forEach((img) => (img.src = ''))
  }, [urls.join('|')])
  return <img className="layer media-contain" src={urls[page]} alt="" />
}

/**
 * PowerPoint: the video on the page shown now, over the slide picture at the
 * place PowerPoint shows it. It starts when its page shows, and keeps its last
 * picture at the end. A new page is a new video (key), so it starts from the beginning.
 */
function SlideVideo(props: Omit<Parameters<typeof VideoContent>[0], 'content'> & { content: ContentLayer }) {
  const { content } = props
  const page = content.page ?? 0
  const video = content.pageVideos?.find((v) => v.page === page)
  if (!video) return null
  const a = video.slideAspect || 16 / 9
  const r = video.rect
  const youtube = youtubeWithView(video.link, youtubeViewOf(content, page), video.url, video.audioUrl)
  const asVideo: ContentLayer = {
    ...content,
    type: 'video',
    url: youtube.url,
    audioUrl: youtube.audioUrl,
    settings: { ...content.settings, start: video.start, end: undefined, fade: false, endAction: 'hold' }
  }
  return (
    // The box of the slide picture ("contain" in the screen box), then the place of the video in it.
    <div
      className="slide-video-box"
      style={{ width: `min(100cqw, ${100 * a}cqh)`, height: `min(100cqh, ${100 / a}cqw)` }}
    >
      <div
        className="slide-video"
        style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}
      >
        <VideoContent key={`${content.take}-${page}`} {...props} content={asVideo} captionsUrl={youtube.captionsUrl} />
      </div>
    </div>
  )
}

/** A YouTube item that plays from the internet: the picture size and captions chosen for it. */
function YoutubeVideo(props: Omit<Parameters<typeof VideoContent>[0], 'captionsUrl'>) {
  const { content } = props
  const youtube = youtubeWithView(content.youtubeLink, youtubeViewOf(content), content.url, content.audioUrl)
  return <VideoContent {...props} content={{ ...content, url: youtube.url, audioUrl: youtube.audioUrl }} captionsUrl={youtube.captionsUrl} />
}

function VideoContent(props: {
  content: ContentLayer
  /** YouTube captions (JSON), shown over the picture. */
  captionsUrl?: string
  audio: boolean
  onPlayback?: (r: PlaybackReport) => void
  syncTime?: number
  itemsVolume: number
  audioDevice: string
  streamDevice: string
}) {
  const { content, audio, onPlayback, syncTime, itemsVolume } = props
  const s = content.settings
  const ref = useRef<HTMLVideoElement>(null)
  // A YouTube "stream" video (SPEC 13): the sound is a second file. Only the
  // output with the sound loads it; it follows the picture.
  const soundRef = useRef<HTMLAudioElement>(null)
  const separate = audio && !!content.audioUrl
  /** The picture is paused only because the separate sound waits for data. */
  const waitingForSound = useRef(false)
  /** The control window says play (read by the timer below). */
  const wantPlay = useRef(false)
  wantPlay.current = content.playing && !content.ended
  const lastReport = useRef(0)
  const endedSent = useRef(false)
  const [opacity, setOpacity] = useState(s.fade ? 0 : 1)
  // A new address for the same video (YouTube: another picture size): go on at the same time.
  const shownUrl = useRef(content.url)
  const resumeAt = useRef<number | null>(null)
  if (shownUrl.current !== content.url) {
    shownUrl.current = content.url
    resumeAt.current = ref.current?.currentTime ?? null
  }

  const start = s.start ?? 0
  const loop = s.endAction === 'loop'
  const volume = (s.volume ?? 1) * itemsVolume
  /** The element that plays the sound: the video itself, or the separate sound. */
  const soundElement = (): HTMLMediaElement | null => (separate ? soundRef.current : ref.current)

  // The output with the sound: use the chosen device, and measure the level.
  const device = s.audioDevice || props.audioDevice
  useEffect(() => {
    if (audio) applyDevice(soundElement(), device)
  }, [audio, device, separate])
  useEffect(() => {
    const el = audio ? soundElement() : null
    if (!el) return
    return meterElement(el, (l, r) => window.mediaConsole.audioLevels('video', l, r))
  }, [audio, separate])
  // A copy of the sound for the live stream (vMix), on the second device.
  const copy = audio && wantsCopy(props.streamDevice, device)
  useEffect(() => {
    const el = copy ? soundElement() : null
    return el ? copySound(el, props.streamDevice) : undefined
  }, [copy, props.streamDevice, separate])

  // Play or pause when the control window says so. (The separate sound follows the picture: see the events below.)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    if (content.playing && !content.ended) void video.play().catch(() => {})
    else video.pause()
  }, [content.playing, content.ended])

  // The separate sound follows the picture. Both come from the internet, so
  // either one can wait for data: then the other one waits too. A timer
  // checks this 5 times a second (events alone start and stop each other).
  useEffect(() => {
    if (!separate) return
    const enough = HTMLMediaElement.HAVE_FUTURE_DATA
    const timer = setInterval(() => {
      const video = ref.current
      const sound = soundRef.current
      if (!video || !sound) return
      if (waitingForSound.current) {
        // Go on when the sound has data (unless the operator paused in the meantime).
        if (!wantPlay.current) waitingForSound.current = false
        else if (sound.readyState >= enough) {
          waitingForSound.current = false
          void video.play().catch(() => {})
        }
        return
      }
      if (video.paused) {
        if (!sound.paused) sound.pause()
        return
      }
      // The picture waits for data: the sound waits too.
      if (video.readyState < enough) {
        if (!sound.paused) sound.pause()
        return
      }
      // The sound waits for data: the picture waits too.
      if (sound.readyState < enough) {
        waitingForSound.current = true
        video.pause()
        return
      }
      // Keep them together: a big difference is a jump; a small one is made up by
      // playing the sound 3 % faster or slower for a moment (the pitch stays the
      // same). It starts above 0.08 s and stops below 0.02 s, so the speed
      // changes seldom (each change restarts the sound output a little).
      const diff = sound.currentTime - video.currentTime
      let rate = sound.playbackRate
      if (Math.abs(diff) > 0.3) {
        sound.currentTime = video.currentTime
        rate = 1
      } else if (Math.abs(diff) > 0.08) rate = diff < 0 ? 1.03 : 0.97
      else if (Math.abs(diff) < 0.02) rate = 1
      if (sound.playbackRate !== rate) sound.playbackRate = rate
      if (sound.paused) void sound.play().catch(() => {})
    }, 200)
    return () => clearInterval(timer)
  }, [separate])

  // Jump to a time.
  useEffect(() => {
    const video = ref.current
    if (video && content.seekId !== undefined && content.seekTo !== undefined) {
      video.currentTime = content.seekTo
      endedSent.current = false
    }
  }, [content.seekId])

  // Small copies follow the real output when they drift more than a little.
  useEffect(() => {
    const video = ref.current
    if (video && syncTime !== undefined && Math.abs(video.currentTime - syncTime) > 0.7) video.currentTime = syncTime
  }, [syncTime])

  const report = (ended: boolean, always = true) => {
    const video = ref.current
    if (!video || !onPlayback) return
    const now = Date.now()
    if (!always && now - lastReport.current < 250) return
    lastReport.current = now
    onPlayback({
      take: content.take,
      currentTime: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      // Waiting for the separate sound is not a pause for the operator.
      playing: !video.paused || waitingForSound.current,
      ended
    })
  }

  // The file does not play: tell the control window why (the live row shows it).
  const reportError = (error: MediaError | null) =>
    onPlayback?.({ take: content.take, currentTime: 0, duration: 0, playing: false, ended: false, error: mediaErrorText(error) })

  const finish = () => {
    if (endedSent.current) return
    endedSent.current = true
    ref.current?.pause()
    report(true)
  }

  const onTimeUpdate = () => {
    const video = ref.current
    if (!video) return
    const end = s.end && s.end > start ? s.end : video.duration
    // Volume and picture fade near the start and the end.
    let level = 1
    if (s.fade && Number.isFinite(end)) {
      level = Math.min(1, (video.currentTime - start) / fadeSeconds, (end - video.currentTime) / fadeSeconds)
      level = Math.max(0, level)
    }
    setOpacity(level)
    const sound = soundElement()
    if (sound) sound.volume = Math.max(0, Math.min(1, volume * level))
    // End point: loop back to the start point, or end the video.
    if (s.end && video.currentTime >= s.end) {
      if (loop) video.currentTime = start
      else finish()
    }
    report(false, false)
  }

  return (
    <>
      <video
        ref={ref}
        className="layer media-contain"
        style={{ opacity, transition: 'opacity 0.25s linear' }}
        src={content.url}
        crossOrigin="anonymous"
        muted={!audio || separate}
        loop={loop && !s.end}
        onLoadedMetadata={(e) => {
          const at = resumeAt.current ?? start
          resumeAt.current = null
          if (at) e.currentTarget.currentTime = at
          const sound = soundElement()
          if (sound) sound.volume = s.fade ? 0 : Math.min(1, volume)
          if (!s.fade) setOpacity(1)
          if (content.playing && !content.ended) void e.currentTarget.play().catch(() => {})
          report(false)
        }}
        onTimeUpdate={onTimeUpdate}
        onPlay={(e) => {
          // The separate sound starts with the picture, not at the next check.
          const sound = soundRef.current
          if (sound && sound.paused && sound.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
            sound.currentTime = e.currentTarget.currentTime
            void sound.play().catch(() => {})
          }
          report(false)
        }}
        onPause={() => {
          // The separate sound stops at once (the timer above starts it again with the picture).
          if (!waitingForSound.current) soundRef.current?.pause()
          report(false)
        }}
        // A jump (seek, start point, loop): the separate sound jumps too.
        onSeeking={(e) => {
          if (soundRef.current) soundRef.current.currentTime = e.currentTarget.currentTime
        }}
        onEnded={() => !loop && finish()}
        onError={(e) => reportError(e.currentTarget.error)}
      />
      {separate && (
        <audio ref={soundRef} src={content.audioUrl} crossOrigin="anonymous" preload="auto" onError={(e) => reportError(e.currentTarget.error)} />
      )}
      {props.captionsUrl && <Captions url={props.captionsUrl} video={ref} />}
    </>
  )
}
