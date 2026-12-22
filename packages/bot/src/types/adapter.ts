/**
 * Adapter Types
 *
 * Separate types for all adapter method parameters.
 * This ensures type-safety and better code organization.
 */

import type { ZodObject, TypeOf } from 'zod'
import type { BotLogger, BotCommand, BotContext } from './bot.types'
import type { BotAdapterCapabilities } from './capabilities'
import type { BotSendOptions, BotButton, BotInlineKeyboardRow, BotMenu, BotQuickReply } from './content'
import type { BotHttpOptions } from '../utils/http-client'

// ============================================
// PARAMETER TYPES (separated)
// ============================================

/**
 * Parameters for adapter initialization
 */
export interface AdapterInitParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  config: TConfig
  commands: BotCommand[]
  /** False when the user opted out of registering commands on the platform. */
  registerCommands?: boolean
  logger?: BotLogger
  botHandle?: string
  /**
   * Callback for non-webhook adapters (e.g., zaileys/WhatsApp via Baileys)
   * to push inbound message contexts into the bot's processing pipeline.
   *
   * Webhook-based adapters (Telegram, Discord, WhatsApp Cloud API) ignore
   * this callback — they return contexts synchronously from handle().
   *
   * Connection-based adapters call this whenever a message arrives over
   * their persistent socket (WebSocket, long-poll, etc).
   */
  processContext?: (
    ctx: Omit<import('./bot.types').BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'>
  ) => Promise<void>

  /**
   * Reference to the adapter instance. Used by connection-based adapters
   * (e.g. zaileys) to set `rawClient` after initialization.
   * @internal
   */
  _adapterRef?: IBotAdapter<any, any>
}

/**
 * Parameters for processing inbound request
 */
export interface AdapterHandleParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  request: Request
  config: TConfig
  logger?: BotLogger
  botHandle?: string
}

/**
 * Parameters for webhook verification
 */
export interface AdapterVerifyParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  request: Request
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for releasing adapter resources
 */
export interface AdapterStopParams<TConfig extends Record<string, any>> {
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for a streaming preview
 */
export interface AdapterSendDraftParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  /** Same id for every preview of one message */
  draftId: number
  /** Everything generated so far, not only the latest chunk */
  text: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for typing indicator
 */
export interface AdapterSendTypingParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  /** Inbound message being answered. Required by platforms that bind typing to a message (WhatsApp Cloud API). */
  messageId?: string
  /** Topic of the chat, when the platform has them (Telegram forums). */
  threadId?: string
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending text
 */
export interface AdapterSendTextParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  text: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending image
 */
export interface AdapterSendImageParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  image: string | File
  caption?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending video
 */
export interface AdapterSendVideoParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  video: string | File
  caption?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending audio
 */
export interface AdapterSendAudioParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  audio: string | File
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending voice message
 */
export interface AdapterSendVoiceParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  voice: string | File
  caption?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending document
 */
export interface AdapterSendDocumentParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  file: File
  filename?: string
  caption?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending sticker
 */
export interface AdapterSendStickerParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  sticker: string | File
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending location
 */
export interface AdapterSendLocationParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  latitude: number
  longitude: number
  name?: string
  address?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending contact
 */
export interface AdapterSendContactParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  phoneNumber: string
  firstName: string
  lastName?: string
  userId?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending poll
 */
export interface AdapterSendPollParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  question: string
  options: string[]
  allowsMultipleAnswers?: boolean
  isAnonymous?: boolean
  correctOptionId?: number
  sendOptions?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending interactive message
 */
export interface AdapterSendInteractiveParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  text: string
  buttons?: BotButton[]
  inlineKeyboard?: BotInlineKeyboardRow[]
  menu?: BotMenu
  quickReplies?: BotQuickReply[]
  footer?: string
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for sending a rich structured message
 */
export interface AdapterSendRichMessageParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  markdown?: string
  html?: string
  isRtl?: boolean
  skipEntityDetection?: boolean
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for reacting to a message
 */
export interface AdapterReactParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  messageId: string
  /** Emoji to react with (e.g., "👍", "❤️", "🔥") */
  emoji: string
  /** Whether to show the reaction with a big animation */
  isBig?: boolean
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for editing an existing message
 */
export interface AdapterEditMessageParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  messageId: string
  content: import('./content').BotOutboundContent
  options?: BotSendOptions
  config: TConfig
  logger?: BotLogger
}

/**
 * Parameters for deleting a message
 */
export interface AdapterDeleteMessageParams<TConfig extends Record<string, any>> {
  client?: AdapterClient<TConfig>
  channel: string
  messageId: string
  config: TConfig
  logger?: BotLogger
}

/**
 * Pre-configured HTTP client for making requests to the provider API
 * Similar to axios.create() - pre-configured with token, base URL, etc
 */
export interface AdapterClient<TConfig extends Record<string, any>> {
  /**
   * Makes a GET request to the provider API
   */
  get<T = any>(endpoint: string, params?: Record<string, any>): Promise<T>

  /**
   * Makes a POST request to the provider API
   */
  post<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>

  /**
   * Makes a PUT request to the provider API
   */
  put<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>

  /**
   * Makes a PATCH request to the provider API
   */
  patch<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>

  /**
   * Makes a DELETE request to the provider API
   */
  delete<T = any>(endpoint: string, params?: Record<string, any>): Promise<T>

  /**
   * Makes a custom generic request
   */
  request<T = any>(options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
    endpoint: string
    body?: Record<string, any>
    params?: Record<string, any>
    headers?: Record<string, string>
  }): Promise<T>
}

