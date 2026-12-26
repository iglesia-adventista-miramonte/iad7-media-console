import { useEffect, useRef, useState } from 'react'
import { strings } from '../strings'

/**
 * A small "?" button that goes next to a title, a label or a control. A click
 * shows the explanation in a small box; another click, a click somewhere else,
 * or the Escape key hides it. The box floats above the page, so showing it
 * does not move anything around it.
 *
 * Use it for text that explains how something works. Text the operator must
 * read to use the page (an empty list, a warning) stays on the page.
 */
export function InfoTip(props: { text: string; align?: 'left' | 'right'; up?: boolean }) {
  const { text, align = 'left', up = false } = props
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOnClick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    // Escape only closes the box. It is caught first (capture) and stopped, so
    // it does not also count as an Esc for the live screens (which would take a
    // live Bible verse off, or start "Esc twice = clear all").
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
    }
    document.addEventListener('mousedown', closeOnClick)
    document.addEventListener('keydown', closeOnEscape, true)
    return () => {
      document.removeEventListener('mousedown', closeOnClick)
      document.removeEventListener('keydown', closeOnEscape, true)
    }
  }, [open])

  return (
    <span className="infotip" ref={box}>
      <button
        type="button"
        className={open ? 'infotip-btn is-open' : 'infotip-btn'}
        title={strings.infoTip}
        aria-label={strings.infoTip}
        aria-expanded={open}
        onClick={(e) => {
          // The button can sit inside a label or a row that reacts to clicks.
          e.preventDefault()
          e.stopPropagation()
          setOpen(!open)
        }}
      >
        ?
      </button>
      {open && (
        <span className={`infotip-box${align === 'right' ? ' is-right' : ''}${up ? ' is-up' : ''}`} role="note">
          {text}
        </span>
      )}
    </span>
  )
}
