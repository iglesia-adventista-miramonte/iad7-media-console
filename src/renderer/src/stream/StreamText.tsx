import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import '@fontsource/ibm-plex-serif/500.css'
import '@fontsource/ibm-plex-serif/500-italic.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/500-italic.css'
import type { StreamMode, StreamStyle, StreamVerse } from '../../../shared/types'
import './stream.css'

/** "#0b1626" and 0.85 → "rgba(11, 22, 38, 0.85)". */
function withOpacity(color: string, opacity: number): string {
  const n = parseInt(color.slice(1), 16) || 0
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`
}

/**
 * Text for the live stream: a band ("bar") or the whole picture ("full").
 * Used by the page vMix opens and by the preview in the style window, so both
 * look the same. All sizes are parts of the height of the box around it. They
 * are set in px here, because the browser inside an older vMix does not know
 * container units (cqh).
 */
export function StreamText({ mode, style, text }: { mode: StreamMode; style: StreamStyle; text: StreamVerse | null }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  // The last text stays while the box fades out.
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (text) setShown(text)
  }, [text?.text, text?.second, text?.ref])
  const verse = text ?? shown

  // The text is as large as the style says, and smaller when it does not fit.
  useLayoutEffect(() => {
    const root = rootRef.current
    const box = boxRef.current
    if (!root || !box) return
    const fit = () => {
      const h = root.clientHeight
      if (!h) return
      root.style.setProperty('--u', `${h / 100}px`)
      const largest = ((mode === 'bar' ? 4.6 : 8) * style.size) / 100
      let lo = 1.2
      let hi = largest
      const fits = (size: number) => {
        box.style.setProperty('--size', `${(size * h) / 100}px`)
        return box.scrollHeight <= box.clientHeight + 1
      }
      if (fits(largest)) return
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2
        if (fits(mid)) lo = mid
        else hi = mid
      }
      fits(lo)
    }
    fit()
    // Again when the box changes and when the fonts are loaded (the letters get another width).
    const observer = new ResizeObserver(fit)
    observer.observe(root)
    let gone = false
    void document.fonts.ready.then(() => !gone && fit())
    return () => {
      gone = true
      observer.disconnect()
    }
  }, [mode, style, verse?.text, verse?.second, verse?.ref])

  const classes = ['stream-text', `stream-${mode}`, `at-${style.position}`, `align-${style.align}`, `font-${style.font}`]
  if (style.shadow) classes.push('with-shadow')
  if (style.uppercase) classes.push('upper')
  if (text) classes.push('is-on')
  const css: CSSProperties = { color: style.color }
  const background = withOpacity(style.background, style.opacity)
  const boxCss: CSSProperties =
    mode === 'bar'
      ? {
          background,
          width: `${style.width}%`,
          borderRadius: `calc(var(--u) * ${style.radius})`,
          [style.position === 'top' ? 'marginTop' : 'marginBottom']: `calc(var(--u) * ${style.margin})`
        }
      : {}

  return (
    <div ref={rootRef} className={classes.join(' ')} style={mode === 'full' ? { ...css, background } : css}>
      <div ref={boxRef} className="stream-box" style={boxCss}>
        {verse && (
          // A new key fades the new verse in.
          <div key={`${verse.ref}|${verse.text}`} className="stream-verse">
            <div className="stream-main">{verse.text}</div>
            {verse.second && <div className="stream-second">{verse.second}</div>}
            {style.showRef && verse.ref && (
              <div className="stream-ref" style={{ color: style.refColor }}>
                {verse.ref}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
