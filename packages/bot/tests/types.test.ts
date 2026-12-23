import { describe, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import {
  Bot, BotError, IgniterBot, adapters, analyticsPlugin, authMiddleware, authPresets, discord, loggingPresets, memoryStore,
  nextRouteHandlerAdapter, rateLimitPresets, tanstackStartRouteHandlerAdapter, telegram, whatsapp, zaileys,
} from '../src'
import type { AdapterClient, BotCommandContent, BotContext, BotInboundContent, BotPlugin, Middleware, ZaileysClient } from '../src'

const args = z.object({ user: z.string(), days: z.coerce.number().default(1), note: z.string().optional() })
type Args = { user: string; days: number; note?: string | undefined }
const base = { name: 'run', description: 'run' }
const create = () => IgniterBot.create().withHandle('@bot').addAdapters({ tg: telegram({ token: 't' }), dc: discord() })

// Only the types matter: the body is compiled, never executed
const types = (_check: () => unknown) => {}

describe('type inference', () => {
  it('commands', () => types(() => {
    const run = Bot.command({ ...base, args, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<Args>() } })
    const words = Bot.command({ ...base, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } })
    const bot = create()
      .addCommand('run', { ...base, args, handle(ctx, params) {
        expectTypeOf(params).toEqualTypeOf<Args>()
        expectTypeOf(ctx.message.content.command).toEqualTypeOf<string>()
        expectTypeOf(ctx.message.content.params).toEqualTypeOf<string[]>()
      } })
      .addCommand('words', { ...base, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } })
      .addCommand('list', { ...base, args: z.array(z.string()), handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } })
      .addCommand('text', { ...base, args: z.string().transform((v) => v.length), handle(_c, params) { expectTypeOf(params).toEqualTypeOf<number>() } })
      .addCommands({
        run, words,
        inline: { ...base, args, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<Args>() } },
        plain: { ...base, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } },
        wrapped: Bot.command({ ...base, args, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<Args>() } }),
      })
      .addCommandGroup('admin', {
        run,
        ban: { ...base, args, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<Args>() } },
        list: { ...base, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } },
      })
      .addCommand('config', { ...base, handle() {}, subcommands: {
        set: { description: 's', args, handle(ctx, params) {
          expectTypeOf(params).toEqualTypeOf<Args>()
          expectTypeOf(ctx.message.content).toMatchTypeOf<BotCommandContent>()
        } },
        list: { description: 'l', handle(_c, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } },
      } })
      .build()
    bot.registerCommand('x', { ...base, args, handle(_c, params) { expectTypeOf(params).toEqualTypeOf<Args>() } })
    // @ts-expect-error the handler does not match args
    create().addCommand('bad', { ...base, args, handle: (_c, params: { user: number }) => params })
    // @ts-expect-error description is required
    create().addCommand('bad', { name: 'bad', handle() {} })
  }))

  it('adapters', () => types(() => {
    telegram({ token: 't', webhook: { url: 'https://x' } }) // fields with defaults are optional
    zaileys({ authType: 'pairing', phoneNumber: '55', onQr: (qr, expiresAt) => {
      expectTypeOf(qr).toEqualTypeOf<string>()
      expectTypeOf(expiresAt).toEqualTypeOf<number>()
    } })
    whatsapp({ token: 't', phone: '1', appSecret: 's' })
    // @ts-expect-error unknown option
    telegram({ tokn: 't' })
    // @ts-expect-error wrong type
    whatsapp({ phone: 1 })
    // @ts-expect-error unknown login method
    zaileys({ authType: 'sms' })

    const bot = create().addAdapter('wa', whatsapp()).addAdapter('zap', zaileys()).build()
    expectTypeOf(bot.adapter).toHaveProperty('zap')
    expectTypeOf<keyof typeof bot.adapter>().toEqualTypeOf<'tg' | 'dc' | 'wa' | 'zap'>()
    expectTypeOf(bot.adapter.zap).toEqualTypeOf<ZaileysClient>()
    expectTypeOf(bot.adapter.zap).not.toBeAny()
    expectTypeOf(create().addAdapter('z', adapters.zaileys()).build().adapter.z).toEqualTypeOf<ZaileysClient>()
    expectTypeOf(create().addAdapter('z', adapters.zaileys()).build().adapter.z).not.toBeAny()
    expectTypeOf(bot.adapter.tg).toEqualTypeOf<AdapterClient<any>>()
    expectTypeOf(bot.adapter.tg.post<{ message_id: number }>('/x')).resolves.toEqualTypeOf<{ message_id: number }>()
    expectTypeOf(bot.handle('wa')).toEqualTypeOf<(request: Request) => Promise<Response>>()
    // @ts-expect-error unknown adapter
    bot.handle('nope')
    // @ts-expect-error unknown adapter
    bot.adapter.nope
    const extended = bot.registerAdapter('later', telegram())
    extended.handle('later')
    extended.handle('tg')

    nextRouteHandlerAdapter({ bot }).POST
    tanstackStartRouteHandlerAdapter({ bot }).POST
  }))

  it('custom adapters', () => types(() => {
    type Raw = { ping(): number }
    const parameters = z.object({ key: z.string(), region: z.enum(['br', 'us']).default('br') })
    const capabilities = telegram().capabilities
    const custom = Bot.adapter<typeof parameters, Raw>({
      name: 'custom', parameters, capabilities,
      init: async ({ config, commands }) => {
        expectTypeOf(config).toEqualTypeOf<{ key: string; region: 'br' | 'us' }>()
        expectTypeOf(commands[0]!.name).toEqualTypeOf<string>()
      },
      handle: async ({ request, config }) => {
        expectTypeOf(request).toEqualTypeOf<Request>()
        expectTypeOf(config.region).toEqualTypeOf<'br' | 'us'>()
        return {
          deliveryId: '1', event: 'message', provider: 'custom', channel: { id: '1', name: 'c', isGroup: false },
          message: { content: { type: 'text', content: 'x', raw: 'x' }, author: { id: '1', name: 'a', username: 'a' }, isMentioned: true },
        }
      },
      sendText: async ({ text, config }) => { expectTypeOf(config.key).toEqualTypeOf<string>(); return text },
    })
    custom({ key: 'k' })
    // @ts-expect-error unknown region
    custom({ key: 'k', region: 'xx' })
    expectTypeOf(IgniterBot.create().addAdapter('c', custom()).build().adapter.c).toEqualTypeOf<Raw>()

    // Without explicit generics
    Bot.adapter({ name: 'x', parameters, capabilities, handle: async () => null,
      init: async ({ config }) => { expectTypeOf(config).toEqualTypeOf<{ key: string; region: 'br' | 'us' }>() } })
  }))

  it('context', () => types(() => {
    create()
      .onMessage(async (ctx) => {
        expectTypeOf(ctx).not.toBeAny()
        if (ctx.provider === 'tg') ctx.provider satisfies string
        expectTypeOf(ctx.bot.getAdapter('tg')).toEqualTypeOf<ReturnType<typeof telegram>>()
        expectTypeOf(ctx.message.content).toEqualTypeOf<BotInboundContent | undefined>()
        const content = ctx.message.content
        if (content?.type === 'text') expectTypeOf(content.raw).toEqualTypeOf<string>()
        if (content?.type === 'callback') expectTypeOf(content.data).toEqualTypeOf<string>()
        if (content?.type === 'location') expectTypeOf(content.latitude).toEqualTypeOf<number>()
        if (content?.type === 'command') expectTypeOf(content.params).toEqualTypeOf<string[]>()
        expectTypeOf(ctx.reply('x')).resolves.toEqualTypeOf<string | undefined>()
        expectTypeOf(ctx.bot.send({ provider: 'tg', channel: '1', content: { type: 'text', content: 'x' } })).resolves.toEqualTypeOf<string | undefined>()
        // @ts-expect-error incomplete content
        ctx.reply({ type: 'poll', question: 'q' })
        // @ts-expect-error unknown action
        ctx.replyWithButtons('t', [{ id: '1', label: 'a', action: 'nope' }])
      })
      .onMessage((ctx) => ctx.reply('x'))
      .onCommand((ctx) => { expectTypeOf(ctx.message.content.command).toEqualTypeOf<string>() })
      .onError((ctx) => { expectTypeOf(ctx.error).toEqualTypeOf<BotError>() })
      .withOptions({ errorHandler: (error, ctx) => { expectTypeOf(error).toEqualTypeOf<BotError>(); return ctx?.reply('x') } })
      .build()
      .on('error', (ctx) => { expectTypeOf(ctx.error).toEqualTypeOf<BotError>() })
  }))

  it('middlewares', () => types(() => {
    type User = { id: string; role: 'admin' | 'user' }
    const user: User = { id: '1', role: 'user' }
    const reusable: Middleware<BotContext, { locale: 'pt' | 'en' }> = async (_c, next) => { await next(); return { locale: 'pt' } }
    const optional = Bot.middleware(async () => ({ perhaps: undefined as number | undefined }))
    const viaFactory = Bot.middleware(async (ctx, next) => { expectTypeOf(ctx.provider).toBeString(); await next(); return { trace: 1 } })
    create()
      .addMiddleware(authMiddleware({ allowedUsers: ['1'] }))
      .addMiddleware(rateLimitPresets.strict())
      .addMiddleware(async (ctx, next) => {
        if (ctx.channel.isGroup) return
        if (!ctx.message.id) return ctx.reply('no') // blocks
        await next()
        return { user }
      })
      .addMiddleware(async (ctx, next) => {
        expectTypeOf(ctx.user).toEqualTypeOf<User | undefined>()
        // @ts-expect-error may not be there yet
        ctx.user.id
        expectTypeOf(ctx.message.id).toEqualTypeOf<BotContext['message']['id']>()
        await next()
      })
      .addMiddleware(async () => ({ maybe: undefined as string | undefined }))
      .addMiddleware(reusable)
      .addMiddleware(viaFactory)
      .addMiddleware(optional)
      .addMiddlewares([
        authPresets.privateOnly(), loggingPresets.minimal(),
        async (ctx, next) => { expectTypeOf(ctx.user).toEqualTypeOf<User | undefined>(); await next(); return { a: 1 } },
        async () => ({ b: 'b' }),
      ])
      .addCommand('run', { ...base, args, handle(ctx, params) {
        expectTypeOf(ctx).not.toBeAny()
        expectTypeOf(ctx.user).toEqualTypeOf<User>()
        expectTypeOf(ctx.maybe).toEqualTypeOf<string | undefined>()
        expectTypeOf(ctx.perhaps).toEqualTypeOf<number | undefined>()
        expectTypeOf(ctx.locale).toEqualTypeOf<'pt' | 'en'>()
        expectTypeOf(ctx.trace).toEqualTypeOf<number>()
        expectTypeOf(ctx.a).toEqualTypeOf<number>()
        expectTypeOf(ctx.b).toEqualTypeOf<string>()
        expectTypeOf(params).toEqualTypeOf<Args>()
        // @ts-expect-error never added
        ctx.nope
      } })
      .onMessage((ctx) => { expectTypeOf(ctx.user).toEqualTypeOf<User>() })
      .onError((ctx) => { expectTypeOf(ctx.user).toEqualTypeOf<User | undefined>(); expectTypeOf(ctx.error).toEqualTypeOf<BotError>() })
      .build()
      .use(async (ctx, next) => { expectTypeOf(ctx).not.toBeAny(); expectTypeOf(ctx.user).toEqualTypeOf<User | undefined>(); await next() })
  }))

  it('adapter options and typing', () => types(async () => {
    zaileys({
      auth: async () => new (await import('zaileys')).FileAuthStore({ basePath: 'x' }),
      onStatus: ({ status }) => {
        expectTypeOf(status).toEqualTypeOf<'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'auth-exhausted'>()
      },
    })
    // @ts-expect-error not an auth store
    zaileys({ auth: { path: 'x' } })
    discord({ registerCommands: 'replace' })
    telegram({ registerCommands: false })
    // @ts-expect-error only Discord can replace the list
    telegram({ registerCommands: 'replace' })
    const bot = create().onMessage(async (ctx) => { await ctx.stopTyping?.() }).build()
    await bot.stopTyping({ provider: 'x', channel: 'c' })
  }))

  it('sessions', () => types(() => {
    type Data = { step: 'name' | 'email'; count: number }
    create()
      .withSessionStore(memoryStore<Data>())
      .addMiddleware(authMiddleware({}))
      .addMiddleware(async (ctx, next) => {
        expectTypeOf(ctx.session.data.step).toEqualTypeOf<'name' | 'email' | undefined>()
        await next()
        return { x: 1 }
      })
      .addCommand('run', { ...base, handle(ctx) {
        expectTypeOf(ctx.session.data.step).toEqualTypeOf<'name' | 'email' | undefined>()
        expectTypeOf(ctx.x).toEqualTypeOf<number>()
        ctx.session.update({ step: 'email' })
        // @ts-expect-error unknown step
        ctx.session.update({ step: 'nope' })
        // @ts-expect-error unknown field
        ctx.session.data.nope
      } })
      .onMessage((ctx) => { expectTypeOf(ctx.session.data.count).toEqualTypeOf<number | undefined>() })
    // Without a type, any data is accepted
    create().withSessionStore(memoryStore()).onMessage((ctx) => { ctx.session.data.anything = 1 })
  }))

  it('plugins', () => types(() => {
    const plugin = {
      name: 'p', version: '1',
      commands: { hi: Bot.command({ ...base, args, handle() {} }) },
      adapters: { extra: whatsapp() },
      middlewares: [async (_c: BotContext, next: () => Promise<void>) => { await next(); return { tenant: 't' } }],
      hooks: { onMessage: (ctx: BotContext) => ctx.reply('x') },
    } satisfies BotPlugin
    const bot = create()
      .usePlugin(analyticsPlugin({ trackEvent: (event) => { expectTypeOf(event).toEqualTypeOf<string>() } }))
      .usePlugin(plugin)
      .onMessage((ctx) => { expectTypeOf(ctx.tenant).toEqualTypeOf<string>() })
      .build()
    bot.handle('extra')
    // @ts-expect-error a loosely typed plugin must not open the adapter keys
    bot.handle('nope')
  }))
})
