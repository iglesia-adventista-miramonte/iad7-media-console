import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteCommand, RemoteGroup, RemoteState } from '../../../shared/types'
import { formatTime, setLanguage, strings } from '../strings'

// The remote control page (SPEC section 11). It runs in the browser of a phone
// or another computer, gets the state from the app over Server-Sent Events,
// and sends commands with POST.
//
// Three tabs: what is live (slides, notes), the playlist, and the music. The
// bar with the slide buttons is always at the bottom of the "live" tab, and it
// only changes slides and verses: like the clicker, it never starts the next
// item of the playlist, so a tap too many cannot start a song.

type Phase = 'checking' | 'login' | 'ready' | 'offline'

function useRemote() {
  const [phase, setPhase] = useState<Phase>('checking')
  const [state, setState] = useState<RemoteState | null>(null)
  const [connected, setConnected] = useState(false)
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null)

  const check = useCallback(async () => {
    if (retry.current) clearTimeout(retry.current)
    try {
      const r = await fetch('/api/session', { signal: AbortSignal.timeout(6000) })
      if (r.status === 401) return setPhase('login')
      if (!r.ok) throw new Error(String(r.status))
      setPhase('ready')
    } catch {
      setPhase((p) => (p === 'ready' ? p : 'offline'))
      setConnected(false)
      retry.current = setTimeout(() => void check(), 3000)
    }
  }, [])

  useEffect(() => {
    void check()
    return () => {
      if (retry.current) clearTimeout(retry.current)
    }
  }, [check])

  // While signed in: keep one event stream open. EventSource reconnects by itself
  // after a network drop; when the app refuses it (signed out), check again.
  const [stream, setStream] = useState(0)
  useEffect(() => {
    if (phase !== 'ready') return
    const es = new EventSource('/api/events')
    // The app sends something at least every 10 s. After a phone sleeps or changes
    // Wi-Fi, a dead stream can look open for minutes: then open a new one.
    let heard = Date.now()
    const renew = () => {
      setConnected(false)
      setStream((n) => n + 1)
    }
    const watch = setInterval(() => {
      if (Date.now() - heard > 25_000) renew()
    }, 5000)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - heard > 12_000) renew()
    }
    document.addEventListener('visibilitychange', onVisible)
    es.addEventListener('ping', () => {
      heard = Date.now()
      setConnected(true)
    })
    es.onopen = () => setConnected(true)
    es.onmessage = (e) => {
      heard = Date.now()
      setConnected(true)
      const next = JSON.parse(e.data) as RemoteState
      // The remote page uses the language of the app.
      setLanguage(next.language)
      document.documentElement.lang = next.language
      setState(next)
    }
    es.addEventListener('signout', () => {
      es.close()
      setPhase('login')
    })
    es.onerror = () => {
      setConnected(false)
      if (es.readyState === EventSource.CLOSED) {
        es.close()
        retry.current = setTimeout(() => void check(), 2000)
      }
    }
    return () => {
      clearInterval(watch)
      document.removeEventListener('visibilitychange', onVisible)
      es.close()
    }
  }, [phase, check, stream])

  const send = useCallback(
    async (cmd: RemoteCommand) => {
      try {
        const r = await fetch('/api/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cmd)
        })
        if (r.status === 401) setPhase('login')
      } catch {
        setConnected(false)
      }
    },
    []
  )

  return { phase, state, connected, send, signedIn: () => setPhase('ready') }
}

export function Remote() {
  const { phase, state, connected, send, signedIn } = useRemote()
  if (phase === 'checking') {
    return (
      <div className="r-center">
        <p className="r-dim">Media Console…</p>
      </div>
    )
  }
  if (phase === 'login') return <Login onDone={signedIn} />
  if (phase === 'offline' || !state) {
    return (
      <div className="r-center">
        <p className="r-dim">{phase === 'offline' ? strings.rNoConnection : strings.rReconnecting}</p>
      </div>
    )
  }
  return <Main state={state} connected={connected} send={send} />
}

function Login(props: { onDone: () => void }) {
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      })
      if (r.ok) return props.onDone()
      if (r.status === 429) {
        const { waitSeconds } = (await r.json()) as { waitSeconds: number }
        setMessage(strings.rWait(waitSeconds))
      } else setMessage(strings.rWrongPin)
      setPin('')
    } catch {
      setMessage(strings.rNoConnection)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="r-center r-login"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <h1 className="r-title">{strings.rTitle}</h1>
      <p className="r-dim">{strings.rPinPrompt}</p>
      <input
        className="r-pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]*"
        maxLength={8}
        autoFocus
        value={pin}
        aria-label={strings.remotePin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
      />
      {message && <p className="r-warn">{message}</p>}
      <button className="r-btn r-btn-primary" disabled={busy || pin.length < 4}>
        {strings.rSignIn}
      </button>
    </form>
  )
}

