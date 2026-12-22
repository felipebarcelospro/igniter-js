import { describe, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { Bot, IgniterBot, type BotContext } from '../src'

const args = z.object({ user: z.string(), days: z.coerce.number().default(1) })
const base = { name: 'run', description: 'run' }

describe('type inference', () => {
  it('types params from args, or as words without it', () => {
    const run = Bot.command({ ...base, args, handle(_ctx, params) { expectTypeOf(params).toEqualTypeOf<{ user: string; days: number }>() } })
    IgniterBot.create()
      .addCommand('a', { ...base, args, handle(_ctx, params) { expectTypeOf(params).toEqualTypeOf<{ user: string; days: number }>() } })
      .addCommand('b', { ...base, handle: (ctx, params) => ctx.reply(params.join(' ')) })
      .addCommand('c', run)
      .addCommands({ run, inline: Bot.command({ ...base, args, handle(_ctx, params) { expectTypeOf(params.days).toBeNumber() } }) })
    Bot.command({ ...base, handle(_ctx, params) { expectTypeOf(params).toEqualTypeOf<string[]>() } })
  })

  it('returns ids from replies and accepts them as handlers', () => {
    expectTypeOf<ReturnType<BotContext['reply']>>().resolves.toEqualTypeOf<string | undefined>()
    IgniterBot.create()
      .onMessage((ctx) => ctx.reply({ type: 'text', content: 'x' }))
      .addMiddleware(async (ctx, next) => { await next(); return { user: { id: ctx.message.author.id } } })
      .addCommand('d', { ...base, handle(ctx) { expectTypeOf(ctx.user.id).toBeString() } })
  })
})
