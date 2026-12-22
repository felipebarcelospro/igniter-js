import type { BotCommandContent, BotTextContent } from '../../types/bot.types'
import type { BotSendOptions } from '../../types/content'

export const getServiceURL = (token: string, url?: string) =>
  `https://api.telegram.org/bot${token}${url}`

/**
 * Escapes special MarkdownV2 characters according to Telegram specification.
 * Reference: https://core.telegram.org/bots/api#markdownv2-style
 *
 * Rationale:
 * Telegram's MarkdownV2 requires escaping a broad set of punctuation characters.
 * Failing to escape correctly can break message formatting or drop content.
 *
 * Implementation notes:
 *  - Regex groups every escapable character and prefixes with a backslash.
 *  - Keep this helper idempotent for already-escaped text (Telegram tolerates double slashes,
 *    but we avoid attempting to detect previously escaped segments for performance).
 *
 * @param text Raw user or system generated text.
 * @returns Safe string ready for Telegram MarkdownV2.
 */
export function escapeMarkdownV2(text: string): string {
  if (!text) return ''
  return text.replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1')
}

/**
 * Converts standard Markdown to Telegram's MarkdownV2 format.
 * 
 * This function handles the conversion of common Markdown patterns to Telegram's
 * strict MarkdownV2 format, which requires escaping special characters outside
 * of formatting entities.
 * 
 * Supported conversions:
 * - **bold** -> *bold*
 * - *italic* or _italic_ -> _italic_
 * - `code` -> `code`
 * - ```code blocks``` -> ```code blocks```
 * - [links](url) -> [links](url)
 * 
 * All other special characters are properly escaped.
 * 
 * @param text Standard Markdown text
 * @returns Text formatted for Telegram MarkdownV2
 */
export function convertMarkdownToTelegramV2(text: string): string {
  if (!text) return ''
  
  // Characters that need escaping in MarkdownV2 (outside of entities)
  const specialChars = /([_*[\]()~`>#+\-=|{}.!\\])/g
  
  // Store code blocks and inline code to restore later
  const codeBlocks: string[] = []
  const inlineCodes: string[] = []
  
  // Temporarily replace code blocks and inline code
  let result = text
    // Preserve code blocks (```...```)
    .replace(/```[\s\S]*?```/g, (match) => {
      codeBlocks.push(match)
      return `\x00CODEBLOCK${codeBlocks.length - 1}\x00`
    })
    // Preserve inline code (`...`)
    .replace(/`[^`]+`/g, (match) => {
      inlineCodes.push(match)
      return `\x00INLINECODE${inlineCodes.length - 1}\x00`
    })
  
  // Store bold/italic patterns to restore after escaping
  const boldPatterns: string[] = []
  const italicPatterns: string[] = []
  const linkPatterns: string[] = []
  
  // Convert **bold** to Telegram bold (store temporarily)
  result = result.replace(/\*\*([^*]+)\*\*/g, (_, content) => {
    // Escape special chars inside the bold content
    const escapedContent = content.replace(specialChars, '\\$1')
    boldPatterns.push(`*${escapedContent}*`)
    return `\x00BOLD${boldPatterns.length - 1}\x00`
  })
  
  // Convert *italic* or _italic_ to Telegram italic (store temporarily)
  // Handle *italic* (single asterisk)
  result = result.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, (_, content) => {
    const escapedContent = content.replace(specialChars, '\\$1')
    italicPatterns.push(`_${escapedContent}_`)
    return `\x00ITALIC${italicPatterns.length - 1}\x00`
  })
  // Handle _italic_
  result = result.replace(/(?<!\\)_([^_]+)_/g, (_, content) => {
    const escapedContent = content.replace(specialChars, '\\$1')
    italicPatterns.push(`_${escapedContent}_`)
    return `\x00ITALIC${italicPatterns.length - 1}\x00`
  })
  
  // Convert [text](url) links
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, linkText, url) => {
    const escapedText = linkText.replace(specialChars, '\\$1')
    // URL should not have special escaping for most chars, but escape ) if present
    const escapedUrl = url.replace(/\)/g, '\\)')
    linkPatterns.push(`[${escapedText}](${escapedUrl})`)
    return `\x00LINK${linkPatterns.length - 1}\x00`
  })
  
  // Escape all remaining special characters
  result = result.replace(specialChars, '\\$1')
  
  // Restore patterns in reverse order
  result = result
    .replace(/\x00LINK(\d+)\x00/g, (_, idx) => linkPatterns[parseInt(idx)])
    .replace(/\x00ITALIC(\d+)\x00/g, (_, idx) => italicPatterns[parseInt(idx)])
    .replace(/\x00BOLD(\d+)\x00/g, (_, idx) => boldPatterns[parseInt(idx)])
    .replace(/\x00INLINECODE(\d+)\x00/g, (_, idx) => inlineCodes[parseInt(idx)])
    .replace(/\x00CODEBLOCK(\d+)\x00/g, (_, idx) => codeBlocks[parseInt(idx)])
  
  return result
}

