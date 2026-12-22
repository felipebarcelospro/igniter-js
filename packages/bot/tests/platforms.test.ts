import { generateKeyPairSync, createHmac, sign } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { discord, telegram, whatsapp } from '../src/adapters'
import { command, createBuilder, post } from './helpers'

const fetchMock = vi.fn()
const calls = () => fetchMock.mock.calls.map(([url, init]) => ({
  url: String(url), method: init?.method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
}))
const call = (part: string) => calls().find((c) => c.url.includes(part))

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) =>
    String(url).startsWith('data:') ? new Response('x') : Response.json({ ok: true, result: {}, id: 'media-1' }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

/** Runs one inbound request and returns the context seen by onMessage. */
const receive = async (adapter: any, request: Request, handler: (ctx: any) => Promise<void> = async () => {}) => {
  const contexts: any[] = []
  const bot = createBuilder(adapter).onMessage(async (ctx: any) => { contexts.push(ctx); await handler(ctx) }).build()
  const response: Response = await bot.handle('fake')(request)
  return { contexts, response }
}

describe('Telegram', () => {
  const update = (message: object, type = 'private') => post({
    update_id: 1,
    message: { message_id: 7, date: 1, chat: { id: 5, type }, from: { id: 9, is_bot: false, first_name: 'Ana' }, ...message },
  })
  const adapter = () => telegram({ token: 't' })

  it('understands commands addressed to the bot in groups', async () => {
    const own = await receive(adapter(), update({ text: '/run@My_Bot\nx' }, 'group'))
    expect(own.contexts[0].message.content).toMatchObject({ command: 'run', params: ['x'] })
    const other = await receive(adapter(), update({ text: '/run@other_bot' }, 'group'))
    expect(other.contexts).toHaveLength(0)
  })

  it.each([
    [{ location: { latitude: 1, longitude: 2 } }, { type: 'location', latitude: 1, longitude: 2 }],
    [{ contact: { phone_number: '55', first_name: 'Bia' } }, { type: 'contact', phoneNumber: '55', firstName: 'Bia' }],
    // The mocked getFile has no path: the message must still arrive
    [{ video: { file_id: 'f' }, caption: 'hi' }, { type: 'video', caption: 'hi', content: '' }],
    [{ sticker: { file_id: 'f', emoji: '🔥' } }, { type: 'sticker', emoji: '🔥' }],
  ])('receives %o', async (message, content) => {
    const { contexts } = await receive(adapter(), update(message))
    expect(contexts[0].message.content).toMatchObject(content)
  })

  it('quotes in text and multipart requests', async () => {
    await receive(adapter(), update({ text: 'hi' }), async (ctx) => {
      await ctx.reply('ok', { replyToMessageId: '7' })
      await ctx.replyWithImage('https://x/y.png', undefined, { replyToMessageId: '7' })
    })
    expect(call('/sendMessage')!.body.reply_parameters).toEqual({ message_id: 7 })
    expect(call('/sendPhoto')!.body.get('reply_parameters')).toBe('{"message_id":7}')
  })

  it('streams drafts only in private chats', async () => {
    const stream = async (ctx: any) => { await ctx.replyStream((async function* () { yield '**a**' })()) }
    await receive(adapter(), update({ text: 'hi' }), stream)
    expect(call('/sendMessageDraft')!.body).toMatchObject({ chat_id: 5, text: '<b>a</b>', parse_mode: 'HTML' })
    fetchMock.mockClear()
    await receive(adapter(), update({ text: 'hi' }, 'group'), stream)
    expect(call('/sendMessageDraft')).toBeUndefined()
    expect(call('/sendChatAction')).toBeDefined()
  })

  it('registers commands for all chats', async () => {
    await createBuilder(telegram({ token: 't', webhook: { url: 'https://x' } } as any)).addCommand('run', command()).build().start()
    expect(call('/setMyCommands')!.body).toEqual({ commands: [{ command: 'run', description: 'run' }] })
  })
})

describe('Discord', () => {
  const keys = generateKeyPairSync('ed25519')
  const publicKey = Buffer.from((keys.publicKey.export({ format: 'jwk' }) as any).x, 'base64url').toString('hex')
  const signed = (body: object) => {
    const raw = JSON.stringify(body)
    const signature = sign(null, Buffer.from(`1${raw}`), keys.privateKey).toString('hex')
    return post(raw, { 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': '1' })
  }
  const adapter = () => discord({ token: 't', publicKey, applicationId: 'app' })
  const interaction = { id: 'i', application_id: 'app', token: 'tok', channel_id: 'c', user: { id: 'u', username: 'ana' } }

  it('answers PING and rejects forged or unsigned requests', async () => {
    const ok = await receive(adapter(), signed({ type: 1 }))
    expect(await ok.response.json()).toEqual({ type: 1 })
    for (const headers of [{}, { 'X-Signature-Ed25519': '00'.repeat(64), 'X-Signature-Timestamp': '1' }]) {
      const { response, contexts } = await receive(adapter(), post({ type: 1 }, headers as any))
      expect(response.status).toBe(401)
      expect(contexts).toHaveLength(0)
    }
  })

  it('acknowledges slash commands and maps named options', async () => {
    const handle = vi.fn(async () => {})
    const bot = createBuilder(adapter())
      .addCommand('run', command(handle, { args: z.object({ userId: z.string(), days: z.number() }) })).build()
    const response = await bot.handle('fake')(signed({
      ...interaction, type: 2, data: { name: 'run', options: [{ name: 'days', value: '3' }, { name: 'userid', value: 'x' }] },
    }))
    expect(response.status).toBe(202)
    expect(handle).toHaveBeenCalledWith(expect.anything(), { userId: 'x', days: 3 })
    expect(calls().slice(0, 2)).toMatchObject([
      { url: expect.stringContaining('/interactions/i/tok/callback'), body: { type: 5, data: { flags: 64 } } },
      { url: expect.stringContaining('/webhooks/app/tok/messages/@original'), method: 'DELETE' },
    ])
  })

  it('registers commands in bulk with their options', async () => {
    await createBuilder(adapter()).addCommand('run', command(undefined, {
      args: z.object({ note: z.string().optional(), userId: z.string() }),
    })).build().start()
    const request = call('/applications/app/commands')!
    expect(request.method).toBe('PUT')
    expect(request.body[0].options.map((o: any) => [o.name, o.required])).toEqual([['userid', true], ['note', false]])
  })

  it('sends valid link buttons and file captions', async () => {
    await receive(adapter(), signed({ ...interaction, type: 3, data: { custom_id: 'b' } }), async (ctx) => {
      await ctx.replyWithButtons('t', [{ id: 'l', label: 'L', action: 'url', data: 'https://x' }])
      await ctx.replyWithImage(new File(['x'], 'a.png'), 'caption')
    })
    const [buttons, image] = calls().filter((c) => c.url.endsWith('/channels/c/messages'))
    expect(buttons!.body.components[0].components).toEqual([{ type: 2, style: 5, label: 'L', url: 'https://x' }])
    expect(JSON.parse(image!.body.get('payload_json'))).toMatchObject({ content: 'caption' })
  })
})

describe('WhatsApp Cloud API', () => {
  const payload = (...messages: object[]) => ({
    entry: [{ changes: [{ value: { messages: messages.map((m, i) => ({ id: `m${i}`, from: '55', ...m })) } }] }],
  })
  const adapter = (config = {}) => whatsapp({ token: 't', phone: '1', ...config })
  const text = { type: 'text', text: { body: 'hi' } }
  const verify = (token: string) =>
    new Request(`http://localhost/?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=123`)

  it('answers the webhook verification only with the right token', async () => {
    const ok = await receive(adapter({ verifyToken: 'v' }), verify('v'))
    expect(await ok.response.text()).toBe('123')
    expect((await receive(adapter({ verifyToken: 'v' }), verify('x'))).response.status).toBe(403)
    expect((await receive(adapter(), verify(''))).response.status).toBe(403)
  })

  it('checks the signature when appSecret is set', async () => {
    const raw = JSON.stringify(payload(text))
    const signature = `sha256=${createHmac('sha256', 's').update(raw).digest('hex')}`
    const secret = () => adapter({ appSecret: 's' })
    expect((await receive(secret(), post(raw, { 'X-Hub-Signature-256': signature }))).contexts).toHaveLength(1)
    expect((await receive(secret(), post(`${raw} `, { 'X-Hub-Signature-256': signature }))).response.status).toBe(401)
    expect((await receive(secret(), post(raw))).response.status).toBe(401)
  })

  it('handles batches and ignores status updates', async () => {
    expect((await receive(adapter(), post(payload(text, text)))).contexts).toHaveLength(2)
    expect((await receive(adapter(), post({ entry: [{ changes: [{ value: { statuses: [{}] } }] }] }))).response.status).toBe(204)
    expect((await receive(adapter(), post({}))).response.status).toBe(204)
  })

  it.each([
    [{ type: 'interactive', context: { id: 'q' }, interactive: { button_reply: { id: 'yes' } } }, { type: 'callback', data: 'yes', messageId: 'q' }],
    [{ type: 'interactive', interactive: { list_reply: { id: 'row' } } }, { type: 'callback', data: 'row' }],
    [{ type: 'location', location: { latitude: 1, longitude: 2 } }, { type: 'location', latitude: 1 }],
    [{ type: 'contacts', contacts: [{ name: { formatted_name: 'Bia' }, phones: [{ phone: '99' }] }] }, { type: 'contact', phoneNumber: '99', firstName: 'Bia' }],
    [{ type: 'video', video: { id: 'v', caption: 'c' } }, { type: 'video', caption: 'c', content: '' }],
  ])('receives %o', async (message, content) => {
    const { contexts } = await receive(adapter(), post(payload(message)))
    expect(contexts[0].message.content).toMatchObject(content)
  })

  it('chooses the interactive format that fits the buttons', async () => {
    const button = (id: string) => ({ id, label: id, action: 'callback' })
    const link = { id: 'l', label: 'Site', action: 'url', data: 'https://x' }
    await receive(adapter(), post(payload(text)), async (ctx) => {
      await ctx.replyWithButtons('t', [link])
      await ctx.replyWithButtons('t', [button('a'), link])
      await ctx.replyWithButtons('t', ['a', 'b', 'c', 'd'].map(button))
    })
    const [cta, mixed, list] = calls().map((c) => c.body.interactive)
    expect(cta).toMatchObject({ type: 'cta_url', action: { parameters: { display_text: 'Site', url: 'https://x' } } })
    expect(mixed).toMatchObject({ type: 'button', body: { text: 't\nSite: https://x' } })
    expect(mixed.action.buttons).toHaveLength(1)
    expect(list.type).toBe('list')
    expect(list.action.sections[0].rows).toHaveLength(4)
  })

  it('uploads files before sending, and reacts', async () => {
    await receive(adapter(), post(payload(text)), async (ctx) => {
      await ctx.replyWithImage(new File(['x'], 'a.png', { type: 'image/png' }), 'c')
      await ctx.react('👍')
    })
    const [upload, image, reaction] = calls()
    expect(upload!.url).toMatch(/\/1\/media$/)
    expect(upload!.body.get('messaging_product')).toBe('whatsapp')
    expect(image!.body.image).toEqual({ id: 'media-1', caption: 'c' })
    expect(reaction!.body.reaction).toEqual({ message_id: 'm0', emoji: '👍' })
  })
})
