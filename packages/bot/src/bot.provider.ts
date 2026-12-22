import type { TypeOf, ZodObject } from 'zod'
import {
  BotEvent,
  BotContext,
  BotCommand,
  BotSendParams,
  BotHandleParams,
  IBotAdapter,
  Middleware,
} from './types/bot.types'
import type { BotLogger } from './types/bot.types'
import type { BotSession, BotSessionStore, BotSessionHelper } from './types/session'
import type { BotOutboundContent, BotSendOptions } from './types/content'
import type {
  AdapterInitParams,
  AdapterHandleParams,
  AdapterVerifyParams,
  AdapterSendTypingParams,
  AdapterSendTextParams,
  AdapterSendDraftParams,
  AdapterStopParams,
  AdapterSendImageParams,
  AdapterSendVideoParams,
  AdapterSendAudioParams,
  AdapterSendVoiceParams,
  AdapterSendDocumentParams,
  AdapterSendStickerParams,
  AdapterSendLocationParams,
  AdapterSendContactParams,
  AdapterSendPollParams,
  AdapterSendInteractiveParams,
  AdapterSendRichMessageParams,
  AdapterReactParams,
  AdapterEditMessageParams,
  AdapterDeleteMessageParams,
  AdapterClient,
} from './types/adapter'
import { memoryStore } from './stores/memory'
import { resolveCommandInput } from './utils/command-input'
import { splitText } from './utils/message-text'

// Regex patterns for rich content auto-detection (platform-agnostic)
const RICH_HEADING = /^#{1,6}\s/m
const RICH_TABLE_SEP = /^\|[\s\-:]+\|$/m
const RICH_TABLE = /\|.+/m
const RICH_CHECKLIST = /^[\s]*[-*+]\s\[[ x]\]/m
const RICH_MEDIA_BLOCK = /^!\[([^\]]*)\]\(https?:\/\/[^)]+\)/m
const RICH_MATH_BLOCK = /\$\$[^$]+\$\$/
const RICH_DETAILS = /<details/i
const RICH_BLOCKQUOTE = /^>\s.+/m

function isRichContent(text: string): boolean {
  if (!text) return false
  if (RICH_HEADING.test(text)) return true
  if (RICH_TABLE.test(text) && RICH_TABLE_SEP.test(text)) return true
  if (RICH_CHECKLIST.test(text)) return true
  if (RICH_MEDIA_BLOCK.test(text)) return true
  if (RICH_MATH_BLOCK.test(text)) return true
  if (RICH_DETAILS.test(text)) return true
  if (RICH_BLOCKQUOTE.test(text)) return true
  if (text.length > 4096) return true
  return false
}

/** Minimum time between streaming previews, to stay clear of platform rate limits. */
const DRAFT_INTERVAL_MS = 1_000

/**
 * Error code constants – centralized for consistency & future i18n / mapping.
 */
export const BotErrorCodes = {
  CLIENT_NOT_PROVIDED: 'CLIENT_NOT_PROVIDED',
  PROVIDER_NOT_FOUND: 'PROVIDER_NOT_FOUND',
  COMMAND_NOT_FOUND: 'COMMAND_NOT_FOUND',
  INVALID_COMMAND_PARAMETERS: 'INVALID_COMMAND_PARAMETERS',
  ADAPTER_HANDLE_RETURNED_NULL: 'ADAPTER_HANDLE_RETURNED_NULL',
  CONTENT_TYPE_NOT_SUPPORTED: 'CONTENT_TYPE_NOT_SUPPORTED',
  INVALID_CONTENT: 'INVALID_CONTENT',
} as const
export type BotErrorCode = (typeof BotErrorCodes)[keyof typeof BotErrorCodes]

/**
 * Rich error type used internally (and optionally by adapters).
 */
export class BotError extends Error {
  constructor(
    public code: BotErrorCode,
    message?: string,
    public meta?: Record<string, unknown>,
  ) {
    super(message || code)
    this.name = 'BotError'
  }
}

/**
 * Command registry structure: we keep both original map and alias index
 * for O(1) resolution of commands regardless of alias used.
 */
interface CommandIndexEntry {
  name: string
  command: BotCommand
  aliases: string[]
}

/**
 * Main Bot class for @igniter-js/bot
 *
 * Features:
 *  - Multi-adapter routing
 *  - Middleware pipeline
 *  - Command system with alias indexing
 *  - Pluggable logging
 *  - Extensible runtime registration (adapters, commands, middleware)
 *  - Type-safe adapter factory helper
 */
export class Bot<
  TAdapters extends Record<string, IBotAdapter<any, any>>,
  TMiddlewares extends Middleware<any, any>[],
  TCommands extends Record<string, BotCommand>,