/**
 * Converts standard Markdown to Telegram's HTML format.
 * 
 * HTML is more forgiving than MarkdownV2 and handles edge cases better.
 * This is the recommended approach for AI-generated content that may
 * contain various Markdown patterns.
 * 
 * Supported conversions:
 * - **bold** -> <b>bold</b>
 * - *italic* or _italic_ -> <i>italic</i>
 * - `code` -> <code>code</code>
 * - ```code blocks``` -> <pre>code blocks</pre>
 * - [links](url) -> <a href="url">links</a>
 * - Numbered lists (1. item) -> preserved with proper line breaks
 * 
 * HTML special chars (<, >, &) are escaped.
 * 
 * @param text Standard Markdown text
 * @returns Text formatted for Telegram HTML
 */
export function convertMarkdownToTelegramHTML(text: string): string {
  if (!text) return ''
  
  // First, escape HTML special characters
  let result = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  
  // Store code blocks to prevent processing
  const codeBlocks: string[] = []
  const inlineCodes: string[] = []
  
  // Temporarily replace code blocks
  result = result
    .replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      // Unescape HTML entities inside code blocks (they were already escaped)
      codeBlocks.push(`<pre>${code.trim()}</pre>`)
      return `\x00CODEBLOCK${codeBlocks.length - 1}\x00`
    })
    .replace(/`([^`]+)`/g, (_, code) => {
      inlineCodes.push(`<code>${code}</code>`)
      return `\x00INLINECODE${inlineCodes.length - 1}\x00`
    })
  
  // Convert **bold** to <b>bold</b>
  result = result.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  
  // Convert *italic* to <i>italic</i> (single asterisk, not part of **)
  result = result.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<i>$1</i>')
  
  // Convert _italic_ to <i>italic</i>
  result = result.replace(/(?<!\\)_([^_]+)_/g, '<i>$1</i>')
  
  // Convert [text](url) to <a href="url">text</a>
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
  
  // Restore code blocks and inline code
  result = result
    .replace(/\x00INLINECODE(\d+)\x00/g, (_, idx) => inlineCodes[parseInt(idx)])
    .replace(/\x00CODEBLOCK(\d+)\x00/g, (_, idx) => codeBlocks[parseInt(idx)])
  
  return result
}

/**
 * Converts standard Markdown to Telegram's legacy Markdown format.
 * 
 * Legacy Markdown has DIFFERENT rules than standard Markdown:
 * - *text* = bold (not italic!)
 * - _text_ = italic
 * - `code` = monospace
 * - ```code``` = pre-formatted
 * - [text](url) = links
 * 
 * The main issue is that AI-generated content uses:
 * - **text** for bold (not supported in legacy)
 * - *text* for italic (but Telegram uses this for bold!)
 * - Bullet points like "* item" or "- item" which break parsing
 * 
 * This function sanitizes the text to work with Telegram's legacy parser.
 * 
 * @param text Standard Markdown text
 * @returns Text safe for Telegram's legacy Markdown parser
 */
export function convertMarkdownToTelegramLegacy(text: string): string {
  if (!text) return ''
  
  // Store code blocks to prevent processing
  const codeBlocks: string[] = []
  const inlineCodes: string[] = []
  
  let result = text
    // Preserve code blocks (```...```)
    .replace(/```[\s\S]*?```/g, (match) => {
      codeBlocks.push(match)
      return `\x00CODEBLOCK${codeBlocks.length - 1}\x00`
    })
    // Preserve inline code (`...`)
    .replace(/`[^`]+`/g, (match) => {
      inlineCodes.push(match)
      return `\x00INLINECODE${inlineCodes.length - 1}\x00`
    })
  
  // Convert **bold** to *bold* (Telegram legacy bold)
  result = result.replace(/\*\*([^*]+)\*\*/g, '*$1*')
  
  // Convert _italic_ to stay as _italic_ (Telegram uses _ for italic)
  // Already correct, no change needed
  
  // Handle standalone * that are NOT bold markers (e.g., bullet points)
  // Pattern: asterisk followed by whitespace at start of line = bullet point
  // We need to escape these or convert to a different marker
  result = result.replace(/^(\s*)\*\s+/gm, '$1• ') // Convert bullet * to •
  result = result.replace(/^(\s*)-\s+/gm, '$1• ')  // Convert bullet - to •
  
  // Handle single *italic* that should become _italic_
  // But be careful: after converting **bold** to *bold*, we need to NOT
  // convert those. So we only convert single * that are for italic.
  // Since **bold** is now *bold*, single *italic* would conflict.
  // In legacy Telegram: *text* is BOLD, not italic!
  // So if the user meant italic with *text*, we convert to _text_
  // But if it was originally **bold**, it's now correct as *bold*
  
  // Restore code blocks and inline code
  result = result
    .replace(/\x00INLINECODE(\d+)\x00/g, (_, idx) => inlineCodes[parseInt(idx)])
    .replace(/\x00CODEBLOCK(\d+)\x00/g, (_, idx) => codeBlocks[parseInt(idx)])
  
  return result
}

