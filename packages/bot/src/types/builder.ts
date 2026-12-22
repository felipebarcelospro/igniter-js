/**
 * Builder Pattern Types
 * 
 * Defines types for the fluent Builder API for constructing bots.
 */

import type { BotCommand, IBotAdapter, Middleware, BotLogger, BotContext } from './bot.types'
import type { BotSessionStore } from './session'
import type { BotPlugin } from './plugins'
import type { BotError } from '../bot.provider'

/**
 * Bot configuration options (for advanced settings)
 */
export interface BotOptions {
  /** Timeout of each platform request in milliseconds. Default: 60000 */
  timeout?: number
  /** Retries when the platform answers "too many requests". Default: 2 */
  retries?: number
  /** Whether `bot.start()` registers commands on the platforms. Default: true */
  autoRegisterCommands?: boolean
  /** Custom error handler */
  errorHandler?: (error: BotError, context?: BotContext) => void | Promise<void>
}

/**
 * Event handler type for lifecycle events
 */
export type BotEventHandler<TContext extends BotContext = BotContext> = (
  ctx: TContext,
) => unknown

/**
 * Error event handler type
 */
export type BotErrorHandler<TContext extends BotContext = BotContext> = (
  ctx: TContext & { error: BotError },
) => unknown

/**
 * Start hook handler type
 */
export type BotStartHandler = () => unknown

/**
 * Builder configuration accumulator
 * Used internally to track builder state
 */
export interface BotBuilderConfig {
  handle?: string
  id?: string
  name?: string
  logger?: BotLogger
  adapters: Record<string, IBotAdapter<any, any>>
  commands: Record<string, BotCommand>
  middlewares: Middleware<any, any>[]
  sessionStore?: BotSessionStore
  plugins: BotPlugin[]
  options?: BotOptions
  listeners: {
    message: BotEventHandler[]
    error: BotErrorHandler[]
    command: BotEventHandler[]
    start: BotStartHandler[]
    stop?: BotStartHandler[]
  }
}

