import { z } from 'zod'
import type { ClientOptions } from 'zaileys'

/** Where the login is kept: any zaileys auth store (file, SQLite, Redis, Postgres, or your own). */
export type ZaileysAuthStore = NonNullable<ClientOptions['auth']>

/** Connection change reported to `onStatus`. */
export interface ZaileysStatus {
  status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'auth-exhausted'
  /** Why the connection was lost, for `reconnecting` and `disconnected` */
  reason?: string
  /** Whether a new attempt follows. When false, the bot must be started again. */
  willReconnect?: boolean
}

/**
 * Zaileys (Baileys-based WhatsApp) Adapter Configuration Schemas
 *
 * Zaileys is a type-safe wrapper over Baileys that connects via WebSocket
 * (QR code or pairing code), not via webhooks. This adapter bridges zaileys
 * events into the @igniter-js/bot pipeline.
 *
 * Design Notes:
 *  - No webhook URL or verify token needed — connection is persistent.
 *  - Session/auth persistence is handled by zaileys internally (file store
 *    by default, configurable via `auth`).
 *  - `processContext` callback (injected by the framework) is used to push
 *    inbound messages into the bot pipeline.
 *
 * @module zaileys.schemas
 */

/**
 * Schema for Zaileys Adapter configuration parameters.
 */
export const ZaileysAdapterParams = z
  .object({
    /** Login method: QR code scan or pairing code */
    authType: z
      .enum(['qr', 'pairing'])
      .optional()
      .default('qr')
      .describe('Authentication method. "qr" for QR code scan, "pairing" for 8-digit pairing code.'),
    /** Phone number in E.164 format (e.g. '6281234567890'). Required when authType is 'pairing'. */
    phoneNumber: z
      .string()
      .optional()
      .default(process.env.ZAILEYS_PHONE_NUMBER || '')
      .describe('Phone number in E.164 format (digits only, with country code). Required for pairing auth.'),
    /** Session identifier for auth persistence */
    sessionId: z
      .string()
      .optional()
      .default('igniter-bot')
      .describe('Session ID for auth persistence. Each bot number should have a unique sessionId.'),
    /** Bot handle keyword for group mention detection */
    handle: z
      .string()
      .optional()
      .default(process.env.ZAILEYS_BOT_HANDLE || '')
      .describe('Bot keyword for mention detection in groups. Falls back to global bot handle if not provided.'),
    /** Ignore messages from the bot's own account */
    ignoreMe: z
      .boolean()
      .optional()
      .default(true)
      .describe('Drop messages sent by your own account so the bot does not reply to itself.'),
    /** Print QR code to terminal */
    qrTerminal: z
      .boolean()
      .optional()
      .default(true)
      .describe('Print the QR code directly to the terminal. Set false to handle via the qr event yourself.'),
    /** Show connection status lines */
    statusLog: z
      .boolean()
      .optional()
      .default(true)
      .describe('Print human-readable connection status lines to stderr.'),
    /** Enable zaileys debug logging */
    debug: z
      .boolean()
      .optional()
      .default(false)
      .describe('Enable verbose debug logging from zaileys. Sets ZAILEYS_DEBUG=1 internally.'),
    /**
     * Where the login is kept. A function runs on every `bot.start()`, so it can import zaileys lazily.
     */
    auth: z
      .custom<ZaileysAuthStore | (() => ZaileysAuthStore | Promise<ZaileysAuthStore>)>(
        (value) => typeof value === 'function' || (typeof value === 'object' && value !== null),
        'Expected a zaileys auth store, or a function that returns one',
      )
      .optional()
      .describe('Zaileys auth store, or a function that returns one. Defaults to files in ./.zaileys/auth/<sessionId>/.'),
    /** Callback invoked when the connection changes, from the first attempt. */
    onStatus: z
      .custom<(status: ZaileysStatus) => unknown>((value) => typeof value === 'function', 'Expected a function')
      .optional()
      .describe('Callback receiving { status, reason, willReconnect } when the connection changes.'),
    /**
     * Callback invoked when a QR code is ready for scanning.
     * Use this to render the QR in a web dashboard, save to a file, etc.
     * Receives the raw qrString (render with any QR library) and expiresAt timestamp.
     * Only used when authType is 'qr'.
     */
    onQr: z
      .custom<(qrString: string, expiresAt: number) => void>(
        (value) => typeof value === 'function',
        'Expected a function',
      )
      .optional()
      .describe('Callback receiving (qrString: string, expiresAt: number) when QR code is ready.'),
    /**
     * Callback invoked when a pairing code is ready.
     * Receives the 8-character code and expiresAt timestamp.
     * Only used when authType is 'pairing'.
     */
    onPairingCode: z
      .custom<(code: string, expiresAt: number) => void>(
        (value) => typeof value === 'function',
        'Expected a function',
      )
      .optional()
      .describe('Callback receiving (code: string, expiresAt: number) when pairing code is ready.'),
  })
  .describe(
    'Adapter configuration for Zaileys (Baileys-based WhatsApp). Supports environment variables: ZAILEYS_PHONE_NUMBER, ZAILEYS_BOT_HANDLE. No webhook URL needed — zaileys connects via WebSocket.',
  )

/**
 * Inferred type for ZaileysAdapterParams
 */
export type ZaileysAdapterParamsType = z.infer<typeof ZaileysAdapterParams>