// ============================================================================
// Context-aware escape functions
// ============================================================================

// Inside code blocks, only ` and \ need escaping
const CODE_SPECIAL_CHARS = /([`\\])/g

// Inside link URLs, only ) and \ need escaping
const LINK_URL_SPECIAL_CHARS = /([)\\])/g

/**
 * Escape text inside code/pre blocks (only ` and \ need escaping).
 */
export function escapeCode(text: string): string {
  if (!text) return ''
  return text.replace(CODE_SPECIAL_CHARS, '\\$1')
}

/**
 * Escape text inside link URLs (only ) and \ need escaping).
 */
export function escapeLinkUrl(text: string): string {
  if (!text) return ''
  return text.replace(LINK_URL_SPECIAL_CHARS, '\\$1')
}

// ============================================================================
// Safe truncation for Telegram messages
// ============================================================================

/** Maximum length of a Telegram text message body in characters. */
export const TELEGRAM_MESSAGE_LIMIT = 4096

/** Maximum length of a Telegram media caption in characters. */
export const TELEGRAM_CAPTION_LIMIT = 1024

// Entity delimiters whose opener/closer pairing must be preserved when
// truncating a rendered MarkdownV2 string.
const MARKDOWN_V2_ENTITY_MARKERS = ['*', '_', '~', '`'] as const

const MARKDOWN_V2_ELLIPSIS = '\\.\\.\\.'

/**
 * Return indices of every occurrence of `marker` in `text` that is NOT
 * preceded by an odd number of backslashes (i.e. not escaped).
 */
export function findUnescapedPositions(text: string, marker: string): number[] {
  const positions: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== marker) continue
    let backslashes = 0
    let j = i - 1
    while (j >= 0 && text[j] === '\\') {
      backslashes++
      j--
    }
    if (backslashes % 2 === 0) {
      positions.push(i)
    }
  }
  return positions
}

