---
applyTo: "**"
---

# @igniter-js/bot – Agent Manual

> Status: `alpha` – API is stabilizing. Focus on correctness, type safety, and excellent DX.

---

## 1. Purpose & Vision

`@igniter-js/bot` is a modern, type-safe, multi-platform bot framework within the Igniter.js ecosystem.

**Core Goals:**
- **Platform Freedom**: Build bots for any messaging platform with unified API
- **Type Safety First**: Full TypeScript inference, Zod validation, compile-time checks
- **Excellent DX**: Fluent Builder Pattern, autocomplete, helpful errors
- **Extensibility**: Adapters, middlewares, plugins, session stores all pluggable
- **Production Ready**: Built-in rate limiting, auth, logging, error handling

---

## 2. Architectural Principles

1. **Builder Pattern Over Configuration Objects**
   - Fluent API for readability and discoverability
   - Type inference throughout the chain
   - Validation at build time, not runtime

2. **Capabilities-First Design**
   - Adapters declare what they support
   - Framework validates before execution
   - Graceful degradation for unsupported features

3. **Session-Aware by Default**
   - Every context has session access
   - Pluggable storage backends (Memory + custom implementations)
   - Automatic cleanup and expiration

4. **Middleware Pipeline**
   - Express-like middleware chain
   - Clear execution order (pre → middleware → listeners → commands → post)
   - Error boundaries at each stage

5. **Type Safety Everywhere**
   - Zod schemas for adapter configs and command args
   - TypeScript inference for all APIs
   - No `any` types in public surface

6. **Pure Exports, No Side Effects**
   - All imports are side-effect free
   - Initialization happens explicitly via `.start()`
   - Tree-shakeable by default

7. **AI-Friendly Code**
   - Comprehensive JSDoc comments
   - Consistent naming conventions
   - Clear separation of concerns
   - Self-documenting APIs

---

## 3. Public API Surface

### Import Paths

The package provides organized imports for better code organization:

#### Via `@igniter-js/bot` (Main — Everything)

**Builder API:**
- `IgniterBot` / `IgniterBotBuilder` — Main builder class

**Core:**
- `Bot` — Internal bot class (used by builder)
- `BotError`, `BotErrorCodes`, `BotErrorCode` — Error handling

**Adapters:**
- `telegram`, `whatsapp`, `discord`, `zaileys` — Adapter factories
- `adapters` namespace — Convenience object `{ telegram, whatsapp, discord, zaileys }`
- `nextRouteHandlerAdapter` — Next.js route helper
- `tanstackStartRouteHandlerAdapter` — TanStack Start route helper

**Formatting Utilities (Telegram):**
- `escapeMarkdownV2`, `escapeCode`, `escapeLinkUrl` — Context-aware escaping
- `convertMarkdownToTelegramHTML` / `convertMarkdownToTelegramV2` / `convertMarkdownToTelegramLegacy` — Format conversion
- `stripMarkdown` — Remove all markdown formatting
- `formatTelegramText` — Combines parse mode selection + auto-formatting
- `truncateForTelegram` — Safe truncation that doesn't break markdown entities
- `isRichContent` — Detects if text should be sent as Rich Message
- `TELEGRAM_MESSAGE_LIMIT` (4096) / `TELEGRAM_CAPTION_LIMIT` (1024) — Constants

**Middlewares:**
- `rateLimitMiddleware`, `rateLimitPresets`, `MemoryRateLimitStore`, `memoryRateLimitStore`
- `authMiddleware`, `authPresets`, `roleMiddleware`
- `loggingMiddleware`, `loggingPresets`, `commandLoggingMiddleware`

**Stores:**
- `memoryStore`, `MemorySessionStore`

**Plugins:**
- `analyticsPlugin`

**Utilities:**
- `tryCatch`, `isTryCatchError` — Error handling helpers

**Types:**
- All type definitions (see Section 8)

**Version:**
- `VERSION` — Runtime package version string

#### Via `@igniter-js/bot/adapters` (Organized)

```typescript
import { telegram, whatsapp, discord, zaileys, builtinAdapters } from '@igniter-js/bot/adapters'
```

- `telegram` — Telegram adapter factory
- `whatsapp` — WhatsApp Cloud API adapter factory
- `discord` — Discord adapter factory
- `zaileys` — Zaileys WhatsApp adapter factory (Baileys-based, no webhooks)
- `builtinAdapters` — Namespace with all adapters
- `BuiltinAdapterName` — Type helper

#### Via `@igniter-js/bot/adapters/nextjs` (Route Helper)

```typescript
import { nextRouteHandlerAdapter } from '@igniter-js/bot/adapters/nextjs'
```

#### Via `@igniter-js/bot/adapters/tanstack-start` (Route Helper)

```typescript
import { tanstackStartRouteHandlerAdapter } from '@igniter-js/bot/adapters/tanstack-start'
```

#### Via `@igniter-js/bot/middlewares` (Organized)

```typescript
import {
  rateLimitMiddleware,
  rateLimitPresets,
  memoryRateLimitStore,
  MemoryRateLimitStore,
  authMiddleware,
  authPresets,
  roleMiddleware,
  loggingMiddleware,
  loggingPresets,
  commandLoggingMiddleware
} from '@igniter-js/bot/middlewares'
```

#### Via `@igniter-js/bot/plugins` (Organized)

```typescript
import { analyticsPlugin } from '@igniter-js/bot/plugins'
```

#### Via `@igniter-js/bot/stores` (Organized)

```typescript
import { memoryStore, MemorySessionStore } from '@igniter-js/bot/stores'
```

#### Via `@igniter-js/bot/types` (Organized)

```typescript
import type {
  BotContext,
  BotCommand,
  IBotAdapter,
  Middleware,
  BotPlugin,
  BotSession,
  BotSessionStore,
  BotSessionHelper,
  BotAdapterCapabilities,
  BotOutboundContent,
  BotSendOptions,
  AdapterClient,
  // ... all other types
} from '@igniter-js/bot/types'
```

### Quick Reference Table

| What You Need | Import Path | Example |
|---------------|-------------|---------|
| Everything | `@igniter-js/bot` | `import { IgniterBot, telegram } from '@igniter-js/bot'` |
| Adapters only | `@igniter-js/bot/adapters` | `import { telegram, whatsapp, discord, zaileys } from '@igniter-js/bot/adapters'` |
| Next.js route helper | `@igniter-js/bot/adapters/nextjs` | `import { nextRouteHandlerAdapter } from '@igniter-js/bot/adapters/nextjs'` |
| TanStack Start helper | `@igniter-js/bot/adapters/tanstack-start` | `import { tanstackStartRouteHandlerAdapter } from '@igniter-js/bot/adapters/tanstack-start'` |
| Middlewares only | `@igniter-js/bot/middlewares` | `import { rateLimitMiddleware } from '@igniter-js/bot/middlewares'` |
| Plugins only | `@igniter-js/bot/plugins` | `import { analyticsPlugin } from '@igniter-js/bot/plugins'` |
| Stores only | `@igniter-js/bot/stores` | `import { memoryStore } from '@igniter-js/bot/stores'` |
| Types only | `@igniter-js/bot/types` | `import type { BotContext } from '@igniter-js/bot/types'` |

