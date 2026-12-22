import type { BotCommandContent, BotTextContent } from '../types/content'

/**
 * Classifies inbound text as a command (leading "/") or plain text.
 * Arguments are split on any whitespace, including line breaks.
 */
export function parseMessageText(
  text: string,
): BotTextContent | BotCommandContent | undefined {
  if (!text) return undefined
  if (text.startsWith('/')) {
    const [command, ...params] = text.trim().slice(1).split(/\s+/)
    return { type: 'command', command: command!, params, raw: text }
  }
  return { type: 'text', content: text, raw: text }
}

/**
 * Splits text into chunks no longer than `limit`, preferring paragraph,
 * line and word boundaries over cutting in the middle of a word. Code blocks
 * cut in half are closed in one chunk and reopened in the next.
 */
export function splitText(text: string, limit?: number): string[] {
  if (!limit || limit < 1 || text.length <= limit) return [text]

  // Room for the fences, only when the text has code and the limit is not tiny
  if (text.includes(FENCE) && limit > 100) return balanceFences(cutText(text, limit - 40))
  return cutText(text, limit)
}

const FENCE = '```'

function balanceFences(chunks: string[]): string[] {
  let opening = ''
  return chunks.map((chunk) => {
    const prefix = opening ? `${opening}\n` : ''
    for (const [, language] of chunk.matchAll(/```([\w+#-]{0,20})/g)) {
      opening = opening ? '' : `${FENCE}${language}`
    }
    return `${prefix}${chunk}${opening ? `\n${FENCE}` : ''}`
  })
}

function cutText(text: string, limit: number): string[] {
  const chunks: string[] = []
  let rest = text
  while (rest.length > limit) {
    const window = rest.slice(0, limit + 1)
    let cut = limit
    for (const separator of ['\n\n', '\n', ' ']) {
      const index = window.lastIndexOf(separator)
      // Ignore boundaries that would leave a chunk mostly empty
      if (index >= limit / 2) {
        cut = index
        break
      }
    }
    // Never separate the two halves of an emoji
    const code = rest.charCodeAt(cut - 1)
    if (cut > 1 && code >= 0xd800 && code <= 0xdbff) cut--

    const chunk = rest.slice(0, cut).trimEnd()
    if (chunk) chunks.push(chunk)
    // Indentation after a line break is kept, since it matters in code
    rest = rest.slice(cut).replace(/^(?:[^\S\n]*\n)+|^[^\S\n]+/, '')
  }
  if (rest) chunks.push(rest)
  return chunks
}
