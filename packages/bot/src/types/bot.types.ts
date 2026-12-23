/* eslint-disable no-use-before-define */
/**
 * Types and interfaces for @igniter-js/bot core system
 *
 * This file contains all shared types and interfaces for bot events, content, context, commands, adapters, and middleware.
 *
 * @module bot.types
 */
import type { ZodType } from 'zod'
import type { BotSessionHelper } from './session'
import type {
  BotOutboundContent,
  BotSendOptions,
  BotTextContent,
  BotImageContent,
  BotAudioContent,
  BotVoiceContent,
  BotDocumentContent,
  BotCommandContent,
  BotContent,
  BotInboundContent,
  BotButton,
} from './content'
import type { AdapterClient, IBotAdapter } from './adapter'
import type { BotCommandContext, BotCommandParams } from './inference'
// Re-export adapter types
export type { IBotAdapter, AdapterClient } from './adapter'

// Re-export content types for backward compatibility
export type {
  BotTextContent,
  BotImageContent,
  BotAudioContent,
  BotVoiceContent,
  BotDocumentContent,
  BotCommandContent,
  BotContent,
}

/**
 * Logger interface used across the bot core and adapters for structured logging.
 * Adapters receive an optional instance so they can avoid using console.* directly.
 * All methods are optional to allow lightweight injection.
 */
export interface BotLogger {
  debug?: (...args: any[]) => void
  info?: (...args: any[]) => void
  warn?: (...args: any[]) => void
  error?: (...args: any[]) => void
}

/**
 * Represents all possible bot events that can be handled by the system.
 * - 'start': Triggered when the bot starts.
 * - 'message': Triggered when a message is received.
 * - 'error': Triggered when an error occurs.
 */
export type BotEvent = 'start' | 'message' | 'command' | 'error'

/**
 * Represents an attachment content in a bot message, such as files or images.
 */
export interface BotAttachmentContent {
  /** The MIME type or file type of the attachment. */
  type: string
  /** The name of the attachment file. */
  name: string
  /** The content of the attachment, can be a string (URL/base64) or File object. */
  content: string
}

/**
 * Represents the context of a bot event, including message, channel, and author information.
 * Extended with helper methods for easier interaction.
 */
export interface BotContext {
  /** The event type (start, message, error, etc). */
  event: BotEvent
  /** The provider or platform (e.g., 'telegram', 'discord'). */
  provider: string
  /** The bot instance information and send method. */
  bot: {
    /** Bot unique identifier. */
    id: string
    /** Bot name. */
    name: string
    /** Method to send a message from this bot. */
    send: (params: Omit<BotSendParams<any>, 'config'>) => Promise<string | undefined>
    /** Method to react to a message with an emoji. */
    react: (params: {
      provider: string
      channel: string
      messageId: string
      emoji: string
      isBig?: boolean
    }) => Promise<void>
    /** Get adapter for a specific provider */
    getAdapter?: (provider: string) => IBotAdapter<any> | undefined
    /** Get all registered adapters */
    getAdapters?: () => Record<string, IBotAdapter<any>>
  }
  /** Channel information where the event/message occurred. */
  channel: {
    /** Channel unique identifier. */
    id: string
    /** Channel name. */
    name: string
    /** Whether the channel is a group/supergroup (vs private chat). */
    isGroup: boolean
    /** Topic of the message (Telegram forums). Replies stay in it automatically. */
    threadId?: string
  }
  /** Message details, including content, attachments, and author. */
  message: {
    /** Message ID (if available) */
    id?: string
    /** The content of the message (text, command, etc). */
    content?: BotInboundContent
    /** Any attachments sent with the message. */
    attachments?: BotAttachmentContent[]
    /** Author information. */
    author: {
      /** Author unique identifier. */
      id: string
      /** Author display name. */
      name: string
      /** Author username or handle. */
      username: string
    }
    /** Whether the bot was mentioned in this message. */
    isMentioned: boolean
    /** Message quoted by this one. */
    replyTo?: { id: string; authorId?: string; text?: string }
  }
  
  /** Session helper for managing conversational state */
  session: BotSessionHelper
  
  // Helper methods for sending messages
  
  // Every reply resolves to the ID of the sent message (undefined when the platform gives none),
  // ready to be used with editMessage, deleteMessage, react or replyToMessageId.

  /** 
   * Reply to the current message with text or content
   * @param content - Text string or structured content
   * @param options - Optional send options
   */
  reply(content: BotOutboundContent | string, options?: BotSendOptions): Promise<string | undefined>
  
  /**
   * Reply with an interactive message containing buttons
   * @param text - Message text
   * @param buttons - Array of buttons, or array of rows to control the layout
   * @param options - Optional send options
   */
  replyWithButtons(text: string, buttons: BotButton[] | BotButton[][], options?: BotSendOptions): Promise<string | undefined>
  
  /**
   * Reply with an image
   * @param image - Image URL, base64, or File
   * @param caption - Optional caption
   * @param options - Optional send options
   */
  replyWithImage(image: string | File, caption?: string, options?: BotSendOptions): Promise<string | undefined>
  
