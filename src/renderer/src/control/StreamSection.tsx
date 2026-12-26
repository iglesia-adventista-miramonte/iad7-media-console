import { useEffect, useState } from 'react'
import type { StreamMode, StreamStatus, StreamStyle } from '../../../shared/types'
import { StreamText } from '../stream/StreamText'
import { strings } from '../strings'
import { InfoTip } from './InfoTip'

const api = window.mediaConsole
const modes: StreamMode[] = ['bar', 'full']

/** One address with a button that copies it. */
function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <span className="stream-address">
      <span className="mono">{address}</span>
      <button className="btn btn-small" onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}>
        {copied ? strings.streamCopied : strings.streamCopy}
      </button>
    </span>
  )
}

/** Setup page: Bible text for the live stream (vMix), SPEC 14. */
export function StreamSection() {
  const [status, setStatus] = useState<StreamStatus | null>(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    void api.getStream().then(setStatus)
    return api.onStreamChanged(setStatus)
  }, [])
  const savedPort = String(status?.port ?? '')
  const [port, setPort] = useState(savedPort)
  useEffect(() => setPort(savedPort), [savedPort])
  if (!status) return null

  // A bad port goes back to the saved value.
  const savePort = () => {
    const n = Number(port)
    if (Number.isInteger(n) && n >= 1024 && n <= 65535 && port !== savedPort) void api.updateStream({ port: n })
    else setPort(savedPort)
  }
  const [local, ...network] = status.addresses

  return (
    <section className="panel">
      <h2 className="label">
        {strings.streamLabel}
        <InfoTip text={strings.streamHelp} />
      </h2>
      <div className="remote-row">
        <label className="switch">
          <input type="checkbox" role="switch" checked={status.enabled} onChange={(e) => void api.updateStream({ enabled: e.target.checked })} />
          <span className="switch-track" />
          {strings.streamOn}
        </label>
        <label className="remote-field">
          {strings.remotePort}
          <input
            className="input mono remote-port"
            inputMode="numeric"
            maxLength={5}
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
            onBlur={savePort}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        <label className="check small">
          <input type="checkbox" checked={status.songs} onChange={(e) => void api.updateStream({ songs: e.target.checked })} />
          {strings.streamSongs}
        </label>
        <button className="btn btn-small" onClick={() => setEditing(true)}>
          {strings.streamEdit}
        </button>
      </div>
      {status.enabled && status.error && (
        <p className="warn small">{status.error === 'EADDRINUSE' ? strings.remotePortInUse(status.port) : strings.streamStartError(status.error)}</p>
      )}
      {status.enabled && !status.error && (
        <div className="remote-info">
          {modes.map((m) => (
            <div key={m} className="stream-page-row">
              <span className={status.clients[m] ? 'dot dot-ok' : 'dot dot-none'} title={strings.streamClients(status.clients[m])} />
              <span className="stream-page-name">{strings.streamModes[m]}</span>
              <CopyAddress address={`${local}/${m}`} />
            </div>
          ))}
          <p className="dim small">{strings.streamSteps}</p>
          {network.length > 0 && (
            <p className="dim small">
              {strings.streamOtherComputer} {network.map((a) => <span key={a} className="mono stream-other">{`${a}/bar`}</span>)}
            </p>
          )}
        </div>
      )}
      {editing && <StreamStyleDialog status={status} onClose={() => setEditing(false)} />}
    </section>
  )
}

