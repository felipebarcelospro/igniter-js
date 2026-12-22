/**
 * Telegram HTTP Client
 * 
 * Pre-configured HTTP client for making requests to the Telegram API.
 * Similar to axios.create() - comes with token and base URL pre-configured.
 */

import type { BotLogger } from '../../types/bot.types'
import type { AdapterClient } from '../../types/adapter'
import { createHttpClient, type BotHttpOptions } from '../../utils/http-client'
import { getServiceURL } from './telegram.helpers'

/**
 * Creates a pre-configured HTTP client for the Telegram API.
 * Similar to axios.create() - comes with token and base URL pre-configured.
 * 
 * @param token - Telegram bot token
 * @param logger - Optional logger for debug/errors
 * @returns Pre-configured HTTP client
 * 
 * @example
 * ```typescript
 * const adapter = telegram({ token: '123' })
 * const client = adapter.client
 * 
 * // Make GET request
 * const me = await client.get('/getMe')
 * 
 * // Make POST request with body
 * const message = await client.post('/sendMessage', {
 *   chat_id: '123',
 *   text: 'Hello'
 * })
 * 
 * // Custom request
 * const result = await client.request({
 *   method: 'POST',
 *   endpoint: '/sendPhoto',
 *   body: { chat_id: '123', photo: '...' }
 * })
 * ```
 */
export function createTelegramClient(
  token: string,
  logger?: BotLogger,
  http?: BotHttpOptions,
): AdapterClient<any> {
  return createHttpClient({
    name: 'Telegram',
    baseURL: getServiceURL(token, ''),
    logger,
    http,
    toFormData,
    getError: (result) => (result?.ok ? undefined : result?.description || 'unexpected response'),
    getResult: (result) => result.result,
  })
}

const UPLOAD_FIELDS = ['photo', 'video', 'audio', 'document', 'sticker', 'voice']

/** Media is sent as multipart, where nested objects must be JSON strings. */
function toFormData(body: Record<string, any>): FormData | undefined {
  if (!UPLOAD_FIELDS.some((field) => body[field])) return undefined

  const form = new FormData()
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue
    if (value instanceof Blob) form.append(key, value)
    else form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
  }
  return form
}
