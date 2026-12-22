/**
 * WhatsApp HTTP Client
 * 
 * Pre-configured HTTP client for making requests to the WhatsApp Cloud API.
 * Similar to axios.create() - comes with token and base URL pre-configured.
 */

import type { BotLogger } from '../../types/bot.types'
import type { AdapterClient } from '../../types/adapter'
import { createHttpClient, type BotHttpOptions } from '../../utils/http-client'
import { WHATSAPP_GRAPH_API_URL } from './whatsapp.constants'

/**
 * Creates a pre-configured HTTP client for the WhatsApp Cloud API
 * Similar to axios.create() - comes with token and base URL pre-configured
 * 
 * @param phoneNumberId - WhatsApp phone number ID
 * @param token - WhatsApp Cloud API access token
 * @param logger - Optional logger for debug/errors
 * @returns Pre-configured HTTP client
 * 
 * @example
 * ```typescript
 * const adapter = whatsapp({ token: '123', phone: '456' })
 * const client = adapter.client
 * 
 * // Make GET request
 * const templates = await client.get('/message_templates')
 * 
 * // Make POST request with body
 * const message = await client.post('/messages', {
 *   messaging_product: 'whatsapp',
 *   to: '123',
 *   type: 'text',
 *   text: { body: 'Hello' }
 * })
 * ```
 */
export function createWhatsAppClient(
  phoneNumberId: string,
  token: string,
  logger?: BotLogger,
  http?: BotHttpOptions,
): AdapterClient<any> {
  return createHttpClient({
    name: 'WhatsApp',
    baseURL: `${WHATSAPP_GRAPH_API_URL}/${phoneNumberId}`,
    headers: { Authorization: `Bearer ${token}` },
    logger,
    http,
    getError: ({ error }) =>
      error ? [error.message, error.error_data?.details].filter(Boolean).join(' - ') || 'unknown error' : undefined,
  })
}