---

## 4. File Structure

```
src/
  builder/
    bot-builder.ts       # IgniterBotBuilder class (fluent API)
    index.ts             # Builder exports

  types/
    bot.types.ts         # Core types (BotContext, BotSendParams, etc)
    adapter.ts           # IBotAdapter interface and adapter parameter types
    capabilities.ts      # Capability system types
    content.ts           # Content types (text, media, interactive)
    session.ts           # Session management types
    plugins.ts           # Plugin system types
    builder.ts           # Builder-specific types
    inference.ts         # Types carried through the builder chain
    utils.interface.ts   # Utility type helpers (Input, Prettify, Path, FieldType, etc)
    index.ts             # Type barrel

  adapters/
    telegram/
      telegram.adapter.ts   # Telegram Bot API adapter (implements IBotAdapter)
      telegram.client.ts    # HTTP client factory for Telegram API
      telegram.helpers.ts   # Parsing & escaping utilities
      telegram.schemas.ts   # Zod schemas for Telegram config
      index.ts              # Exports adapter factory
    whatsapp/
      whatsapp.adapter.ts   # WhatsApp Cloud API adapter (implements IBotAdapter)
      whatsapp.client.ts    # HTTP client factory for WhatsApp Cloud API
      whatsapp.constants.ts # Graph API base URL (single place to bump the version)
      whatsapp.helpers.ts   # Parsing utilities & recipient addressing (phone vs BSUID)
      whatsapp.schemas.ts   # Zod schemas for WhatsApp config
      index.ts              # Exports adapter factory
    discord/
      discord.adapter.ts    # Discord Interactions adapter (implements IBotAdapter)
      discord.client.ts     # HTTP client factory for Discord API
      discord.helpers.ts    # Parsing utilities
      discord.schemas.ts    # Zod schemas for Discord config
      index.ts              # Exports adapter factory
    zaileys/                # WhatsApp by persistent connection (see 7.6)
    nextjs/
      index.ts              # Next.js route handler adapter
    tanstack-start/
      index.ts              # TanStack Start route handler adapter
    index.ts             # Adapter barrel

  middlewares/
    rate-limit.ts        # Rate limiting middleware + store
    auth.ts              # Authentication middleware + presets
    logging.ts           # Logging middleware + presets
    index.ts

  stores/
    memory.ts            # In-memory session store
    index.ts

  plugins/
    analytics.ts         # Analytics plugin example
    index.ts

  utils/
    try-catch.ts         # Error handling utilities (tryCatch, isTryCatchError)
    command-input.ts     # Subcommand resolution and `args` validation
    message-text.ts      # Command/text parsing and long text splitting (shared by all adapters)

  bot.provider.ts        # Bot class + adapter factory + errors + context helpers
  index.ts               # Main barrel export
```

### File Responsibilities

**Core Files:**
- `bot.provider.ts`: Contains the `Bot` class, `Bot.adapter()` factory, `Bot.command()` factory, `Bot.middleware()` factory, error handling (`BotError`, `BotErrorCodes`), and context helper creation (`createContextHelpers()`).
- `index.ts`: Main barrel export — re-exports everything from the package.

**Types (`types/`):**
- `bot.types.ts`: Core runtime types (`BotContext`, `BotSendParams`, `BotHandleParams`, `BotCommand`, `Middleware`, `BotLogger`, `BotAttachmentContent`, etc.)
- `adapter.ts`: Complete `IBotAdapter` interface definition, all adapter parameter types (`AdapterInitParams`, `AdapterSendTextParams`, etc.), and `AdapterClient` interface.
- `capabilities.ts`: `BotAdapterCapabilities` type and related capability declarations (`BotContentCapabilities`, `BotActionCapabilities`, `BotFeatureCapabilities`, `BotLimits`).
- `content.ts`: All content types (`BotTextContent`, `BotImageContent`, `BotOutboundContent`, `BotInboundContent`, `BotSendOptions`, `BotButton`, `BotInteractiveContent`, `BotCommandContent`, etc.)
- `session.ts`: Session-related types (`BotSession`, `BotSessionStore`, `BotSessionHelper`).
- `plugins.ts`: Plugin system types (`BotPlugin`, `BotPluginFactory`, `BotPluginRegistry`).
- `builder.ts`: Builder-specific types (`BotBuilderConfig`, `BotOptions`, `BotEventHandler`, `BotErrorHandler`, `BotStartHandler`).
- `utils.interface.ts`: Utility type helpers for advanced TypeScript patterns (`Input`, `Prettify`, `Path`, `FieldType`, `DeepPartial`, `WithContext`, etc.)

**Adapters (`adapters/`):**
- Each adapter directory contains:
  - `*.adapter.ts`: Main adapter implementation implementing `IBotAdapter`.
  - `*.client.ts`: HTTP client factory (`createTelegramClient`, `createWhatsAppClient`, `createDiscordClient`) that returns pre-configured `AdapterClient` instances.
  - `*.helpers.ts`: Platform-specific parsing and utility functions.
  - `*.schemas.ts`: Zod schemas for adapter configuration (supports environment variable defaults).
  - `index.ts`: Exports the adapter factory function.

**Builder (`builder/`):**
- `bot-builder.ts`: `IgniterBotBuilder` class implementing the fluent Builder Pattern API.
- `index.ts`: Exports builder API.

**Inference (`types/inference.ts`):**
- Helpers that carry types through the builder: command params, middleware and plugin additions, session data, adapter keys.
- Middleware fields are complete in commands and `onMessage`, and optional (`BotPartialContext`) in middlewares, `bot.use()` and `onError`, where they may be missing at runtime.
- Every public type change needs a case in `tests/types.test.ts`, which `typecheck` compiles.
- Annotate exported objects that hold `zaileys` (`adapters`, `builtinAdapters`): otherwise the published types point to a path inside the package that does not exist, and the client becomes `any`.

**Middlewares (`middlewares/`):**
- `rate-limit.ts`: Rate limiting middleware (`rateLimitMiddleware`), in-memory store (`MemoryRateLimitStore`), factory (`memoryRateLimitStore`), presets (`rateLimitPresets`), and `RateLimitOptions`/`RateLimitStore` interfaces.
- `auth.ts`: Authentication middleware (`authMiddleware`), presets (`authPresets`), role-based middleware (`roleMiddleware`), and `AuthOptions`/`RoleOptions` interfaces.
- `logging.ts`: Logging middleware (`loggingMiddleware`), presets (`loggingPresets`), command-specific logging (`commandLoggingMiddleware`), and `LoggingOptions` interface.
- `index.ts`: Re-exports all middlewares.

**Stores (`stores/`):**
- `memory.ts`: In-memory session store implementation (`MemorySessionStore`, `memoryStore()`).
- Custom stores should implement `BotSessionStore`.

