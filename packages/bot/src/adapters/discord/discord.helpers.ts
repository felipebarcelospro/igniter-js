import type { BotCommand, BotCommandContent, BotTextContent } from '../../types/bot.types'
import type { BotButton } from '../../types/content'
import { getSchemaFields } from '../../utils/command-input'
import { getButtonValue, getCallbackData, joinLines, toButtonRows, type InteractiveInput } from '../../utils/interactive'
import { parseMessageText } from '../../utils/message-text'

const hexToBytes = (hex: string) =>
  new Uint8Array((hex.match(/.{2}/g) ?? []).map((byte) => parseInt(byte, 16)))

/**
 * Verifies a Discord interaction signature (Ed25519) using Web Crypto, available
 * in Node.js 18+, Bun, Deno and edge runtimes. Any failure rejects the request.
 *
 * @param signature - Signature from X-Signature-Ed25519 header
 * @param timestamp - Timestamp from X-Signature-Timestamp header
 * @param body - Raw request body
 * @param publicKey - Discord public key (hex string)
 * @returns true only if the signature is valid
 */
export async function verifyDiscordSignature(
  signature: string,
  timestamp: string,
  body: string,
  publicKey: string,
): Promise<boolean> {
  try {
    const { subtle } = globalThis.crypto ?? (await import('node:crypto')).webcrypto
    const key = await subtle.importKey('raw', hexToBytes(publicKey), { name: 'Ed25519' }, false, ['verify'])
    return await subtle.verify(
      { name: 'Ed25519' },
      key,
      hexToBytes(signature),
      new TextEncoder().encode(timestamp + body),
    )
  } catch {
    return false
  }
}

/**
 * Parses Discord message content and classifies it as either:
 *  - Command (if starts with "/") -> BotCommandContent
 *  - Plain text -> BotTextContent
 *
 * @param text Raw message text from Discord
 * @returns Structured BotCommandContent | BotTextContent | undefined
 */
export function parseDiscordMessageContent(
  text: string,
): BotTextContent | BotCommandContent | undefined {
  return parseMessageText(text)
}

/**
 * Converts Discord interaction type number to string
 */
export function getDiscordInteractionType(type: number): string {
  switch (type) {
    case 1:
      return 'PING'
    case 2:
      return 'APPLICATION_COMMAND'
    case 3:
      return 'MESSAGE_COMPONENT'
    case 4:
      return 'APPLICATION_COMMAND_AUTOCOMPLETE'
    case 5:
      return 'MODAL_SUBMIT'
    default:
      return 'UNKNOWN'
  }
}

/**
 * Extracts command name and params from Discord interaction data.
 * Commands without an args schema receive a single free-text `input` option.
 */
export function parseDiscordCommandData(data: any): {
  command: string
  params: string[]
  namedParams?: Record<string, string>
} {
  const command: string = data?.name ?? ''
  const options: any[] = (data?.options ?? []).filter((option: any) => option.value !== undefined)
  if (options.length === 0) return { command, params: [] }

  if (options.length === 1 && options[0].name === FREE_TEXT_OPTION) {
    return { command, params: String(options[0].value).trim().split(/\s+/) }
  }

  return {
    command,
    params: options.map((option) => String(option.value)),
    namedParams: Object.fromEntries(options.map((option) => [option.name, String(option.value)])),
  }
}

/** Option offered by commands whose arguments are not described by an object schema. */
const FREE_TEXT_OPTION = 'input'

/**
 * Converts a bot command to a Discord slash command definition.
 * Fields of the `args` schema become named options.
 */
export function buildDiscordCommand(command: BotCommand) {
  const fields = command.subcommands ? undefined : getSchemaFields(command.args)
  const options = fields
    ? Object.entries(fields).map(([name, schema]) => ({
        type: 3, // STRING, converted by the args schema
        name: name.toLowerCase(),
        description: (schema.description || name).slice(0, 100),
        required: !schema.isOptional(),
      }))
    : [{ type: 3, name: FREE_TEXT_OPTION, description: 'Command arguments', required: false }]

  return {
    name: command.name.toLowerCase(),
    description: (command.description || command.help || command.name).slice(0, 100),
    type: 1, // CHAT_INPUT
    // Discord requires mandatory options first
    options: options.sort((a, b) => Number(b.required) - Number(a.required)).slice(0, 25),
  }
}

const BUTTON_STYLES = { primary: 1, success: 3, danger: 4 } as const

/** Discord limits: 5 rows of 5 buttons, each with a label and an ID of limited size. */
const MAX_ROWS = 5
const MAX_BUTTONS_PER_ROW = 5

/**
 * Builds the text and buttons of an interactive message. Values to copy, which
 * Discord buttons do not support, are written in the text.
 */
export function buildDiscordInteractive(input: InteractiveInput) {
  const isCopy = (button: BotButton) => button.action === 'copy'
  // The layout of inlineKeyboard is kept; the other options share rows
  const loose = toButtonRows({ ...input, inlineKeyboard: undefined }).flat()
  const buttons = [...(input.inlineKeyboard ?? []), loose]
  const rows = buttons
    .map((row) => row.filter((button) => !isCopy(button)))
    .flatMap((row) =>
      Array.from({ length: Math.ceil(row.length / MAX_BUTTONS_PER_ROW) }, (_, index) =>
        row.slice(index * MAX_BUTTONS_PER_ROW, (index + 1) * MAX_BUTTONS_PER_ROW),
      ),
    )
    .slice(0, MAX_ROWS)

  return {
    content: joinLines(
      input.text,
      ...buttons.flat().filter(isCopy).map((button) => `${button.label}: ${getButtonValue(button)}`),
      input.footer && `-# ${input.footer}`,
    ),
    components: rows.map((row) => ({
      type: 1, // ACTION_ROW
      components: row.map((button) => {
        const label = button.label.slice(0, 80)
        // Link buttons are rejected when they carry a custom_id
        if (button.action === 'url') return { type: 2, style: 5, label, url: getButtonValue(button) }

        const isPrimary = !button.action || button.action === 'callback'
        const style = button.style ? BUTTON_STYLES[button.style] : isPrimary ? 1 : 2
        return { type: 2, style, label, custom_id: getCallbackData(button) }
      }),
    })),
  }
}

/**
 * Checks if a Discord channel is a guild channel (group/server)
 */
export function isDiscordGuildChannel(channelType?: number): boolean {
  // Discord channel types:
  // 0 = GUILD_TEXT, 1 = DM, 2 = GUILD_VOICE, 3 = GROUP_DM, etc.
  return channelType !== undefined && channelType !== 1 && channelType !== 3
}

/**
 * Converts Discord user object to a display name
 */
export function getDiscordDisplayName(user: any, member?: any): string {
  if (member?.nick) {
    return member.nick
  }
  if (user?.username) {
    return user.discriminator && user.discriminator !== '0' 
      ? `${user.username}#${user.discriminator}` 
      : user.username
  }
  return 'Unknown'
}

/**
 * Checks if bot was mentioned in a Discord message
 */
export function isBotMentioned(
  content: string,
  botUserId?: string,
  mentions?: any[],
): boolean {
  if (!content) return false
  
  // Check if message starts with / (slash command)
  if (content.startsWith('/')) return true
  
  // Check if bot is in mentions array
  if (botUserId && mentions && Array.isArray(mentions)) {
    return mentions.some((mention: any) => mention.id === botUserId)
  }
  
  return false
}