/** The style window: how the text looks on the stream. Separate from the style of the screens in the church. */
function StreamStyleDialog({ status, onClose }: { status: StreamStatus; onClose: () => void }) {
  const [mode, setMode] = useState<StreamMode>('bar')
  const style = status[mode]
  const set = (change: Partial<StreamStyle>) => void api.setStreamStyle(mode, change)

  // Esc closes this window only: it must not also clear the screens.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const slider = (label: string, key: 'size' | 'margin' | 'width' | 'radius', min: number, max: number, step: number) => (
    <div className="button-row tight stream-slider">
      <span className="label-inline">{label}</span>
      <input type="range" min={min} max={max} step={step} value={style[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
      <span className="mono">{style[key]}%</span>
    </div>
  )
  const sample = strings.styleSamples.bible

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog text-style-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2 className="bible-title">{strings.streamStyleTitle}</h2>
          <div className="spacer" />
          <button className="btn btn-small btn-quiet" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="chips">
          {modes.map((m) => (
            <button key={m} className={mode === m ? 'chip is-on' : 'chip'} onClick={() => setMode(m)}>
              {strings.streamModes[m]}
            </button>
          ))}
        </div>

        <div className="text-style-body">
          <div className="text-style-preview stream-preview">
            <span className="stream-camera">{strings.streamCamera}</span>
            <StreamText key={mode} mode={mode} style={style} text={{ text: sample.text, ref: sample.ref }} />
          </div>

          <div className="text-style-options">
            <div className="option">
              <span className="label-inline">{strings.styleFont}</span>
              <div className="chips">
                {(['serif', 'sans'] as const).map((f) => (
                  <button key={f} className={style.font === f ? 'chip is-on' : 'chip'} onClick={() => set({ font: f })}>
                    {strings.styleFonts[f]}
                  </button>
                ))}
              </div>
              {slider(strings.styleSize, 'size', 40, 200, 5)}
              <span className="dim small">{strings.styleSizeHelp}</span>
            </div>

            <div className="option">
              <div className="button-row tight">
                <span className="label-inline">{strings.styleColor}</span>
                <input type="color" className="color-input" value={style.color} onChange={(e) => set({ color: e.target.value })} />
                <label className="check">
                  <input type="checkbox" checked={style.showRef} onChange={(e) => set({ showRef: e.target.checked })} />
                  {strings.streamRef}
                </label>
                {style.showRef && (
                  <input
                    type="color"
                    className="color-input"
                    title={strings.streamRefColor}
                    value={style.refColor}
                    onChange={(e) => set({ refColor: e.target.value })}
                  />
                )}
              </div>
            </div>

            <div className="option">
              <span className="label-inline">{strings.styleAlign}</span>
              <div className="chips">
                {(['center', 'left'] as const).map((a) => (
                  <button key={a} className={style.align === a ? 'chip is-on' : 'chip'} onClick={() => set({ align: a })}>
                    {strings.styleAligns[a]}
                  </button>
                ))}
              </div>
              <label className="check">
                <input type="checkbox" checked={style.shadow} onChange={(e) => set({ shadow: e.target.checked })} />
                {strings.styleShadow}
              </label>
              <label className="check">
                <input type="checkbox" checked={style.uppercase} onChange={(e) => set({ uppercase: e.target.checked })} />
                {strings.styleUppercase}
              </label>
            </div>

            <div className="option">
              <div className="button-row tight">
                <span className="label-inline">{strings.streamBackground}</span>
                <input type="color" className="color-input" value={style.background} onChange={(e) => set({ background: e.target.value })} />
              </div>
              <div className="button-row tight stream-slider">
                <span className="label-inline">{strings.streamOpacity}</span>
                <input type="range" min={0} max={1} step={0.05} value={style.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} />
                <span className="mono">{Math.round(style.opacity * 100)}%</span>
              </div>
              <span className="dim small">{strings.streamOpacityHelp}</span>
            </div>

            {mode === 'bar' && (
              <div className="option">
                <span className="label-inline">{strings.streamPlace}</span>
                <div className="chips">
                  {(['bottom', 'top'] as const).map((p) => (
                    <button key={p} className={style.position === p ? 'chip is-on' : 'chip'} onClick={() => set({ position: p })}>
                      {strings.streamPlaces[p]}
                    </button>
                  ))}
                </div>
                {slider(strings.streamMargin, 'margin', 0, 30, 1)}
                {slider(strings.streamWidth, 'width', 40, 100, 1)}
                {slider(strings.streamRadius, 'radius', 0, 5, 0.5)}
              </div>
            )}
          </div>
        </div>

        <div className="button-row">
          <span className="dim small">{strings.streamStyleNote}</span>
          <div className="spacer" />
          <button className="btn btn-quiet" onClick={() => void api.resetStreamStyle(mode)}>
            {strings.styleReset}
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            {strings.done}
          </button>
        </div>
      </div>
    </div>
  )
}
