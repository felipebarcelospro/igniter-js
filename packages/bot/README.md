# @igniter-js/bot

<div align="center">

[![NPM Version](https://img.shields.io/npm/v/@igniter-js/bot.svg)](https://www.npmjs.com/package/@igniter-js/bot)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org)

**Type-safe, multi-platform bot framework for the Igniter.js ecosystem.**

Build sophisticated chatbots for **Telegram**, **WhatsApp**, **Discord**, and custom platforms with a clean fluent API, powerful middleware system, session management, and end-to-end TypeScript inference.

[Quick Start](#-quick-start) · [Adapters](#-adapters) · [API Reference](#-api-reference) · [Examples](#-real-world-examples) · [Troubleshooting](#-troubleshooting)

</div>

> **Status:** Alpha — API is stabilizing. Breaking changes are minimized but may occur before v1.0.0.

---

## ✨ Why @igniter-js/bot?

Building chatbots across multiple platforms shouldn't mean learning a different API for each one. @igniter-js/bot gives you:

- ✅ **Unified API** — One builder, one context, one middleware pipeline. Telegram, WhatsApp, and Discord feel the same.
- ✅ **Type safety** — Arguments, session data, middleware fields and platform clients are inferred, without writing types.
- ✅ **Middleware pipeline** — Express-like middleware for auth, rate-limiting, logging, and custom policies.
- ✅ **Session support** — Stateful conversation flows with pluggable stores (Memory, Redis-ready interface).
- ✅ **Capabilities-aware** — Adapters declare what they support. The framework validates before execution.
- ✅ **Framework-ready** — Dedicated route adapters for Next.js and TanStack Start.
- ✅ **Extensible** — Build custom adapters, middlewares, plugins, and session stores.
- ✅ **AI-ready** — `ctx.replyStream()` sends an LLM answer while it is written.

---

## 📦 Installation

```bash
npm install @igniter-js/bot zod
# or
pnpm add @igniter-js/bot zod
# or
yarn add @igniter-js/bot zod
# or
bun add @igniter-js/bot zod
```

**Requirements:** Node.js >= 18, TypeScript >= 5.0, Zod 3.25+ or 4.x

### Import Paths

The package supports organized imports for better tree-shaking and code clarity:

```typescript
// Main entry — everything in one import
import { IgniterBot, telegram, memoryStore } from '@igniter-js/bot'

// Organized imports — recommended for larger projects
import { telegram, whatsapp, discord } from '@igniter-js/bot/adapters'
import { rateLimitMiddleware, authMiddleware, loggingMiddleware } from '@igniter-js/bot/middlewares'
import { analyticsPlugin } from '@igniter-js/bot/plugins'
import { memoryStore } from '@igniter-js/bot/stores'
import type { BotContext, BotCommand } from '@igniter-js/bot/types'
```

---

## 🚀 Quick Start

**1. Create the bot:**

```typescript
// lib/bot.ts
import { IgniterBot, telegram } from '@igniter-js/bot'

export const bot = IgniterBot
  .create()
  .withHandle('@mybot')
  .addAdapter('telegram', telegram({
    token: process.env.TELEGRAM_TOKEN!,
    webhook: { url: process.env.TELEGRAM_WEBHOOK_URL! }, // public HTTPS address of the route below
  }))
  .addCommand('start', {
    name: 'start',
    aliases: ['hello'],
    description: 'Greets the user',
    help: 'Use /start to begin',
    async handle(ctx) {
      await ctx.reply('👋 Welcome! I am your bot.')
    }
  })
  .build()
```

**2. Receive the messages** in any framework that uses `Request` and `Response`, such as Next.js:

```typescript
// app/api/telegram/route.ts
import { bot } from '@/lib/bot'

export const POST = bot.handle('telegram')
```

**3. Start it** once per deploy, to set the webhook and register the commands
([where to call it](#starting-and-stopping)):

```typescript
await bot.start()
```

✅ **Success check:** Your bot now responds to `/start` on Telegram.

---

## 🧱 Core Concepts

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    IgniterBotBuilder                     │
│  .create() → .withHandle() → .addAdapter() → .build()  │
└──────────────────────┬──────────────────────────────────┘
                       │ build()
                       ▼
┌─────────────────────────────────────────────────────────┐
│                      Bot Instance                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐              │
│  │ Telegram │  │ WhatsApp │  │ Discord  │  ...adapters │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘              │
│       │              │              │                    │
│       └──────────────┼──────────────┘                    │
│                      ▼                                   │
│           ┌──────────────────┐                          │
│           │ Middleware Chain │  auth → rate-limit → log │
│           └────────┬─────────┘                          │
│                    ▼                                     │
│           ┌──────────────────┐                          │
│           │ onMessage + Cmds │  /start, /help, /admin   │
│           └────────┬─────────┘                          │
│                    ▼                                     │
│           ┌──────────────────┐                          │
│           │  Session Store   │  Memory / Custom         │
│           └──────────────────┘                          │
└─────────────────────────────────────────────────────────┘
```

### Key Abstractions

| Concept | Description |
|---------|-------------|
| **Builder** | Fluent API for configuring your bot (adapters, commands, middlewares, plugins) |
| **Adapter** | Platform-specific implementation (Telegram Bot API, WhatsApp Cloud API, Discord API) |
| **Middleware** | Function `(ctx, next)` that runs before listeners and commands; it can block the message or add fields to `ctx` |
| **Command** | Named handler triggered by `/command` messages, with optional Zod validation |
| **Session** | Per-user, per-channel state persisted across messages |
| **Plugin** | Reusable package of commands, middlewares, adapters, and hooks |
| **Context** | Rich object passed through the pipeline with helpers: `ctx.reply()`, `ctx.session`, etc. |

---

## 🛠 Builder API

### Configuration

```typescript
const bot = IgniterBot
  .create()
  .withHandle('@mybot')              // Sets handle; auto-derives id='mybot', name='Mybot'
  .withId('custom-id')               // Optional: override auto-derived ID
  .withName('My Custom Bot')         // Optional: override auto-derived name
  .withLogger(console)               // Optional: structured logger (console, pino, winston)
  .withSessionStore(memoryStore())   // Optional: session storage (default: in-memory)
  .withOptions({                     // Optional: advanced configuration
    timeout: 30000,
    retries: 3,
    autoRegisterCommands: true,
    errorHandler: async (error, ctx) => {
      console.error('Bot error:', error.code, error.message)
    }
  })
```

**Handle inheritance:** When you call `.withHandle('@mybot')`, the `id` and `name` are auto-derived from the handle. Each adapter inherits the global handle but can override it per platform.

### Adding Adapters

```typescript
// Single adapter
.addAdapter('telegram', telegram({
  token: process.env.TELEGRAM_TOKEN!,
  // handle inherits from bot-level .withHandle()
}))

// Multiple adapters at once
.addAdapters({
  telegram: telegram({ token: process.env.TELEGRAM_TOKEN! }),
  whatsapp: whatsapp({ token: process.env.WHATSAPP_BOT_TOKEN!, phone: process.env.WHATSAPP_PHONE_NUMBER_ID! }),
  discord: discord({ token: process.env.DISCORD_TOKEN!, applicationId: process.env.DISCORD_APPLICATION_ID! })
})

// Override handle for a specific platform
.addAdapter('telegram', telegram({
  token: '...',
  handle: '@custom_telegram_handle'  // Platform-specific override
}))
```

### Adding Commands

```typescript
// Simple command
.addCommand('ping', {
  name: 'ping',
  aliases: ['pong'],
  description: 'Check if bot is alive',
  help: 'Use /ping to test connectivity',
  async handle(ctx) {
    await ctx.reply('🏓 Pong!')
  }
})

// Command with Zod validation — fully typed args
.addCommand('ban', {
  name: 'ban',
  aliases: [],
  description: 'Ban a user',
  help: 'Use /ban <userId> [reason]',
  args: z.object({
    userId: z.string(),
    reason: z.string().optional()
  }),
  async handle(ctx, args) {
    // args is fully typed: { userId: string; reason?: string }
    await banUser(args.userId, args.reason)
    await ctx.reply(`Banned ${args.userId}: ${args.reason || 'No reason given'}`)
  }
})

// Command with subcommands
.addCommand('config', {
  name: 'config',
  description: 'Bot configuration',
  help: 'Use /config set <key> <value> or /config get <key>',
  async handle(ctx) {
    await ctx.reply('Use /config set <key> <value> or /config get <key>')
  },
  subcommands: {
    set: {
      description: 'Change a setting',
      help: 'Use /config set <key> <value>',
      args: z.object({ key: z.string(), value: z.string() }),
      async handle(ctx, args) {
        await setConfig(args.key, args.value)
        await ctx.reply(`Set ${args.key} = ${args.value}`)
      }
    },
    get: {
      description: 'Read a setting',
      help: 'Use /config get <key>',
      args: z.object({ key: z.string() }),
      async handle(ctx, args) {
        const value = await getConfig(args.key)
        await ctx.reply(`${args.key}: ${value}`)
      }
    }
  }
})

// Bulk registration
.addCommands({
  start: startCommand,
  help: helpCommand,
  about: aboutCommand
})

// Prefixed command groups
.addCommandGroup('admin', {
  ban: banCommand,   // Registered as 'admin_ban'
  kick: kickCommand  // Registered as 'admin_kick'
})
```

**How `args` are filled:** words are assigned to the schema fields in order, and the last field receives the
rest of the message (`/ban 42 being rude` → `{ userId: '42', reason: 'being rude' }`). Numbers and booleans are
converted. If validation fails, the user receives the command's `help` text and `onError` runs. Commands without
`args` receive the words as `string[]`. On Discord, each field becomes a named slash command option.
`help` and `aliases` are optional.

### Event Handlers

```typescript
.onMessage(async (ctx) => {
  // Every message, including commands and pressed buttons
  if (ctx.message.content?.type === 'text') console.log(ctx.message.content.content)
})

.onError(async (ctx) => {
  console.error(ctx.error.code, ctx.error.message, ctx.error.cause)
})

.onStart(async () => {
  console.log('Bot is online!')
})

// Runs before every registered command
.onCommand(async (ctx) => {
  console.log('Command:', ctx.message.content.command)
})
```

**Failures:** an exception in a middleware, listener or command reaches `onError` (or `errorHandler`) as a
`BotError`, with the original in `error.cause`. Without either of them, `bot.handle()` rejects, so the platform
sends the message again. Repeated deliveries of a message already handled are ignored (per process).

### Building

```typescript
const bot = IgniterBot
  .create()
  // ... configuration ...
  .build()  // Returns a Bot instance
```

### Starting and Stopping

`bot.start()` sets the Telegram webhook, registers the commands and connects Zaileys. Call it when a long-running
server starts, in `instrumentation.ts` on Next.js, or in a script after each deploy on serverless platforms. Do not call
it on every request.

`bot.stop()` closes the connections. Call it before the process ends:

```typescript
process.once('SIGTERM', async () => {
  await bot.stop()
  process.exit(0)
})
```

### Type Inference

Each call teaches the next ones, so add the session store, middlewares and plugins **before** the handlers that use them:

```typescript
const bot = IgniterBot
  .create()
  .withHandle('@mybot')
  .withSessionStore(memoryStore<{ step: 'name' | 'done' }>())
  .addAdapter('telegram', telegram())
  .addMiddleware(async () => ({ user: { id: '1', plan: 'pro' } }))
  .addCommand('remind', {
    name: 'remind',
    description: 'Create a reminder',
    args: z.object({ minutes: z.number(), text: z.string() }),
    async handle(ctx, { minutes, text }) {
      minutes               // number, from args
      ctx.user.plan         // string, from the middleware
      ctx.session.data.step // 'name' | 'done' | undefined, from the store
    },
  })
  .build()

bot.handle('telegram') // only registered adapters are accepted
bot.adapter.telegram   // client of the platform
```

Keep the calls chained: `addCommand()` returns a new builder, so the command is lost if you ignore what it returns.

---

## 🌐 Adapters

### Telegram

Telegram Bot API adapter. Messages arrive by webhook, so set `webhook.url`; without it, the bot only sends messages.

```typescript
import { telegram } from '@igniter-js/bot/adapters'

// Reads TELEGRAM_TOKEN, TELEGRAM_WEBHOOK_URL and TELEGRAM_WEBHOOK_SECRET
telegram()

// With webhook
telegram({
  token: 'your_bot_token',
  webhook: {
    url: 'https://example.com/api/telegram',
    secret: 'webhook_secret_token'
  }
})

// Override handle
telegram({
  token: 'your_bot_token',
  handle: 'support' // Extra word that mentions the bot in groups; its real @username always works
})
```

**Capabilities:**
- ✅ Text, images, videos, audio, documents, stickers
- ✅ Locations, named places, contacts, polls and quizzes (`correctOptionId`)
- ✅ Inline buttons (`url`, `callback`, `copy`, `share`), menus and quick replies
- ✅ Forum topics: replies stay in the topic of the message
- ✅ Edit and delete messages
- ✅ Webhooks (no long polling)
- ✅ Slash commands (including `/command@your_bot` in groups)
- ✅ Live streaming previews with `ctx.replyStream()` (private chats)
- **Limits:** 4,096 chars, 50 MB files, 8 buttons per message

### WhatsApp (Cloud API)

WhatsApp Cloud API adapter (Meta Business):

```typescript
import { whatsapp } from '@igniter-js/bot/adapters'

// Reads WHATSAPP_BOT_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET
whatsapp()

// Override handle (WhatsApp uses keywords, not @handles)
whatsapp({
  token: 'your_token',
  phone: 'phone_number_id',
  handle: 'custom_keyword'
})

// Production: answer Meta's webhook verification and reject forged webhooks
whatsapp({
  token: 'your_token',
  phone: 'phone_number_id',
  verifyToken: 'the_token_typed_in_the_meta_dashboard', // or WHATSAPP_VERIFY_TOKEN
  appSecret: 'your_meta_app_secret',                    // or WHATSAPP_APP_SECRET
})
```

Expose the same route for `GET` (verification) and `POST` (messages).

**Capabilities:**
- ✅ Text, images, videos, audio, voice, documents, stickers (files are uploaded automatically)
- ✅ Locations, contacts
- ✅ Interactive buttons, lists (4 to 10 options) and a link button; replies arrive as `callback` content
- ✅ Message reactions
- ❌ No edit/delete via API
- **Limits:** 4,096 chars, 100 MB files, 10 options per message

**User identity:** people who adopt a WhatsApp username can hide their phone number. In that case
`ctx.message.author.id` and `ctx.channel.id` contain Meta's business-scoped user ID (e.g. `US.1349...`)
instead of the phone, and replies are addressed to it automatically. Don't assume these IDs are phone
numbers; the same person may also get a new session if their phone stops being shared.

**Typing indicator:** `ctx.sendTyping()` also marks the inbound message as read (Cloud API behavior).

### WhatsApp (Zaileys — Baileys-based)

A **non-webhook** adapter using [zaileys](https://github.com/zeative/zaileys), a type-safe
Baileys wrapper. Connects via persistent WebSocket — no Meta Business account required.
Works with personal WhatsApp numbers. It is unofficial: Meta does not support it and may block the number.
It needs a long-running server.

```bash
npm install zaileys
```

```typescript
import { zaileys } from '@igniter-js/bot/adapters'

zaileys({
  authType: 'qr',              // 'qr' (default) | 'pairing'
  sessionId: 'my-bot',         // Unique per phone number
  phoneNumber: '628123456789', // E.164, required for pairing auth
  ignoreMe: true,              // Drop own messages (default: true)
  qrTerminal: true,            // Print QR to terminal (default: true)
  onStatus: ({ status, reason, willReconnect }) => console.log(status, reason, willReconnect),
  statusLog: true,             // Show connection status (default: true)
  handle: 'mybot',             // Bot keyword for group mentions
})
```

**Configuration options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `authType` | `'qr' \| 'pairing'` | `'qr'` | Login method: QR code scan or pairing code |
| `phoneNumber` | `string` | — | Phone in E.164 (digits only, with country code). Required for pairing |
| `sessionId` | `string` | `'igniter-bot'` | Auth persistence key. Unique per phone number |
| `ignoreMe` | `boolean` | `true` | Drop messages from your own account |
| `qrTerminal` | `boolean` | `true` | Print QR to terminal (set `false` for headless/remote) |
| `statusLog` | `boolean` | `true` | Print human-readable connection status lines |
| `handle` | `string` | — | Bot keyword for mention detection in groups |
| `auth` | store or `() => store` | files | Where the login is kept: any zaileys auth store |
| `onStatus` | `(status) => void` | — | Called when the connection changes, with `{ status, reason, willReconnect }` |
| `onQr` | `(qrString, expiresAt) => void` | — | Called with each QR code, to show it in your own page |
| `onPairingCode` | `(code, expiresAt) => void` | — | Called with the pairing code |
| `debug` | `boolean` | `false` | Enable zaileys debug logging (`ZAILEYS_DEBUG=1`) |

**Authentication flow:**
1. Start your bot → a QR code prints in the terminal (or `pairing-code` event fires).
2. Open **WhatsApp → Linked Devices → Link a Device** and scan the QR.
3. Session persists in `./.zaileys/auth/<sessionId>/` — no re-scan on restart.
   To keep it elsewhere, pass a zaileys store in `auth`:

```typescript
zaileys({
  sessionId: 'my-bot',
  // Runs on every bot.start()
  auth: async () => {
    const { FileAuthStore } = await import('zaileys')
    return new FileAuthStore({ basePath: '/data/whatsapp/my-bot' })
  },
  // 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'auth-exhausted'
  onStatus: ({ status }) => saveStatus('my-bot', status),
})
```

**Capabilities:**
- ✅ Text, images, videos, audio (voice notes), documents, stickers
- ✅ Locations, contacts, polls
- ✅ Interactive messages (buttons, lists, carousels, templates)
- ✅ Rich Messages (AIRich markdown via zaileys `{ rich: true }`)
- ✅ Edit text messages, delete messages for everyone
- ✅ Emoji reactions
- ✅ Group chat support
- ✅ WhatsApp newsletters/channels
- ✅ QR code and pairing-code authentication
- ✅ Auto-reconnect with exponential backoff
- ❌ No webhooks — uses persistent WebSocket (no `bot.handle()` needed)
- **Limits:** 65,536 chars, 100 MB files, 10 buttons per message

**Requires** `zaileys` 4.18 or newer.

**Typing indicator:** `ctx.sendTyping()` stays visible until the bot sends a message to that chat
(up to 2 minutes), so call it once before slow work such as an AI response. If the bot decides not to answer, end it with
`ctx.stopTyping?.()`, or `bot.stopTyping({ provider, channel })` from a background job. The bot stays offline to keep
push notifications working on the phone; call `bot.adapter.<name>.presence.online()` if you want it online.

**Shutdown:** `await bot.stop()` closes the connection and keeps the saved login.

**Multi-bot support:** Create multiple adapter instances with different `sessionId` values.
Each instance connects to a different WhatsApp number.

```typescript
const bot = IgniterBot.create()
  .withHandle('mybot')
  .addAdapters({
    support: zaileys({ sessionId: 'support-desk', authType: 'qr' }),
    sales: zaileys({ sessionId: 'sales-team', authType: 'pairing', phoneNumber: '628987654321' }),
  })
  .build()

await bot.start()
```

### Discord

Discord Interactions API adapter with slash commands:

```typescript
import { discord } from '@igniter-js/bot/adapters'

// Reads DISCORD_TOKEN, DISCORD_APPLICATION_ID and DISCORD_PUBLIC_KEY
discord()

discord({
  token: 'your_token',
  applicationId: 'your_app_id',
  publicKey: 'your_public_key'  // Required by Discord: unsigned or forged requests get a 401
})
```

**Capabilities:**
- ✅ Text, images, videos, audio, documents
- ✅ Interactive buttons and message components
- ✅ Edit and delete messages
- ✅ Slash commands (APPLICATION_COMMAND)
- ✅ Message components (MESSAGE_COMPONENT — button clicks)
- ✅ Ed25519 signature verification
- ✅ Polls and reactions (custom emojis as `name:id`)
- ❌ No stickers, location or contact in this adapter
- **Limits:** 2,000 chars (longer texts are split), 20 MB files, 5 buttons per row

`bot.start()` creates or updates the bot's slash commands and leaves the application's other commands alone. A command
you remove from the bot therefore stays on Discord until you delete it. Use `registerCommands` to change this:

| `registerCommands` | On `bot.start()` |
|--------------------|------------------|
| `true` (default) | Creates or updates only the bot's commands |
| `'replace'` | Also **deletes every other global command** of the application |
| `false` | Does not register commands |

It overrides `autoRegisterCommands` for this adapter. Telegram accepts `true` and `false`.

### Raw Client Access

Every adapter exposes its raw platform client via `bot.adapter.<name>` with full
type inference. Use this for any platform-specific functionality beyond messaging:

```typescript
// WhatsApp (Zaileys) — the complete zaileys Client
bot.adapter.whatsapp.on('qr', ({ qrString }) => { /* send to frontend */ })
await bot.adapter.whatsapp.group.create('My Group', ['628xxx@s.whatsapp.net'])
await bot.adapter.whatsapp.newsletter.create('Channel')
await bot.adapter.whatsapp.profile.setStatus('Online via Igniter.js')
await bot.adapter.whatsapp.broadcast(recipients, (b) => b.text('Hi!'))

// Telegram — HTTP client for direct Bot API calls
await bot.adapter.telegram.post('/sendMessage', { chat_id: 123, text: 'Hi' })
const me = await bot.adapter.telegram.get<{ username: string }>('/getMe') // without a type, it is `any`
```

### Creating Custom Adapters

```typescript
import { Bot } from '@igniter-js/bot'
import { z } from 'zod'

const myAdapter = Bot.adapter({
  name: 'my-platform',
  parameters: z.object({
    token: z.string(),
    handle: z.string().optional(),
  }),
  capabilities: {
    content: {
      text: true, image: false, video: false, audio: false,
      document: false, sticker: false, location: false,
      contact: false, poll: false, interactive: false,
    },
    actions: { edit: false, delete: false, react: false, pin: false, thread: false },
    features: { webhooks: true, longPolling: false, commands: false,
      mentions: false, groups: false, channels: false, users: false, files: false },
    limits: { maxMessageLength: 2000, maxFileSize: 5 * 1024 * 1024, maxButtonsPerMessage: 0 },
  },
  async init({ logger }) {
    logger?.info?.('Adapter initialized')
  },
  async handle({ request }) {
    const body = await request.json()
    return {
      deliveryId: body.messageId, // repeated deliveries are ignored
      event: 'message',
      provider: 'my-platform',
      channel: { id: body.channelId, name: body.channelId, isGroup: false },
      message: {
        id: body.messageId,
        content: { type: 'text', content: body.text, raw: body.text },
        author: { id: body.userId, name: body.userName, username: body.username },
        isMentioned: true,
      },
    }
  },
  // Return the ID of the sent message
  async sendText({ channel, text, config }) {
    const response = await fetch('https://api.example.com/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, text }),
    })
    return (await response.json()).id
  },
})
```

---

## ⚙️ Middlewares

### Rate Limiting

```typescript
import { rateLimitMiddleware, rateLimitPresets } from '@igniter-js/bot/middlewares'

// Custom configuration
.addMiddleware(rateLimitMiddleware({
  maxRequests: 10,
  windowMs: 60000,  // 1 minute
  message: 'Too many requests. Please try again later.',
  skip: (ctx) => isAdmin(ctx.message.author.id)
}))

// Pre-built presets
.addMiddleware(rateLimitPresets.strict())     // 5 req/min
.addMiddleware(rateLimitPresets.moderate())   // 10 req/min
.addMiddleware(rateLimitPresets.lenient())    // 20 req/min
.addMiddleware(rateLimitPresets.perCommand()) // 3 req/10s per command
```

### Authentication

```typescript
import { authMiddleware, authPresets, roleMiddleware } from '@igniter-js/bot/middlewares'

// Whitelist specific users
.addMiddleware(authMiddleware({
  allowedUsers: ['user123', 'user456'],
  unauthorizedMessage: 'You are not authorized to use this bot.'
}))

// Pre-built presets
.addMiddleware(authPresets.adminsOnly(['admin1', 'admin2']))
.addMiddleware(authPresets.privateOnly())     // No groups
.addMiddleware(authPresets.groupsOnly())      // Only groups
.addMiddleware(authPresets.whitelist(['user1', 'user2']))
.addMiddleware(authPresets.blacklist(['blocked1']))

// Role-based authorization
.addMiddleware(roleMiddleware({
  getRoles: async (userId) => {
    const user = await database.users.findById(userId)
    return user.roles  // e.g., ['admin', 'moderator']
  },
  requiredRoles: ['admin', 'moderator'],
  unauthorizedMessage: 'You need admin or moderator role.'
}))
```

### Logging

```typescript
import { loggingMiddleware, loggingPresets, commandLoggingMiddleware } from '@igniter-js/bot/middlewares'

// Standard logging
.addMiddleware(loggingMiddleware({
  logMessages: true,
  logCommands: true,
  logErrors: true,
  logMetrics: true,
  includeUserInfo: true,
  includeContent: false,  // Don't log PII
}))

// Pre-built presets
.addMiddleware(loggingPresets.minimal())     // Only errors
.addMiddleware(loggingPresets.standard())    // Messages, commands, errors
.addMiddleware(loggingPresets.verbose())     // Everything + metrics + content
.addMiddleware(loggingPresets.debug())       // JSON-formatted for troubleshooting
.addMiddleware(loggingPresets.production())  // Standard without user info

// Command-specific logging
.addMiddleware(commandLoggingMiddleware({
  logger: pinoLogger,
  includeParams: true
}))
```

### Custom Middleware

- Return **without** calling `next()` to stop: no other middleware, listener or command runs.
- Return an object to add its fields to `ctx`, with or without calling `next()`.
- Listeners and commands run after the whole chain, so `await next()` does not wait for them. Use
  `ctx.onFinish((error) => ...)` to run code after they finish, e.g. to measure time.

```typescript
import type { BotContext, Middleware } from '@igniter-js/bot'

const translationMiddleware: Middleware<BotContext, { lang: 'pt' | 'en' }> = async (ctx) => {
  return { lang: ctx.message.author.id.startsWith('BR') ? 'pt' : 'en' }
}

// ctx.lang is typed in the handlers added after it
.addMiddleware(translationMiddleware)
```

Commands and `onMessage` always run after the whole chain, so they get every field. In two places the fields are typed as optional, because they may be missing:

- A later middleware, when the previous one calls `next()` before returning. Return without calling `next()` to make the field available to it, and read it with `ctx.lang ?? 'en'`.
- `onError`, when the error happened before the field was added.

---

## 🔌 Plugins

Plugins package commands, middlewares, adapters, and hooks into reusable modules:

```typescript
import { analyticsPlugin } from '@igniter-js/bot/plugins'

.usePlugin(analyticsPlugin({
  trackEvent: async (event, properties) => {
    await analyticsService.track(event, properties)
  },
  trackMessages: true,
  trackCommands: true,
  trackErrors: true,
  includeUserInfo: false,
}))
```

The analytics plugin automatically registers a `/stats` command showing message count, command count, error count, and unique users.

### Creating Custom Plugins

```typescript
import type { BotPlugin } from '@igniter-js/bot'

const welcomePlugin = {
  name: 'welcome',
  version: '1.0.0',
  description: 'Sends welcome message to new members',

  middlewares: [
    async (ctx, next) => {
      if (ctx.event === 'message' && ctx.channel.isGroup) {
        console.log(`New message in group ${ctx.channel.name}`)
      }
      await next()
    }
  ],

  commands: {
    welcome: {
      name: 'welcome',
      aliases: [],
      description: 'Set welcome message',
      help: 'Use /welcome <message>',
      args: z.object({ message: z.string() }),
      async handle(ctx, args) {
        await saveWelcomeMessage(ctx.channel.id, args.message)
        await ctx.reply('Welcome message set!')
      }
    }
  },

  hooks: {
    onStart: async () => console.log('Welcome plugin ready'),
  }
} satisfies BotPlugin
```

```typescript
.usePlugin(welcomePlugin)
```

Use `satisfies BotPlugin` instead of `: BotPlugin`, so the bot learns the types of its adapters, commands and `ctx` fields.

---

## 💬 Context Helpers

The `BotContext` includes convenient helper methods for common operations:

```typescript
// Simple text reply (auto-detects Rich Messages when content has headings/tables/etc)
await ctx.reply('Hello!')

// Rich Message reply (headings, tables, media blocks, 32K chars).
// WhatsApp Cloud API and Discord receive it as regular text.
await ctx.replyRich(`# Sales Report Q2

| Month  | Revenue |
|--------|---------|
| Jan    | $42K    |
| Feb    | $58K    |
`)

// Rich Message with options
await ctx.replyRich('# Report', { isRtl: false, skipEntityDetection: true })

// Reply while the text is being generated (e.g. an LLM). Telegram private chats show it live;
// other chats show "typing". Returns the full text.
const answer = await ctx.replyStream(textStream) // any AsyncIterable<string>

// Reply with interactive buttons
await ctx.replyWithButtons('Choose an option:', [
  { id: '1', label: 'Option A', action: 'callback', data: 'opt_a' },
  { id: '2', label: 'Option B', action: 'callback', data: 'opt_b' },
  { id: '3', label: 'Website', action: 'url', data: 'https://example.com' },
])

// Rows control the layout; `style` colors the button on Telegram and Discord
await ctx.replyWithButtons('Delete it?', [
  [{ id: 'yes', label: 'Delete', action: 'callback', style: 'danger' }, { id: 'no', label: 'Keep', action: 'callback' }],
  [{ id: 'code', label: 'Copy code', action: 'copy', data: 'ABC-123' }],
])

// Reply with image
await ctx.replyWithImage('https://example.com/photo.jpg', 'Check this out!')

// Reply with document
await ctx.replyWithDocument(fileObject, 'Important document')

// React to a message with emoji
await ctx.react?.('👍')             // reacts to current message
await ctx.react?.('❤️', 'msg-456')  // reacts to specific message

// Every reply returns the ID of the sent message, ready to be edited (if the adapter supports it)
const id = await ctx.reply('Working on it...')
if (id) await ctx.editMessage?.(id, { type: 'text', content: 'Done!' })

// Delete a message
if (id) await ctx.deleteMessage?.(id)

// Show typing indicator
await ctx.sendTyping?.()

// End it without sending a message (replies already end it)
await ctx.stopTyping?.()
```

**Pressed buttons** arrive as a message with `callback` content on every platform. `content.data` holds the
button's `data`, or its `id` when it has none:

```typescript
.onMessage(async (ctx) => {
  const { content, replyTo } = ctx.message
  if (content?.type === 'callback' && content.data === 'opt_a') await ctx.reply('You chose A')
  if (replyTo) console.log('Quoted message:', replyTo.id, replyTo.text)
})
```

On Zaileys, a button named after a command runs that command instead.

**Formatting:** write standard Markdown. It is converted to each platform's format, and long texts are split
without breaking code blocks. Use `{ autoFormat: false }` to send the text untouched.

### Session Helpers

Give the store a type to get `ctx.session.data` typed in the handlers added after it. Its fields are optional,
because a new session starts empty:

```typescript
IgniterBot.create().withSessionStore(memoryStore<{ step: 'name' | 'email'; name: string }>())
```

```typescript
// Read
const step = ctx.session.data.step

// Merge and save
await ctx.session.update({ step: 'email' })

// Or change it and save yourself
ctx.session.data.step = 'email'
await ctx.session.save()

// Delete session
await ctx.session.delete()
```

---

## 🔍 Capabilities System

Adapters declare their capabilities. Check support before using features:

```typescript
.addCommand('sendphoto', {
  name: 'sendphoto',
  description: 'Send a photo',
  async handle(ctx) {
    const adapter = ctx.bot.getAdapter(ctx.provider)

    if (!adapter?.capabilities.content.image) {
      await ctx.reply('❌ This platform does not support images.')
      return
    }

    await ctx.replyWithImage('https://example.com/photo.jpg')
  }
})
```

**Capability categories:**
- **content** — `text`, `rich`, `image`, `video`, `audio`, `voice`, `document`, `sticker`, `location`, `contact`, `poll`, `interactive`
- **actions** — `edit`, `delete`, `react`, `pin`, `thread`, `streaming`
- **features** — `webhooks`, `longPolling`, `commands`, `mentions`, `groups`, `channels`, `users`, `files`
- **limits** — `maxMessageLength`, `maxFileSize`, `maxButtonsPerMessage`

---

## 🏗 Framework Integration

### Next.js (App Router)

```typescript
// app/api/bots/[botId]/[adapter]/route.ts
import { nextRouteHandlerAdapter } from '@igniter-js/bot/adapters/nextjs'

const handlers = nextRouteHandlerAdapter({
  'my-bot': bot,
})

export const GET = handlers.GET
export const POST = handlers.POST
```

**Route pattern:** `/api/bots/my-bot/telegram`

### TanStack Start

```typescript
// src/routes/api/bots/$botId/$adapter.ts
import { createFileRoute } from '@tanstack/react-router'
import { tanstackStartRouteHandlerAdapter } from '@igniter-js/bot/adapters/tanstack-start'

export const Route = createFileRoute('/api/bots/$botId/$adapter')({
  server: { handlers: tanstackStartRouteHandlerAdapter({ 'my-bot': bot }) },
})
```

### Hono

```typescript
app.all('/api/telegram', (c) => bot.handle('telegram')(c.req.raw))
```

### Express

Discord and WhatsApp sign the exact bytes of the request, so keep the raw body:

```typescript
app.all('/api/:adapter', express.raw({ type: '*/*' }), async (req, res) => {
  const adapter = req.params.adapter as keyof typeof bot.adapter // unknown names receive a 404
  const response = await bot.handle(adapter)(
    new Request(`${req.protocol}://${req.get('host')}${req.originalUrl}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: req.method === 'POST' ? req.body : undefined,
    }),
  )
  res.status(response.status).send(await response.text())
})
```

See the [guide](https://igniterjs.com/docs/bots/framework-integration) for Fastify, Bun and Node.js.

---

## 🧪 Testing

### Testing Commands

```typescript
import { it, expect, vi } from 'vitest'
import { Bot } from '@igniter-js/bot'

// Only the parts your handlers use
function createMockContext(overrides: Record<string, unknown> = {}) {
  return {
    event: 'message',
    provider: 'telegram',
    channel: { id: 'ch1', name: 'test-chat', isGroup: false },
    message: {
      id: 'msg1',
      content: { type: 'command', command: 'start', params: [], raw: '/start' },
      author: { id: 'u1', name: 'Tester', username: 'tester' },
      isMentioned: false,
    },
    session: { data: {}, save: vi.fn(), delete: vi.fn(), update: vi.fn() },
    reply: vi.fn(),
    ...overrides,
  } as any
}

const startCommand = Bot.command({
  name: 'start',
  description: 'Start',
  handle: (ctx) => ctx.reply('Welcome!'),
})

it('start command replies with welcome', async () => {
  const ctx = createMockContext()
  await startCommand.handle(ctx, [])
  expect(ctx.reply).toHaveBeenCalledWith('Welcome!')
})
```

### Testing Middlewares

```typescript
it('rate limit blocks after max requests', async () => {
  const middleware = rateLimitMiddleware({
    maxRequests: 1,
    windowMs: 60000,
  })

  const ctx = createMockContext()
  ctx.reply = vi.fn()

  await middleware(ctx, vi.fn())  // First request passes
  await middleware(ctx, vi.fn())  // Second is blocked

  expect(ctx.reply).toHaveBeenCalledWith(
    expect.stringContaining('Rate limit')
  )
})
```

### Testing Adapters

```typescript
it('telegram adapter has correct capabilities', () => {
  const adapter = telegram({ token: 'test' })
  expect(adapter.name).toBe('telegram')
  expect(adapter.capabilities.content.text).toBe(true)
  expect(adapter.capabilities.content.image).toBe(true)
  expect(adapter.capabilities.limits.maxMessageLength).toBe(4096)
})
```

---

## 🌍 Real-World Examples

### 1. Multi-Platform Customer Support Bot

```typescript
const supportBot = IgniterBot
  .create()
  .withHandle('@support_bot')
  .addAdapters({
    telegram: telegram({ token: process.env.TELEGRAM_TOKEN! }),
    whatsapp: whatsapp({ token: process.env.WHATSAPP_BOT_TOKEN!, phone: process.env.WHATSAPP_PHONE_NUMBER_ID! }),
  })
  .withSessionStore(memoryStore({ cleanupIntervalMs: 300000 }))
  .addMiddleware(loggingPresets.production())
  .addCommand('help', {
    name: 'help',
    aliases: ['support', 'faq'],
    description: 'Get help',
    help: 'Use /help for assistance',
    async handle(ctx) {
      await ctx.replyWithButtons('How can I help you?', [
        { id: 'order', label: '📦 Order Status', action: 'callback', data: 'help:order' },
        { id: 'refund', label: '💰 Refund', action: 'callback', data: 'help:refund' },
        { id: 'agent', label: '👤 Talk to Agent', action: 'callback', data: 'help:agent' },
      ])
    }
  })
  .build()
```

### 2. E-commerce Bot with Cart

```typescript
type Product = { id: string; name: string; price: number }

const shopBot = IgniterBot
  .create()
  .withHandle('@shop_bot')
  .addAdapter('telegram', telegram({ token: process.env.TELEGRAM_TOKEN! }))
  .withSessionStore(memoryStore<{ cart: Product[] }>())
  .addMiddleware(rateLimitMiddleware({ maxRequests: 20, windowMs: 60000 }))
  .addCommand('catalog', {
    name: 'catalog',
    description: 'Browse products',
    help: 'Use /catalog to see products',
    async handle(ctx) {
      const products: Product[] = await getProducts()
      await ctx.replyWithButtons('🛍 Our Products:', products.map(p => ({
        id: p.id,
        label: `${p.name} — $${p.price}`,
        action: 'callback',
        data: `product:${p.id}`
      })))
    }
  })
  // Pressed buttons arrive here
  .onMessage(async (ctx) => {
    const { content } = ctx.message
    if (content?.type !== 'callback' || !content.data.startsWith('product:')) return

    const product: Product = await getProduct(content.data.slice('product:'.length))
    await ctx.session.update({ cart: [...(ctx.session.data.cart ?? []), product] })
    await ctx.reply(`Added ${product.name}. Use /cart to see your cart.`)
  })
  .addCommand('cart', {
    name: 'cart',
    description: 'View your cart',
    help: 'Use /cart to see items',
    async handle(ctx) {
      const cart = ctx.session.data.cart ?? []
      if (cart.length === 0) {
        await ctx.reply('Your cart is empty.')
        return
      }
      const total = cart.reduce((sum, item) => sum + item.price, 0)
      await ctx.reply(
        `🛒 Cart (${cart.length} items):\n${cart.map((item) => `- ${item.name}: $${item.price}`).join('\n')}\n\nTotal: $${total}`
      )
    }
  })
  .addCommand('checkout', {
    name: 'checkout',
    description: 'Complete your order',
    help: 'Use /checkout to pay',
    async handle(ctx) {
      const cart = ctx.session.data.cart ?? []
      if (cart.length === 0) {
        await ctx.reply('Nothing to checkout!')
        return
      }
      const orderId = await createOrder(ctx.message.author.id, cart)
      ctx.session.data.cart = []
      await ctx.session.save()
      await ctx.reply(`✅ Order #${orderId} placed! Total: $${cart.reduce((sum, item) => sum + item.price, 0)}`)
    }
  })
  .build()
```

### 3. Moderation Bot

```typescript
const modBot = IgniterBot
  .create()
  .withHandle('@mod_bot')
  .addAdapter('discord', discord({
    token: process.env.DISCORD_TOKEN!,
    applicationId: process.env.DISCORD_APPLICATION_ID!,
    publicKey: process.env.DISCORD_PUBLIC_KEY!,
  }))
  .addMiddleware(authMiddleware({
    checkFn: async (ctx) => {
      const roles = await getDiscordRoles(ctx.message.author.id)
      return roles.includes('moderator') || roles.includes('admin')
    },
    unauthorizedMessage: 'This command is for moderators only.'
  }))
  .addCommand('warn', {
    name: 'warn',
    description: 'Warn a user',
    help: 'Use /warn <user> <reason>',
    args: z.object({ userId: z.string(), reason: z.string() }),
    async handle(ctx, args) {
      await addWarning(args.userId, args.reason, ctx.message.author.id)
      await ctx.reply(`⚠️ ${args.userId} warned: ${args.reason}`)
    }
  })
  .addCommand('clear', {
    name: 'clear',
    description: 'Clear recent messages',
    help: 'Use /clear <count>',
    args: z.object({ count: z.number().min(1).max(100) }),
    async handle(ctx, args) {
      await clearMessages(ctx.channel.id, args.count)
      await ctx.reply(`🧹 Cleared ${args.count} messages.`)
    }
  })
  .build()
```

### 4. Survey / Feedback Bot

```typescript
const surveyBot = IgniterBot
  .create()
  .withHandle('@survey_bot')
  .addAdapter('whatsapp', whatsapp({
    token: process.env.WHATSAPP_BOT_TOKEN!,
    phone: process.env.WHATSAPP_PHONE_NUMBER_ID!,
  }))
  .withSessionStore(memoryStore<{ step: 'rating' | 'feedback'; rating: number }>())
  .addCommand('survey', {
    name: 'survey',
    description: 'Start a survey',
    async handle(ctx) {
      await ctx.session.update({ step: 'rating' })
      await ctx.reply('Q1: How satisfied are you? (1-5)')
    }
  })
  // Answers are regular messages, so they arrive here
  .onMessage(async (ctx) => {
    const { content } = ctx.message
    if (content?.type !== 'text') return

    if (ctx.session.data.step === 'rating') {
      const rating = Number(content.content)
      if (!(rating >= 1 && rating <= 5)) {
        await ctx.reply('Please enter a number between 1 and 5.')
        return
      }
      await ctx.session.update({ step: 'feedback', rating })
      await ctx.reply('Q2: What can we improve?')
    } else if (ctx.session.data.step === 'feedback') {
      await saveSurveyResponse(ctx.message.author.id, {
        rating: ctx.session.data.rating,
        feedback: content.content,
      })
      await ctx.session.delete()
      await ctx.reply('Thank you for your feedback! 🎉')
    }
  })
  .build()
```

### 5. Notifications Bot with Broadcast

```typescript
const notifyBot = IgniterBot
  .create()
  .withHandle('@notify_bot')
  .addAdapters({
    telegram: telegram({ token: process.env.TELEGRAM_TOKEN! }),
    whatsapp: whatsapp({ token: process.env.WHATSAPP_BOT_TOKEN!, phone: process.env.WHATSAPP_PHONE_NUMBER_ID! }),
    discord: discord({ token: process.env.DISCORD_TOKEN!, applicationId: process.env.DISCORD_APPLICATION_ID! }),
  })
  .addMiddleware(authPresets.adminsOnly([process.env.ADMIN_ID!]))
  .addCommand('broadcast', {
    name: 'broadcast',
    description: 'Send a message to every subscriber',
    help: 'Use /broadcast <message>',
    args: z.object({ message: z.string().min(1) }),
    async handle(ctx, args) {
      // Save ctx.provider and ctx.channel.id when someone subscribes: IDs are different on each platform
      const subscribers = await getSubscribers()
      const results = await Promise.allSettled(
        subscribers.map(({ provider, channel }) =>
          ctx.bot.send({ provider, channel, content: { type: 'text', content: `📢 ${args.message}` } }),
        ),
      )

      const sent = results.filter((result) => result.status === 'fulfilled').length
      await ctx.reply(`Sent to ${sent} of ${subscribers.length} subscribers.`)
    }
  })
  .build()
```

---

## 📚 API Reference

### IgniterBotBuilder Methods

| Method | Signature | Description |
|--------|-----------|-------------|
| `create()` | `static create(): IgniterBotBuilder` | Create a new builder instance |
| `withHandle(handle)` | `(handle: string): this` | Set bot handle; auto-derives id and name |
| `withId(id)` | `(id: string): this` | Override auto-derived ID |
| `withName(name)` | `(name: string): this` | Override auto-derived name |
| `withLogger(logger)` | `(logger: BotLogger): this` | Configure structured logger |
| `withSessionStore(store)` | `(store: BotSessionStore): this` | Configure session storage |
| `withOptions(options)` | `(options: BotOptions): this` | Set timeouts, retries, error handler |
| `addAdapter(key, adapter)` | `(key: K, adapter: A): Builder<A, ...>` | Add single platform adapter |
| `addAdapters(adapters)` | `(adapters: A): Builder<A, ...>` | Add multiple adapters at once |
| `addCommand(name, cmd)` | `(name: K, cmd: C): Builder<..., C, ...>` | Register a command |
| `addCommands(commands)` | `(commands: C): Builder<..., C, ...>` | Register multiple commands |
| `addCommandGroup(prefix, cmds)` | `(prefix: string, cmds: C): Builder<..., prefixed, ...>` | Register prefixed commands |
| `addMiddleware(mw)` | `(mw: Middleware): Builder<..., ..., extended>` | Add to pipeline |
| `addMiddlewares(mws)` | `(mws: Middleware[]): Builder<..., ..., extended>` | Add multiple middlewares |
| `usePlugin(plugin)` | `(plugin: P): Builder<extended>` | Load a plugin. Declare it with `satisfies BotPlugin` to keep its types |
| `onMessage(handler)` | `(handler: BotEventHandler): this` | Message event listener |
| `onError(handler)` | `(handler: BotErrorHandler): this` | Error event listener |
| `onCommand(handler)` | `(handler: BotEventHandler): this` | Command event listener |
| `onStart(handler)` | `(handler: BotStartHandler): this` | Start lifecycle hook |
| `build()` | `(): Bot` | Create the bot instance |

### Bot Instance Methods

| Method | Signature | Description |
|--------|-----------|-------------|
| `start()` | `(): Promise<void>` | Initialize all adapters |
| `adapter` | `{ [key]: Client }` | Access raw platform clients (typed) |
| `stop()` | `(): Promise<void>` | Run plugin `onStop` hooks and close connections |
| `handle(key)` | `(key: registered adapter): (req: Request) => Promise<Response>` | Create HTTP handler for a provider |
| `send(params)` | `(params: BotSendParams): Promise<string \| undefined>` | Send a message and get its ID |
| `stopTyping(params)` | `({ provider, channel }): Promise<void>` | End a typing indicator without sending a message |
| `registerAdapter(key, adapter)` | `(key: K, adapter: A): Bot<extended>` | Add adapter at runtime. Use the returned bot to keep its types |
| `registerCommand(name, cmd)` | `(name: string, cmd: BotCommand): this` | Add command at runtime |
| `use(middleware)` | `(middleware: Middleware): this` | Add middleware at runtime |
| `on(event, callback)` | `(event: BotEvent, callback): void` | Subscribe to event |
| `emit(event, ctx)` | `(event: BotEvent, ctx: BotContext): Promise<void>` | Manually emit event |
| `onPreProcess(hook)` | `(hook: (ctx) => void): this` | Hook before middleware pipeline |
| `onPostProcess(hook)` | `(hook: (ctx) => void): this` | Hook after successful processing |

### Static Factory Methods (Bot)

| Method | Signature | Description |
|--------|-----------|-------------|
| `Bot.adapter(def)` | `(def: AdapterDefinition): (config?) => IBotAdapter` | Create an adapter factory |
| `Bot.command(cmd)` | `(cmd: BotCommand): BotCommand` | Validate command definition |
| `Bot.middleware(mw)` | `(mw: Middleware): Middleware` | Validate middleware function |

### BotOptions

```typescript
interface BotOptions {
  timeout?: number                          // Timeout of each platform request in ms (default: 60000)
  retries?: number                          // Retries when rate limited, waiting what the platform asks (default: 2)
  autoRegisterCommands?: boolean            // Register commands on bot.start() (default: true). Adapters can override it
  errorHandler?: (error: BotError, context?: BotContext) => unknown
}
```

### BotErrorCodes

| Code | Description |
|------|-------------|
| `CLIENT_NOT_PROVIDED` | Adapter client not available |
| `PROVIDER_NOT_FOUND` | No adapter registered for provider |
| `COMMAND_NOT_FOUND` | Command not found in registry |
| `INVALID_COMMAND_PARAMETERS` | Command args failed Zod validation |
| `HANDLER_FAILED` | A middleware, listener or command threw; see `error.cause` |
| `ADAPTER_HANDLE_RETURNED_NULL` | Adapter.handle() returned null |
| `CONTENT_TYPE_NOT_SUPPORTED` | Platform doesn't support content type |
| `INVALID_CONTENT` | Content payload is invalid |

Requests rejected by a platform throw `BotApiError`, with `status`, `response` and `retryAfter`.

---

## ✅ Best Practices

### Do's

```typescript
// ✅ Use withHandle() to keep config DRY
const bot = IgniterBot
  .create()
  .withHandle('@mybot')  // id and name derived automatically
  .addAdapter('telegram', telegram({ token: '...' }))
  .addAdapter('whatsapp', whatsapp({ token: '...', phone: '...' }))
  .build()

// ✅ Use organized imports for clarity
import { rateLimitMiddleware } from '@igniter-js/bot/middlewares'

// ✅ Use Zod schemas for type-safe command arguments
args: z.object({
  userId: z.string(),
  reason: z.string().optional().default('No reason given')
})

// ✅ Check capabilities before using platform-specific features
if (!adapter?.capabilities.content.interactive) {
  await ctx.reply('Buttons are not supported here.')
  return
}

// ✅ Use session for multi-step flows
ctx.session.data.step = 2
await ctx.session.save()

// ✅ Use middleware for cross-cutting concerns (auth, logging, rate limiting)
```

### Don'ts

```typescript
// ❌ Don't ignore what the builder returns
builder.addCommand('ping', ping)              // lost
const next = builder.addCommand('ping', ping) // ✅

// ❌ Don't repeat handle in every adapter if they share one
.addAdapter('telegram', telegram({ token: '...', handle: '@bot' }))
.addAdapter('whatsapp', whatsapp({ token: '...', phone: '...', handle: '@bot' }))
// Instead:
.withHandle('@bot')
.addAdapter('telegram', telegram({ token: '...' }))
.addAdapter('whatsapp', whatsapp({ token: '...', phone: '...' }))

// ❌ Don't store large objects in session.data
ctx.session.data.largeArray = new Array(100000)  // Memory leak risk

// ❌ Don't forget to call ctx.session.save() after modifying session data
ctx.session.data.cart = newCart  // Won't persist without save()

// ❌ Don't assume all adapters support all content types
// Always check capabilities or handle BotError with CONTENT_TYPE_NOT_SUPPORTED

// ❌ Don't use ctx.reply() for platform-specific features without checking
// ctx.editMessage?.(...) uses optional chaining for a reason
```

---

## 🔧 Troubleshooting

| Problem | Likely Cause | Solution |
|---------|-------------|----------|
| Bot doesn't respond | Webhook not configured | Set `webhook.url`, call `bot.start()`, and check that the URL is public. |
| `'ctx.user' is possibly 'undefined'` | Middleware field read in another middleware or in `onError` | It may not exist there yet: use `ctx.user?.id`. In commands and `onMessage` it is always present. |
| `404` on the webhook, or `PROVIDER_NOT_FOUND` | Adapter key mismatch | Verify `bot.handle('telegram')` matches the key used in `.addAdapter('telegram', ...)` |
| `CLIENT_NOT_PROVIDED` error | Missing adapter client | Ensure you passed required credentials (token, phone, etc.) and the client factory is defined |
| `CONTENT_TYPE_NOT_SUPPORTED` | Unsupported content type | Check `adapter.capabilities.content` before sending. Use `ctx.reply('text fallback')` instead of `ctx.replyWithImage(...)` on unsupported platforms |
| `COMMAND_NOT_FOUND` | Command not registered | Verify command name matches (case-insensitive). Check for typos in `.addCommand()` or that the plugin was loaded. |
| Session data not persisting | `ctx.session.save()` not called | Always call `await ctx.session.save()` after modifying `ctx.session.data`. |
| Rate limit not working across restarts | Using default in-memory store | Switch to a persistent store (Redis, database). The `MemoryRateLimitStore` is ephemeral. |
| Type inference breaks | Middleware chain type mismatch | Add middlewares, plugins and the session store **before** the handlers that use them, and keep the builder calls chained. Declare plugins with `satisfies BotPlugin` instead of `: BotPlugin`. |
| Webhook verification fails (WhatsApp) | Missing or wrong `verifyToken` | Use the same token in the Meta dashboard and in the adapter config. |
| Webhook verification fails (Discord) | Wrong `publicKey`, or the body was parsed | Check `publicKey`, and pass the raw body to the handler (see [Express](#express)). |
| Build fails with missing exports | Wrong import path | Use exact subpath exports: `@igniter-js/bot/adapters`, `@igniter-js/bot/middlewares`, etc. |

---

## 📝 Contributing

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for development setup and guidelines.

---

## 📄 License

MIT © Felipe Barcelos
