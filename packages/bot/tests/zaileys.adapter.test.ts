import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IgniterBot } from '../src/builder'
import { zaileys } from '../src/adapters/zaileys'

const { clients } = vi.hoisted(() => ({ clients: [] as any[] }))

vi.mock('zaileys', () => ({
  Client: class {
    handlers: Record<string, (payload: any) => Promise<void>> = {}
    presence = { typing: vi.fn(async (_jid: string, _ms?: number) => {}) }
    text = vi.fn(async () => ({ id: 'sent-1' }))
    send = vi.fn(() => ({ text: this.text }))
    react = vi.fn(async () => {})
    constructor() { clients.push(this) }
    on(event: string, handler: any) { this.handlers[event] = handler }
  },
}))

const JID = '5511999@s.whatsapp.net'
const inboundKey = { id: 'wa-1', remoteJid: JID, fromMe: false }
const inbound = (roomId = JID) => ({
  uniqueId: 'unique-1', chatType: 'text', text: '/run', roomId, senderId: roomId, senderName: 'Ana',
  message: () => ({ key: inboundKey }),
})

let session = 0
const startBot = async (handle: (ctx: any) => Promise<void>) => {
  const bot = IgniterBot.create()
    .withHandle('@bot')
    .addAdapter('wa', zaileys({ authType: 'qr', sessionId: `s${session++}` }))
    .addCommand('run', { name: 'run', aliases: [], description: 'run', help: 'run', handle })
    .build()
  await bot.start()
  return clients.at(-1)
}

describe('Zaileys adapter', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('keeps typing visible until a slow reply is sent, then stops', async () => {
    const client = await startBot(async (ctx) => {
      await ctx.sendTyping()
      await new Promise((resolve) => setTimeout(resolve, 20_000))
      await ctx.reply('done')
    })
    const done = client.handlers.message(inbound())
    await vi.advanceTimersByTimeAsync(20_000)
    await done

    // Never asks zaileys to auto-pause, and refreshes before WhatsApp's ~10s expiry
    expect(client.presence.typing.mock.calls).toEqual([[JID], [JID], [JID]])
    expect(client.text).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(client.presence.typing).toHaveBeenCalledTimes(3)
  })

  it('stops refreshing when the handler never replies', async () => {
    const client = await startBot(async (ctx) => { await ctx.sendTyping() })
    await client.handlers.message(inbound())
    await vi.advanceTimersByTimeAsync(130_000)
    const calls = client.presence.typing.mock.calls.length
    expect(calls).toBeGreaterThan(10)

    await vi.advanceTimersByTimeAsync(300_000)
    expect(client.presence.typing).toHaveBeenCalledTimes(calls)
  })

  it('does not throw or keep retrying when presence fails', async () => {
    const client = await startBot(async (ctx) => { await ctx.sendTyping() })
    client.presence.typing.mockRejectedValue(new Error('not connected'))
    await client.handlers.message(inbound())
    await vi.advanceTimersByTimeAsync(60_000)
    expect(client.presence.typing).toHaveBeenCalledOnce()
  })

  it('reacts to the received message', async () => {
    const client = await startBot(async (ctx) => { await ctx.react('👍') })
    await client.handlers.message(inbound())
    expect(client.react).toHaveBeenCalledWith(inboundKey, '👍')
  })
})
