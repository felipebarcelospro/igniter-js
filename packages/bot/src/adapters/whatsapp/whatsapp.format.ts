import type { BotSendOptions } from '../../types/content'

/**
 * Converts standard Markdown (as written by most LLMs) to WhatsApp formatting.
 * Text already using WhatsApp's own syntax (`*bold*`, `_italic_`) is kept.
 * Disabled by `autoFormat: false` or an explicit `parseMode`.
 */
export function formatWhatsAppText(text: string, options?: BotSendOptions): string {
  if (!text || options?.autoFormat === false || options?.parseMode) return text

  // Code is never changed
  return text
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(/^#{1,6}\s+(.+?)\s*#*$/gm, (_, title: string) => `*${title.replace(/\*\*/g, '')}*`)
            .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '*$1*')
            .replace(/~~(?=\S)([^\n]*?\S)~~/g, '~$1~')
            .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) =>
              label === url ? url : `${label} (${url})`,
            ),
    )
    .join('')
}
