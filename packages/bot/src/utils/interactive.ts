import type { BotButton, BotInlineKeyboardRow, BotMenu, BotQuickReply } from '../types/content'

export interface InteractiveInput {
  text: string
  buttons?: BotButton[]
  inlineKeyboard?: BotInlineKeyboardRow[]
  menu?: BotMenu
  quickReplies?: BotQuickReply[]
  footer?: string
}

/** Value received as `content.data` when the button is pressed, on every platform. */
export const getCallbackData = (button: BotButton): string =>
  button.action === 'callback' && typeof button.data === 'string' && button.data ? button.data : button.id

/** Main value of a button: its URL, phone number or text to copy. */
export function getButtonValue(button: BotButton): string {
  if (typeof button.data === 'string') return button.data
  const data = button.data as { url?: string; phone?: string } | undefined
  return data?.url ?? data?.phone ?? ''
}

export const quickReplyToButton = (reply: BotQuickReply): BotButton => ({
  id: reply.payload ?? reply.id,
  label: reply.label,
  action: 'callback',
})

/**
 * Merges every kind of option into button rows, for platforms without a native
 * equivalent. `inlineKeyboard` keeps its layout; other options use one row each.
 */
export function toButtonRows(input: InteractiveInput): BotButton[][] {
  const single: BotButton[] = [
    ...(input.buttons ?? []),
    ...(input.menu?.sections ?? []).flatMap((section) =>
      section.rows.map((row): BotButton => ({ id: row.id, label: row.title, action: 'callback' })),
    ),
    ...(input.quickReplies ?? []).map(quickReplyToButton),
  ]
  return [...(input.inlineKeyboard ?? []), ...single.map((button) => [button])].filter((row) => row.length > 0)
}

/** Joins the message text with extra lines, skipping the empty ones. */
export const joinLines = (...lines: (string | undefined)[]): string => lines.filter(Boolean).join('\n')
