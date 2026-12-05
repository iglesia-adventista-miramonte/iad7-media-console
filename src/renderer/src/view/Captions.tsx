import { useEffect, useState, type RefObject } from 'react'
import type { Caption, ContentLayer, YoutubeView } from '../../../shared/types'
import { captionsAddress, youtubeAddresses } from '../../../shared/youtube'

/**
 * A YouTube video that plays from the internet, with the picture size and
 * captions the operator chose (SPEC 13, "Picture size and captions").
 * Without a choice, the addresses stay as the main process made them.
 */
export function youtubeWithView(
  link: string | undefined,
  view: YoutubeView | undefined,
  url: string,
  audioUrl: string | undefined
): { url: string; audioUrl?: string; captionsUrl?: string } {
  if (!link) return { url, audioUrl }
  const addresses = view?.height ? youtubeAddresses(link, view.height) : null
  return {
    url: addresses?.video ?? url,
    audioUrl: addresses ? addresses.audio : audioUrl,
    captionsUrl: view?.captions ? captionsAddress(link, view.captions) : undefined
  }
}

/** The YouTube choices for the content shown now: a YouTube item, or the YouTube video on the slide shown. */
export function youtubeViewOf(content: ContentLayer, page?: number): YoutubeView | undefined {
  if (page !== undefined) return content.settings.slideYoutube?.[String(page)]
  return content.settings.youtube
}

/** Index of the last caption that starts at or before `time` (captions are sorted by start), or -1. */
function lastStarted(captions: Caption[], time: number): number {
  let low = 0
  let high = captions.length - 1
  let found = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (captions[mid].start <= time) {
      found = mid
      low = mid + 1
    } else high = mid - 1
  }
  return found
}

/** The captions of a video, over its picture, at the bottom. They follow the time of the video. */
export function Captions({ url, video }: { url: string; video: RefObject<HTMLVideoElement | null> }) {
  const [captions, setCaptions] = useState<Caption[]>([])
  const [text, setText] = useState('')

  useEffect(() => {
    let gone = false
    setCaptions([])
    fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<Caption[]>) : []))
      .then((list) => !gone && setCaptions(list))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [url])

  useEffect(() => {
    if (!captions.length) {
      setText('')
      return
    }
    const timer = setInterval(() => {
      const time = video.current?.currentTime
      if (time === undefined) return
      // The captions that show now (two can show at the same time; look back a few).
      const shown: string[] = []
      for (let i = lastStarted(captions, time); i >= 0 && i >= lastStarted(captions, time) - 4; i--) {
        if (captions[i].end > time) shown.unshift(captions[i].text)
      }
      setText(shown.join('\n'))
    }, 100)
    return () => clearInterval(timer)
  }, [captions])

  if (!text) return null
  return (
    <div className="captions">
      <span>{text}</span>
    </div>
  )
}
