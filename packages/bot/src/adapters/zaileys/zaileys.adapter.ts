/**
 * Zaileys WhatsApp Adapter
 *
 * A non-webhook adapter for @igniter-js/bot that uses zaileys
 * (a type-safe Baileys wrapper) to connect to WhatsApp via
 * persistent WebSocket — QR code or pairing code authentication.
 *
 * Key differences from the WhatsApp Cloud API adapter:
 *  1. No webhooks — connection is a persistent WebSocket.
 *  2. No Meta Business account needed — works with personal WhatsApp.
 *  3. Full WhatsApp feature set (buttons, lists, carousels, rich text,
 *     reactions, edits, deletes, polls, stickers, voice notes, etc).
 *  4. Multi-bot support — one Client per sessionId.
 *  5. Auth persists across restarts via zaileys' file/SQLite stores.
 *
 * Architecture:
 *  - init() creates + connects a zaileys Client, subscribes to events.
 *  - Event handlers build BotContext objects and feed them into the
 *    bot pipeline via the processContext callback.
 *  - handle() returns null (no HTTP webhook to process).
 *  - Send methods map BotOutboundContent → zaileys builder calls.
 *
 * @module zaileys.adapter
 */

import { Bot, BotError, BotErrorCodes } from '../../bot.provider'
import { tryCatch, isTryCatchError } from '../../utils/try-catch'
import { zaileysHelpers } from './zaileys.helpers'
import {
  ZaileysAdapterParams,
  type ZaileysAdapterParamsType,
  type ZaileysStatus,
} from './zaileys.schemas'
import type { BotLogger } from '../../types/bot.types'
import type { BotSendOptions } from '../../types/content'
import { getButtonValue, getCallbackData, joinLines, toButtonRows } from '../../utils/interactive'
import { formatWhatsAppText } from '../whatsapp/whatsapp.format'

// =========================================================================
// MODULE-LEVEL STATE
// =========================================================================

/** Map of sessionId → zaileys Client instance. Populated by init(). */
const clientInstances = new Map<string, any>()

/** Map of messageId → WAMessageKey for edit/delete/react lookups. */
const messageKeyMap = new Map<string, any>()

/** Maximum stored message keys before LRU eviction. */
const MAX_STORED_KEYS = 10000

// =========================================================================
// HELPERS
// =========================================================================

/**
 * Dynamically loads zaileys. Throws a clear error if not installed.
 * Uses @ts-expect-error because zaileys is an optional peer dependency.
 */
async function loadZaileys(): Promise<any> {
  try {
    return await import('zaileys')
  } catch {
    throw new BotError(
      BotErrorCodes.CLIENT_NOT_PROVIDED,
      'zaileys is not installed. Install it with: npm install zaileys',
    )
  }
}

/** Lazily-loaded zaileys Client constructor. */
let _ClientCtor: any = null
let _zaileysLoaded = false

async function getClientConstructor(): Promise<any> {
  if (!_zaileysLoaded) {
    const zaileys = await loadZaileys()
    _ClientCtor = zaileys.Client
    _zaileysLoaded = true
  }
  return _ClientCtor
}

/** Resolves a channel string to a WhatsApp JID. */
function resolveJid(channel: string): string {
  if (channel.includes('@')) return channel
  const digits = channel.replace(/\D/g, '')
  return `${digits}@s.whatsapp.net`
}

/** Gets the zaileys client for a config. */
function getClient(config: ZaileysAdapterParamsType): any {
  const sessionId = config.sessionId || 'igniter-bot'
  return clientInstances.get(sessionId) || null
}

/** Gets the client or fails: silently dropping a message would look like it was sent. */
function requireClient(config: ZaileysAdapterParamsType): any {
  const client = getClient(config)
  if (!client) {
    throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Zaileys is not connected: call bot.start() before sending')
  }
  return client
}

/** Stores a sent message key for later edit/delete/react. */
function storeMessageKey(messageId: string, key: any): void {
  messageKeyMap.set(messageId, key)
  if (messageKeyMap.size > MAX_STORED_KEYS) {
    const firstKey = messageKeyMap.keys().next().value
    if (firstKey) messageKeyMap.delete(firstKey)
  }
}