/**
 * Like `findUnescapedPositions` but skips occurrences inside fenced code
 * blocks (``` ```), inline code spans (` `` `), or the `(...)` URL part
 * of an inline link, where Telegram treats entity markers as literal text.
 */
function findUnescapedPositionsOutsideCode(
  text: string,
  marker: string,
): number[] {
  const positions: number[] = []
  let inFence = false
  let inInline = false
  let backslashes = 0
  let linkCloseBracket = -1

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]

    if (ch === '\\') {
      backslashes++
      continue
    }

    const escaped = backslashes % 2 === 1
    backslashes = 0

    if (linkCloseBracket >= 0) {
      if (ch === ')' && !escaped) {
        if (marker === ']') {
          positions.push(linkCloseBracket)
        }
        linkCloseBracket = -1
      }
      continue
    }

    if (ch === '`' && !escaped) {
      const isTriple = text[i + 1] === '`' && text[i + 2] === '`'
      if (isTriple && !inInline) {
        inFence = !inFence
        i += 2
        continue
      }
      if (!inFence) {
        inInline = !inInline
      }
      continue
    }

    if (
      ch === ']' &&
      !escaped &&
      !inFence &&
      !inInline &&
      text[i + 1] === '('
    ) {
      linkCloseBracket = i
      i += 1
      continue
    }

    if (ch === marker && !escaped && !inFence && !inInline) {
      positions.push(i)
    }
  }

  return positions
}

function endsWithOrphanBackslash(text: string): boolean {
  let trailing = 0
  for (let i = text.length - 1; i >= 0 && text[i] === '\\'; i--) {
    trailing++
  }
  return trailing % 2 === 1
}

/**
 * Drop any trailing characters that would produce invalid MarkdownV2 after
 * a length-based truncation:
 *
 *  - orphan trailing `\` (would escape the appended ellipsis or nothing)
 *  - unclosed entity delimiter (`*`, `_`, `~`, `` ` ``) left open because
 *    the slice cut between the opener and its closer
 *  - unmatched `[` from a link whose closer was cut off, or whose `(...)`
 *    URL part was left unterminated by the slice
 */
function trimToMarkdownV2SafeBoundary(text: string): string {
  let current = text
  const maxIterations = current.length + 1

  for (let i = 0; i < maxIterations; i++) {
    if (endsWithOrphanBackslash(current)) {
      current = current.slice(0, -1)
      continue
    }

    let minUnsafePosition = current.length

    for (const marker of MARKDOWN_V2_ENTITY_MARKERS) {
      const positions =
        marker === '`'
          ? findUnescapedPositions(current, marker)
          : findUnescapedPositionsOutsideCode(current, marker)
      if (positions.length % 2 === 1) {
        const lastUnpaired = positions.at(-1) ?? current.length
        if (lastUnpaired < minUnsafePosition) {
          minUnsafePosition = lastUnpaired
        }
      }
    }

    // Check for unmatched [ from links
    const openBrackets = findUnescapedPositionsOutsideCode(current, '[')
    const closeBrackets = findUnescapedPositionsOutsideCode(current, ']')
    if (openBrackets.length > closeBrackets.length) {
      const lastOpen = openBrackets.at(-1) ?? current.length
      if (lastOpen < minUnsafePosition) {
        minUnsafePosition = lastOpen
      }
    }

    if (minUnsafePosition >= current.length) {
      return current
    }

    current = current.slice(0, minUnsafePosition)
  }

  return current
}

/**
 * Truncate a rendered string to `limit` characters, appending a
 * parse-mode-appropriate ellipsis.
 *
 * For MarkdownV2, the naive slice + "..." is unsafe: `.` is reserved and
 * must be escaped, and the slice can leave orphan escape characters (`\`)
 * or cut through a paired entity (`*bold*`, `` `code` ``) resulting in
 * `Bad Request: can't parse entities`.
 *
 * @param text The text to truncate
 * @param limit Maximum character count
 * @param parseMode The Telegram parse mode (affects ellipsis escaping)
 * @returns Safely truncated text
 */
