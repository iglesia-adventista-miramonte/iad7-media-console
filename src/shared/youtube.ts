/**
 * The media:// addresses of a YouTube video that plays from the internet
 * (SPEC 13). Used by the main process and by the pages: the pages build the
 * address again when the operator chooses another picture size.
 */
export function youtubeAddresses(link: string, height: number): { video: string; audio: string } {
  const query = `h=${height}&link=${encodeURIComponent(link)}`
  return { video: `media://youtube/video?${query}`, audio: `media://youtube/audio?${query}` }
}

/** The media:// address of one caption track of a YouTube video (the answer is JSON: `Caption[]`). */
export function captionsAddress(link: string, track: string): string {
  return `media://youtube/captions?track=${encodeURIComponent(track)}&link=${encodeURIComponent(link)}`
}

/** The picture size a YouTube video plays at when the operator did not choose one. */
export const defaultYoutubeHeight = 1080