/** Retrieves a stored message key. */
function getMessageKey(messageId: string): any {
  return messageKeyMap.get(messageId) || null
}

/**
 * How often the typing indicator is re-sent. WhatsApp clears "composing" by itself
 * after ~10s, so a single update disappears before slow replies (e.g. AI agents) are ready.
 */
const TYPING_REFRESH_MS = 8_000

/** Upper bound for keeping the indicator alive when the handler never replies. */
const TYPING_MAX_MS = 120_000

/** Active typing keep-alive timers, scoped by client so sessions never affect each other. */
const typingTimers = new WeakMap<object, Map<string, ReturnType<typeof setInterval>>>()

/** Stops the typing keep-alive for a chat. */
function stopTyping(client: any, jid: string): void {
  const timers = typingTimers.get(client)
  const timer = timers?.get(jid)
  if (!timer) return
  clearInterval(timer)
  timers!.delete(jid)
}

/** Shows "typing..." and keeps it visible until a message is sent or TYPING_MAX_MS elapses. */
async function startTyping(client: any, jid: string, logger?: BotLogger): Promise<void> {
  stopTyping(client, jid)

  const timers = typingTimers.get(client) ?? new Map<string, ReturnType<typeof setInterval>>()
  typingTimers.set(client, timers)

  const deadline = Date.now() + TYPING_MAX_MS
  // Registered before the first update so a reply sent meanwhile can still cancel it
  const timer = setInterval(async () => {
    if (Date.now() >= deadline) {
      stopTyping(client, jid)
      return
    }
    const result = await tryCatch(() => client.presence.typing(jid))
    if (isTryCatchError(result)) logger?.warn?.('[zaileys] typing refresh failed', result.error)
  }, TYPING_REFRESH_MS)
  timer.unref?.()
  timers.set(jid, timer)

  await client.presence.typing(jid)
}

/** Starts an outbound message, quoting another one when requested, and ends the typing indicator. */
function sendTo(client: any, jid: string, options?: BotSendOptions): any {
  stopTyping(client, jid)
  const quoted = options?.replyToMessageId && getMessageKey(options.replyToMessageId)
  return quoted ? client.send(jid).reply(quoted) : client.send(jid)
}

/** Converts a File/Blob to Buffer for zaileys media methods. */
async function fileToBuffer(file: File): Promise<Buffer> {
  const arrayBuffer = await file.arrayBuffer()
  return Buffer.from(arrayBuffer)
}

/**
 * Returns the raw zaileys Client instance for advanced usage.
 * Use this to access the full zaileys API (groups, newsletters, communities,
 * profile, chat, contacts, privacy, business, presence, broadcast, etc).
 *
 * @param sessionId - The sessionId from adapter config. Defaults to 'igniter-bot'.
 * @returns The zaileys Client, or null if not yet initialized.
 */
export function getZaileysClient(sessionId?: string): any | null {
  const id = sessionId || 'igniter-bot'
  return clientInstances.get(id) || null
}

export function getAllZaileysClients(): Map<string, any> {
  return clientInstances
}

// =========================================================================
// LIFECYCLE EVENT HANDLERS
// =========================================================================