> {
  /** Unique bot identifier */
  public id: string
  /** Bot name (display) */
  public name: string
  /** Bot handle (for mentions in groups) */
  public botHandle?: string
  /** Registered adapters (keyed by provider name) */
  private adapters: TAdapters
  /** Registered middlewares (ordered pipeline) */
  private middlewares: TMiddlewares
  /** Command map (original user supplied) */
  private commands: TCommands
  /** Indexed / normalized command lookup */
  private commandIndex: Map<string, CommandIndexEntry> = new Map()
  /** Optional logger */
  private logger?: BotLogger
  /** Session store for managing conversational state */
  private sessionStore?: BotSessionStore
  /** Event listeners */
  private listeners: Partial<Record<BotEvent, ((ctx: BotContext) => Promise<void>)[]>> = {}

  /**
   * Optional hook executed just before middleware pipeline
   * to allow last‑minute context enrichment (e.g., session loading).
   */
  private preProcessHooks: Array<(ctx: BotContext) => Promise<void> | void> = []

  /**
   * Optional hook executed after successful processing (not on thrown errors).
   */
  private postProcessHooks: Array<(ctx: BotContext) => Promise<void> | void> = []

  /**
   * Creates a new Bot instance.
   */
  constructor(config: {
    id: string
    name: string
    handle?: string
    adapters: TAdapters
    middlewares?: TMiddlewares
    commands?: TCommands
    on?: Partial<Record<BotEvent, (ctx: BotContext) => Promise<void>>>
    logger?: BotLogger
    sessionStore?: BotSessionStore
  }) {
    this.id = config.id
    this.name = config.name
    this.botHandle = config.handle
    this.adapters = config.adapters
    this.middlewares = (config.middlewares || []) as TMiddlewares
    this.commands = (config.commands || {}) as TCommands
    this.logger = config.logger
    this.sessionStore = config.sessionStore || memoryStore()

    // Register listeners
    if (config.on) {
      for (const evt of Object.keys(config.on) as BotEvent[]) {
        const handler = config.on[evt]
        if (handler) this.on(evt, handler)
      }
    }

    // Build command index
    this.rebuildCommandIndex()
  }

  /**
   * Rebuilds the internal command index (idempotent).
   * Called at construction and whenever a command is dynamically registered.
   */
  private rebuildCommandIndex() {
    this.commandIndex.clear()
    for (const key of Object.keys(this.commands)) {
      const cmd = this.commands[key]!
      const entry: CommandIndexEntry = {
        name: cmd.name.toLowerCase(),
        command: cmd,
        aliases: (cmd.aliases ?? []).map((a) => a.toLowerCase()),
      }
      this.commandIndex.set(entry.name, entry)
      for (const alias of entry.aliases) {
        this.commandIndex.set(alias, entry)
      }
    }
  }

  /**
   * Dynamically register a new command at runtime.
   * Useful for plugin systems / hot-reload dev flows.
   */
  registerCommand(name: string, command: BotCommand): this {
    // @ts-expect-error augmenting generic map
    this.commands[name] = command
    this.rebuildCommandIndex()
    this.logger?.debug?.(`Command registered '${name}'`, `Bot:${this.name}#${this.id}`)
    return this
  }

  /**
   * Dynamically register a middleware (appended to the chain).
   */
  use(mw: Middleware<any, any>): this {
    this.middlewares.push(mw)
    this.logger?.debug?.(`Middleware registered (#${this.middlewares.length})`, `Bot:${this.name}#${this.id}`)
    return this
  }

  /**
   * Dynamically register an adapter.
   */
  registerAdapter<K extends string, A extends IBotAdapter<any>>(key: K, adapter: A): this {
    // @ts-expect-error generic expansion
    this.adapters[key] = adapter
    this.logger?.debug?.(`Adapter registered '${key}'`, `Bot:${this.name}#${this.id}`)
    return this
  }

  /**
   * Hook executed before processing pipeline. Runs in registration order.
   */
  onPreProcess(hook: (ctx: BotContext) => Promise<void> | void): this {
    this.preProcessHooks.push(hook)
    return this
  }

  /**
   * Hook executed after successful processing (not on thrown errors).
   */
  onPostProcess(hook: (ctx: BotContext) => Promise<void> | void): this {
    this.postProcessHooks.push(hook)
    return this
  }

  /**
   * Emits a bot event to registered listeners manually.
   */
  async emit(event: BotEvent, ctx: BotContext) {
    const listeners = this.listeners[event]
    if (listeners?.length) {
      await Promise.all(listeners.map((l) => l(ctx)))
    }
  }

  /**
   * Adapter factory helper (legacy static name kept for backwards compatibility).
   * Now logger-aware: logger will be injected at call sites (init/send/handle).
   * Extended with capabilities support, global handle fallback, and specific send methods.
   */
  static adapter<TConfig extends ZodObject<any>, TRawClient = any>(adapter: {
    name: string
    parameters: TConfig
    capabilities: import('./types/capabilities').BotAdapterCapabilities
    verify?: (params: AdapterVerifyParams<TypeOf<TConfig>>) => Promise<Response | null>
    init: (params: AdapterInitParams<TypeOf<TConfig>>) => Promise<void>
    handle: (params: AdapterHandleParams<TypeOf<TConfig>>) => Promise<Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'> | Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'>[] | Response | null>
    sendTyping?: (params: AdapterSendTypingParams<TypeOf<TConfig>>) => Promise<void>
    client?: (config: TypeOf<TConfig>, logger?: BotLogger) => AdapterClient<TypeOf<TConfig>>
    // Send methods (based on capabilities)
    sendText?: (params: AdapterSendTextParams<TypeOf<TConfig>>) => Promise<void>
    sendDraft?: (params: AdapterSendDraftParams<TypeOf<TConfig>>) => Promise<void>
    stop?: (params: AdapterStopParams<TypeOf<TConfig>>) => Promise<void>
    acknowledgeStatus?: number
    sendImage?: (params: AdapterSendImageParams<TypeOf<TConfig>>) => Promise<void>
    sendVideo?: (params: AdapterSendVideoParams<TypeOf<TConfig>>) => Promise<void>
    sendAudio?: (params: AdapterSendAudioParams<TypeOf<TConfig>>) => Promise<void>
    sendVoice?: (params: AdapterSendVoiceParams<TypeOf<TConfig>>) => Promise<void>
    sendDocument?: (params: AdapterSendDocumentParams<TypeOf<TConfig>>) => Promise<void>
    sendSticker?: (params: AdapterSendStickerParams<TypeOf<TConfig>>) => Promise<void>
    sendLocation?: (params: AdapterSendLocationParams<TypeOf<TConfig>>) => Promise<void>
    sendContact?: (params: AdapterSendContactParams<TypeOf<TConfig>>) => Promise<void>
    sendPoll?: (params: AdapterSendPollParams<TypeOf<TConfig>>) => Promise<void>
    sendInteractive?: (params: AdapterSendInteractiveParams<TypeOf<TConfig>>) => Promise<void>
    sendRichMessage?: (params: AdapterSendRichMessageParams<TypeOf<TConfig>>) => Promise<void>
    editMessage?: (params: AdapterEditMessageParams<TypeOf<TConfig>>) => Promise<void>
    deleteMessage?: (params: AdapterDeleteMessageParams<TypeOf<TConfig>>) => Promise<void>
    reactMessage?: (params: AdapterReactParams<TypeOf<TConfig>>) => Promise<void>
  }): (config?: Partial<TypeOf<TConfig>>) => IBotAdapter<TConfig, TRawClient> {
    return (config?: Partial<TypeOf<TConfig>>) => {
      // Merge with ENV vars - parse empty config first to get defaults
      const parsedConfig = adapter.parameters.parse(config || {}) as TypeOf<TConfig>

      // Helper to wrap methods with config injection
      const wrapMethod = <T extends (...args: any[]) => any>(
        method?: T
      ): T | undefined => {
        if (!method) return undefined
        return ((params: any) => {
          return method({ ...params, config: parsedConfig, logger: params.logger, client: adapter.client ? adapter.client(parsedConfig, params.logger) : undefined })
        }) as T
      }

      // Store config for validation in builder
      const adapterInstance: IBotAdapter<TConfig, TRawClient> = {
        name: adapter.name,
        parameters: adapter.parameters,
        capabilities: adapter.capabilities,
        _config: parsedConfig,

        // Raw platform client — set by the adapter during init().
        // - Zaileys: the zaileys Client instance (groups, newsletters, etc.)
        // - Telegram/Discord/WhatsApp: the AdapterClient (HTTP client)
        // @ts-expect-error - Expected Error
        rawClient: adapter.client ? adapter.client(parsedConfig, undefined) : null,


        verify: adapter.verify ? wrapMethod(adapter.verify) : undefined,

        async init(options?: { commands: BotCommand[]; logger?: BotLogger; botHandle?: string; processContext?: (ctx: any) => Promise<void> }) {
          await adapter.init({
            client: adapter.client ? adapter.client(parsedConfig, options?.logger) : undefined,
            config: parsedConfig,
            commands: options?.commands || [],
            logger: options?.logger,
            botHandle: options?.botHandle,
            processContext: options?.processContext,
            _adapterRef: adapterInstance,
          })
        },

        // @ts-expect-error augmenting generic type
        async handle(params: BotHandleParams<TConfig> & { logger?: BotLogger; botHandle?: string }) {
          return adapter.handle({
            ...params,
            config: parsedConfig,
            logger: params.logger,
            botHandle: params.botHandle,
            client: adapter.client ? adapter.client(parsedConfig, params.logger) : undefined,
          }) as any
        },


        // Send methods
        sendTyping: adapter.sendTyping ? wrapMethod(adapter.sendTyping) : undefined,
        sendText: adapter.sendText ? wrapMethod(adapter.sendText) : undefined,
        sendDraft: wrapMethod(adapter.sendDraft),
        stop: wrapMethod(adapter.stop),
        acknowledgeStatus: adapter.acknowledgeStatus,
        sendImage: adapter.sendImage ? wrapMethod(adapter.sendImage) : undefined,
        sendVideo: adapter.sendVideo ? wrapMethod(adapter.sendVideo) : undefined,
        sendAudio: adapter.sendAudio ? wrapMethod(adapter.sendAudio) : undefined,
        sendVoice: adapter.sendVoice ? wrapMethod(adapter.sendVoice) : undefined,
        sendDocument: adapter.sendDocument ? wrapMethod(adapter.sendDocument) : undefined,
        sendSticker: adapter.sendSticker ? wrapMethod(adapter.sendSticker) : undefined,
        sendLocation: adapter.sendLocation ? wrapMethod(adapter.sendLocation) : undefined,
        sendContact: adapter.sendContact ? wrapMethod(adapter.sendContact) : undefined,
        sendPoll: adapter.sendPoll ? wrapMethod(adapter.sendPoll) : undefined,
        sendInteractive: adapter.sendInteractive ? wrapMethod(adapter.sendInteractive) : undefined,
        sendRichMessage: adapter.sendRichMessage ? wrapMethod(adapter.sendRichMessage) : undefined,

        // Action methods
        editMessage: adapter.editMessage ? wrapMethod(adapter.editMessage) : undefined,
        deleteMessage: adapter.deleteMessage ? wrapMethod(adapter.deleteMessage) : undefined,
        reactMessage: adapter.reactMessage ? wrapMethod(adapter.reactMessage) : undefined,

        // Client
        client: adapter.client ? adapter.client(parsedConfig, undefined) : undefined,
      }
      return adapterInstance
    }
  }

  /**
   * Factory helper for creating commands with validation and type safety.
   *
   * This method validates that all required fields are present and provides
   * type safety when creating commands in separate files.
   *
   * @example
   * ```typescript
   * // src/bot/commands/start.ts
   * import { Bot } from '@igniter-js/bot'
   *
   * export const startCommand = Bot.command({
   *   name: 'start',
   *   aliases: ['hello'],
   *   description: 'Greets the user',
   *   help: 'Use /start to receive a welcome message',
   *   async handle(ctx) {
   *     await ctx.bot.send({
   *       provider: ctx.provider,
   *       channel: ctx.channel.id,
   *       content: { type: 'text', content: '👋 Welcome!' }
   *     })
   *   }
   * })
   * ```
   */
  static command<TContext extends BotContext, TContextAdditions>(command: BotCommand<TContext, TContextAdditions>): BotCommand<TContext, TContextAdditions> {
    // Validate required fields
    if (!command.name || typeof command.name !== 'string') {
      throw new Error('Command must have a valid name (string)')
    }
    if (command.aliases !== undefined && !Array.isArray(command.aliases)) {
      throw new Error('Command aliases must be an array')
    }
    if (!command.description || typeof command.description !== 'string') {
      throw new Error('Command must have a valid description (string)')
    }
    if (!command.help || typeof command.help !== 'string') {
      throw new Error('Command must have valid help text (string)')
    }
    if (typeof command.handle !== 'function') {
      throw new Error('Command must have a handle function')
    }

    // Validate command name format (no slashes, no spaces)
    if (command.name.includes('/') || command.name.includes(' ')) {
      throw new Error('Command name must not contain slashes or spaces')
    }

    // Validate aliases format
    for (const alias of command.aliases ?? []) {
      if (typeof alias !== 'string') {
        throw new Error(`Command alias must be a string: ${alias}`)
      }
      if (alias.includes('/') || alias.includes(' ')) {
        throw new Error(`Command alias must not contain slashes or spaces: ${alias}`)
      }
    }

    return command
  }

  /**
   * Factory helper for creating middleware with validation and type safety.
   *
   * This method validates that the middleware function is properly structured
   * and provides type safety when creating middleware in separate files.
   *
   * @example
   * ```typescript
   * // src/bot/middleware/auth.ts
   * import { Bot } from '@igniter-js/bot'
   *
   * export const authMiddleware = Bot.middleware(async (ctx, next) => {
   *   if (!isAuthorized(ctx.message.author.id)) {
   *     await ctx.bot.send({
   *       provider: ctx.provider,
   *       channel: ctx.channel.id,
   *       content: { type: 'text', content: 'Unauthorized' }
   *     })
   *     return // Block request
   *   }
   *   await next() // Continue to next middleware/handler
   * })
   * ```
   */
  static middleware<TContext extends BotContext, TContextAdditions>(middleware: Middleware<TContext, TContextAdditions>): Middleware<TContext, TContextAdditions> {
    if (typeof middleware !== 'function') {
      throw new Error('Middleware must be a function')
    }

    // Validate function signature (should accept ctx and next)
    if (middleware.length !== 2) {
      throw new Error('Middleware function must accept exactly 2 parameters: (ctx, next)')
    }

    return middleware
  }

  /**
   * Internal factory for constructing a Bot with strong typing.
   *
   * @deprecated Use IgniterBot builder pattern instead.
   * @internal This is used by the builder and should not be called directly.
   */
  static create<
    TAdapters extends Record<string, IBotAdapter<any>> = {},
    TMiddlewares extends Middleware<any, any>[] = [],
    TCommands extends Record<string, BotCommand> = {},
  >(config: {
    id: string
    name: string
    handle?: string
    adapters: TAdapters
    middlewares?: TMiddlewares
    commands?: TCommands
    on?: Partial<Record<BotEvent, (ctx: BotContext) => Promise<void>>>
    logger?: BotLogger
    sessionStore?: BotSessionStore
  }): Bot<TAdapters, TMiddlewares, TCommands> {
    return new Bot(config)
  }

  /**
   * Register (subscribe) to a lifecycle/event stream.
   */
  on(event: BotEvent, callback: (ctx: BotContext) => Promise<void>): void {
    if (!this.listeners[event]) {
      this.listeners[event] = []
    }
    this.listeners[event]!.push(callback)
    this.logger?.debug?.(`Listener registered '${event}'`, `Bot:${this.name}#${this.id}`)
  }

  /**
   * Direct access to raw platform clients with full type inference.
   *
   * ```typescript
   * // Zaileys — full WhatsApp client (groups, newsletters, profile, etc.)
   * await bot.adapter.whatsapp.group.create('My Group', ['628xxx@s.whatsapp.net'])
   * bot.adapter.whatsapp.on('qr', ({ qrString }) => { ... })
   *
   * // Telegram — HTTP client for direct API calls
   * await bot.adapter.telegram.post('/sendMessage', { chat_id: 123, text: 'Hi' })
   * ```
   */
  get adapter(): { [K in keyof TAdapters]: NonNullable<TAdapters[K]['rawClient']> } {
    const result: Record<string, any> = {}
    for (const [key, a] of Object.entries(this.adapters)) {
      const adapter = a as any
      result[key] = adapter.rawClient || adapter.client || null
    }
    return result as any
  }

  /**
   * Resolve command by name or alias (case-insensitive).
   */
  private resolveCommand(raw: string): CommandIndexEntry | undefined {
    return this.commandIndex.get(raw.toLowerCase())
  }

  /**
   * Sends a message (provider abstraction).
   * Routes to specific adapter methods based on content type.
   */
  async send(params: Omit<BotSendParams<any>, 'config'> & { options?: BotSendOptions }): Promise<void> {
    const adapter = this.adapters[params.provider]
    if (!adapter) {
      const err = new BotError(BotErrorCodes.PROVIDER_NOT_FOUND, `Provider ${params.provider} not found`, {
        provider: params.provider,
      })
      this.logger?.error?.(err.message, `Bot:${this.name}#${this.id}`, err.meta)
      throw err
    }

    const config = (adapter as any)._config || {}
    const logger = this.logger
    const commonParams = {
      channel: params.channel,
      config,
      logger,
      options: params.options
    }

    const content = params.content

    // Auto-detect: if text content has rich markers and adapter supports
    // Rich Messages, upgrade to 'rich' type automatically.
    if (
      content.type === 'text' &&
      adapter.sendRichMessage &&
      (params.options?.parseMode === 'Rich' ||
        (!params.options?.parseMode && isRichContent(content.content)))
    ) {
      await adapter.sendRichMessage({
        ...commonParams,
        markdown: content.content,
        isRtl: params.options?.isRtl,
        skipEntityDetection: params.options?.skipEntityDetection,
      })
      this.logger?.debug?.(
        `Message sent {provider=${params.provider}, channel=${params.channel}, type=rich (auto-detected)}`,
        `Bot:${this.name}#${this.id}`,
      )
      return
    }

    // Route to specific method based on content type
    switch (content.type) {
      case 'text': {
        if (!adapter.sendText) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Text content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'text' }
          )
        }
        // Explicit parse modes are left whole: cutting could break the user's markup
        const chunks = params.options?.parseMode
          ? [content.content]
          : splitText(content.content, adapter.capabilities?.limits?.maxMessageLength)
        for (const [index, text] of chunks.entries()) {
          const options = index === 0 ? params.options : { ...params.options, replyToMessageId: undefined }
          await adapter.sendText({ ...commonParams, options, text })
        }
        break
      }

      case 'image': {
        if (!adapter.sendImage) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Image content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'image' }
          )
        }
        await adapter.sendImage({
          ...commonParams,
          image: content.file || content.content,
          caption: content.caption,
        })
        break
      }

      case 'video': {
        if (!adapter.sendVideo) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Video content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'video' }
          )
        }
        await adapter.sendVideo({
          ...commonParams,
          video: content.file || content.content,
          caption: content.caption,
        })
        break
      }

      case 'audio': {
        if (!adapter.sendAudio) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Audio content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'audio' }
          )
        }
        await adapter.sendAudio({
          ...commonParams,
          audio: content.file || content.content,
        })
        break
      }

      case 'voice': {
        if (!adapter.sendVoice) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Voice content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'voice' }
          )
        }
        await adapter.sendVoice({
          ...commonParams,
          voice: content.file || content.content,
          caption: content.caption,
        })
        break
      }

      case 'document': {
        if (!adapter.sendDocument) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Document content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'document' }
          )
        }
        if (!content.file) {
          throw new BotError(
            'INVALID_CONTENT',
            'Document content requires a File object',
            { contentType: 'document' }
          )
        }
        await adapter.sendDocument({
          ...commonParams,
          file: content.file,
          filename: content.filename,
          caption: content.caption,
        })
        break
      }

      case 'sticker': {
        if (!adapter.sendSticker) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Sticker content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'sticker' }
          )
        }
        await adapter.sendSticker({
          ...commonParams,
          sticker: content.file || content.content,
        })
        break
      }

      case 'location': {
        if (!adapter.sendLocation) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Location content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'location' }
          )
        }
        await adapter.sendLocation({
          ...commonParams,
          latitude: content.latitude,
          longitude: content.longitude,
          name: content.name,
          address: content.address,
        })
        break
      }

      case 'contact': {
        if (!adapter.sendContact) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Contact content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'contact' }
          )
        }
        await adapter.sendContact({
          ...commonParams,
          phoneNumber: content.phoneNumber,
          firstName: content.firstName,
          lastName: content.lastName,
          userId: content.userId,
        })
        break
      }

      case 'poll': {
        if (!adapter.sendPoll) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Poll content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'poll' }
          )
        }
        await adapter.sendPoll({
          ...commonParams,
          question: content.question,
          options: content.options,
          allowsMultipleAnswers: content.allowsMultipleAnswers,
          isAnonymous: content.isAnonymous,
          correctOptionId: content.correctOptionId,
          sendOptions: params.options,
        })
        break
      }

      case 'interactive': {
        if (!adapter.sendInteractive) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Interactive content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'interactive' }
          )
        }
        await adapter.sendInteractive({
          ...commonParams,
          text: content.text,
          buttons: content.buttons,
          inlineKeyboard: content.inlineKeyboard,
        })
        break
      }

      case 'reply': {
        // Reply messages: extract nested content and send it with reply options
        const nestedContent = content.content
        const mergedOptions = {
          ...params.options,
          replyToMessageId: content.messageId,
        }
        // Recursively call send with nested content
        await this.send({
          ...params,
          content: nestedContent,
          options: mergedOptions,
        })
        return
      }

      case 'rich': {
        if (!adapter.sendRichMessage) {
          throw new BotError(
            'CONTENT_TYPE_NOT_SUPPORTED',
            `Rich content not supported by adapter '${params.provider}'`,
            { provider: params.provider, contentType: 'rich' }
          )
        }
        await adapter.sendRichMessage({
          ...commonParams,
          markdown: content.markdown,
          html: content.html,
          isRtl: content.isRtl ?? params.options?.isRtl,
          skipEntityDetection: content.skipEntityDetection ?? params.options?.skipEntityDetection,
        })
        break
      }

      default: {
        const contentType = (content as any).type
        throw new BotError(
          'CONTENT_TYPE_NOT_SUPPORTED',
          `Content type '${contentType}' not supported`,
          { provider: params.provider, contentType }
        )
      }
    }

    this.logger?.debug?.(
      `Message sent {provider=${params.provider}, channel=${params.channel}, type=${content.type}}`,
      `Bot:${this.name}#${this.id}`,
    )
  }

  /**
   * Reacts to a message with an emoji (provider abstraction).
   * Routes to the adapter's reactMessage method.
   */
  async react(params: {
    provider: string
    channel: string
    messageId: string
    emoji: string
    isBig?: boolean
    options?: BotSendOptions
  }): Promise<void> {
    const adapter = this.adapters[params.provider]
    if (!adapter) {
      const err = new BotError(BotErrorCodes.PROVIDER_NOT_FOUND, `Provider ${params.provider} not found`, {
        provider: params.provider,
      })
      this.logger?.error?.(err.message, `Bot:${this.name}#${this.id}`, err.meta)
      throw err
    }

    if (!adapter.reactMessage) {
      throw new BotError(
        'CONTENT_TYPE_NOT_SUPPORTED',
        `Reactions not supported by adapter '${params.provider}'`,
        { provider: params.provider }
      )
    }

    const config = (adapter as any)._config || {}
    await adapter.reactMessage({
      channel: params.channel,
      messageId: params.messageId,
      emoji: params.emoji,
      isBig: params.isBig,
      config,
      logger: this.logger,
    })

    this.logger?.debug?.(
      `Reaction sent {provider=${params.provider}, channel=${params.channel}, emoji=${params.emoji}}`,
      `Bot:${this.name}#${this.id}`,
    )
  }

  /**
   * Core processing pipeline:
   *  1. preProcess hooks
   *  2. middleware chain
   *  3. listeners for event
   *  4. command execution (if command)
   *  5. postProcess hooks
   */
  async process(ctx: BotContext): Promise<void> {
    let currentCtx = ctx

    // Pre-process hooks
    for (const hook of this.preProcessHooks) {
      await hook(currentCtx)
    }

    // Middleware chain. Resolves to null when a middleware stops the pipeline.
    const runner = async (index: number, context: BotContext): Promise<BotContext | null> => {
      const current = this.middlewares[index]
      if (!current) return context

      let result: BotContext | null = null
      let pending: Promise<void> | undefined
      const next = () =>
        (pending ??= runner(index + 1, context).then((downstream) => {
          result = downstream
        }))

      const additions = await current(context, next)
      const hasAdditions = Boolean(additions) && typeof additions === 'object'

      // Returning additions without calling next() continues with the enriched context
      if (!pending && hasAdditions) {
        return runner(index + 1, { ...context, ...additions })
      }

      // Covers middlewares that call next() without awaiting it
      await Promise.allSettled([pending])
      return result && hasAdditions ? { ...(result as BotContext), ...additions } : result
    }

    const processed = await runner(0, currentCtx)
    if (!processed) {
      this.logger?.debug?.('Pipeline stopped by middleware', `Bot:${this.name}#${this.id}`)
      return
    }
    currentCtx = processed

    // Listeners
    const listeners = this.listeners[currentCtx.event]
    if (listeners?.length) {
      await Promise.all(listeners.map((l) => l(currentCtx)))
    }

    // Command execution
    if (currentCtx.event === 'message' && currentCtx.message.content?.type === 'command') {
      const cmdToken = currentCtx.message.content.command
      const entry = this.resolveCommand(cmdToken)
      if (!entry) {
        this.logger?.warn?.(
          `Command not found '${cmdToken}'`,
          `Bot:${this.name}#${this.id}`,
        )
        await this.emit('error', {
          ...currentCtx,
          // @ts-expect-error augment error
          error: new BotError(BotErrorCodes.COMMAND_NOT_FOUND, `Command '${cmdToken}' not registered`),
        })
      } else {
        await this.emit('command', currentCtx)
        try {
          const input = await resolveCommandInput(entry.command, currentCtx.message.content)
          await input.handle(currentCtx, input.params)
          this.logger?.debug?.(
            `Command executed '${entry.name}' (alias used: ${cmdToken !== entry.name ? cmdToken : 'no'})`,
            `Bot:${this.name}#${this.id}`,
          )
        } catch (err: any) {
          this.logger?.warn?.(
            `Command error '${entry.name}': ${err?.message || err}`,
            `Bot:${this.name}#${this.id}`,
          )
          if (entry.command.help) {
            await this.send({
              provider: currentCtx.provider,
              channel: currentCtx.channel.id,
              content: { type: 'text', content: entry.command.help, raw: entry.command.help },
            })
          }
          await this.emit('error', {
            ...currentCtx,
            // @ts-expect-error augment
            error: new BotError(
              BotErrorCodes.INVALID_COMMAND_PARAMETERS,
              err?.message || 'Invalid command parameters',
            ),
          })
        }
      }
    }

    // Post-process hooks (only if we reached here without throw)
    for (const hook of this.postProcessHooks) {
      await hook(currentCtx)
    }
  }

  /**
   * Creates helper methods for the context (reply, session, etc.)
   * This function enriches the raw context from adapters with convenient methods.
   */
  private async createContextHelpers(
    rawCtx: Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithDocument' | 'replyRich'>,
    provider: string
  ): Promise<BotContext> {
    const userId = rawCtx.message.author.id
    const channelId = rawCtx.channel.id
    const botAdapters = this.adapters // capture for use in ctx helpers

    // Loaded before the pipeline runs so handlers always see the stored data
    const sessionStore = this.sessionStore!
    let stored: BotSession | null = null
    try {
      stored = await sessionStore.get(userId, channelId)
    } catch (error) {
      this.logger?.error?.('Failed to load session', `Bot:${this.name}#${this.id}`, error)
    }

    const session: BotSessionHelper = {
      userId,
      channelId,
      data: { ...stored?.data },
      createdAt: stored?.createdAt ?? new Date(),
      updatedAt: stored?.updatedAt ?? new Date(),
      expiresAt: stored?.expiresAt,
      async save() {
        session.updatedAt = new Date()
        const { data, createdAt, updatedAt, expiresAt } = session
        await sessionStore.set(userId, channelId, { userId, channelId, data, createdAt, updatedAt, expiresAt })
      },
      async delete() {
        await sessionStore.delete(userId, channelId)
        session.data = {}
      },
      async update(data) {
        session.data = { ...session.data, ...data }
        await session.save()
      },
    }

    // Create full context with helpers
    const ctx: BotContext = {
      ...rawCtx,
      bot: {
        id: this.id,
        name: this.name,
        send: async (params) => this.send(params),
        react: async (params) => this.react(params),
        getAdapter: (p: string) => this.adapters[p as keyof TAdapters] as IBotAdapter<any> | undefined,
        getAdapters: () => this.adapters as Record<string, IBotAdapter<any>>,
      },
      session,
      async reply(content: BotOutboundContent | string, options?: BotSendOptions) {
        let contentObj: BotOutboundContent = typeof content === 'string'
          ? { type: 'text', content, raw: content }
          : content

        // Auto-detect rich content: if the text has rich markers and the
        // adapter supports Rich Messages, route to sendRichMessage instead.
        if (
          contentObj.type === 'text' &&
          (options?.parseMode === 'Rich' ||
            (!options?.parseMode && isRichContent(contentObj.content)))
        ) {
          const adapter = botAdapters[provider as keyof TAdapters] as any
          if (adapter?.sendRichMessage) {
            contentObj = { type: 'rich', markdown: contentObj.content }
          }
        }

        await ctx.bot.send({
          provider,
          channel: channelId,
          content: contentObj,
          options,
        })
      },
      replyStream: async (chunks: AsyncIterable<string>, options?: BotSendOptions) => {
        const target = this.adapters[provider as keyof TAdapters]
        const draftId = Math.floor(Math.random() * 2_147_483_646) + 1
        let canDraft = Boolean(target?.sendDraft) && !rawCtx.channel.isGroup
        let lastDraftAt = 0
        let text = ''

        if (!canDraft) await ctx.sendTyping?.()

        for await (const chunk of chunks) {
          text += chunk
          if (!canDraft || !text.trim() || Date.now() - lastDraftAt < DRAFT_INTERVAL_MS) continue
          lastDraftAt = Date.now()
          try {
            await target!.sendDraft!({
              channel: channelId,
              draftId,
              text,
              options,
              config: (target as any)._config,
              logger: this.logger,
            })
          } catch (error) {
            // Previews are optional: the final message is still sent below
            canDraft = false
            this.logger?.warn?.('Draft preview failed', `Bot:${this.name}#${this.id}`, error)
          }
        }

        if (text.trim()) await ctx.reply(text, options)
        return text
      },
      async replyRich(markdown: string, options?: BotSendOptions) {
        await ctx.bot.send({
          provider,
          channel: channelId,
          content: { type: 'rich', markdown },
          options,
        })
      },
      async replyWithButtons(text: string, buttons: any[], options?: BotSendOptions) {
        await ctx.bot.send({
          provider,
          channel: channelId,
          content: {
            type: 'interactive',
            text,
            buttons,
          },
          options,
        })
      },
      async replyWithImage(image: string | File, caption?: string, options?: BotSendOptions) {
        const content: BotOutboundContent = {
          type: 'image',
          content: typeof image === 'string' ? image : '',
          file: typeof image === 'object' ? image : undefined,
          caption,
        }
        await ctx.bot.send({
          provider,
          channel: channelId,
          content,
          options,
        })
      },
      async replyWithVoice(voice: string | File, caption?: string, options?: BotSendOptions) {
        const content: BotOutboundContent = {
          type: 'voice',
          content: typeof voice === 'string' ? voice : '',
          file: typeof voice === 'object' ? voice : undefined,
          caption,
        }
        await ctx.bot.send({
          provider,
          channel: channelId,
          content,
          options,
        })
      },
      async replyWithDocument(file: File, caption?: string, options?: BotSendOptions) {
        await ctx.bot.send({
          provider,
          channel: channelId,
          content: {
            type: 'document',
            content: '',
            file,
            caption,
          },
          options,
        })
      },
    }

    // Add optional adapter-specific methods if adapter supports them
    const adapter = this.adapters[provider as keyof TAdapters]
    if (adapter) {
      // Check if adapter supports editing
      if (adapter.capabilities.actions.edit && adapter.editMessage) {
        ctx.editMessage = async (messageId: string, content: BotOutboundContent) => {
          await adapter.editMessage!({
            channel: channelId,
            messageId,
            content,
            config: (adapter as any)._config,
            logger: this.logger,
          })
        }
      }

      // Check if adapter supports deleting
      if (adapter.capabilities.actions.delete && adapter.deleteMessage) {
        ctx.deleteMessage = async (messageId: string) => {
          await adapter.deleteMessage!({
            channel: channelId,
            messageId,
            config: (adapter as any)._config,
            logger: this.logger,
          })
        }
      }

      // Check if adapter supports reactions
      if (adapter.capabilities.actions.react && adapter.reactMessage) {
        ctx.react = async (emoji: string, messageId?: string) => {
          const targetId = (messageId ?? rawCtx.message.id)!
          if (!targetId) {
            this.logger?.warn?.('react: no messageId available', `Bot:${this.name}#${this.id}`)
            return
          }
          await adapter.reactMessage!({
            channel: channelId,
            messageId: targetId,
            emoji,
            config: (adapter as any)._config,
            logger: this.logger,
          })
        }
      }

      // Check if adapter supports typing indicator
      if (adapter.sendTyping) {
        ctx.sendTyping = async () => {
          await adapter.sendTyping!({
            channel: channelId,
            messageId: rawCtx.message.id,
            config: (adapter as any)._config,
            logger: this.logger,
          })
        }
      }
    }

    return ctx
  }

  /**
   * Handle an incoming request from a provider (adapter).
   *
   * Contract:
   *  - If adapter returns `null`, we respond 204 (ignored update).
   *  - If adapter returns a context object (or a list), we process it and return 200.
   *  - If adapter returns a `Response` (handshake, rejected signature), it is sent as is.
   *  - Any error thrown bubbles up unless caught externally.
   */
  handle(adapter: keyof TAdapters): (request: Request) => Promise<Response> {
    return async (request: Request) => {
      if (!adapter) return new Response("Not Found", { status: 404 });
      const adapterInstance = this.adapters[adapter];
      if (!adapterInstance) return new Response("Not Found", { status: 404 });

      if (request.method === "GET") {
        if (adapterInstance.verify) {
          const res = await adapterInstance.verify({
            request,
            config: (adapterInstance as any)._config || {},
            logger: this.logger
          });
          return res || new Response("OK", { status: 200 });
        }
        return new Response("OK", { status: 200 });
      }

      if (request.method === "POST") {
        const rawContext = await (adapterInstance as any).handle({
          request,
          logger: this.logger,
          botHandle: this.botHandle
        });

        if (!rawContext) {
          return new Response(null, { status: 204 });
        }

        if (rawContext instanceof Response) return rawContext;

        // Platforms may batch several messages in one webhook: one failure must not drop the others
        const errors: unknown[] = [];
        for (const raw of Array.isArray(rawContext) ? rawContext : [rawContext]) {
          try {
            await this.process(await this.createContextHelpers(raw, String(adapter)));
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length > 0) throw errors[0];

        if (adapterInstance.acknowledgeStatus) {
          return new Response(null, { status: adapterInstance.acknowledgeStatus });
        }

        return new Response("OK", {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response("Not Found", { status: 404 });
    };
  }

  /**
   * Initialize all adapters (idempotent at adapter level).
   * Passes current command list and bot handle so adapters can perform platform-side registration (webhooks/commands).
   */
  async start(): Promise<void> {
    const commandArray = Object.values(this.commands || {})
    for (const adapterKey of Object.keys(this.adapters)) {
      const adapter = this.adapters[adapterKey]
      this.logger?.debug?.(
        `Initializing adapter '${adapter.name}'`,
        `Bot:${this.name}#${this.id}`,
      )
      await (adapter as any).init({
        commands: commandArray,
        logger: this.logger,
        botHandle: this.botHandle,
        // Connection-based adapters (e.g. zaileys) use this callback to push
        // inbound messages into the bot pipeline without going through HTTP webhooks.
        processContext: async (rawCtx: any) => {
          const ctx = await this.createContextHelpers(rawCtx, adapterKey)
          await this.process(ctx)
        },
      })
      this.logger?.debug?.(
        `Adapter '${adapter.name}' initialized`,
        `Bot:${this.name}#${this.id}`,
      )
    }
  }

  /**
   * Releases adapter resources such as persistent connections.
   * Webhook-based adapters hold none and are skipped.
   */
  async stop(): Promise<void> {
    for (const adapter of Object.values(this.adapters)) {
      if (!adapter.stop) continue
      try {
        await adapter.stop({ config: adapter._config as any, logger: this.logger })
      } catch (error) {
        this.logger?.error?.(`Failed to stop adapter '${adapter.name}'`, `Bot:${this.name}#${this.id}`, error)
      }
    }
  }
}
