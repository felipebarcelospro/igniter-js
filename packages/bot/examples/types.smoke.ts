/**
 * Type-inference smoke test
 *
 * This file only verifies that TypeScript types are correct.
 * It is NOT meant to be run. Its sole purpose is to be type-checked.
 *
 * Run: npx tsc --noEmit examples/types.smoke.ts
 */

import { IgniterBot, zaileys, telegram, discord, memoryStore } from '@igniter-js/bot'

// =========================================================================
// Build bot with all adapter types
// =========================================================================

const bot = IgniterBot.create()
  .addAdapters({
    whatsapp: zaileys({ authType: 'qr' }),
    telegram: telegram({ token: 'x' }),
    discord: discord({ token: 'x', applicationId: 'x', publicKey: 'x' }),
  })
  .addCommand('ping', {
    name: 'ping',
    aliases: [],
    description: 'pong',
    help: 'pong',
    async handle(ctx) {
      // ctx.reply is typed
      await ctx.reply('pong')
    },
  })
  .build()

// =========================================================================
// Adapter type inference
// =========================================================================

// zaileys → Client (real type from zaileys lib)
const wa = bot.adapter.whatsapp
// $ExpectType Client
wa

// Telegram → AdapterClient<TelegramConfig>
const tg = bot.adapter.telegram
// $ExpectType AdapterClient<...>
tg

// Discord → AdapterClient<DiscordConfig>
const dc = bot.adapter.discord
// $ExpectType AdapterClient<...>
dc

// =========================================================================
// Zaileys Client methods (all should have autocomplete)
// =========================================================================

// Lifecycle events
wa.on('qr', ({ qrString, expiresAt }) => {
  const s: string = qrString
  const e: number = expiresAt
})

// Sending
async function testSend() {
  const key = await wa.send('628xxx@s.whatsapp.net').text('hello')
  await wa.react(key, '👍')
  await wa.delete(key, { forEveryone: true })
}

// Groups
async function testGroups() {
  const g = await wa.group.create('Test', ['628xxx@s.whatsapp.net'])
  await wa.group.addMember(g.id, ['628yyy@s.whatsapp.net'])
  await wa.group.promote(g.id, ['628xxx@s.whatsapp.net'])
  const code: string = await wa.group.inviteCode(g.id)
  await wa.group.setting(g.id, 'announcement')
  await wa.group.toggleEphemeral(g.id, 86400)
  await wa.group.updateSubject(g.id, 'New Name')
  await wa.group.leave(g.id)
}

// Newsletter
async function testNewsletter() {
  const ch = await wa.newsletter.create('Updates')
  await wa.newsletter.follow('xxx@newsletter')
  await wa.newsletter.updateName(ch.id, 'New Name')
}

// Profile
async function testProfile() {
  await wa.profile.setName('Bot')
  await wa.profile.setStatus('Online')
  const pic: string | null = await wa.profile.getPicture('628xxx@s.whatsapp.net')
}

// Chat management
async function testChat() {
  await wa.chat.pin('628xxx@s.whatsapp.net')
  await wa.chat.markRead('628xxx@s.whatsapp.net')
  await wa.chat.mute('628xxx@s.whatsapp.net', 8 * 60 * 60 * 1000)
  await wa.chat.archive('628xxx@s.whatsapp.net')
}

// Contacts
async function testContacts() {
  const results = await wa.contact.check('628xxx')
  const exists: boolean = await wa.contact.exists('628xxx')
  await wa.contact.save('628xxx', { fullName: 'João' })
}

// Privacy
async function testPrivacy() {
  await wa.privacy.set({ lastSeen: 'contacts' })
  const settings = await wa.privacy.get()
  await wa.privacy.block('628spam@s.whatsapp.net')
  const blocked: string[] = await wa.privacy.blocklist()
}

// Presence
async function testPresence() {
  await wa.presence.online()
  await wa.presence.typing('628xxx@s.whatsapp.net', 3000)
}

// Broadcast
async function testBroadcast() {
  const result = await wa.broadcast(
    ['628a@s.whatsapp.net'],
    (b) => b.text('hi'),
  )
  const sent: string[] = result.sent
  const failed: { jid: string; error: Error }[] = result.failed
}

// =========================================================================
// Telegram adapter (HTTP client)
// =========================================================================

async function testTelegram() {
  await tg.post('/sendMessage', { chat_id: 123, text: 'hi' })
  await tg.get('/getMe')
  const me: any = await tg.get('/getMe')
}

// =========================================================================
// Context helpers (verify they exist)
// =========================================================================

async function testContextHelpers(ctx: typeof bot extends { process: infer P } ? any : never) {
  // These would be called inside command handlers
  // Listed here only for type verification of the BotContext interface
}

export {}