type Send = (cmd: RemoteCommand) => Promise<void>

type Tab = 'live' | 'order' | 'music'

function Main(props: { state: RemoteState; connected: boolean; send: Send }) {
  const { state, connected, send } = props
  const [tab, setTab] = useState<Tab>('live')
  // The page buttons change the text that is live in the target, or else the slides (like ← → in the app).
  const targets = state.groups.filter((g) => g.inTarget)
  const withText = targets.find((g) => g.text?.steps)
  const main = withText ?? targets.find((g) => g.content?.type === 'slides')
  const canStep = connected && !!main
  const step = useCallback(
    (delta: 1 | -1) => {
      // A short buzz (Android) says that the tap was received.
      navigator.vibrate?.(15)
      void send({ name: 'pageStep', delta })
    },
    [send]
  )

  // On a computer: the arrow keys and Page Up / Page Down change the slide too.
  useEffect(() => {
    if (tab !== 'live' || !canStep) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || (e.target instanceof Element && e.target.closest('select, input'))) return
      const delta = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : null
      if (delta === null) return
      e.preventDefault()
      step(delta)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, canStep, step])

  const slides = !withText && main?.content?.type === 'slides' ? main.content : null
  const nextLabel = slides?.atEnd === 'clear' ? strings.rFinish : slides?.atEnd === 'stay' ? strings.rLastSlide : slides ? strings.rNextSlide : strings.rNextPage
  // After the last verse of a playlist item the app goes to the next item: here that is only the "Next" button of the playlist.
  const atLast = slides ? slides.atEnd === 'stay' : !!withText?.text && withText.text.index >= withText.text.count - 1
  const atStart = slides ? (slides.page ?? 0) === 0 : withText?.text?.index === 0

  return (
    <div className="r-app">
      <header className="r-top">
        <span className="r-service">{state.serviceName}</span>
        <span className={connected ? 'r-status is-ok' : 'r-status'}>
          <span className="r-dot" />
          {connected ? strings.rConnected : strings.rReconnecting}
        </span>
      </header>
      {!connected && (
        <p className="r-offline" role="alert">
          {strings.rOffline}
        </p>
      )}

      {/* Without a connection no button works, so none looks as if it does. */}
      <fieldset className="r-body" disabled={!connected}>
        <main className="r-scroll" key={tab}>
          {tab === 'live' && <LiveTab state={state} main={main} send={send} step={step} />}
          {tab === 'order' && <OrderTab state={state} send={send} onLive={() => setTab('live')} />}
          {tab === 'music' && <MusicTab state={state} send={send} />}
        </main>
        {tab === 'live' && (
          <div className="r-dock">
            <button
              className="r-btn r-dock-prev"
              disabled={!canStep || atStart}
              aria-label={slides ? strings.rPrevSlide : strings.rPrevPage}
              onClick={() => step(-1)}
            >
              ‹
            </button>
            <button className="r-btn r-btn-next r-dock-next" disabled={!canStep || atLast} onClick={() => step(1)}>
              {nextLabel} ›
            </button>
          </div>
        )}
      </fieldset>

      <nav className="r-tabs">
        {(
          [
            ['live', strings.rTabLive],
            ['order', strings.rOrder],
            ['music', strings.rMusic]
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={id === tab ? 'r-tab is-on' : 'r-tab'} aria-current={id === tab ? 'page' : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}

function LiveTab(props: { state: RemoteState; main?: RemoteGroup; send: Send; step: (delta: 1 | -1) => void }) {
  const { state, main, send, step } = props
  const nextItem = state.items.find((i) => i.id === state.nextItemId)
  return (
    <>
      <div className="r-row r-quick">
        <button
          className={state.overlays.black ? 'r-btn r-btn-black is-on' : 'r-btn r-btn-black'}
          aria-pressed={state.overlays.black}
          onClick={() => void send({ name: 'overlay', overlay: 'black', on: !state.overlays.black })}
        >
          {state.overlays.black ? strings.rBlackOn : strings.rBlack}
        </button>
        <button
          className={state.overlays.logo ? 'r-btn is-on' : 'r-btn'}
          aria-pressed={state.overlays.logo}
          disabled={!state.hasLogo}
          onClick={() => void send({ name: 'overlay', overlay: 'logo', on: !state.overlays.logo })}
        >
          {strings.rLogo}
        </button>
        <button className="r-btn" disabled={!state.groups.some((g) => g.text)} onClick={() => void send({ name: 'clearText' })}>
          {strings.rClearText}
        </button>
      </div>

      {main ? <MainCard group={main} state={state} send={send} step={step} /> : <p className="r-dim r-empty">{strings.rNothingLive}</p>}

      <section className="r-section">
        <h2 className="r-label">{strings.rOrder}</h2>
        <p className="r-next-title">{nextItem ? strings.rNextItem(nextItem.title) : strings.rEndOfOrder}</p>
        <div className="r-row">
          <button className="r-btn" onClick={() => void send({ name: 'previous' })}>
            ◀ {strings.rPrevious}
          </button>
          <button className="r-btn" onClick={() => void send({ name: 'next' })}>
            {strings.rNext} ▶
          </button>
        </div>
        <TargetSelect state={state} send={send} />
      </section>

      {state.groups
        .filter((g) => g !== main)
        .map((g) => (
          <GroupCard key={g.id} group={g} state={state} send={send} />
        ))}
    </>
  )
}

function TargetSelect(props: { state: RemoteState; send: Send }) {
  const { state, send } = props
  if (state.groups.length < 2) return null
  return (
    <label className="r-target">
      <span className="r-dim">{strings.rTarget}</span>
      <select className="r-select" value={state.target} onChange={(e) => void send({ name: 'setTarget', target: e.target.value })}>
        <option value="all">{strings.rTargetAll}</option>
        {state.groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** A picture at the size this page needs (320 or 1080 pixels wide, see remote.ts). */
function sized(url: string, width: 320 | 1080): string {
  return `${url}?w=${width}`
}

/** A swipe on the slide must be this long (pixels), and more to the side than up or down. */
const swipeLength = 60

/** The group that the slide buttons change: the slide, the next one, and the notes. */
function MainCard(props: { group: RemoteGroup; state: RemoteState; send: Send; step: (delta: 1 | -1) => void }) {
  const { group: g, send, step } = props
  const c = g.content
  const slides = c?.type === 'slides' ? c : null
  const text = g.text
  const start = useRef<{ x: number; y: number } | null>(null)

  // Load the next picture now, so it shows at once after a tap.
  const nextUrl = slides?.nextPictureUrl
  useEffect(() => {
    if (nextUrl) new Image().src = sized(nextUrl, 1080)
  }, [nextUrl])

  const swipe = (x: number, y: number) => {
    const from = start.current
    start.current = null
    if (!from) return
    const dx = x - from.x
    if (Math.abs(dx) < swipeLength || Math.abs(dx) < 2 * Math.abs(y - from.y)) return
    const delta = dx < 0 ? 1 : -1
    // A swipe never takes the slides off the screens or starts another item: only the button does.
    const last = text?.steps ? text.index >= text.count - 1 : slides?.atEnd === 'clear' || slides?.atEnd === 'stay'
    if (delta === 1 && last) return
    step(delta)
  }

  return (
    <section className="r-group is-live r-main">
      <div className="r-group-head">
        <span className="r-live-mark">{strings.badgeLive}</span>
        <span className="r-main-name">{c?.title ?? g.name}</span>
        {slides && <span className="r-count">{strings.rPage((slides.page ?? 0) + 1, slides.pageCount ?? 1)}</span>}
      </div>

      <div className="r-main-cols">
        <div
          className="r-main-now"
          onTouchStart={(e) => (start.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null)}
          onTouchEnd={(e) => swipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY)}
          onTouchCancel={() => (start.current = null)}
        >
          {c?.pictureUrl && <img className="r-picture" src={sized(c.pictureUrl, 1080)} alt="" />}
          {text && (
            <div className="r-text">
              <div className="r-main-title">
                <span className="r-item-title">{text.title}</span>
                {text.steps && <span className="r-count">{strings.rPage(text.index + 1, text.count)}</span>}
              </div>
              <p className="r-text-now">{text.now}</p>
              {text.next && (
                <p className="r-text-next">
                  <b>{strings.rUpNext}:</b> {text.next}
                </p>
              )}
            </div>
          )}
        </div>
        {slides && (
          <div className="r-main-side">
            <div className="r-upnext">
              {slides.nextPictureUrl ? (
                <>
                  <img className="r-upnext-picture" src={sized(slides.nextPictureUrl, 320)} alt="" />
                  <span className="r-dim">{strings.rUpNext}</span>
                </>
              ) : (
                <span className="r-dim">{slides.atEnd === 'clear' ? strings.rFinishHint : strings.rLastSlide}</span>
              )}
            </div>
            <Notes speaker={slides.speakerNotes} note={slides.note} />
          </div>
        )}
        {!slides && c?.note && <Notes note={c.note} />}
      </div>
      {slides && <AllSlides itemId={slides.itemId} page={slides.page ?? 0} count={slides.pageCount ?? 1} send={send} />}
      {c && (
        <button className="r-btn" onClick={() => void send({ name: 'clear', groupId: g.id })}>
          {strings.rClear}: {g.name}
        </button>
      )}
    </section>
  )
}

const noteSizes = [15, 18, 22, 27, 33]
const noteSizeKey = 'mc-note-size'

function savedNoteSize(): number {
  const n = Number(localStorage.getItem(noteSizeKey) ?? 1)
  return Number.isInteger(n) && n >= 0 && n < noteSizes.length ? n : 1
}

/** The notes of the slide, and the operator's note on the item. The text size is kept on this device. */
function Notes(props: { speaker?: string; note?: string }) {
  const { speaker, note } = props
  const [size, setSize] = useState(savedNoteSize)
  const change = (n: number) => {
    setSize(n)
    localStorage.setItem(noteSizeKey, String(n))
  }
  return (
    <div className="r-notes">
      <div className="r-notes-head">
        <h2 className="r-label">{strings.rSpeakerNotes}</h2>
        <button className="r-btn r-btn-small" disabled={size === 0} aria-label={strings.rTextSmaller} onClick={() => change(size - 1)}>
          A−
        </button>
        <button className="r-btn r-btn-small" disabled={size === noteSizes.length - 1} aria-label={strings.rTextBigger} onClick={() => change(size + 1)}>
          A+
        </button>
      </div>
      {speaker ? (
        <p className="r-notes-text" style={{ fontSize: noteSizes[size] }}>
          {speaker}
        </p>
      ) : (
        <p className="r-dim r-notes-text">{strings.rNoSpeakerNotes}</p>
      )}
      {note && (
        <p className="r-item-note" style={{ fontSize: noteSizes[size] }}>
          <span className="r-label">{strings.rItemNote}</span>
          {note}
        </p>
      )}
    </div>
  )
}

/** Small pictures of all slides: tap one to show it. */
function AllSlides(props: { itemId: string; page: number; count: number; send: Send }) {
  const { itemId, page, count, send } = props
  const [open, setOpen] = useState(false)
  const [pages, setPages] = useState<(string | null)[]>([])
  useEffect(() => {
    if (!open) return
    let current = true
    fetch(`/api/pages?item=${encodeURIComponent(itemId)}`)
      .then((r) => (r.ok ? (r.json() as Promise<(string | null)[]>) : []))
      .then((list) => current && setPages(list))
      .catch(() => current && setPages([]))
    return () => {
      current = false
    }
  }, [open, itemId, count])
  if (count < 2) return null
  return (
    <>
      <button className="r-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {strings.rAllSlides} ({count}) {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="r-slides">
          {pages.map((url, i) => (
            <button
              key={i}
              className={i === page ? 'r-slide is-live' : 'r-slide'}
              aria-label={strings.rGoToSlide(i + 1)}
              aria-current={i === page ? 'true' : undefined}
              onClick={() => void send({ name: 'showPage', itemId, page: i })}
            >
              {url && <img src={sized(url, 320)} alt="" loading="lazy" />}
              <span className="r-slide-num">{i + 1}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function OrderTab(props: { state: RemoteState; send: Send; onLive: () => void }) {
  const { state, send, onLive } = props
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <>
      <TargetSelect state={state} send={send} />
      <section className="r-section">
        {state.items.length === 0 && <p className="r-dim">{strings.rEmptyOrder}</p>}
        <ul className="r-order">
          {state.items.map((item) => {
            const isNext = item.id === state.nextItemId
            const isSelected = item.id === selected
            return (
              <li
                key={item.id}
                className={['r-item', `is-${item.status}`, isNext ? 'is-next' : '', isSelected ? 'is-selected' : ''].join(' ')}
              >
                <button className="r-item-main" onClick={() => setSelected(isSelected ? null : item.id)}>
                  <span className="r-item-mark">
                    {item.status === 'live' ? strings.badgeLive : isNext ? strings.badgeNext : item.status === 'done' ? '✓' : ''}
                  </span>
                  <span className="r-item-title">{item.title}</span>
                  <span className="r-item-type">{item.ready ? strings.types[item.type] : strings.rNotReady}</span>
                </button>
                {isSelected && item.note && <p className="r-item-note">{item.note}</p>}
                {isSelected && (
                  <button
                    className="r-btn r-btn-live"
                    disabled={!item.ready}
                    onClick={() => {
                      void send({ name: 'goLive', itemId: item.id })
                      setSelected(null)
                      onLive()
                    }}
                  >
                    {strings.rGoLive}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    </>
  )
}

function MusicTab(props: { state: RemoteState; send: Send }) {
  const { state, send } = props
  return (
    <section className="r-section r-music">
      <h2 className="r-label">{strings.rMusic}</h2>
      {state.audioItem && (
        <div className="r-row r-music-row">
          <span className="r-music-title">{strings.rAudioItem(state.audioItem.title)}</span>
          <button
            className="r-btn"
            onClick={() => void send({ name: 'audioItemPlaying', playing: !state.audioItem!.playing })}
          >
            {state.audioItem.playing ? strings.rPause : strings.rPlay}
          </button>
        </div>
      )}
      {state.music.hasPlaylist ? (
        <>
          <div className="r-music-title">{state.music.title}</div>
          <div className="r-row">
            <button className="r-btn" onClick={() => void send({ name: state.music.playing ? 'musicPause' : 'musicPlay' })}>
              {state.music.playing ? strings.rPause : strings.rPlay}
            </button>
            <button className="r-btn" onClick={() => void send({ name: 'musicNext' })}>
              {strings.rMusicNext}
            </button>
            <button className="r-btn" disabled={!state.music.playing} onClick={() => void send({ name: 'musicFadeOut' })}>
              {strings.rFadeOut}
            </button>
          </div>
        </>
      ) : (
        <p className="r-dim">{strings.rNoMusic}</p>
      )}
    </section>
  )
}

function GroupCard(props: { group: RemoteGroup; state: RemoteState; send: Send }) {
  const { group: g, state, send } = props
  const c = g.content
  const p = c ? state.playback[c.take] : undefined
  const isVideo = c?.type === 'video'
  const playing = p ? p.playing : !!c?.playing

  return (
    <section className={c || g.text ? 'r-group is-live' : 'r-group'}>
      <div className="r-group-head">
        <span className="r-group-name">{g.name}</span>
        <button className="r-btn r-btn-small" disabled={!c} onClick={() => void send({ name: 'clear', groupId: g.id })}>
          {strings.rClear}
        </button>
      </div>
      {c ? (
        <>
          <div className="r-group-title">
            <span className="r-live-mark">{strings.badgeLive}</span> {c.title}
            {c.pageCount !== undefined && <span className="r-dim"> · {strings.rPage((c.page ?? 0) + 1, c.pageCount)}</span>}
          </div>
          {c.note && <p className="r-item-note">{c.note}</p>}
          {c.pictureUrl && <img className="r-picture" src={sized(c.pictureUrl, 1080)} alt="" />}
        </>
      ) : (
        !g.text && <div className="r-dim">{strings.rIdle}</div>
      )}
      {g.text && (
        <div className="r-group-text">
          {g.text.title} <span className="r-dim">· {strings.rPage(g.text.index + 1, g.text.count)}</span>
        </div>
      )}
      {isVideo && (
        <div className="r-video">
          <div className="r-progress">
            <div className="r-progress-bar" style={{ width: p?.duration ? `${(p.time / p.duration) * 100}%` : '0%' }} />
          </div>
          <div className="r-row">
            <span className="r-time mono">
              {formatTime(p?.time)} / {formatTime(p?.duration)}
            </span>
            <button className="r-btn" onClick={() => void send({ name: 'seekBy', take: c.take, seconds: -10 })}>
              {strings.rBack10}
            </button>
            <button className="r-btn" onClick={() => void send({ name: 'seekBy', take: c.take, seconds: 10 })}>
              {strings.rForward10}
            </button>
            <button className="r-btn" onClick={() => void send({ name: 'setPlaying', take: c.take, playing: !playing })}>
              {playing ? strings.rPause : strings.rPlay}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
