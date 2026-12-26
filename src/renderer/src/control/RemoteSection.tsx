import { useEffect, useMemo, useState } from 'react'
import type { RemoteStatus } from '../../../shared/types'
import { strings } from '../strings'
import { InfoTip } from './InfoTip'
import { qrCode } from './qr'

const api = window.mediaConsole

/** The address as a QR code for the camera of a phone. The PIN is not in it. */
function AddressQr({ address }: { address: string }) {
  const code = useMemo(() => qrCode(address), [address])
  // A light border of 4 squares: readers need it.
  const full = code.length + 8
  const squares = code.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('')
  return (
    <svg className="remote-qr" viewBox={`0 0 ${full} ${full}`} role="img" aria-label={strings.remoteQr(address)} shapeRendering="crispEdges">
      <rect width={full} height={full} fill="#fff" />
      <path d={squares} fill="#000" />
    </svg>
  )
}

/** Screens page: turn the remote control on or off, set the PIN, and show the address to open (SPEC section 11). */
export function RemoteSection() {
  const [status, setStatus] = useState<RemoteStatus | null>(null)
  useEffect(() => {
    void api.getRemote().then(setStatus)
    return api.onRemoteChanged(setStatus)
  }, [])

  const savedPin = status?.pin ?? ''
  const [pin, setPin] = useState(savedPin)
  useEffect(() => setPin(savedPin), [savedPin])
  const savedPort = String(status?.port ?? '')
  const [port, setPort] = useState(savedPort)
  useEffect(() => setPort(savedPort), [savedPort])

  if (!status) return null

  // A PIN that is too short, or a bad port, goes back to the saved value.
  const savePin = () => {
    if (/^\d{4,8}$/.test(pin) && pin !== savedPin) void api.updateRemote({ pin }).then(setStatus)
    else setPin(savedPin)
  }
  const savePort = () => {
    const n = Number(port)
    if (Number.isInteger(n) && n >= 1024 && n <= 65535 && port !== savedPort) void api.updateRemote({ port: n }).then(setStatus)
    else setPort(savedPort)
  }

  return (
    <section className="panel">
      <h2 className="label">
        {strings.remoteLabel}
        <InfoTip text={strings.remoteHelp} />
      </h2>
      <div className="remote-row">
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={status.enabled}
            onChange={(e) => void api.updateRemote({ enabled: e.target.checked }).then(setStatus)}
          />
          <span className="switch-track" />
          {strings.remoteOn}
        </label>
        <label className="remote-field" title={strings.remotePinHelp}>
          {strings.remotePin}
          <input
            className="input mono remote-pin"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            onBlur={savePin}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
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
      </div>
      {status.enabled && status.error && (
        <p className="warn small">
          {status.error === 'EADDRINUSE' ? strings.remotePortInUse(status.port) : strings.remoteError(status.error)}
        </p>
      )}
      {status.enabled && !status.error && (
        <div className="remote-info">
          <div className="dim small">{strings.remoteAddresses}</div>
          {status.addresses.length ? (
            <div className="remote-addresses">
              {status.addresses.map((a) => (
                <div key={a} className="remote-address">
                  <AddressQr address={a} />
                  <span className="mono">{a}</span>
                </div>
              ))}
              <p className="dim small remote-scan">{strings.remoteScan}</p>
            </div>
          ) : (
            <div className="warn small">{strings.remoteNoAddress}</div>
          )}
          <div className="small">
            <span className={status.clients ? 'dot dot-ok' : 'dot dot-none'} /> {strings.remoteClients(status.clients)}
          </div>
          <p className="dim small">{strings.remoteFirewall}</p>
        </div>
      )}
    </section>
  )
}