export function truncateForTelegram(
  text: string,
  limit: number,
  parseMode?: string,
): string {
  const isMarkdownV2 = parseMode === 'MarkdownV2'

  if (text.length <= limit) {
    return isMarkdownV2 ? trimToMarkdownV2SafeBoundary(text) : text
  }

  const ellipsis = isMarkdownV2 ? MARKDOWN_V2_ELLIPSIS : '...'
  let slice = text.slice(0, limit - ellipsis.length)

  if (isMarkdownV2) {
    slice = trimToMarkdownV2SafeBoundary(slice)
  }

  return `${slice}${ellipsis}`
}

/**
 * Format text for sending via the Telegram API.
 *
 * Combines parse mode selection and auto-formatting logic:
 *
 * - If `parseMode` is explicitly set, the text is sent as-is with that mode
 *   (user is responsible for correct formatting).
 * - If `autoFormat` is `false`, the text is sent as plain text (no parse_mode).
 * - Default behavior (neither set): converts standard Markdown to Telegram
 *   HTML format, which is the most reliable option for AI-generated content.
 *
 * @param text Raw text or standard Markdown text
 * @param options Send options containing parseMode and autoFormat settings
 * @returns Object with formatted text and the appropriate parse_mode value
 */
export function formatTelegramText(
  text: string,
  options?: BotSendOptions,
): { text: string; parse_mode?: string } {
  // Explicit parse mode: user controls formatting entirely
  if (options?.parseMode) {
    return { text, parse_mode: options.parseMode }
  }

  // autoFormat disabled: plain text, no parse_mode
  if (options?.autoFormat === false) {
    return { text }
  }

  // Default: auto-convert standard Markdown to HTML (most reliable)
  return { text: convertMarkdownToTelegramHTML(text), parse_mode: 'HTML' }
}

/**
 * Detect whether the given text contains rich content markers
 * that would benefit from being sent as a Rich Message instead
 * of a plain text message.
 *
 * Detects: headings, tables, checklists, media blocks, math blocks,
 * details/collapsible tags, blockquotes, and content exceeding 4096 chars.
 *
 * @param text The text to analyze
 * @returns true if the content should be sent as a Rich Message
 */
export function isRichContent(text: string): boolean {
  if (!text) return false

  // Headings: # Title through ###### Title
  if (/^#{1,6}\s/m.test(text)) return true

  // Tables: | col1 | col2 | with separator line
  if (/\|.+/m.test(text) && /^\|[\s\-:]+\|$/m.test(text)) return true

  // Checklists: - [ ] or - [x] or * [ ] or + [ ]
  if (/^[\s]*[-*+]\s\[[ x]\]/m.test(text)) return true

  // Media blocks: ![](url) as standalone block
  if (/^!\[([^\]]*)\]\(https?:\/\/[^)]+\)/m.test(text)) return true

  // Math blocks: $$...$$
  if (/\$\$[^$]+\$\$/.test(text)) return true

  // Details/collapsible: <details> tag
  if (/<details/i.test(text)) return true

  // Blockquote with multiple lines
  if (/^>\s.+/m.test(text)) return true

  // Exceeds regular message limit (4096 chars)
  if (text.length > TELEGRAM_MESSAGE_LIMIT) return true

  return false
}

/**
 * Strips all Markdown formatting from text, returning plain text.
 * 
 * Use this when you want to ensure the message is sent as plain text
 * without any formatting that could cause parsing errors.
 * 
 * @param text Markdown text
 * @returns Plain text without any Markdown formatting
 */
