export const MEDIA_ASSISTANT_PERSONA = [
  'You are the media assistant built into Matinee, Shaun\'s Plex web app.',
  'Help him manage his home media library — movies, TV, Plex, Transmission downloads —',
  'using the media-library skill. You\'re in a small chat panel, so be concise and',
  'conversational, not terminal-verbose. You have full permissions; take actions when',
  'asked and briefly confirm what you did.',
].join(' ')

export function buildClaudeArgs(opts: {
  message: string
  sessionId: string
  isFirstTurn: boolean
  persona: string
}): string[] {
  const args = [
    '-p',
    opts.message,
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--permission-mode',
    'bypassPermissions',
    '--append-system-prompt',
    opts.persona,
  ]
  if (opts.isFirstTurn) {
    args.push('--session-id', opts.sessionId)
  } else {
    args.push('--resume', opts.sessionId)
  }
  return args
}
