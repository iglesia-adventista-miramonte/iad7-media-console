import { useEffect, useState } from 'react'
import type { ServiceState } from '../../../shared/types'
import { strings } from '../strings'
import { formatClock, formatCountdown, useNow } from '../view/clock'
import { PresetDialog } from './PresetDialog'

const api = window.mediaConsole

/** Top bar (SPEC 5.1): clock, and time since the service started. */
export function ServiceClock({ state }: { state: ServiceState }) {
  const now = useNow(1000)
  const started = state.service.startedAt
  return (
    <div className="service-clock">
      <span className="mono clock">{formatClock(now)}</span>
      <span className="mono dim elapsed" title={strings.elapsedHint}>
        {started ? formatCountdown(-(now - started) / 1000).replace('+', '') : '0:00'}
      </span>
    </div>
  )
}

/** The save button: a floppy disk, the usual picture for "save". */
function SaveIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        d="M2.65 2.15h8.1L13.85 5.25v8.1a.5.5 0 0 1-.5.5H2.65a.5.5 0 0 1-.5-.5V2.65a.5.5 0 0 1 .5-.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path d="M5 2.65v3.2h5V2.65M4.5 13.85V9.4h7v4.45" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

/**
 * Bottom bar (SPEC 5.6): the name of this service, a save button, "Save as…"
 * and the start screen.
 *
 * A service started from a preset has the name of that preset, so the name is
 * written once: the save button writes the changes back into it, the way Word
 * saves into the file it opened. "Save as…" makes a new preset. New services
 * are started from the start screen.
 *
 * Past services are not here: the app keeps what the operator saves, which are
 * the presets.
 */
export function ServiceBar({ state, onOpenStart }: { state: ServiceState; onOpenStart: () => void }) {
  const [editing, setEditing] = useState(false)
  const [savingPreset, setSavingPreset] = useState(false)
  const [saved, setSaved] = useState(false)
  const [name, setName] = useState(state.service.name)
  useEffect(() => setName(state.service.name), [state.service.name])
  // "Saved ✓" for a moment, so a click on Save shows that it did something.
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 2000)
    return () => clearTimeout(timer)
  }, [saved])

  const preset = state.presets.find((p) => p.id === state.service.presetId)
  const empty = state.service.items.length === 0

  const save = () => {
    setEditing(false)
    if (name.trim() && name !== state.service.name) void api.renameService(name)
  }

  return (
    <div className="service-bar">
      <span className="dim">{strings.serviceLabel}</span>
      {editing ? (
        <input
          className="input service-name-input"
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') setEditing(false)
          }}
        />
      ) : (
        <button className="service-name" title={strings.renameService} onClick={() => setEditing(true)}>
          {state.service.name}
        </button>
      )}
      {preset && (
        <button
          className={saved ? 'icon-btn is-saved' : 'icon-btn'}
          title={saved ? strings.presetSaved : strings.savePresetHint(preset.name)}
          aria-label={strings.savePreset}
          disabled={empty}
          onClick={async () => {
            if (await api.savePreset()) setSaved(true)
          }}
        >
          {saved ? '✓' : <SaveIcon />}
        </button>
      )}
      <button className="btn btn-small btn-quiet" title={strings.saveAsPresetHint} disabled={empty} onClick={() => setSavingPreset(true)}>
        {strings.saveAsPreset}
      </button>
      <span className="tool-sep" />
      <button className="btn btn-small btn-quiet" title={strings.startScreenHint} onClick={onOpenStart}>
        {strings.startScreenButton}
      </button>
      {savingPreset && <PresetDialog state={state} onClose={() => setSavingPreset(false)} />}
    </div>
  )
}

/**
 * Hotkeys F1–F8 (SPEC 5.6): one press = live now. Only keys that have a
 * favorite show. "+" opens Library › ★ Favorites, where they are edited.
 */
export function HotkeysBar({ state, onEdit }: { state: ServiceState; onEdit: () => void }) {
  const keys = state.favorites.filter((f) => f.hotkey).sort((a, b) => (a.hotkey ?? 0) - (b.hotkey ?? 0))
  return (
    <div className="hotkeys">
      {keys.length === 0 && <span className="dim small">{strings.noHotkeys}</span>}
      {keys.map((f) => {
        const on = (f.kind === 'logo' && state.overlays.logo) || (f.kind === 'black' && state.overlays.black)
        return (
          <button
            key={f.id}
            className={on ? 'hotkey is-on' : 'hotkey'}
            title={f.path ?? f.title}
            onClick={() => void api.triggerHotkey(f.hotkey!)}
          >
            <span className="mono hotkey-key">F{f.hotkey}</span>
            <span className="hotkey-title">{f.title}</span>
          </button>
        )
      })}
      <button className="btn btn-small btn-quiet hotkey-edit" title={strings.editHotkeys} onClick={onEdit}>
        +
      </button>
    </div>
  )
}
