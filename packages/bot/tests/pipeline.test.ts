import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { authMiddleware, rateLimitMiddleware } from '../src/middlewares'
import { splitText } from '../src/utils/message-text'
import { command, createBuilder, fakeAdapter, post } from './helpers'

const run = async (text: string, cmd: any) => {
  const { adapter, sent } = fakeAdapter(text)
  const onError = vi.fn()
  await createBuilder(adapter).addCommand('run', cmd).onError(onError).build().handle('fake')(post())
  return { sent, onError }
}

describe('middlewares', () => {
  it('blocks unauthorized users', async () => {
    const { adapter, sent } = fakeAdapter()
    const handle = vi.fn()
    const onMessage = vi.fn()
    await createBuilder(adapter).addMiddleware(authMiddleware({ allowedUsers: ['other'], unauthorizedMessage: 'no' }))
      .onMessage(onMessage).addCommand('run', command(handle)).build().handle('fake')(post())
    expect(handle).not.toHaveBeenCalled()
    expect(onMessage).not.toHaveBeenCalled()
    expect(sent).toHaveLength(1)
  })

  it('blocks requests above the rate limit', async () => {
    const { adapter } = fakeAdapter()
    const handle = vi.fn()
    const bot = createBuilder(adapter).addMiddleware(rateLimitMiddleware({ maxRequests: 1, windowMs: 9999 }))
      .addCommand('run', command(handle)).build()
    await bot.handle('fake')(post())
    await bot.handle('fake')(post())
    expect(handle).toHaveBeenCalledOnce()
  })

  it.each([
    ['without calling next', async () => ({ user: 'ana' })],
    ['after next', async (_: any, next: any) => { await next(); return { user: 'ana' } }],
  ])('enriches the context %s, running the rest once', async (_, middleware) => {
    const { adapter } = fakeAdapter()
    const downstream = vi.fn(async (_ctx: any, next: any) => { await next() })
    let user: any
    await createBuilder(adapter).addMiddleware(middleware).addMiddleware(downstream)
      .addCommand('run', command(async (ctx) => { user = ctx.user })).build().handle('fake')(post())
    expect(user).toBe('ana')
    expect(downstream).toHaveBeenCalledOnce()
  })
})

describe('sessions', () => {
  it('has stored data ready before the handler, and persists updates', async () => {
    const { adapter } = fakeAdapter()
    const set = vi.fn(async () => {})
    const store = {
      get: async () => {
        await new Promise((r) => setTimeout(r, 10))
        return { userId: 'u', channelId: 'c', data: { a: 1 }, createdAt: new Date(), updatedAt: new Date() }
      },
      set, delete: async () => {}, clear: async () => {},
    }
    let seen: any
    await createBuilder(adapter).withSessionStore(store).addCommand('run', command(async (ctx) => {
      seen = { ...ctx.session.data }
      await ctx.session.update({ b: 2 })
      expect(ctx.session.data).toEqual({ a: 1, b: 2 })
      ctx.session.data = { c: 3 }
      await ctx.session.save()
    })).build().handle('fake')(post())
    expect(seen).toEqual({ a: 1 })
    expect(set).toHaveBeenLastCalledWith('u', 'c', expect.objectContaining({ data: { c: 3 } }))
  })
})

describe('command arguments', () => {
  const args = z.object({ count: z.number(), reason: z.string().optional() })

  it('maps, converts and validates args', async () => {
    const handle = vi.fn(async () => {})
    await run('/run 3 being very rude', command(handle, { args }))
    expect(handle).toHaveBeenCalledWith(expect.anything(), { count: 3, reason: 'being very rude' })
  })

  it('answers with the help text when args are invalid', async () => {
    const handle = vi.fn()
    const { sent, onError } = await run('/run abc', command(handle, { args }))
    expect(handle).not.toHaveBeenCalled()
    expect(sent[0].text).toBe('help text')
    expect(onError).toHaveBeenCalledOnce()
  })

  it('keeps the raw list without a schema', async () => {
    const handle = vi.fn(async () => {})
    await run('/run a b', command(handle))
    expect(handle).toHaveBeenCalledWith(expect.anything(), ['a', 'b'])
  })

  it('runs subcommands', async () => {
    const parent = vi.fn()
    const set = vi.fn(async () => {})
    await run('/run set lang pt', command(parent, {
      subcommands: { set: { description: '', help: '', args: z.object({ key: z.string(), value: z.string() }), handle: set } },
    }))
    expect(set).toHaveBeenCalledWith(expect.anything(), { key: 'lang', value: 'pt' })
    expect(parent).not.toHaveBeenCalled()
  })
})

describe('lifecycle and sending', () => {
  it('emits onCommand and stops adapters and plugins', async () => {
    const stop = vi.fn(async () => {})
    const onStop = vi.fn()
    const onCommand = vi.fn()
    const { adapter } = fakeAdapter('/run', { stop })
    const bot = createBuilder(adapter).onCommand(onCommand).addCommand('run', command())
      .usePlugin({ name: 'p', version: '1', hooks: { onStop } }).build()
    await bot.handle('fake')(post())
    await bot.stop()
    expect(onCommand).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    expect(onStop).toHaveBeenCalledOnce()
  })

  it('processes the whole batch even if one message fails', async () => {
    const single = fakeAdapter().adapter
    const { adapter } = fakeAdapter('/run', { handle: async () => [await single.handle(), await single.handle()] })
    const onMessage = vi.fn().mockRejectedValueOnce(new Error('boom'))
    await expect(createBuilder(adapter).onMessage(onMessage).build().handle('fake')(post())).rejects.toThrow('boom')
    expect(onMessage).toHaveBeenCalledTimes(2)
  })

  it('splits long text and quotes only in the first part', async () => {
    const { sent } = await run('/run', command(async (ctx) => { await ctx.reply('hello world again', { replyToMessageId: '9' }) }))
    expect(sent.map((s) => s.text)).toEqual(['hello', 'world', 'again'])
    expect(sent.map((s) => s.options?.replyToMessageId)).toEqual(['9', undefined, undefined])
  })

  it('never loses text nor cuts emojis when splitting', () => {
    expect(splitText('😀'.repeat(6), 5).join('')).toBe('😀'.repeat(6))
    expect(splitText('😀'.repeat(6), 5).every((c) => c.length <= 5 && !/[\ud800-\udbff]$/.test(c))).toBe(true)
  })

  it('streams previews and sends the final text once', async () => {
    const sendDraft = vi.fn(async () => {})
    const { adapter, sent } = fakeAdapter('/run', { sendDraft })
    let full = ''
    await createBuilder(adapter).addCommand('run', command(async (ctx) => {
      full = await ctx.replyStream((async function* () { yield 'he'; yield 'llo' })())
    })).build().handle('fake')(post())
    expect(full).toBe('hello')
    expect(sendDraft).toHaveBeenCalledOnce() // throttled
    expect(sent.map((s) => s.text)).toEqual(['hello'])
  })
})