function setupLifecycleHandlers(
  client: any,
  logger?: BotLogger,
  onQr?: (qrString: string, expiresAt: number) => void,
  onPairingCode?: (code: string, expiresAt: number) => void,
  onStatus?: (status: ZaileysStatus) => void,
): void {
  client.on('qr', ({ qrString, expiresAt }: { qrString: string; expiresAt: number }) => {
    logger?.info?.('[zaileys] QR code ready — scan with WhatsApp > Linked Devices')
    onQr?.(qrString, expiresAt)
  })

  client.on('pairing-code', ({ code, expiresAt }: { code: string; expiresAt: number }) => {
    logger?.info?.(`[zaileys] Pairing code: ${code} — enter in WhatsApp > Linked Devices > Link with phone number`)
    onPairingCode?.(code, expiresAt)
  })

  client.on('connect', ({ me }: { me: { id: string; name?: string } }) => {
    logger?.info?.(`[zaileys] Connected as ${me.id}${me.name ? ` (${me.name})` : ''}`)
    onStatus?.({ status: 'connected' })
  })

  client.on('reconnecting', ({ attempt, delayMs, reason }: { attempt: number; delayMs: number; reason: string }) => {
    logger?.warn?.(`[zaileys] Reconnecting #${attempt} in ${delayMs}ms — ${reason}`)
    onStatus?.({ status: 'reconnecting', reason, willReconnect: true })
  })

  client.on('disconnect', ({ reason, willReconnect }: { reason: string; willReconnect: boolean }) => {
    if (willReconnect) {
      logger?.warn?.(`[zaileys] Disconnected: ${reason} (will reconnect)`)
    } else {
      logger?.error?.(`[zaileys] Disconnected permanently: ${reason} — restart required`)
    }
    onStatus?.({ status: 'disconnected', reason, willReconnect })
  })

  client.on('auth-exhausted', ({ kind, attempts, max }: { kind: string; attempts: number; max: number }) => {
    logger?.error?.(`[zaileys] Auth exhausted: ${attempts}/${max} ${kind} attempts`)
    onStatus?.({ status: 'auth-exhausted', willReconnect: false })
  })

  client.on('error', ({ error }: { error: Error }) => {
    logger?.error?.(`[zaileys] Client error: ${error.message}`)
  })

  client.on('limited', (payload: { reason: string }) => {
    logger?.warn?.(`[zaileys] Rate-limited: ${payload.reason}`)
  })
}

import type { Client as ZaileysClient } from 'zaileys'

export type { ZaileysClient }

// =========================================================================
// ADAPTER
// =========================================================================

/**
 * Zaileys (Baileys-based) WhatsApp adapter.
 *
 * Connects via persistent WebSocket (QR code or pairing code).
 * No webhook URL, no Meta Business account required.
 *
 * @example
 * ```typescript
 * import { IgniterBot, zaileys } from '@igniter-js/bot'
 *
 * const bot = IgniterBot.create()
 *   .addAdapters({
 *     zaileys: zaileys({ authType: 'qr', sessionId: 'my-bot' })
 *   })
 *   .build()
 *
 * await bot.start()
 * // Scan the QR code printed in the terminal
 * ```
 */