**Plugins (`plugins/`):**
- `analytics.ts`: Example plugin demonstrating the plugin system (`analyticsPlugin()`).

**Utils (`utils/`):**
- `try-catch.ts`: Error handling utilities (`tryCatch`, `isTryCatchError`) for safe async operations.
- `http-client.ts`: `createHttpClient()`, shared by the Telegram, WhatsApp and Discord clients. Handles timeout, retries (HTTP 429 only, because the platform did not run the request) and `BotApiError`. New HTTP adapters should use it.
- `interactive.ts`: Turns buttons, inline keyboards, menus and quick replies into rows, and defines the callback value (`getCallbackData`) that must be the same on every platform.
- `message-text.ts`: Command parsing and text splitting (keeps code blocks closed).
- `command-input.ts`: Maps message words to the `args` schema and resolves subcommands.

---

## 5. IgniterBot Builder API

### 5.1 Builder Construction

```typescript
const bot = IgniterBot
  .create()                                  // Create builder
  .withHandle('@mybot')                      // Recommended: sets handle, auto-derives id/name
  .withId('custom-id')                       // Optional: override auto-derived ID
  .withName('Custom Name')                   // Optional: override auto-derived name
  .withLogger(logger)                        // Optional: structured logger
  .withSessionStore(memoryStore())           // Optional: session storage (defaults to memoryStore)
  .withOptions({ timeout: 30000 })           // Optional: advanced options
  .addAdapter('telegram', telegram({ ... })) // Required (≥1): platform adapter
  .addCommand('start', { ... })              // Optional: command
  .addMiddleware(middleware)                 // Optional: middleware
  .usePlugin(plugin)                         // Optional: plugin
  .onMessage(handler)                        // Optional: message listener
  .build()                                   // Required: creates Bot instance
```

### 5.2 Builder Methods

| Method | Purpose | Required |
|--------|---------|----------|
| `withHandle(handle)` | Set handle (@ prefixed), auto-derives id and name | Recommended |
| `withId(id)` | Override auto-derived bot ID | No |
| `withName(name)` | Override auto-derived display name | No |
| `withLogger(logger)` | Inject structured logger | No |
| `withSessionStore(store)` | Configure session storage (default: memoryStore) | No |
| `withOptions(options)` | Advanced config (timeout, retries, errorHandler) | No |
| `addAdapter(key, adapter)` | Add single platform adapter | Yes (≥1) |
| `addAdapters(adapters)` | Add multiple adapters at once | Yes (≥1) |
| `addCommand(name, cmd)` | Register single command | No |
| `addCommands(commands)` | Register multiple commands | No |
| `addCommandGroup(prefix, cmds)` | Register commands with common prefix | No |
| `addMiddleware(mw)` | Add to middleware pipeline | No |
| `addMiddlewares(mws)` | Add multiple middlewares | No |
| `usePlugin(plugin)` | Load plugin (registers commands, middlewares, adapters, hooks) | No |
| `onMessage(handler)` | Message event listener | No |
| `onError(handler)` | Error event listener | No |
| `onCommand(handler)` | Command event listener (see note below) | No |
| `onStart(handler)` | Start lifecycle hook | No |
| `build()` | Create Bot instance | Yes |

**Note on `onCommand`:** Runs right before a registered command is executed (`command` event).

**Pipeline contract:** a middleware that returns without calling `next()` and without additions stops everything (auth and rate limiting depend on it). Listeners and commands run after the whole chain. The session is loaded before the pipeline and only written on `save()`/`update()`.

**Note on `withHandle`:** Calling `withHandle('@mybot')` sets `config.handle = '@mybot'`, auto-generates `config.id = 'mybot'` (strips `@`), and auto-generates `config.name = 'Mybot'` (capitalizes handle parts). Each adapter can override the global handle via its own config.

---

## 6. Bot Instance API

After calling `.build()`, you get a `Bot` instance that supports runtime extension:

### 6.1 Core Methods

| Method | Purpose |
|--------|---------|
| `start()` | Initialize all adapters (webhooks, command registration) |
| `adapter` | Type-safe access to raw platform clients (e.g. `bot.adapter.whatsapp.group.create(...)`) |
| `handle(provider)` | Returns a `(request: Request) => Promise<Response>` handler |
| `send(params)` | Send message via adapter — routes to adapter-specific send methods based on content type |

**Handle flow:**
- **GET** → calls `adapter.verify()` if present; otherwise responds `200 OK`
- **POST** → calls `adapter.handle()`; returns `204` if handler returns `null`
- Unknown adapter → `404 Not Found`

**Bot.send() Content-Type Routing:**
The `Bot.send()` method automatically routes to the appropriate adapter method:

| `content.type` | Adapter Method Called |
|----------------|----------------------|
| `'text'` | `adapter.sendText()` |
| `'image'` | `adapter.sendImage()` |
| `'video'` | `adapter.sendVideo()` |
| `'audio'` | `adapter.sendAudio()` |
| `'document'` | `adapter.sendDocument()` |
| `'sticker'` | `adapter.sendSticker()` |
| `'location'` | `adapter.sendLocation()` |
| `'contact'` | `adapter.sendContact()` |
| `'poll'` | `adapter.sendPoll()` |
| `'interactive'` | `adapter.sendInteractive()` |
| `'reply'` | Recursively calls `send()` with nested content + reply options |

If an adapter doesn't implement the required method, a `BotError` with code `CONTENT_TYPE_NOT_SUPPORTED` is thrown.

### 6.2 Runtime Extension (Advanced)

| Method | Purpose |
|--------|---------|
| `registerAdapter(key, adapter)` | Add adapter after build |
| `registerCommand(name, command)` | Add command after build |
| `use(middleware)` | Add middleware after build |
| `on(event, callback)` | Subscribe to lifecycle event |
| `emit(event, ctx)` | Manually emit event to listeners |
| `onPreProcess(hook)` | Hook executed before middleware pipeline |
| `onPostProcess(hook)` | Hook executed after successful processing |

### 6.3 Static Factory Methods

**`Bot.adapter(definition)`** — Creates a validated adapter factory function. Used internally by first-party adapters and available for custom adapters. Accepts:
- `name`: Adapter identifier string
- `parameters`: Zod schema for config validation
- `capabilities`: `BotAdapterCapabilities` declaration
- `verify?`: Webhook verification handler (GET requests)
- `init`: Initialization handler (webhook setup, command registration, connection-based setup)
- `handle`: Inbound request handler (POST requests; returns null for connection-based adapters)
- `client?`: HTTP client factory `(config, logger?, http?) => AdapterClient`. `http` carries `withOptions()` timeout and retries: pass it to `createHttpClient()`
- `stop?`: Releases connections on `bot.stop()`
- `sendDraft?`: Streaming preview used by `ctx.replyStream()`
- `acknowledgeStatus?`: HTTP status after processing (Discord needs 202)
- `handle` may return one context, a list (batched webhooks), `null`, or a `Response` (handshake, invalid signature). Include `deliveryId` in the context so repeated webhooks are ignored; it is removed before handlers run
- `init` receives `registerCommands`: skip platform registration when it is `false`
- `sendText?`, `sendImage?`, etc.: Type-specific send methods
- `editMessage?`, `deleteMessage?`, `reactMessage?`: Action methods

