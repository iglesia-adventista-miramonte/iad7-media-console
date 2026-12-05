/** Names of the player's error codes (MediaError.code). */
const errorNames: Record<number, string> = {
  1: 'MEDIA_ERR_ABORTED',
  2: 'MEDIA_ERR_NETWORK',
  3: 'MEDIA_ERR_DECODE',
  4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
}

/** The text of a player error: the code name and Chromium's message, for example "DEMUXER_ERROR_NO_SUPPORTED_STREAMS: …". */
export function mediaErrorText(error: MediaError | null): string {
  if (!error) return 'unknown error'
  return [errorNames[error.code] ?? `code ${error.code}`, error.message].filter(Boolean).join(': ')
}
