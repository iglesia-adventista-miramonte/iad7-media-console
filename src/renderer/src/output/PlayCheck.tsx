import { useEffect } from 'react'
import type { PlayCheckResult } from '../../../shared/types'
import { mediaErrorText } from '../view/mediaError'

const api = window.mediaConsole

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Play a video for a moment, without sound out (volume 0), and tell what
 * came out: the picture size, the pictures decoded and the sound bytes
 * decoded. A video that does not play gives an error or no pictures.
 */
async function tryVideo(url: string): Promise<PlayCheckResult> {
  const v = document.createElement('video') as HTMLVideoElement & {
    webkitAudioDecodedByteCount?: number
  }
  v.preload = 'auto'
  // Not muted: some players skip the sound of a muted video. Volume 0 is silent too.
  v.volume = 0
  v.crossOrigin = 'anonymous'
  try {
    return await new Promise<PlayCheckResult>((done) => {
      const timer = setTimeout(() => done({ error: 'TIMEOUT: the video did not load in 20 s' }), 20_000)
      v.onerror = () => {
        clearTimeout(timer)
        done({ error: mediaErrorText(v.error) })
      }
      v.onloadeddata = async () => {
        await v.play().catch(() => {})
        // Long enough for the sound to start decoding.
        await sleep(1500)
        clearTimeout(timer)
        if (v.error) return done({ error: mediaErrorText(v.error) })
        done({
          width: v.videoWidth,
          frames: v.getVideoPlaybackQuality?.().totalVideoFrames ?? (v.videoWidth ? 1 : 0),
          audioBytes: v.webkitAudioDecodedByteCount ?? -1
        })
      }
      v.src = url
    })
  } finally {
    v.pause()
    v.removeAttribute('src')
    v.load()
  }
}

/** The hidden window that tries if videos play (SPEC 6, "Videos that do not play"). */
export function PlayCheck() {
  useEffect(() => api.onCheckRun((id, url) => void tryVideo(url).then((r) => api.checkResult(id, r))), [])
  return null
}