/**
 * Complete adapter interface
 *
 * Required methods: init, handle
 * Optional methods: verify, sendTyping, client
 * Send methods: based on capabilities (sendText, sendImage, etc.)
 */
export interface IBotAdapter<TConfig extends ZodObject<any>, TRawClient = any> {
  /** Adapter name (e.g., 'telegram', 'whatsapp') */
  name: string

  /** Zod schema for parameter validation */
  parameters: TConfig

  /** Declared adapter capabilities */
  capabilities: BotAdapterCapabilities

  /** Network options, filled by the bot from `withOptions()` (for internal use) */
  _http?: BotHttpOptions

  /** Stored configuration (for internal use) */
  _config?: TypeOf<TConfig>

  /**
   * Raw platform client for advanced usage.
   *
   * - Zaileys: the zaileys Client instance (groups, newsletters, profile, broadcast, etc)
   * - Telegram/Discord/WhatsApp Cloud API: the AdapterClient (HTTP client with pre-configured auth)
   *
   * Access via `bot.adapter.<providerName>`:
   * ```typescript
   * await bot.adapter.whatsapp.group.create('My Group', ['628xxx@s.whatsapp.net'])
   * await bot.adapter.telegram.post('/sendMessage', { chat_id, text })
   * ```
   */
  rawClient?: TRawClient

  // ===== REQUIRED METHODS =====

  /**
   * Initializes the adapter with configuration and commands
   */
  init: (params: AdapterInitParams<TypeOf<TConfig>>) => Promise<void>

  /**
   * Processes an inbound request and returns its context(s), null to ignore it,
   * or a Response to answer the platform directly
   */
  handle: (params: AdapterHandleParams<TypeOf<TConfig>>) => Promise<
    Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'sendTyping'> | Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'sendTyping'>[] | Response | null
  >

  // ===== OPTIONAL METHODS =====

  /**
   * Verifies webhook (for GET requests, challenges, etc)
   * Returns Response if should respond, null otherwise
   */
  verify?: (params: AdapterVerifyParams<TypeOf<TConfig>>) => Promise<Response | null>

  /**
   * Sends typing indicator
   */
  sendTyping?: (params: AdapterSendTypingParams<TypeOf<TConfig>>) => Promise<void>

  /**
   * Pre-configured HTTP client for custom requests to the provider API
   * Similar to axios.create() - comes with token, base URL, headers, etc pre-configured
   */
  client?: AdapterClient<TypeOf<TConfig>>

  // ===== SEND METHODS (based on capabilities) =====
  // They resolve to the ID of the sent message, when the platform provides one.

  /**
   * Sends a text message
   * Required if capabilities.content.text === true
   */
  sendText?: (params: AdapterSendTextParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Shows a partial preview of a message still being generated (see `ctx.replyStream`)
   */
  sendDraft?: (params: AdapterSendDraftParams<TypeOf<TConfig>>) => Promise<void>

  /**
   * Releases resources held by the adapter. Called by `bot.stop()`
   */
  stop?: (params: AdapterStopParams<TypeOf<TConfig>>) => Promise<void>

  /** HTTP status sent, without a body, after processing a webhook. Defaults to 200 "OK". */
  acknowledgeStatus?: number

  /**
   * Sends an image
   * Required if capabilities.content.image === true
   */
  sendImage?: (params: AdapterSendImageParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends a video
   * Required if capabilities.content.video === true
   */
  sendVideo?: (params: AdapterSendVideoParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends audio
   * Required if capabilities.content.audio === true
   */
  sendAudio?: (params: AdapterSendAudioParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends a voice message (Telegram sendVoice - microphone icon, waveform)
   * Required if capabilities.content.voice === true
   */
  sendVoice?: (params: AdapterSendVoiceParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends a document/file
   * Required if capabilities.content.document === true
   */
  sendDocument?: (params: AdapterSendDocumentParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends a sticker
   * Required if capabilities.content.sticker === true
   */
  sendSticker?: (params: AdapterSendStickerParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends location
   * Required if capabilities.content.location === true
   */
  sendLocation?: (params: AdapterSendLocationParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends contact
   * Required if capabilities.content.contact === true
   */
  sendContact?: (params: AdapterSendContactParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends poll
   * Required if capabilities.content.poll === true
   */
  sendPoll?: (params: AdapterSendPollParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends interactive message with buttons
   * Required if capabilities.content.interactive === true
   */
  sendInteractive?: (params: AdapterSendInteractiveParams<TypeOf<TConfig>>) => Promise<string | void>

  /**
   * Sends a rich structured message (headings, tables, media, etc)
   * Required if capabilities.content.rich === true
   */
  sendRichMessage?: (params: AdapterSendRichMessageParams<TypeOf<TConfig>>) => Promise<string | void>

  // ===== ACTION METHODS (based on capabilities.actions) =====

  /**
   * Edits an existing message
   * Required if capabilities.actions.edit === true
   */
  editMessage?: (params: AdapterEditMessageParams<TypeOf<TConfig>>) => Promise<void>

  /**
   * Deletes a message
   * Required if capabilities.actions.delete === true
   */
  deleteMessage?: (params: AdapterDeleteMessageParams<TypeOf<TConfig>>) => Promise<void>

  /**
   * Reacts to a message with an emoji
   * Required if capabilities.actions.react === true
   */
  reactMessage?: (params: AdapterReactParams<TypeOf<TConfig>>) => Promise<void>
}