  /**
   * Reply with a voice message (Telegram sendVoice - microphone icon, waveform)
   * @param voice - Voice file URL, file_id, or File object
   * @param caption - Optional caption
   * @param options - Optional send options
   */
  replyWithVoice(voice: string | File, caption?: string, options?: BotSendOptions): Promise<string | undefined>
  
  /**
   * Reply with a document/file
   * @param file - File to send
   * @param caption - Optional caption
   * @param options - Optional send options
   */
  replyWithDocument(file: File, caption?: string, options?: BotSendOptions): Promise<string | undefined>

  /**
   * Replies with text that is still being generated (e.g. an LLM response).
   * Telegram private chats show it live; other chats show "typing" until it is complete.
   *
   * @returns The full text that was sent.
   */
  replyStream(chunks: AsyncIterable<string>, options?: BotSendOptions): Promise<string>

  /**
   * Reply with a Rich Message (headings, tables, media blocks, etc).
   * Uses Telegram's native Rich Messages API (Bot API 10.1+).
   * Supports GitHub Flavored Markdown-like syntax.
   * 
   * @param markdown - Rich Markdown content (GFM-like)
   * @param options - Optional send options (isRtl, skipEntityDetection, etc)
   */
  replyRich(markdown: string, options?: BotSendOptions): Promise<string | undefined>

  /**
   * Edit an existing message
   * @param messageId - ID of message to edit
   * @param content - New content
   */
  editMessage?(messageId: string, content: BotOutboundContent): Promise<void>
  
  /**
   * Delete a message
   * @param messageId - ID of message to delete
   */
  deleteMessage?(messageId: string): Promise<void>
  
  /**
   * React to a message with an emoji
   * @param emoji - Emoji to react with
   * @param messageId - Optional message ID (defaults to current message)
   */
  react?(emoji: string, messageId?: string): Promise<void>
  
  /**
   * Show typing indicator to the user
   * This indicates that the bot is processing and will send a message soon
   */
  sendTyping?(): Promise<void>

  /**
   * End the typing indicator without sending a message.
   * Replies already end it. Does nothing on platforms where it expires by itself.
   */
  stopTyping?(): Promise<void>

  /**
   * Registers a callback that runs once after listeners and commands finish.
   * Useful in middlewares, since `next()` only waits for the next middlewares.
   *
   * @param callback - Receives the error when the processing failed
   */
  onFinish?(callback: (error?: unknown) => unknown): void
}

/**
 * Parameters for sending a message using a bot adapter.
 * @template TConfig Adapter configuration type.
 */
export type BotSendParams<TConfig extends Record<string, any>> = {
  /** The provider/platform to send the message to. */
  provider: string
  /** The channel identifier to send the message to. */
  channel: string
  /** The message content (text, image, document, etc). */
  content: BotOutboundContent
  /** Adapter-specific configuration. */
  config: TConfig
  /** Optional send options (reply, parse mode, etc). */
  options?: BotSendOptions
}

/**
 * Zod schema (v3 or v4) whose output is `TArgs`. The type is read from `parse`
 * because the generics of `ZodType` differ between the two versions.
 */
export type BotArgsSchema<TArgs> = ZodType & { parse: (data: unknown, ...rest: any[]) => TArgs }

/**
 * Represents a command that can be handled by the bot.
 * Extended with Zod validation support for type-safe arguments.
 */
export interface BotCommand<
  TContext extends BotContext = BotContext,
  TArgs = any,
  TSubcommands extends Record<string, any> = Record<string, any>,
> {
  /** The command name (without the slash). */
  name: string
  /** Alternative names for the command. */
  aliases?: string[]
  /** Description of what the command does. */
  description: string
  /** Help text sent to the user when the arguments are invalid. */
  help?: string
  /** Zod schema that validates and types the arguments. Without it, `params` is a list of words. */
  args?: BotArgsSchema<TArgs>
  /** Handler function to execute the command logic. */
  handle: (ctx: BotCommandContext<TContext>, params: BotCommandParams<TArgs>) => unknown
  /** Commands chosen by the first word after this one. Each one infers its params from its own `args`. */
  subcommands?: { [K in keyof TSubcommands]: BotSubcommand<TContext, TSubcommands[K]> }
}

/** Command nested in another one. */
export type BotSubcommand<TContext extends BotContext = BotContext, TArgs = any> = Omit<
  BotCommand<TContext, TArgs>,
  'name' | 'aliases' | 'subcommands'
>

/**
 * Parameters for handling an incoming request in a bot adapter.
 * @template TConfig Adapter configuration type.
 */
export type BotHandleParams<TConfig extends Record<string, any>> = {
  /** The incoming request object. */
  request: Request
  /** Adapter-specific configuration. */
  config: TConfig
  /** The client object. */
  client?: AdapterClient<TConfig>
  
}


/**
 * Middlewares can enrich the context for subsequent steps in the pipeline.
 * They can return an object with properties to add to the context.
 */
export type Middleware<TContextIn = BotContext, TContextOut = TContextIn> = (
  ctx: TContextIn,
  next: () => Promise<void>,
) => Promise<void | string | undefined | Partial<TContextOut>>