**Type parameters:** `Bot.adapter<TConfig, TRawClient>(...)` — The second generic `TRawClient` sets the type exposed via `bot.adapter.<name>`. Pass the platform's native client type for full IDE autocomplete:
```typescript
import type { Client } from 'zaileys'
export const zaileys = Bot.adapter<typeof ZaileysAdapterParams, Client>({...})
// bot.adapter.whatsapp → typed as Client ✅
```

**`Bot.command(command)`** — Validates a command definition (`name`, `description` and `handle` are required). Throws if any field is invalid. Infers `params` from `args`, or `string[]` without it.

**`Bot.middleware(middleware)`** — Validates a middleware function (must accept exactly 2 parameters: ctx, next).

**`Bot.create(config)`** — Deprecated internal factory. Prefer `IgniterBot.create().build()`.

### 6.4 Error Handling

```typescript
export const BotErrorCodes = {
  CLIENT_NOT_PROVIDED: 'CLIENT_NOT_PROVIDED',
  PROVIDER_NOT_FOUND: 'PROVIDER_NOT_FOUND',
  COMMAND_NOT_FOUND: 'COMMAND_NOT_FOUND',
  INVALID_COMMAND_PARAMETERS: 'INVALID_COMMAND_PARAMETERS',
  HANDLER_FAILED: 'HANDLER_FAILED', // original error in `cause`
  ADAPTER_HANDLE_RETURNED_NULL: 'ADAPTER_HANDLE_RETURNED_NULL',
  CONTENT_TYPE_NOT_SUPPORTED: 'CONTENT_TYPE_NOT_SUPPORTED',
  INVALID_CONTENT: 'INVALID_CONTENT',
} as const

export class BotError extends Error {
  constructor(
    public code: BotErrorCode,
    message?: string,
    public meta?: Record<string, unknown>,
    cause?: unknown
  ) { ... }
}
```

**Failure flow (`Bot.dispatch`)**: exceptions are always logged (console when there is no logger). With an error
listener or `errorHandler`, they are emitted as `error` and the webhook answers normally. Without one, `bot.handle()`
rejects and the delivery is forgotten, so the platform can send it again.

---

## 7. Adapter Contract

### 7.1 IBotAdapter Interface

Adapters implement specific send methods based on their declared capabilities:

```typescript
interface IBotAdapter<TConfig extends ZodObject<any>> {
  name: string                          // Adapter identifier
  parameters: TConfig                   // Zod schema for config
  capabilities: BotAdapterCapabilities  // What this adapter supports
  _config?: TypeOf<TConfig>            // Internal: stored parsed config

  // ===== REQUIRED METHODS =====

  init: (params: AdapterInitParams<TypeOf<TConfig>>) => Promise<void>
  handle: (params: AdapterHandleParams<TypeOf<TConfig>>) => Promise<
    BotInboundContext | BotInboundContext[] | Response | null
  >

  // ===== OPTIONAL METHODS =====

  verify?: (params: AdapterVerifyParams<TypeOf<TConfig>>) => Promise<Response | null>
  sendTyping?: (params: AdapterSendTypingParams<TypeOf<TConfig>>) => Promise<void>
  stopTyping?: (params: AdapterSendTypingParams<TypeOf<TConfig>>) => Promise<void> // Only if it does not expire by itself

  // ===== HTTP CLIENT =====

  client?: (config: TypeOf<TConfig>, logger?: BotLogger) => AdapterClient<TypeOf<TConfig>>

  // ===== SEND METHODS (based on capabilities.content.*) =====
  // Resolve to the ID of the sent message, as a string

  sendText?: (params: AdapterSendTextParams<TypeOf<TConfig>>) => Promise<string | void>
  sendImage?: (params: AdapterSendImageParams<TypeOf<TConfig>>) => Promise<string | void>
  sendVideo?: (params: AdapterSendVideoParams<TypeOf<TConfig>>) => Promise<string | void>
  sendAudio?: (params: AdapterSendAudioParams<TypeOf<TConfig>>) => Promise<string | void>
  sendDocument?: (params: AdapterSendDocumentParams<TypeOf<TConfig>>) => Promise<string | void>
  sendSticker?: (params: AdapterSendStickerParams<TypeOf<TConfig>>) => Promise<string | void>
  sendLocation?: (params: AdapterSendLocationParams<TypeOf<TConfig>>) => Promise<string | void>
  sendContact?: (params: AdapterSendContactParams<TypeOf<TConfig>>) => Promise<string | void>
  sendPoll?: (params: AdapterSendPollParams<TypeOf<TConfig>>) => Promise<string | void>
  sendInteractive?: (params: AdapterSendInteractiveParams<TypeOf<TConfig>>) => Promise<string | void>

  // ===== ACTION METHODS (based on capabilities.actions.*) =====

  editMessage?: (params: AdapterEditMessageParams<TypeOf<TConfig>>) => Promise<void>
  deleteMessage?: (params: AdapterDeleteMessageParams<TypeOf<TConfig>>) => Promise<void>
}
```

### 7.2 AdapterClient Interface

Adapters can optionally provide an HTTP client factory that returns a pre-configured client:

```typescript
interface AdapterClient<TConfig extends Record<string, any>> {
  get<T = any>(endpoint: string, params?: Record<string, any>): Promise<T>
  post<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>
  put<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>
  patch<T = any>(endpoint: string, body?: Record<string, any>): Promise<T>
  delete<T = any>(endpoint: string, params?: Record<string, any>): Promise<T>
  request<T = any>(options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
    endpoint: string
    body?: Record<string, any>
    params?: Record<string, any>
    headers?: Record<string, string>
  }): Promise<T>
}
```

### 7.3 Adapter Parameter Types

All adapter methods use typed parameter interfaces defined in `types/adapter.ts`:

- `AdapterInitParams` — For `init()` method
- `AdapterHandleParams` — For `handle()` method
- `AdapterVerifyParams` — For `verify()` method
- `AdapterSendTypingParams` — For `sendTyping()` method
- `AdapterSendTextParams`, `AdapterSendImageParams`, etc. — For each send method
- `AdapterEditMessageParams`, `AdapterDeleteMessageParams` — For action methods

All parameters include: `client?`, `config`, `logger?`, and method-specific fields.

### 7.4 Custom Adapter Creation

