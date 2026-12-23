import { generateKeyPairSync, createHmac, sign } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { discord, telegram, whatsapp } from '../src/adapters'
import { convertMarkdownToTelegramHTML } from '../src/adapters/telegram/telegram.helpers'
import { formatWhatsAppText } from '../src/adapters/whatsapp/whatsapp.format'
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
    expect(calls()).toHaveLength(0) // the handle was enough
  })

  describe('when the handle is not the username', () => {
    let token = 0
    /** Every bot has its own token, since usernames are remembered by token. */
    const slug = () => telegram({ token: `${++token}:x`, handle: 'support' })
    const answerGetMe = (response: () => Response | Promise<Response>) =>
      fetchMock.mockImplementation(async (url: string) =>
        String(url).includes('/getMe') ? response() : Response.json({ ok: true, result: {} }))
    const seen = async (bot: any, message: object) =>
      (await receive(bot, update(message, 'supergroup'))).contexts[0]?.message
    const me = () => Response.json({ ok: true, result: { id: 1, username: 'My_Real_Bot' } })

    it('accepts its own commands, ignores the ones of other bots and asks the username once', async () => {
      answerGetMe(me)
      const bot = slug()
      expect((await seen(bot, { text: '/stop@my_real_bot now' })).content).toMatchObject({ command: 'stop', params: ['now'] })
      expect(await seen(bot, { text: '/stop@another_bot' })).toBeUndefined()
      expect(calls().filter((c) => c.url.includes('/getMe'))).toHaveLength(1)
    })

    it('keeps commands when the username is unknown, and asks again later', async () => {
      answerGetMe(() => Response.json({ ok: false, description: 'x' }, { status: 500 }))
      const bot = slug()
      expect((await seen(bot, { text: '/stop@my_real_bot' })).content).toMatchObject({ command: 'stop' })
      answerGetMe(me)
      expect(await seen(bot, { text: '/stop@another_bot' })).toBeUndefined()
    })

    it('does not hold the webhook when Telegram does not answer', async () => {
      vi.useFakeTimers()
      try {
        answerGetMe(() => new Promise(() => {}))
        const message = seen(slug(), { text: '/stop@my_real_bot' })
        await vi.advanceTimersByTimeAsync(5_000)
        expect((await message).content).toMatchObject({ command: 'stop' })
      } finally {
        vi.useRealTimers()
      }
    })

    it('detects mentions by username, ID, reply and handle', async () => {
      answerGetMe(me)
      const bot = slug()
      const user = { id: token, is_bot: true, first_name: 'Bot' }
      const textMention = [{ type: 'text_mention', offset: 0, length: 3, user }]
      const isMentioned = async (message: object) => (await seen(bot, message)).isMentioned
      expect(await isMentioned({ text: 'hi @my_real_bot' })).toBe(true)
      expect(await isMentioned({ text: 'hi @support' })).toBe(true)
      expect(await isMentioned({ text: 'Bot hi', entities: textMention })).toBe(true)
      expect(await isMentioned({ photo: [{ file_id: 'f', file_unique_id: 'f' }], caption: 'Bot', caption_entities: textMention })).toBe(true)
      expect(await isMentioned({ text: 'yes', reply_to_message: { message_id: 4, from: { id: token } } })).toBe(true)
      expect(await isMentioned({ text: 'hi @my_real_bot_2 and @ana' })).toBe(false)
      expect(await isMentioned({ text: 'hi', entities: [{ type: 'text_mention', user: { id: 999 } }] })).toBe(false)
    })
  })

  it('reads the webhook from the environment when it is not passed', async () => {
    vi.stubEnv('TELEGRAM_WEBHOOK_URL', 'https://env')
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 's')
    try {
      await createBuilder(adapter()).build().start()
      expect(call('/setWebhook')!.body).toMatchObject({ url: 'https://env', secret_token: 's' })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('can opt out of registering commands by itself', async () => {
    const start = (registerCommands: boolean, autoRegisterCommands: boolean) =>
      createBuilder(telegram({ token: 't', registerCommands, webhook: { url: 'https://x' } }))
        .withOptions({ autoRegisterCommands }).addCommand('run', command()).build().start()
    await start(false, true)
    expect(call('/setMyCommands')).toBeUndefined()
    await start(true, false)
    expect(call('/setMyCommands')).toBeDefined()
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
    expect(call('/sendMessage')!.body.reply_parameters).toEqual({ message_id: 7, allow_sending_without_reply: true })
    expect(call('/sendPhoto')!.body.get('reply_parameters')).toBe('{"message_id":7,"allow_sending_without_reply":true}')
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

  it('sends inline buttons and returns the message id', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ok: true, result: { message_id: 42 } }))
    let id: unknown
    await receive(adapter(), update({ text: 'hi' }), async (ctx) => {
      id = await ctx.replyWithButtons('t', [
        { id: 'a', label: 'A', action: 'callback', data: 'pick:1', style: 'danger' },
        { id: 'l', label: 'L', action: 'url', data: 'https://x' },
        { id: 'c', label: 'C', action: 'copy', data: 'CODE' },
      ])
    })
    expect(id).toBe('42')
    expect(call('/sendMessage')!.body.reply_markup.inline_keyboard).toEqual([
      [{ text: 'A', style: 'danger', callback_data: 'pick:1' }],
      [{ text: 'L', url: 'https://x' }],
      [{ text: 'C', copy_text: { text: 'CODE' } }],
    ])
  })

  it('stays in the topic of the message', async () => {
    const { contexts } = await receive(
      adapter(),
      update({ text: 'hi', message_thread_id: 3, is_topic_message: true, reply_to_message: { message_id: 3 } }, 'supergroup'),
    )
    expect(contexts).toHaveLength(1)
    await contexts[0].reply('ok')
    await contexts[0].sendTyping()
    expect(contexts[0].message.replyTo).toBeUndefined()
    expect(call('/sendMessage')!.body.message_thread_id).toBe(3)
    expect(call('/sendChatAction')!.body.message_thread_id).toBe(3)
  })

  it('treats a reply to the bot as a mention and exposes the quote', async () => {
    const { contexts } = await receive(
      adapter(),
      update({ text: 'yes', reply_to_message: { message_id: 4, from: { id: 1, username: 'my_bot' }, text: 'sure?' } }, 'group'),
    )
    expect(contexts[0].message).toMatchObject({ isMentioned: true, replyTo: { id: '4', authorId: '1', text: 'sure?' } })
  })

  it('sends plain text when Telegram rejects the generated markup', async () => {
    fetchMock.mockImplementationOnce(async () =>
      Response.json({ ok: false, description: "Bad Request: can't parse entities: x" }, { status: 400 }))
    await receive(adapter(), update({ text: 'hi' }), (ctx) => ctx.reply('**a**'))
    expect(calls().map((c) => [c.body.text, c.body.parse_mode])).toEqual([['<b>a</b>', 'HTML'], ['**a**', undefined]])
  })

  it('cuts long captions without breaking tags', async () => {
    await receive(adapter(), update({ text: 'hi' }), (ctx) =>
      ctx.replyWithImage('https://x/y.png', `**${'<'.repeat(1010)}** ${'b'.repeat(100)}`))
    const caption = call('/sendPhoto')!.body.get('caption')
    expect(caption).toContain('</b>')
    expect(caption.endsWith('...')).toBe(true)
  })

  it('falls back to text when a detected rich message is rejected', async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ ok: false, description: 'Bad Request' }, { status: 400 }))
    await receive(adapter(), update({ text: 'hi' }), (ctx) => ctx.reply('# Title'))
    expect(calls().map((c) => c.url.split('/').pop())).toEqual(['sendRichMessage', 'sendMessage'])
  })

  it('waits and retries when rate limited', async () => {
    fetchMock.mockImplementationOnce(async () =>
      Response.json({ ok: false, description: 'Too Many Requests', parameters: { retry_after: 0.01 } }, { status: 429 }))
    await receive(adapter(), update({ text: 'hi' }), (ctx) => ctx.reply('a'))
    expect(calls()).toHaveLength(2)
  })

  it('sends quizzes and named places', async () => {
    await receive(adapter(), update({ text: 'hi' }), async (ctx) => {
      await ctx.reply({ type: 'poll', question: 'q', options: ['a', 'b'], correctOptionId: 1 })
      await ctx.reply({ type: 'location', latitude: 1, longitude: 2, name: 'Cafe' })
    })
    expect(call('/sendPoll')!.body).toMatchObject({ type: 'quiz', options: [{ text: 'a' }, { text: 'b' }], correct_option_ids: [1] })
    expect(call('/sendVenue')!.body).toMatchObject({ title: 'Cafe', address: 'Cafe' })
  })

  it('answers invalid requests without failing', async () => {
    const secured = telegram({ token: 't', webhook: { url: 'https://x', secret: 's' } } as any)
    expect((await receive(secured, update({ text: 'hi' }))).response.status).toBe(401)
    expect((await receive(adapter(), post('{'))).response.status).toBe(400)
    expect((await receive(adapter(), post({ nope: 1 }))).response.ok).toBe(true)
  })

  it.each([
    ['a snake_case_name b', 'a snake_case_name b'],
    ['_it_ *it* **b** ~~s~~', '<i>it</i> <i>it</i> <b>b</b> <s>s</s>'],
    ['[a_b_c](https://x/a_b_c?q="1")', '<a href="https://x/a_b_c?q=&quot;1&quot;">a_b_c</a>'],
    ['https://x/_a_/**b**', 'https://x/_a_/**b**'],
    ['```ts\na < **b**\n```', '<pre><code class="language-ts">a &lt; **b**</code></pre>'],
    ['**use `x_y_z`** 2 * 3 * 4', '<b>use <code>x_y_z</code></b> 2 * 3 * 4'],
    ['[`c`](https://x)', '<a href="https://x"><code>c</code></a>'],
  ])('formats %s', (markdown, html) => {
    expect(convertMarkdownToTelegramHTML(markdown)).toBe(html)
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
  const adapter = (config = {}) => discord({ token: 't', publicKey, applicationId: 'app', ...config })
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

  it('replaces every command only when asked to', async () => {
    const start = (registerCommands?: boolean | 'replace') => {
      fetchMock.mockClear()
      return createBuilder(adapter({ registerCommands })).addCommand('run', command()).addCommand('b', command(undefined, { name: 'b' })).build().start()
    }
    const methods = () => calls().map((c) => c.method)
    await start()
    expect(methods()).toEqual(['POST', 'POST'])
    await start('replace')
    expect(methods()).toEqual(['PUT'])
    expect(calls()[0]!.body).toHaveLength(2)
    await start(false)
    expect(methods()).toEqual([])
  })

  it('registers the other commands when one is refused', async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ message: 'Invalid' }, { status: 400 }))
    await createBuilder(adapter()).addCommand('run', command()).addCommand('b', command(undefined, { name: 'b' })).build().start()
    expect(calls().map((c) => c.body.name)).toEqual(['run', 'b'])
  })

  it('sends rich content as split text', async () => {
    fetchMock.mockImplementation(async () => Response.json({ id: `m${fetchMock.mock.calls.length}` }))
    const bot = createBuilder(adapter()).build()
    const send = (content: object, options?: object) => bot.send({ provider: 'fake', channel: 'c', content, options })
    expect(await send({ type: 'rich', markdown: `**hi** ${'a '.repeat(1500)}` }, { parseMode: 'Rich' })).toBe('m2')
    expect(calls()).toHaveLength(2)
    await expect(send({ type: 'rich', html: '<b>a</b>' })).rejects.toMatchObject({ code: 'CONTENT_TYPE_NOT_SUPPORTED' })
  })

  it('registers commands with their options', async () => {
    await createBuilder(adapter()).addCommand('run', command(undefined, {
      args: z.object({ note: z.string().optional(), userId: z.string() }),
    })).build().start()
    const request = call('/applications/app/commands')!
    expect(request.method).toBe('POST')
    expect(request.body.options.map((o: any) => [o.name, o.required])).toEqual([['userid', true], ['note', false]])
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

  it('uses real message ids, polls and reactions', async () => {
    const click = { ...interaction, type: 3, data: { custom_id: 'pick' }, message: { id: 'm9', channel_id: 'c' } }
    const { contexts } = await receive(adapter(), signed(click), async (ctx) => {
      await ctx.react('👍')
      await ctx.reply({ type: 'poll', question: 'q', options: ['a', 'b'] })
    })
    expect(contexts[0].message).toMatchObject({ id: 'm9', content: { type: 'callback', data: 'pick' } })
    expect(call('/reactions/')).toMatchObject({ method: 'PUT', url: expect.stringContaining('/messages/m9/reactions/%F0%9F%91%8D/@me') })
    expect(calls().find((c) => c.body?.poll)!.body.poll.answers).toEqual([{ poll_media: { text: 'a' } }, { poll_media: { text: 'b' } }])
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

  it('sends menus as lists and exposes quotes', async () => {
    const { contexts } = await receive(adapter(), post(payload({ ...text, context: { id: 'q', from: '1' } })), (ctx) =>
      ctx.reply({
        type: 'interactive', text: 't', footer: 'f',
        menu: { title: 'Menu', sections: [{ title: 'S', rows: [{ id: 'r', title: 'R', description: 'd' }] }] },
      }))
    expect(contexts[0].message.replyTo).toEqual({ id: 'q', authorId: '1' })
    expect(calls()[0]!.body.interactive).toMatchObject({
      type: 'list', footer: { text: 'f' },
      action: { button: 'Menu', sections: [{ title: 'S', rows: [{ id: 'r', title: 'R', description: 'd' }] }] },
    })
  })

  it.each([
    ['## Title\n**b** ~~s~~', '*Title*\n*b* ~s~'],
    ['[Site](https://x/a) *own* _i_', 'Site (https://x/a) *own* _i_'],
    ['`**x**`', '`**x**`'],
  ])('formats %s', (markdown, expected) => {
    expect(formatWhatsAppText(markdown)).toBe(expected)
    expect(formatWhatsAppText(markdown, { autoFormat: false })).toBe(markdown)
  })
})
