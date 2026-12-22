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
} from './zaileys.schemas'
import type { BotLogger } from '../../types/bot.types'
import type { BotSendOptions } from '../../types/content'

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
  })

  client.on('reconnecting', ({ attempt, delayMs, reason }: { attempt: number; delayMs: number; reason: string }) => {
    logger?.warn?.(`[zaileys] Reconnecting #${attempt} in ${delayMs}ms — ${reason}`)
  })

  client.on('disconnect', ({ reason, willReconnect }: { reason: string; willReconnect: boolean }) => {
    if (willReconnect) {
      logger?.warn?.(`[zaileys] Disconnected: ${reason} (will reconnect)`)
    } else {
      logger?.error?.(`[zaileys] Disconnected permanently: ${reason} — restart required`)
    }
  })

  client.on('auth-exhausted', ({ kind, attempts, max }: { kind: string; attempts: number; max: number }) => {
    logger?.error?.(`[zaileys] Auth exhausted: ${attempts}/${max} ${kind} attempts`)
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

  init: async ({ config, logger, botHandle, processContext, _adapterRef }) => {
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

    // Create and store the zaileys client
    const client = new Client(clientOptions)
    clientInstances.set(sessionId, client)

    // Expose the zaileys Client via bot.adapter.<name>
    if (_adapterRef) {
      _adapterRef.rawClient = client
    }

    // Setup lifecycle event handlers
    setupLifecycleHandlers(client, logger, cfg.onQr as any, cfg.onPairingCode as any)

    const handle = botHandle || cfg.handle || ''

    // Subscribe to the umbrella 'message' event (catches ALL types)
    if (processContext) {
      client.on('message', async (msg: any) => {
        try {
          const rawCtx = await zaileysHelpers.buildRawContext(msg, logger, handle)
          if (rawCtx) {
            // Remember inbound keys so ctx.react() can target the received message
            const key = msg.message?.()?.key
            if (rawCtx.message.id && key) storeMessageKey(rawCtx.message.id, key)
            await processContext(rawCtx)
          }
        } catch (err) {
          logger?.error?.('[zaileys] error processing message', err)
        }
      })

      // Button clicks from interactive messages
      client.on('button-click', async (btnCtx: any) => {
        try {
          const rawCtx = zaileysHelpers.buildButtonClickContext(btnCtx, logger)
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
          const rawCtx = zaileysHelpers.buildListSelectContext(listCtx, logger)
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
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendText: no client'); return }
    const jid = resolveJid(channel)

    // Auto-detect rich content markers
    const hasRich = /^#{1,6}\s|[|].*[|]|```[\s\S]*?```|~~.+~~|^- \[[ x]\]/m.test(text)
    const useRich = options?.parseMode === 'Rich' || (!options?.parseMode && hasRich)

    const key = await sendTo(client, jid, options).text(text, useRich ? { rich: true } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] text sent', { jid, rich: useRich })
  },

  sendImage: async ({ channel, image, caption, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendImage: no client'); return }
    const jid = resolveJid(channel)
    const src = typeof image === 'string' ? image : await fileToBuffer(image as File)

    const key = await sendTo(client, jid, options).image(src, caption ? { caption } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] image sent', { jid })
  },

  sendVideo: async ({ channel, video, caption, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendVideo: no client'); return }
    const jid = resolveJid(channel)
    const src = typeof video === 'string' ? video : await fileToBuffer(video as File)

    const key = await sendTo(client, jid, options).video(src, caption ? { caption } : undefined)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] video sent', { jid })
  },

  sendAudio: async ({ channel, audio, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendAudio: no client'); return }
    const jid = resolveJid(channel)
    const src = typeof audio === 'string' ? audio : await fileToBuffer(audio as File)

    // ptt: true sends as voice note; ptt: false sends as audio file
    const key = await sendTo(client, jid, options).audio(src, { ptt: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] audio sent', { jid })
  },

  sendVoice: async ({ channel, voice, caption, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendVoice: no client'); return }
    const jid = resolveJid(channel)
    const src = typeof voice === 'string' ? voice : await fileToBuffer(voice as File)

    const key = await sendTo(client, jid, options).audio(src, { ptt: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] voice sent', { jid })
  },

  sendDocument: async ({ channel, file, filename, caption, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendDocument: no client'); return }
    const jid = resolveJid(channel)
    const buf = await fileToBuffer(file as File)
    const name = filename || (file as File).name || 'file'

    const key = await sendTo(client, jid, options).document(buf, { fileName: name, caption })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] document sent', { jid, name })
  },

  sendSticker: async ({ channel, sticker, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendSticker: no client'); return }
    const jid = resolveJid(channel)
    const src = typeof sticker === 'string' ? sticker : await fileToBuffer(sticker as File)

    const key = await sendTo(client, jid, options).sticker(src)
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] sticker sent', { jid })
  },

  sendLocation: async ({ channel, latitude, longitude, name, address, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendLocation: no client'); return }
    const jid = resolveJid(channel)

    const key = await sendTo(client, jid, options).location(latitude, longitude, { name, address })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] location sent', { jid })
  },

  sendContact: async ({ channel, phoneNumber, firstName, lastName, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendContact: no client'); return }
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
  },

  sendPoll: async ({ channel, question, options, allowsMultipleAnswers, sendOptions, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendPoll: no client'); return }
    const jid = resolveJid(channel)

    const key = await sendTo(client, jid, sendOptions).poll(question, options, {
      multipleChoice: allowsMultipleAnswers ?? false,
    })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] poll sent', { jid })
  },

  sendInteractive: async ({ channel, text, buttons, inlineKeyboard, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendInteractive: no client'); return }
    const jid = resolveJid(channel)

    const allButtons = buttons || (inlineKeyboard?.[0]) || []

    if (allButtons.length === 0) {
      const key = await sendTo(client, jid, options).text(text)
      if (key?.id) storeMessageKey(key.id, key)
      return
    }

    // Convert BotButton[] → zaileys button format
    const zaileysButtons = allButtons.slice(0, 10).map((btn: any) => {
      switch (btn.action) {
        case 'url':
          return { type: 'url', text: btn.label, url: typeof btn.data === 'string' ? btn.data : btn.data?.url || '' }
        case 'call':
          return { type: 'call', text: btn.label, phone: typeof btn.data === 'string' ? btn.data : btn.data?.phone || '' }
        case 'copy':
        case 'share':
          return { type: 'copy', text: btn.label, code: typeof btn.data === 'string' ? btn.data : JSON.stringify(btn.data) }
        default:
          return { id: btn.id || `btn_${Math.random().toString(36).slice(2, 8)}`, text: btn.label }
      }
    })

    const key = await sendTo(client, jid, options).buttons(zaileysButtons, { text })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] interactive sent', { jid, buttonCount: zaileysButtons.length })
  },

  sendRichMessage: async ({ channel, markdown, html, isRtl, skipEntityDetection, options, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) { logger?.error?.('[zaileys] sendRichMessage: no client'); return }
    const jid = resolveJid(channel)

    const content = markdown || html || ''
    if (!content) { logger?.warn?.('[zaileys] sendRichMessage: no content'); return }

    // zaileys AIRich renders markdown as Meta-AI-style rich card
    const key = await sendTo(client, jid, options).text(content, { rich: true })
    if (key?.id) storeMessageKey(key.id, key)
    logger?.debug?.('[zaileys] rich message sent', { jid, contentLength: content.length })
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

  editMessage: async ({ channel, messageId, content, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) return

    let editText = ''
    if (content.type === 'text') editText = content.content
    else if (content.type === 'rich' && content.markdown) editText = content.markdown
    else { logger?.warn?.('[zaileys] editMessage: unsupported type', { type: content.type }); return }

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] editMessage: no key for', { messageId }); return }

    try {
      await client.edit(key).text(editText)
      logger?.debug?.('[zaileys] message edited', { messageId })
    } catch (err) {
      logger?.error?.('[zaileys] editMessage failed', err)
    }
  },

  deleteMessage: async ({ channel, messageId, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) return

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] deleteMessage: no key for', { messageId }); return }

    try {
      await client.delete(key, { forEveryone: true })
      logger?.debug?.('[zaileys] message deleted', { messageId })
    } catch (err) {
      logger?.error?.('[zaileys] deleteMessage failed', err)
    }
  },

  reactMessage: async ({ channel, messageId, emoji, config, logger }) => {
    const client = getClient(config as ZaileysAdapterParamsType)
    if (!client) return

    const key = getMessageKey(messageId)
    if (!key) { logger?.warn?.('[zaileys] reactMessage: no key for', { messageId }); return }

    try {
      await client.react(key, emoji)
      logger?.debug?.('[zaileys] reaction sent', { messageId, emoji })
    } catch (err) {
      logger?.error?.('[zaileys] reactMessage failed', err)
    }
  },
})