```typescript
export const myAdapter = Bot.adapter({
  name: 'my-platform',
  parameters: z.object({
    token: z.string().optional().default(process.env.MY_PLATFORM_TOKEN || ''),
    handle: z.string().optional()
  }),
  capabilities: {
    content: {
      text: true,
      image: true,
      video: false,
      audio: false,
      document: true,
      sticker: false,
      location: false,
      contact: false,
      poll: false,
      interactive: true,
    },
    actions: {
      edit: true,
      delete: true,
      react: false,
      pin: false,
      thread: false,
    },
    features: {
      webhooks: true,
      longPolling: false,
      commands: true,
      mentions: true,
      groups: true,
      channels: false,
      users: true,
      files: true,
    },
    limits: {
      maxMessageLength: 4096,
      maxFileSize: 50 * 1024 * 1024,
      maxButtonsPerMessage: 5
    }
  },

  // Optional: HTTP client factory
  client: (config, logger) => {
    return createMyPlatformClient(config.token, logger)
  },

  async init({ client, config, commands, logger, botHandle }) {
    if (client) {
      await client.post('/registerWebhook', { url: config.webhookUrl })
      await client.post('/setCommands', { commands })
    }
  },

  async handle({ request, config, logger, botHandle, client }) {
    const body = await request.json()
    return {
      event: 'message',
      provider: 'my-platform',
      channel: { id: body.channelId, name: body.channelId, isGroup: false },
      message: {
        id: body.messageId,
        content: { type: 'text', content: body.text, raw: body.text },
        author: { id: body.userId, name: body.userName, username: body.username },
        isMentioned: true
      }
    }
  },

  async sendText({ client, channel, text, options, config, logger }) {
    if (!client) throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED)
    await client.post('/sendMessage', { chat_id: channel, text, ...options })
  },

  async sendImage({ client, channel, image, caption, options, config, logger }) {
    if (!client) throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED)
    await client.post('/sendPhoto', { chat_id: channel, photo: image, caption })
  },

  async sendInteractive({ client, channel, text, buttons, inlineKeyboard, options, config, logger }) {
    if (!client) throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED)
    await client.post('/sendMessage', {
      chat_id: channel,
      text,
      reply_markup: { inline_keyboard: inlineKeyboard }
    })
  }
})
```

### 7.5 Built-in Adapter Capabilities Matrix

| Feature | Telegram | WhatsApp (Cloud API) | Discord | Zaileys (Baileys) |
|---------|----------|---------------------|---------|--------------------|
| Text | ✅ | ✅ | ✅ | ✅ |
| Rich Messages | ✅ | ❌ | ❌ | ✅ (AIRich markdown) |
| Image | ✅ | ✅ | ✅ | ✅ |
| Video | ✅ | ✅ | ✅ | ✅ |
| Audio | ✅ | ✅ | ✅ | ✅ (voice notes) |
| Voice | ✅ | ✅ | ❌ | ✅ (ptt audio) |
| Document | ✅ | ✅ | ✅ | ✅ |
| Sticker | ✅ | ✅ | ❌ | ✅ |
| Location | ✅ | ✅ | ❌ | ✅ |
| Contact | ✅ | ✅ | ❌ | ✅ |
| Poll | ✅ | ❌ | ✅ | ✅ |
| Interactive (buttons) | ✅ | ✅ | ✅ | ✅ (buttons, lists, carousels) |
| Edit messages | ✅ | ❌ | ✅ | ✅ (text only) |
| Delete messages | ✅ | ❌ | ✅ | ✅ |
| Reactions | ✅ | ✅ | ✅ | ✅ |
| Pin messages | ✅ | ❌ | ❌ | ❌ |
| Streaming drafts | ✅ | ❌ | ❌ | ❌ |
| Webhooks | ✅ | ✅ | ✅ | ❌ (WebSocket) |
| Long polling | ❌ (flag declared, no poller) | ❌ | ❌ | ❌ |
| Slash commands | ✅ | ❌ | ✅ | ❌ |
| Groups | ✅ | ✅ | ✅ | ✅ |
| Channels | ✅ | ❌ | ❌ | ✅ (WhatsApp newsletters) |
| QR / Pairing auth | ❌ | ❌ | ❌ | ✅ |
| Max message length | 4,096 / 32,768* | 4,096 | 2,000 | 65,536 |
| Max file size | 50 MB | 100 MB | 20 MB | 100 MB |
| Max buttons/message | 8 | 3 (list up to 10) | 5 per row | 10 |

\* 32,768 for Rich Messages via `sendRichMessage`

### 7.6 Zaileys Adapter (Connection-Based)

