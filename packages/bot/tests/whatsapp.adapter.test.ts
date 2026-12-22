import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IgniterBot } from '../src/builder'
import { whatsapp } from '../src/adapters/whatsapp'
import { zaileys } from '../src/adapters/zaileys'

const fetchMock = vi.fn()

const webhook = (message: object, contact: object) =>
  new Request('http://localhost', {
    method: 'POST',
    body: JSON.stringify({
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            contacts: [contact],
            messages: [{ id: 'wamid.1', timestamp: '1', type: 'text', text: { body: '/ping' }, ...message }],
          },
        }],
      }],
    }),
  })

const createBot = (onCtx: (ctx: any) => Promise<void>) =>
  IgniterBot.create()
    .withHandle('@bot')
    .addAdapter('whatsapp', whatsapp({ token: 't', phone: '123' }))
    .addCommand('ping', {
      name: 'ping', aliases: [], description: 'ping', help: 'ping',
      handle: onCtx,
    })
    .build()

const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body)

describe('WhatsApp adapter', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => Response.json({ success: true }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('replies to phone numbers using "to"', async () => {
    const bot = createBot(async (ctx) => { await ctx.reply('pong') })
    await bot.handle('whatsapp')(webhook({ from: '5511999' }, { wa_id: '5511999' }))

    expect(fetchMock.mock.calls[0][0]).toBe('https://graph.facebook.com/v27.0/123/messages')
    expect(sentBody()).toMatchObject({ to: '5511999' })
    expect(sentBody()).not.toHaveProperty('recipient')
  })

  it.each([
    ['message', { from_user_id: 'US.1349' }, {}],
    ['contact', {}, { user_id: 'US.1349' }],
  ])('falls back to the business-scoped user ID from the %s', async (_, message, contact) => {
    let author: any
    const bot = createBot(async (ctx) => {
      author = ctx.message.author
      await ctx.reply('pong')
    })
    await bot.handle('whatsapp')(webhook(message, { ...contact, profile: { name: 'Ana', username: 'ana' } }))

    expect(author).toEqual({ id: 'US.1349', name: 'Ana', username: 'ana' })
    expect(sentBody()).toMatchObject({ recipient: 'US.1349' })
    expect(sentBody()).not.toHaveProperty('to')
  })

  it('ignores messages without any sender id', async () => {
    const bot = createBot(async () => {})
    const response = await bot.handle('whatsapp')(webhook({}, {}))
    expect(response.status).toBe(204)
  })

  it('binds the typing indicator to the inbound message', async () => {
    const bot = createBot(async (ctx) => { await ctx.sendTyping() })
    await bot.handle('whatsapp')(webhook({ from: '5511999' }, { wa_id: '5511999' }))

    expect(sentBody()).toEqual({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: 'wamid.1',
      typing_indicator: { type: 'text' },
    })
  })

  it('downloads media through the current Graph API version', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('graph.facebook.com')
        ? Response.json({ url: 'https://media.test/file' })
        : new Response('data', { headers: { 'content-type': 'image/png' } }))
    const bot = createBot(async () => {})
    await bot.handle('whatsapp')(webhook({ from: '5511999', type: 'image', text: undefined, image: { id: 'media-1' } }, {}))

    expect(fetchMock.mock.calls[0][0]).toBe('https://graph.facebook.com/v27.0/media-1')
  })
})

describe('Zaileys params', () => {
  it('accepts callbacks and rejects non-functions', () => {
    expect(() => zaileys({ authType: 'qr', onQr: () => {} })).not.toThrow()
    expect(() => zaileys({ authType: 'qr', onQr: 'nope' as any })).toThrow()
  })
})
