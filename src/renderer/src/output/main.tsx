import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../theme.css'
import './output.css'
import { AudioPlayer } from './AudioPlayer'
import { CornerClock } from './CornerClock'
import { PlayCheck } from './PlayCheck'
import { LiveOutput } from './LiveOutput'
import { TestScreen } from './TestScreen'
import { LanguageRoot } from '../language'

// The same page is used for test windows (?mode=test), live output windows
// (?mode=live), the hidden audio window (?mode=audio), the corner clock
// (?mode=clock) and the hidden window that tries if videos play (?mode=check).
const mode = new URLSearchParams(location.search).get('mode')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageRoot render={() => (mode === 'test' ? <TestScreen /> : mode === 'audio' ? <AudioPlayer /> : mode === 'clock' ? <CornerClock /> : mode === 'check' ? <PlayCheck /> : <LiveOutput />)} />
  </StrictMode>
)
