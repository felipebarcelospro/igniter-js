/**
 * Example: Multi-platform bot with zaileys (WhatsApp) + Telegram
 *
 * This file verifies that type inference works correctly for:
 *  - bot.adapter.<name> → correct platform client types
 *  - ctx.reply, ctx.replyRich, ctx.replyWithButtons, etc.
 *  - bot.send, bot.react
 *  - Adapter configuration with callbacks
 *
 * Run: npx tsx examples/basic.ts
 */

import { IgniterBot, zaileys, telegram, memoryStore } from '@igniter-js/bot'

// =========================================================================
// BUILD THE BOT
// =========================================================================

const bot = IgniterBot.create()
  .withHandle('@meu_bot')
  .withSessionStore(memoryStore())
  .addAdapter(
    'whatsapp',
    zaileys({
      authType: 'qr',
      sessionId: 'meu-zap',
      qrTerminal: false,
      onQr: (qrString, expiresAt) => {
        console.log('QR ready! Send to frontend:', qrString.substring(0, 40) + '...')
        console.log('Expires at:', new Date(expiresAt).toLocaleTimeString())
      },
    })
)
.addAdapter(
  'telegram',
  telegram({
    token: "123"
  })
)
  .addCommand('ping', {
    name: 'ping',
    aliases: ['p'],
    description: 'Responde pong',
    help: 'Use /ping para testar',
    async handle(ctx) {
      await ctx.reply('🏓 pong!')
    },
  })
  .addCommand('rich', {
    name: 'rich',
    aliases: [],
    description: 'Testa Rich Messages',
    help: 'Envia mensagem rica',
    async handle(ctx) {
      await ctx.replyRich('# Título\n\n**bold** e *italic*\n\n```ts\nconst x = 1\n```')
    },
  })
  .addCommand('buttons', {
    name: 'buttons',
    aliases: [],
    description: 'Testa botões interativos',
    help: 'Envia mensagem com botões',
    async handle(ctx) {
      await ctx.replyWithButtons('Escolha:', [
        { id: 'yes', label: 'Sim', action: 'callback' as const },
        { id: 'no', label: 'Não', action: 'callback' as const },
      ])
    },
  })
  .addCommand('img', {
    name: 'img',
    aliases: [],
    description: 'Testa envio de imagem',
    help: 'Envia uma imagem',
    async handle(ctx) {
      await ctx.replyWithImage('https://placehold.co/600x400/png', 'Legenda da imagem')
    },
  })
  .build()

// =========================================================================
// TYPE INFERENCE CHECKS
// =========================================================================

// bot.adapter.whatsapp → zaileys Client (tipagem real da lib)
// Descomente qualquer linha e veja o autocomplete na IDE:

// ✅ Lifecycle
// bot.adapter.whatsapp.on('qr', ({ qrString, expiresAt }) => {})
// bot.adapter.whatsapp.on('connect', ({ me }) => {})

// ✅ Send
// const key = await bot.adapter.whatsapp.send('628xxx@s.whatsapp.net').text('Oi')
// await bot.adapter.whatsapp.react(key, '👍')
// await bot.adapter.whatsapp.delete(key, { forEveryone: true })

// ✅ Groups
// const group = await bot.adapter.whatsapp.group.create('Meu Grupo', ['628xxx@s.whatsapp.net'])
// await bot.adapter.whatsapp.group.addMember(group.id, ['628yyy@s.whatsapp.net'])
// await bot.adapter.whatsapp.group.promote(group.id, ['628xxx@s.whatsapp.net'])
// await bot.adapter.whatsapp.group.inviteCode(group.id)
// await bot.adapter.whatsapp.group.setting(group.id, 'announcement')

// ✅ Newsletter / Channels
// const channel = await bot.adapter.whatsapp.newsletter.create('Updates', { description: 'News' })
// await bot.adapter.whatsapp.newsletter.follow('xxx@newsletter')

// ✅ Community
// const community = await bot.adapter.whatsapp.community.create('Hub', 'Welcome')

// ✅ Profile
// await bot.adapter.whatsapp.profile.setName('Meu Bot')
// await bot.adapter.whatsapp.profile.setStatus('Online')

// ✅ Chat
// await bot.adapter.whatsapp.chat.pin('628xxx@s.whatsapp.net')
// await bot.adapter.whatsapp.chat.markRead('628xxx@s.whatsapp.net')
// await bot.adapter.whatsapp.chat.archive('628xxx@s.whatsapp.net')

// ✅ Contacts
// const results = await bot.adapter.whatsapp.contact.check('628xxx')
// const exists = await bot.adapter.whatsapp.contact.exists('628xxx')
// await bot.adapter.whatsapp.contact.save('628xxx', { fullName: 'João' })

// ✅ Privacy
// await bot.adapter.whatsapp.privacy.set({ lastSeen: 'contacts' })
// const settings = await bot.adapter.whatsapp.privacy.get()
// await bot.adapter.whatsapp.privacy.block('628spam@s.whatsapp.net')

// ✅ Business
// const profile = await bot.adapter.whatsapp.business.profile('628xxx@s.whatsapp.net')
// const catalog = await bot.adapter.whatsapp.business.catalog({ limit: 10 })

// ✅ Presence
// await bot.adapter.whatsapp.presence.online()
// await bot.adapter.whatsapp.presence.typing('628xxx@s.whatsapp.net', 3000)

// ✅ Broadcast
// await bot.adapter.whatsapp.broadcast(
//   ['628a@s.whatsapp.net', '628b@s.whatsapp.net'],
//   (b) => b.text('Aviso importante!'),
//   { rateLimitPerSec: 5 }
// )

// ✅ Schedule
// const job = await bot.adapter.whatsapp.scheduleAt(
//   new Date(Date.now() + 60000),
//   (b) => b.to('628xxx@s.whatsapp.net').text('Agendado!')
// )

// =========================================================================
// bot.adapter.telegram → AdapterClient (HTTP)
// =========================================================================

// ✅ HTTP client
// await bot.adapter.telegram.post('/sendMessage', { chat_id: 123, text: 'Oi' })
// await bot.adapter.telegram.get('/getMe')
// await bot.adapter.telegram.get('/getUpdates', { limit: 10 })

// =========================================================================
// START
// =========================================================================

async function main() {
  console.log('🤖 Bot initialized:', bot.name)

  // Start connects the zaileys adapter (WebSocket) and registers telegram webhooks
  await bot.start()

  console.log('✅ Bot started!')
  console.log('   WhatsApp adapter:', bot.adapter.whatsapp ? 'connected' : 'pending QR scan')
  console.log('   Telegram adapter:', bot.adapter.telegram ? 'ready' : 'not configured')

  // Keep the process alive (zaileys WebSocket keeps it running automatically)
  console.log('\n📱 Scan the QR code to connect WhatsApp')
  console.log('   (onQr callback will fire with the qrString)')
}

main().catch(console.error)
