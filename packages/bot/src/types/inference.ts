/**
 * Type helpers that carry inference through the builder chain.
 */
import type { BotContext, IBotAdapter } from './bot.types'
import type { BotCommandContent } from './content'
import type { BotSessionHelper } from './session'

type IsAny<T> = 0 extends 1 & T ? true : false

/** Suggests the known values in the editor, without rejecting others. */
export type Suggest<T extends string> = T | (string & {})

/** Drops records with arbitrary keys: they would make every key look valid. */
type KnownKeys<T> = string extends keyof T ? {} : T

/** Type of the `params` of a command: the output of `args`, or the words of the message. */
export type BotCommandParams<TArgs> =
  IsAny<TArgs> extends true ? any : unknown extends TArgs ? string[] : TArgs

/** Context of a command handler, whose content is always a command. */
export type BotCommandContext<TContext extends BotContext = BotContext> = TContext & {
  message: { content: BotCommandContent }
}

/** Context of the handlers registered on a bot, aware of its adapters. */
export type BotHandlerContext<
  TContext extends BotContext,
  TAdapters extends Record<string, IBotAdapter<any, any>>,
> = {
  /** Key of the adapter that received the message. */
  provider: Suggest<keyof TAdapters & string>
  bot: {
    /** Gets one of the registered adapters. */
    getAdapter<K extends keyof TAdapters & string>(provider: K): TAdapters[K]
    getAdapter(provider: string): IBotAdapter<any> | undefined
  }
} & TContext

/** What a middleware may return: nothing, the result of a reply, or fields for the context. */
export type BotMiddlewareReturn = void | string | undefined | object

/** Middleware as accepted by the builder, which reads the added fields from what it returns. */
export type BotMiddlewareInput<TContext, TReturn extends BotMiddlewareReturn> = (
  ctx: TContext,
  next: () => Promise<void>,
) => Promise<TReturn>

/**
 * Fields a middleware adds to the context, from its return type. Fields every
 * context already has are left out, so they keep their more specific types.
 */
export type BotContextAdditions<TReturn> =
  IsAny<TReturn> extends true
    ? {}
    : [Extract<TReturn, object>] extends [never]
      ? {}
      : AddedFields<Extract<TReturn, object>>

type AddedFields<T> =
  IsAny<T> extends true ? {} : { [K in keyof T as K extends keyof BotContext ? never : K]-?: T[K] }

/**
 * Context where the fields added by middlewares may be missing: inside another
 * middleware (the previous one may add them only after `next()`) and in
 * `onError` (the error may come before they are added).
 */
export type BotPartialContext<TContext extends BotContext> =
  Pick<TContext, keyof TContext & keyof BotContext> & Partial<Omit<TContext, keyof BotContext>> extends infer R extends
    BotContext
    ? R
    : BotContext

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void
  ? I
  : never

/** Fields added by a list of middlewares. */
export type BotMiddlewaresAdditions<T> = T extends readonly unknown[]
  ? UnionToIntersection<
      T[number] extends infer M ? (M extends (...args: any[]) => Promise<infer TReturn> ? BotContextAdditions<TReturn> : never) : never
    > extends infer R
    ? unknown extends R
      ? {}
      : R
    : {}
  : {}

/** What a plugin contributes to the bot. Loosely typed plugins contribute nothing. */
export type BotPluginAdapters<P> = P extends { adapters: infer A extends Record<string, IBotAdapter<any, any>> }
  ? KnownKeys<A>
  : {}
export type BotPluginCommands<P> = P extends { commands: infer C } ? KnownKeys<C> : {}
export type BotPluginAdditions<P> = P extends { middlewares: infer M } ? BotMiddlewaresAdditions<M> : {}

/** Replaces the type of `ctx.session.data`. */
export type BotContextWithSession<TContext extends BotContext, TData> =
  Omit<TContext, 'session'> & { session: BotSessionHelper<TData> } extends infer R extends BotContext ? R : TContext