The Zaileys adapter is the first **non-webhook** adapter in the bot framework.
Instead of processing HTTP webhook requests, it establishes a persistent WebSocket
connection to WhatsApp using the [zaileys](https://github.com/zeative/zaileys) library
(a type-safe Baileys wrapper).

**Key differences from the WhatsApp Cloud API adapter:**
- Typing is kept alive by a per-chat timer (`startTyping`) because WhatsApp clears it after ~10s. New send methods must go through `sendTo()`, which stops that timer.
- `zaileys >= 4.18` is required: older versions lack `isOld`/`isGroupStatus`, so history would be handled as new messages.
- No Meta Business account required — works with personal WhatsApp numbers.
- Authentication via QR code scan or 8-digit pairing code.
- Session/auth persists across restarts (default: `./.zaileys/auth/<sessionId>/`).
- Uses `processContext` callback (injected by the framework) to push inbound
  messages into the bot pipeline, bypassing the HTTP webhook path.

**Configuration:**
```typescript
const bot = IgniterBot.create()
  .addAdapters({
    zaileys: zaileys({
      authType: 'qr',           // 'qr' | 'pairing'
      sessionId: 'my-bot',      // Unique per phone number
      phoneNumber: '628123...', // E.164, required for pairing
      ignoreMe: true,           // Don't reply to own messages
      qrTerminal: true,         // Print QR to terminal
    })
  })
  .build()

await bot.start()
// Scan QR code from terminal → WhatsApp > Linked Devices
```

**Architecture note:** The framework passes a `processContext` callback to the
adapter during `start()`. This allows connection-based adapters to feed inbound
events into the same pipeline (middleware → commands → listeners) that webhook
adapters use. The `handle()` method returns `null` for HTTP requests since there
are no webhooks to process.

---

## 8. Type System Reference

### 8.1 Core Types

**`BotContext`** — The primary context object passed through the middleware pipeline and to command handlers:
```typescript
interface BotContext {
  event: BotEvent                              // 'start' | 'message' | 'command' | 'error'
  provider: string                              // e.g., 'telegram', 'whatsapp'
  bot: {
    id: string                                  // Bot unique identifier
    name: string                                // Bot display name
    send: (params) => Promise<string | undefined> // Resolves to the message ID
    getAdapter?: (provider: string) => IBotAdapter<any> | undefined
    getAdapters?: () => Record<string, IBotAdapter<any>>
  }
  channel: {
    id: string
    name: string
    isGroup: boolean
    threadId?: string                            // Telegram forum topic
  }
  message: {
    id?: string
    content?: BotInboundContent                 // Parsed content, narrowed by `type`
    attachments?: BotAttachmentContent[]
    author: { id: string; name: string; username: string }
    isMentioned: boolean
    replyTo?: { id: string; authorId?: string; text?: string }
  }
  session: BotSessionHelper                     // Session accessor

  // Helper methods (injected by createContextHelpers)
  // Replies resolve to the sent message ID
  reply(content, options?): Promise<string | undefined>
  replyStream(chunks, options?): Promise<string>       // AsyncIterable<string>, live preview on Telegram
  replyRich(markdown, options?): Promise<void>         // Rich Messages (headings, tables, 32K chars)
  replyWithButtons(text, buttons, options?): Promise<void>
  replyWithImage(image, caption?, options?): Promise<void>
  replyWithVoice(voice, caption?, options?): Promise<void>
  replyWithDocument(file, caption?, options?): Promise<void>
  editMessage?(messageId, content): Promise<void>
  deleteMessage?(messageId): Promise<void>
  react?(emoji, messageId?): Promise<void>
  sendTyping?(): Promise<void>
  stopTyping?(): Promise<void>                         // Always present; no-op where typing expires by itself
  onFinish?(callback): void                            // After listeners and command, also on failure
}
```

**`BotCommand`** — Command definition:
```typescript
interface BotCommand<TContext = BotContext, TArgs = any> {
  name: string                    // Command name (no slash)
  aliases?: string[]              // Alternative names
  description: string             // Short description
  help?: string                   // Sent when the arguments are invalid
  args?: ZodType<TArgs>           // Zod schema for validation
  handle: (ctx, params) => unknown // params: output of `args`, or string[]
  subcommands?: { [name]: BotSubcommand } // each one infers params from its own `args`
}
```

**`Middleware`** — Middleware function signature:
```typescript
type Middleware<TContextIn = BotContext, TContextOut = TContextIn> = (
  ctx: TContextIn,
  next: () => Promise<void>
) => Promise<void | string | undefined | Partial<TContextOut>>
```

The builder reads the added fields from what the middleware returns (`BotMiddlewareInput`).

### 8.1.1 Content Types & Send Options

**`BotRichContent`** — Rich structured messages (Telegram Bot API 10.1+):
```typescript
interface BotRichContent {
  type: 'rich'
  markdown?: string       // GitHub Flavored Markdown
  html?: string            // Rich HTML
  isRtl?: boolean          // Right-to-left rendering
  skipEntityDetection?: boolean  // Don't auto-link URLs/mentions
}
```

**`BotOutboundContent`** — All content types you can send:
```typescript
type BotOutboundContent = BotTextContent | BotRichContent | BotImageContent |
  BotVideoContent | BotAudioContent | BotVoiceContent | BotDocumentContent |
  BotStickerContent | BotLocationContent | BotContactContent | BotPollContent |
  BotInteractiveContent | BotReplyContent
```

**`BotSendOptions`** — Options for sending messages:
```typescript
interface BotSendOptions {
  replyToMessageId?: string
  threadId?: string             // Filled automatically when replying
  disableWebPagePreview?: boolean
  disableNotification?: boolean
  parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2' | 'Rich'
  protectContent?: boolean
  autoFormat?: boolean          // Auto-convert Markdown to HTML (default: true)
  isRtl?: boolean               // RTL rendering (Rich Messages only)
  skipEntityDetection?: boolean // Skip auto-link detection (Rich Messages only)
}
```

### 8.2 Session Types

```typescript
interface BotSession<TData = Record<string, any>> {
  userId: string
  channelId: string
  data: Partial<TData>          // Typed by the store: memoryStore<TData>()
  createdAt: Date
  updatedAt: Date
  expiresAt?: Date
}

interface BotSessionStore<TData = any> {
  get(userId: string, channelId: string): Promise<BotSession<TData> | null>
  set(userId: string, channelId: string, session: BotSession<TData>): Promise<void>
  delete(userId: string, channelId: string): Promise<void>
  clear(userId: string): Promise<void>
}

interface BotSessionHelper<TData> extends BotSession<TData> {
  save(): Promise<void>
  delete(): Promise<void>
  update(data: Partial<TData>): Promise<void>
}
```

### 8.3 Plugin Types

```typescript
interface BotPlugin {
  name: string
  version: string
  description?: string
  commands?: Record<string, BotCommand>
  middlewares?: Middleware<any, any>[]
  adapters?: Record<string, IBotAdapter<any>>
  hooks?: {
    onStart?: () => unknown
    onMessage?: (ctx: BotContext) => unknown
    onError?: (ctx: BotContext & { error: BotError }) => unknown
    onStop?: () => unknown
  }
  config?: Record<string, any>
}
```

### 8.4 Builder Types

```typescript
interface BotOptions {
  timeout?: number
  retries?: number
  autoRegisterCommands?: boolean
  errorHandler?: (error: BotError, context?: BotContext) => unknown
}

interface BotBuilderConfig {
  handle?: string
  id?: string
  name?: string
  logger?: BotLogger
  adapters: Record<string, IBotAdapter<any>>
  commands: Record<string, BotCommand>
  middlewares: Middleware<any, any>[]
  sessionStore?: BotSessionStore
  plugins: BotPlugin[]
  options?: BotOptions
  listeners: {
    message: BotEventHandler[]
    error: BotErrorHandler[]
    command: BotEventHandler[]
    start: BotStartHandler[]
  }
}
```

### 8.5 Utility Types (utils.interface.ts)

- `Input<T>` — Marks optional/undefined properties correctly
- `Prettify<T>` — Flattens intersection types for better IDE hints
- `Path<T>` — All dot-notation paths through an object type
- `FieldType<T, K>` — Type at a specific dot-notation path
- `DeepPartial<T>` — Recursively partial
- `WithContext<Payload, Context>` — Adds context property to payload
- `NonUnknownObject<T>` — Filters out unknown-typed keys
- `IsEmptyObject<T>` — Checks if object has no properties

---

## 9. Middleware Reference

### 9.1 Rate Limiting (`rate-limit.ts`)

**Exports:**
- `rateLimitMiddleware(options: RateLimitOptions)` — Creates rate-limiting middleware
- `rateLimitPresets` — `{ strict, moderate, lenient, perCommand }` (all functions)
- `MemoryRateLimitStore` — In-memory rate limit store class
- `memoryRateLimitStore()` — Factory for in-memory store
- `RateLimitOptions` — Configuration interface
- `RateLimitStore` — Store interface (for custom backends)

**RateLimitOptions:**
- `maxRequests: number` — Max requests in window
- `windowMs: number` — Time window in ms
- `store?: RateLimitStore` — Storage backend (default: `MemoryRateLimitStore`)
- `keyGenerator?: (ctx) => string` — Custom key (default: `provider:userId`)
- `message?: string | ((ctx, retryAfter) => string)` — Rate limit message
- `skip?: (ctx) => boolean | Promise<boolean>` — Skip condition
- `onLimitReached?: (ctx, retryAfter) => void | Promise<void>` — Handler

### 9.2 Authentication (`auth.ts`)

**Exports:**
- `authMiddleware(options: AuthOptions)` — Creates authentication middleware
- `authPresets` — `{ adminsOnly, privateOnly, groupsOnly, whitelist, blacklist }` (all functions)
- `roleMiddleware(options: RoleOptions)` — Creates role-based auth middleware
- `AuthOptions` — Configuration interface
- `RoleOptions` — Role configuration interface

**AuthOptions:**
- `allowedUsers?: string[]` — Whitelist user IDs
- `allowedChannels?: string[]` — Whitelist channel IDs
- `blockedUsers?: string[]` — Blacklist user IDs
- `blockedChannels?: string[]` — Blacklist channel IDs
- `checkFn?: (ctx) => boolean | Promise<boolean>` — Custom auth function
- `unauthorizedMessage?: string | ((ctx) => string)`
- `skip?: (ctx) => boolean | Promise<boolean>`
- `onUnauthorized?: (ctx) => void | Promise<void>`

**RoleOptions:**
- `getRoles: (userId, ctx) => string[] | Promise<string[]>` — Role resolver
- `requiredRoles: string[]` — Required roles (user must have at least one)
- `unauthorizedMessage?: string`

### 9.3 Logging (`logging.ts`)

**Exports:**
- `loggingMiddleware(options?: LoggingOptions)` — Creates logging middleware
- `loggingPresets` — `{ minimal, standard, verbose, debug, production }` (all functions)
- `commandLoggingMiddleware(options)` — Command-specific logging middleware
- `LoggingOptions` — Configuration interface

**LoggingOptions:**
- `logger?: BotLogger` — Logger instance (default: `console`)
- `logMessages?: boolean` — Log incoming messages
- `logCommands?: boolean` — Log command executions
- `logErrors?: boolean` — Log errors
- `logMetrics?: boolean` — Log execution time
- `includeUserInfo?: boolean` — Include user data
- `includeContent?: boolean` — Include message content (may contain PII)
- `formatter?: (ctx, event, data) => string` — Custom log formatter
- `skip?: (ctx) => boolean` — Skip condition

---

## 10. Execution Pipeline

### 10.1 Request Processing Flow

```
Inbound Request (POST)
  ↓
bot.handle(provider)(request)
  ↓
adapter.handle(request, config, logger, botHandle)
  ↓ (returns BotContext or null)
  ↓
bot.process(context)  [internal]
  ↓
  0. Session loaded, context helpers added
  1. Pre-process hooks
  2. Middleware pipeline (stops everything if one returns nothing without calling next())
  3. Event listeners (message)
  4. Command: `command` listeners, args validation, handler
  5. Post-process hooks
  6. ctx.onFinish() callbacks, also after a failure
  ↓
Response (204 No Content, or adapter-specific)
```

### 10.2 Middleware Execution Order

```
Middleware 1 → Middleware 2 → Middleware 3   then   Listeners → Command Handler → onFinish callbacks
```

If a middleware does NOT call `next()`, the chain stops and no subsequent middlewares, listeners or command handlers execute. `next()` waits only for the next middlewares: code that must run after the command (timing, success logs) belongs in `ctx.onFinish((error) => ...)`.

### 10.3 Session Lifecycle

```
1. Session is loaded from the store before the pipeline
2. Middlewares, listeners and commands read ctx.session.data
3. It is written only by ctx.session.save() or ctx.session.update()
4. Session expires after expiresAt (configurable per store)
```

---

## 11. TSDoc Quality Standards

All public-facing symbols must have JSDoc comments following these rules:

### 11.1 Required for All Public Exports

- **Classes**: `@description` with purpose and usage example
- **Functions/Methods**: `@param` for each parameter, `@returns` for return type, `@example` for usage
- **Interfaces**: `@description` per interface, `@description` per property
- **Types**: `@description` with `@example` showing usage
- **Constants**: `@description` explaining purpose

### 11.2 Convention

```typescript
/**
 * Brief one-line summary.
 *
 * Detailed description with context and behavior notes.
 *
 * @param name - Parameter description with type info
 * @returns Description of return value
 *
 * @example
 * ```typescript
 * // Minimal working example
 * ```
 */
```

### 11.3 Current Coverage

Current TSDoc coverage is strong in:
- `bot.provider.ts` — All public classes, methods, and errors documented
- `bot-builder.ts` — Every builder method documented with @param and @example
- `types/bot.types.ts` — All interfaces and types documented
- `types/adapter.ts` — All parameter interfaces documented
- `types/capabilities.ts` — All capability interfaces documented
- `types/session.ts` — All session types documented
- `types/plugins.ts` — All plugin types documented
- `types/utils.interface.ts` — All utility types documented with @example
- `middlewares/` — All middleware functions documented with @param and @example
- `stores/memory.ts` — Session store documented with @example
- `plugins/analytics.ts` — Plugin documented with @param and @example

**Note for contributors:** When adding new public exports, follow the existing JSDoc patterns. Adapter implementations (`*.adapter.ts`, `*.client.ts`, `*.helpers.ts`, `*.schemas.ts`) may have lighter documentation if their API is encapsulated by the adapter factory.

---

## 12. Context Helper Methods

The `BotContext` object is enriched with helper methods via `createContextHelpers()` in `bot.provider.ts`. These helpers delegate to adapter-specific methods, and the reply ones resolve to the sent message ID:

| Method | Adapter Method Required | Fallback if Missing |
|--------|------------------------|---------------------|
| `ctx.reply(content, options?)` | Routes to appropriate `send*` based on content type | Throws `CONTENT_TYPE_NOT_SUPPORTED` |
| `ctx.replyWithButtons(text, buttons, options?)` | `sendInteractive` | Throws `CONTENT_TYPE_NOT_SUPPORTED` |
| `ctx.replyWithImage(image, caption?, options?)` | `sendImage` | Throws `CONTENT_TYPE_NOT_SUPPORTED` |
| `ctx.replyWithDocument(file, caption?, options?)` | `sendDocument` | Throws `CONTENT_TYPE_NOT_SUPPORTED` |
| `ctx.editMessage?(messageId, content)` | `editMessage` | Method is `undefined` (optional) |
| `ctx.deleteMessage?(messageId)` | `deleteMessage` | Method is `undefined` (optional) |
| `ctx.react?(emoji, messageId?)` | `reactMessage` | Method is `undefined` (optional) |
| `ctx.onFinish(callback)` | None | Always available |
| `ctx.sendTyping?()` | `sendTyping` | Method is `undefined` (optional) |

---

## 13. Frameworks Integration

### 13.1 Next.js (App Router)

The `nextRouteHandlerAdapter` creates GET/POST handlers for Next.js App Router dynamic routes:

```typescript
// app/api/bots/[botId]/[adapter]/route.ts
import { nextRouteHandlerAdapter } from '@igniter-js/bot/adapters/nextjs'

const handlers = nextRouteHandlerAdapter({
  'my-bot': bot,
})

export const GET = handlers.GET
export const POST = handlers.POST
```

**Route Pattern:** `/api/bots/[botId]/[adapter]`

### 13.2 TanStack Start

```typescript
// app/routes/api/bots/$botId/$adapter.ts
import { tanstackStartRouteHandlerAdapter } from '@igniter-js/bot/adapters/tanstack-start'

export const Route = createFileRoute('/api/bots/$botId/$adapter')({
  server: { handlers: tanstackStartRouteHandlerAdapter({ 'my-bot': bot }) },
})
```

**Route Pattern:** `/api/bots/$botId/$adapter`

---

## 14. Package Configuration

```json
{
  "main": "dist/index.cjs",
  "exports": {
    ".": {
      "import": { "types": "./dist/index.d.ts", "default": "./dist/index.mjs" },
      "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
    },
    "./adapters/*": {
      "import": { "types": "./dist/adapters/*/index.d.ts", "default": "./dist/adapters/*/index.mjs" },
      "require": { "types": "./dist/adapters/*/index.d.cts", "default": "./dist/adapters/*/index.cjs" }
    }
  },
  "sideEffects": false
}
```

`./adapters`, `./middlewares`, `./plugins`, `./stores` and `./types` follow the same shape.
A new adapter also needs its own entry in `tsup.config.ts`, otherwise `./adapters/<name>` will not resolve.

**Key constraints:**
- `sideEffects: false` — All imports are pure; tree-shaking works by default
- No circular dependencies between modules
- Only `zod` is a runtime dependency (`^3.25.0 || ^4.0.0`); code must work on both majors (e.g. use `error.issues`, avoid `z.function().args()`)
- TypeScript >= 5.0 required as peer dependency

---

## 15. Testing

### 15.1 Unit Testing Middlewares

```typescript
import { describe, it, expect, vi } from 'vitest'
import { rateLimitMiddleware, MemoryRateLimitStore } from '@igniter-js/bot/middlewares'

describe('rateLimitMiddleware', () => {
  it('should allow requests within limit', async () => {
    const middleware = rateLimitMiddleware({
      maxRequests: 3,
      windowMs: 60000,
      store: new MemoryRateLimitStore(),
    })

    const ctx = createMockContext()
    const next = vi.fn()

    await middleware(ctx, next)
    expect(next).toHaveBeenCalled()
  })

  it('should block requests exceeding limit', async () => {
    const middleware = rateLimitMiddleware({
      maxRequests: 1,
      windowMs: 60000,
      store: new MemoryRateLimitStore(),
    })

    const ctx = createMockContext()
    ctx.reply = vi.fn()

    await middleware(ctx, vi.fn()) // First request
    await middleware(ctx, vi.fn()) // Second request (blocked)

    expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('Rate limit'))
  })
})
```

### 15.2 Testing Commands

```typescript
it('should handle start command', async () => {
  const command = {
    name: 'start',
    aliases: [],
    description: 'Start',
    help: 'Use /start',
    async handle(ctx) {
      await ctx.reply('Hello!')
    }
  }

  const ctx = createMockContext()
  await command.handle(ctx)
  expect(ctx.reply).toHaveBeenCalledWith('Hello!')
})
```

### 15.3 Testing Adapters

```typescript
it('should create telegram adapter with config', () => {
  const adapter = telegram({ token: 'test-token' })
  expect(adapter.name).toBe('telegram')
  expect(adapter.capabilities.content.text).toBe(true)
})
```

---

## 16. Code Generation Targets

All builds target `ES2022` with both ESM (`.mjs`) and CJS (`.cjs`) outputs via tsup:

```
dist/
  index.mjs          # ESM main entry
  index.cjs          # CJS main entry
  index.d.ts, index.d.cts
  adapters/
    index.mjs
    index.cjs
    index.d.ts
    telegram/
      index.mjs
      index.cjs
      index.d.ts
    whatsapp/...
    discord/...
    nextjs/...
    tanstack-start/...
  middlewares/
    index.mjs, index.cjs, index.d.ts
  plugins/
    index.mjs, index.cjs, index.d.ts
  stores/
    index.mjs, index.cjs, index.d.ts
  types/
    index.mjs, index.cjs, index.d.ts
```

---

## 17. Maintenance Notes

### 17.1 When Adding a New Adapter

1. Create directory under `src/adapters/<platform>/`
2. Implement files: `*.adapter.ts`, `*.client.ts`, `*.helpers.ts`, `*.schemas.ts`, `index.ts`
3. Add export to `src/adapters/index.ts`
4. Add export to `src/index.ts`
5. Add tsup entry in `tsup.config.ts`
6. Check that the `./adapters/*` export resolves it
7. Declare capabilities including new fields: `rich`, `streaming`
8. Update this AGENTS.md (Sections 3, 4, 7.5, 8.1.1)
9. Update README.md and `apps/www/content/docs/bots` with adapter details, and add type tests

### 17.2 When Adding a New Middleware

1. Create file under `src/middlewares/<name>.ts`
2. Export from `src/middlewares/index.ts`
3. Follow existing patterns (factory function, presets object)
4. Add full JSDoc with @param, @returns, @example
5. Update this AGENTS.md (Sections 3, 9)
6. Update README.md with middleware docs

### 17.3 When Adding a New Export to index.ts

1. Add explicit re-export in `src/index.ts`
2. Add organized import path in `package.json` exports if needed
3. Update AGENTS.md import reference table
4. Update README.md if user-facing

### 17.4 Package Health Checks

```bash
cd packages/bot
npm run typecheck     # Source and tests/types.test.ts
npm run lint          # ESLint (.eslintrc.json)
npm run test          # Test suite
npm run build         # ESM, CJS and types
npm run check:package # Every path in package.json is published (also runs on publish)
```

Docs examples must use only the public API. Usual mistakes: `bot.handle(key)(request)` takes the request in a second call, `await next()` does not wait for commands (use `ctx.onFinish()`), webhook signatures need the raw body, and environment variables must match the adapter schemas.

### 17.5 Adapter Rules Learned from Issues

- **Identity (Telegram):** `handle` is only an extra mention keyword. The bot is recognized by the ID in its token and by its username, asked with `getMe` when needed, because on serverless `init` runs in another process. When it is unknown, never drop a command.
- **Command registration:** never delete commands the bot did not create, unless the user asks (`registerCommands: 'replace'` on Discord). The adapter's `registerCommands` overrides the bot's `autoRegisterCommands`.
- **Rich content:** without `sendRichMessage`, `rich` markdown goes through the regular text path.
- **Handles:** the adapter's `handle` comes before the bot's.

### 17.6 Publishing

`publishConfig.tag` is `alpha`, so publish stable versions with `npm publish --tag latest`.

---

## 18. Related Resources

- [Igniter.js Documentation](https://igniterjs.tryfractal.co)
- [Telegram Bot API Docs](https://core.telegram.org/bots/api)
- [WhatsApp Cloud API Docs](https://developers.facebook.com/docs/whatsapp/cloud-api)
- [Discord Developer Docs](https://discord.com/developers/docs)
- [Zod Documentation](https://zod.dev)