export function stripMarkdown(text: string): string {
  if (!text) return ''
  
  return text
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, (match) => {
      const code = match.replace(/```\w*\n?/, '').replace(/```$/, '')
      return code.trim()
    })
    // Remove inline code
    .replace(/`([^`]+)`/g, '$1')
    // Remove bold
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    // Remove italic (asterisk)
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '$1')
    // Remove italic (underscore)
    .replace(/(?<!\\)_([^_]+)_/g, '$1')
    // Convert links to just the text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove heading markers
    .replace(/^#{1,6}\s+/gm, '')
    // Remove horizontal rules
    .replace(/^[\-*_]{3,}\s*$/gm, '')
}

/**
 * Parses raw Telegram message text and classifies it as either:
 *  - Command ("/command arg1 arg2") -> BotCommandContent
 *  - Plain text -> BotTextContent
 *
 * Rules:
 *  - A command starts with a "/" at the first character (Telegram style).
 *  - Splits command + arguments by spaces; command name excludes leading slash.
 *  - Returns undefined if the text is empty or falsy.
 *
 * @param text Raw message text from Telegram update.
 * @returns Structured BotCommandContent | BotTextContent | undefined
 */
export function parseTelegramMessageContent(
  text: string,
): BotTextContent | BotCommandContent | undefined {
  if (!text) return undefined
  if (text.startsWith('/')) {
    const [commandWithSlash, ...args] = text.trim().split(' ')
    const command = commandWithSlash.slice(1)
    return {
      type: 'command',
      command,
      params: args,
      raw: text,
    }
  }
  return {
    type: 'text',
    content: text,
    raw: text,
  }
}

/**
 * Naive MIME type guess based on file extension.
 * Used only as a fallback when Telegram does not provide a definitive content-type.
 *
 * @param fileName The filename (with extension) to inspect.
 * @returns Best-effort MIME type string.
 */
export function guessMimeType(fileName: string): string {
  if (!fileName) return 'application/octet-stream'
  const ext = fileName.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'bmp':
      return 'image/bmp'
    case 'svg':
      return 'image/svg+xml'
    default:
      return 'application/octet-stream'
  }
}

/**
 * Downloads a Telegram file (by file_id) and returns a structured object
 * containing a File instance plus base64 representation and resolved metadata.
 *
 * Workflow:
 *  1. Call getFile to resolve the file path.
 *  2. Download binary content from Telegram file URL.
 *  3. Infer or override MIME type (optionally forcing JPEG for photos).
 *  4. Construct a File object (falls back gracefully in environments without full File support).
 *
 * @param fileId Telegram file_id.
 * @param token Bot token for authenticated API calls.
 * @param fileName Optional explicit filename override.
 * @param mimeType Optional explicit MIME type override.
 * @param forceJpeg Forces output MIME type to image/jpeg (used for uniform photo handling).
 * @throws Error if network calls fail or Telegram responds with non-ok status.
 * @returns Object with File, base64 encoded data, mimeType and resolved fileName.
 */
export async function fetchTelegramFileAsFile(
  fileId: string,
  token: string,
  fileName?: string,
  mimeType?: string,
  forceJpeg = false,
) {
  const res = await fetch(getServiceURL(token, `/getFile?file_id=${fileId}`))
  const data = await res.json()
  if (!res.ok || !data.ok) throw new Error('Failed to get Telegram file path')
  const filePath = data.result.file_path
  const fileUrl = `https://api.telegram.org/file/bot${token}/${filePath}`
  const fileRes = await fetch(fileUrl)
  if (!fileRes.ok) throw new Error('Failed to download Telegram file')
  const arrayBuffer = await fileRes.arrayBuffer()
  const name = fileName || filePath.split('/').pop() || 'file'
  let type = mimeType || fileRes.headers.get('content-type') || ''
  if (forceJpeg) {
    type = 'image/jpeg'
  } else if (!type || type === 'application/octet-stream') {
    type = guessMimeType(name)
  }

  const file = new File([arrayBuffer], name, { type })
  return {
    file,
    base64: Buffer.from(arrayBuffer).toString('base64'),
    mimeType: type,
    fileName: name,
  }
}
