import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { StreamMode, StreamState } from '../../../shared/types'
import { StreamText } from './StreamText'

/** The page that vMix opens (SPEC 14): /bar or /full. It shows text only, and nothing when there is no text. */
const mode: StreamMode = location.pathname.startsWith('/full') ? 'full' : 'bar'
/** Without the app for this long, the text goes away, so an old verse does not stay on the stream. */
const lostAfterMs = 4000

function StreamPage() {
  const [state, setState] = useState<StreamState | null>(null)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    let source: EventSource
    let lostTimer = 0
    let retry = 0
    const connect = () => {
      source = new EventSource(`/events?mode=${mode}`)
      source.onopen = () => {
        clearTimeout(lostTimer)
        lostTimer = 0
        setLost(false)
      }
      source.onmessage = (e) => setState(JSON.parse(e.data as string) as StreamState)
      source.onerror = () => {
        if (!lostTimer) lostTimer = window.setTimeout(() => setLost(true), lostAfterMs)
        // The browser connects again by itself, except after some errors.
        if (source.readyState === EventSource.CLOSED) retry = window.setTimeout(connect, 1000)
      }
    }
    connect()
    return () => {
      source.close()
      clearTimeout(lostTimer)
      clearTimeout(retry)
    }
  }, [])

  return state && <StreamText mode={mode} style={state[mode]} text={lost ? null : state.text} />
}

createRoot(document.getElementById('root')!).render(<StreamPage />)