export const zaileys = Bot.adapter<typeof ZaileysAdapterParams, ZaileysClient>({
  name: 'zaileys',
  parameters: ZaileysAdapterParams,

  capabilities: {
    content: {
      text: true,
      rich: true,        // AIRich markdown via zaileys { rich: true }
      image: true,
      video: true,
      audio: true,       // Voice notes (ptt: true) and audio files
      voice: true,       // Mapped to audio with ptt: true
      document: true,
      sticker: true,
      location: true,
      contact: true,
      poll: true,        // WhatsApp native polls
      interactive: true, // Buttons, lists, carousels, templates
    },
    actions: {
      edit: true,        // Edit text (zaileys client.edit)
      delete: true,      // Delete for everyone
      react: true,       // Emoji reactions
      pin: false,        // Not exposed in adapter interface yet
      thread: true,      // Reply threading
      streaming: false,  // No streaming/draft API in zaileys
    },
    features: {
      webhooks: false,   // Persistent WebSocket, not webhooks
      longPolling: false,
      commands: false,   // zaileys' own command system not bridged
      mentions: true,    // @mentions in groups
      groups: true,      // Full group support via zaileys client.group
      channels: true,    // WhatsApp newsletters via zaileys client.newsletter
      users: true,
      files: true,
    },
    limits: {
      maxMessageLength: 65536,
      maxFileSize: 100 * 1024 * 1024,  // 100MB
      maxButtonsPerMessage: 10,
    },
  },

  /** No HTTP client — zaileys uses its own WebSocket. */
  client: undefined as any,

  // =======================================================================
  // INIT
  // =======================================================================

  init: async ({ config, commands, logger, botHandle, processContext, _adapterRef }) => {
    const cfg = config as ZaileysAdapterParamsType
    const sessionId = cfg.sessionId || 'igniter-bot'

    logger?.info?.(`[zaileys] initializing adapter (session: ${sessionId})...`)

    // Enable zaileys debug logging if configured
    if (cfg.debug) {
      process.env.ZAILEYS_DEBUG = '1'
    }

    const Client = await getClientConstructor()

    const clientOptions: Record<string, any> = {
      sessionId,
      authType: cfg.authType || 'qr',
      ignoreMe: cfg.ignoreMe ?? true,
      qrTerminal: cfg.qrTerminal ?? true,
      statusLog: cfg.statusLog ?? true,
    }

    if (clientOptions.authType === 'pairing' && cfg.phoneNumber) {
      clientOptions.phoneNumber = cfg.phoneNumber
    }

    // Starting again must not leave two connections fighting for the same session
    const previous = clientInstances.get(sessionId)
    if (previous) {
      logger?.warn?.('[zaileys] session already started, replacing its connection', { sessionId })
      const closed = await tryCatch(() => previous.disconnect())
      if (isTryCatchError(closed)) logger?.warn?.('[zaileys] failed to close previous connection', closed.error)
    }

    if (cfg.auth) clientOptions.auth = typeof cfg.auth === 'function' ? await cfg.auth() : cfg.auth

    // A failing callback must not affect the connection
    const onStatus = async (status: ZaileysStatus) => {
      const result = await tryCatch(async () => cfg.onStatus?.(status))
      if (isTryCatchError(result)) logger?.error?.('[zaileys] onStatus failed', result.error)
    }
    void onStatus({ status: 'connecting' })

    // Create and store the zaileys client
    const client = new Client(clientOptions)
    clientInstances.set(sessionId, client)

    // Expose the zaileys Client via bot.adapter.<name>
    if (_adapterRef) {
      _adapterRef.rawClient = client
    }

    // Setup lifecycle event handlers
    setupLifecycleHandlers(client, logger, cfg.onQr as any, cfg.onPairingCode as any, onStatus)

    const handle = cfg.handle || botHandle || ''

    // Buttons named after a command run it; the others arrive as callbacks, like on every platform
    const commandNames = new Set(commands.flatMap((c) => [c.name, ...(c.aliases ?? [])]).map((n) => n.toLowerCase()))
    const isCommand = (id: string) => commandNames.has(id.toLowerCase())

    // Subscribe to the umbrella 'message' event (catches ALL types)
    if (processContext) {
      client.on('message', async (msg: any) => {
        try {
          const rawCtx = await zaileysHelpers.buildRawContext(msg, logger, handle)
          if (rawCtx) {
            // Remember inbound keys so ctx.react() can target the received message
            const key = msg.message?.()?.key
            if (rawCtx.message.id && key) storeMessageKey(rawCtx.message.id, key)
            // Quotes refer to messages by their WhatsApp ID
            if (key?.id) storeMessageKey(key.id, key)
            await processContext(rawCtx)
          }
        } catch (err) {
          logger?.error?.('[zaileys] error processing message', err)
        }
      })

      // Button clicks from interactive messages
      client.on('button-click', async (btnCtx: any) => {
        try {
          const rawCtx = zaileysHelpers.buildButtonClickContext(btnCtx, isCommand, logger)
          if (rawCtx) {
            if (rawCtx.message.id) storeMessageKey(rawCtx.message.id, btnCtx.key)
            await processContext(rawCtx)
          }
        } catch (err) {
          logger?.error?.('[zaileys] error processing button click', err)
        }
      })

      // List selections
      client.on('list-select', async (listCtx: any) => {
        try {
          const rawCtx = zaileysHelpers.buildListSelectContext(listCtx, isCommand, logger)
          if (rawCtx) {
            if (rawCtx.message.id) storeMessageKey(rawCtx.message.id, listCtx.key)
            await processContext(rawCtx)
          }
        } catch (err) {
          logger?.error?.('[zaileys] error processing list select', err)
        }
      })
    }

    logger?.info?.(`[zaileys] adapter initialized — waiting for WhatsApp connection...`)
  },

  stop: async ({ config, logger }) => {
    const sessionId = (config as ZaileysAdapterParamsType).sessionId || 'igniter-bot'
    const client = clientInstances.get(sessionId)
    if (!client) return

    for (const jid of [...(typingTimers.get(client)?.keys() ?? [])]) stopTyping(client, jid)
    clientInstances.delete(sessionId)
    // Closes the socket but keeps the saved login, so the next start needs no QR code
    await client.disconnect()
    logger?.info?.('[zaileys] disconnected', { sessionId })
  },

  // =======================================================================
  // HANDLE (returns null — no HTTP webhooks)
  // =======================================================================

  handle: async ({ logger }) => {
    logger?.debug?.('[zaileys] handle() called — non-webhook adapter, returning null')
    return null as any
  },

  // =======================================================================
  // SEND METHODS
  // =======================================================================

  sendText: async ({ channel, text, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)

    // Auto-detect rich content markers
    const hasRich = /^#{1,6}\s|^\|.*\||```[\s\S]*?```|~~.+~~|^- \[[ x]\]/m.test(text)
    const useRich = options?.parseMode === 'Rich' || (!options?.parseMode && options?.autoFormat !== false && hasRich)

    const key = await sendTo(client, jid, options).text(useRich ? text : formatWhatsAppText(text, options), useRich ? { rich: true } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] text sent', { jid, rich: useRich })
    return key?.id
  },

  sendImage: async ({ channel, image, caption, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const src = typeof image === 'string' ? image : await fileToBuffer(image as File)

    const key = await sendTo(client, jid, options).image(src, caption ? { caption: formatWhatsAppText(caption, options) } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] image sent', { jid })
    return key?.id
  },

  sendVideo: async ({ channel, video, caption, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const src = typeof video === 'string' ? video : await fileToBuffer(video as File)

    const key = await sendTo(client, jid, options).video(src, caption ? { caption: formatWhatsAppText(caption, options) } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] video sent', { jid })
    return key?.id
  },

  sendAudio: async ({ channel, audio, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const src = typeof audio === 'string' ? audio : await fileToBuffer(audio as File)

    // ptt: true sends as voice note; ptt: false sends as audio file
    const key = await sendTo(client, jid, options).audio(src, { ptt: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] audio sent', { jid })
    return key?.id
  },

  sendVoice: async ({ channel, voice, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const src = typeof voice === 'string' ? voice : await fileToBuffer(voice as File)

    const key = await sendTo(client, jid, options).audio(src, { ptt: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] voice sent', { jid })
    return key?.id
  },

  sendDocument: async ({ channel, file, filename, caption, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const buf = await fileToBuffer(file as File)
    const name = filename || (file as File).name || 'file'

    const key = await sendTo(client, jid, options).document(buf, { fileName: name, caption: caption && formatWhatsAppText(caption, options) })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] document sent', { jid, name })
    return key?.id
  },

  sendSticker: async ({ channel, sticker, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const src = typeof sticker === 'string' ? sticker : await fileToBuffer(sticker as File)

    const key = await sendTo(client, jid, options).sticker(src)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] sticker sent', { jid })
    return key?.id
  },

  sendLocation: async ({ channel, latitude, longitude, name, address, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)

    const key = await sendTo(client, jid, options).location(latitude, longitude, { name, address })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] location sent', { jid })
    return key?.id
  },

  sendContact: async ({ channel, phoneNumber, firstName, lastName, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    const fullName = lastName ? `${firstName} ${lastName}` : firstName
    const digits = phoneNumber.replace(/\D/g, '')

    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${fullName}`,
      `TEL;type=CELL;type=VOICE;waid=${digits}:+${digits}`,
      'END:VCARD',
    ].join('\n')

    const key = await sendTo(client, jid, options).contact(vcard)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] contact sent', { jid })
    return key?.id
  },

  sendPoll: async ({ channel, question, options, allowsMultipleAnswers, sendOptions, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)

    const key = await sendTo(client, jid, sendOptions).poll(question, options, {
      multipleChoice: allowsMultipleAnswers ?? false,
    })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] poll sent', { jid })
    return key?.id
  },

  sendInteractive: async ({ channel, options, config, logger, client: _client, ...input }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)

    const footer = input.footer
    const text = formatWhatsAppText(input.text, options)
    const allButtons = toButtonRows({ ...input, menu: undefined }).flat()

    if (input.menu) {
      const { title, sections } = input.menu
      const rows = allButtons.map((button) => ({ id: getCallbackData(button), title: button.label }))
      const key = await sendTo(client, jid, options).list({
        title,
        description: text,
        buttonText: title,
        footerText: footer,
        sections: [
          ...sections.map((section) => ({ ...section, title: section.title || title })),
          ...(rows.length > 0 ? [{ title, rows }] : []),
        ],
      })
      if (key?.id) storeMessageKey(key.id, key)
      return key?.id
    }

    const body = joinLines(text, footer)
    if (allButtons.length === 0) {
      const key = await sendTo(client, jid, options).text(body)
      if (key?.id) storeMessageKey(key.id, key)
      return key?.id
    }

    // Convert BotButton[] → zaileys button format
    const zaileysButtons = allButtons.slice(0, 10).map((button) => {
      const value = getButtonValue(button)
      switch (button.action) {
        case 'url':
          return { type: 'url', text: button.label, url: value }
        case 'phone':
          return { type: 'call', text: button.label, phone: value }
        case 'copy':
        case 'share':
          return { type: 'copy', text: button.label, code: value }
        default:
          return { id: getCallbackData(button), text: button.label }
      }
    })

    const key = await sendTo(client, jid, options).buttons(zaileysButtons, { text: body })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] interactive sent', { jid, buttonCount: zaileysButtons.length })
    return key?.id
  },

  sendRichMessage: async ({ channel, markdown, html, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)

    const content = markdown || html || ''
    if (!content) { logger?.warn?.('[zaileys] sendRichMessage: no content'); return }

    // zaileys AIRich renders markdown as Meta-AI-style rich card
    const key = await sendTo(client, jid, options).text(content, { rich: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] rich message sent', { jid, contentLength: content.length })
    return key?.id
  },

  // =======================================================================
  // ACTIONS (edit, delete, react, typing)
  // =======================================================================

  sendTyping: async ({ channel, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.warn?.('[zaileys] sendTyping: no client'); return }
    const jid = resolveJid(channel)

    const result = await tryCatch(() => startTyping(client, jid, logger))
    if (isTryCatchError(result)) {
      stopTyping(client, jid)
      logger?.warn?.('[zaileys] sendTyping failed', result.error)
    }
  },

  stopTyping: async ({ channel, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    const jid = resolveJid(channel)
    if (!client || !typingTimers.get(client)?.has(jid)) return

    stopTyping(client, jid)
    // Without this, WhatsApp keeps showing it for a few more seconds
    const result = await tryCatch(async () => client.socket?.sendPresenceUpdate('paused', jid))
    if (isTryCatchError(result)) logger?.warn?.('[zaileys] stopTyping failed', result.error)
  },

  editMessage: async ({ messageId, content, options, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)

    let editText = ''
    if (content.type === 'text') editText = content.content
    else if (content.type === 'rich' && content.markdown) editText = content.markdown
    else { logger?.warn?.('[zaileys] editMessage: unsupported type', { type: content.type }); return }

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] editMessage: no key for', { messageId }); return }

    await client.edit(key).text(formatWhatsAppText(editText, options))
    logger?.debug?.('[zaileys] message edited', { messageId })
  },

  deleteMessage: async ({ messageId, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] deleteMessage: no key for', { messageId }); return }

    await client.delete(key, { forEveryone: true })
    logger?.debug?.('[zaileys] message deleted', { messageId })
  },

  reactMessage: async ({ messageId, emoji, config, logger }) => {
    const client = requireClient(config as ZaileysAdapterParamsType)

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] reactMessage: no key for', { messageId }); return }

    await client.react(key, emoji)
    logger?.debug?.('[zaileys] reaction sent', { messageId, emoji })
  },
})
