import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IgniterBot } from '../src/builder'
import { zaileys } from '../src/adapters/zaileys'

const { clients } = vi.hoisted(() => ({ clients: [] as any[] }))

vi.mock('zaileys', () => ({
  Client: class {
    handlers: Record<string, (payload: any) => Promise<void>> = {}
    presence = { typing: vi.fn(async (_jid: string, _ms?: number) => {}) }
    text = vi.fn(async () => ({ id: 'sent-1' }))
    reply = vi.fn((_key: any) => ({ text: this.text }))
    send = vi.fn((_jid: string) => ({ text: this.text, reply: this.reply }))
    disconnect = vi.fn(async () => {})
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
let bot: any
const startBot = async (handle: (ctx: any) => Promise<void>) => {
  bot = IgniterBot.create()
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

  it('quotes the received message when asked to', async () => {
    const client = await startBot(async (ctx) => { await ctx.reply('ok', { replyToMessageId: ctx.message.id }) })
    await client.handlers.message(inbound())
    expect(client.reply).toHaveBeenCalledWith(inboundKey)
  })

  it('answers button clicks in the group where they happened', async () => {
    const client = await startBot(async (ctx) => { await ctx.reply('ok') })
    await client.handlers['button-click']({ buttonId: 'run', sender: { jid: JID }, key: { id: 'k', remoteJid: '1@g.us' } })
    expect(client.send).toHaveBeenCalledWith('1@g.us')
  })

  it('delivers downloaded media as a file and reads the shared contact', async () => {
    const client = await startBot(async () => {})
    const seen: any[] = []
    bot.on('message', async (ctx: any) => { seen.push(ctx.message.content) })
    const media = { buffer: async () => Buffer.from('abc'), mimetype: 'image/png', fileName: 'a.png' }
    await client.handlers.message({ ...inbound(), chatType: 'image', text: '', media })
    await client.handlers.message({
      ...inbound(), chatType: 'contact', text: '',
      media: { displayName: 'Bia', vcard: 'BEGIN:VCARD\nTEL;type=CELL;waid=5588:+55 88\nEND:VCARD' },
    })
    expect(await seen[0].file.text()).toBe('abc')
    expect(seen[1]).toMatchObject({ phoneNumber: '5588', firstName: 'Bia' })
  })

  it('disconnects on stop, once', async () => {
    const client = await startBot(async () => {})
    await bot.stop()
    await bot.stop()
    expect(client.disconnect).toHaveBeenCalledOnce()
  })

  it('returns the sent id and refuses to send while disconnected', async () => {
    let id: unknown
    const client = await startBot(async (ctx) => { id = await ctx.reply('**hi**') })
    await client.handlers.message(inbound())
    expect(id).toBe('sent-1')
    expect(client.text.mock.calls[0][0]).toBe('*hi*')
    await bot.stop()
    await expect(bot.send({ provider: 'wa', channel: JID, content: { type: 'text', content: 'x', raw: 'x' } }))
      .rejects.toMatchObject({ code: 'CLIENT_NOT_PROVIDED' })
  })
})
