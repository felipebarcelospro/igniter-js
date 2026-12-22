/**
 * Discord HTTP Client
 * 
 * Pre-configured HTTP client for making requests to the Discord API.
 * Similar to axios.create() - comes with token and base URL pre-configured.
 */

import type { BotLogger } from '../../types/bot.types'
import type { AdapterClient } from '../../types/adapter'
import { createHttpClient, type BotHttpOptions } from '../../utils/http-client'

const DISCORD_API_BASE = 'https://discord.com/api/v10'

/**
 * Creates a pre-configured HTTP client for the Discord API.
 * Similar to axios.create() - comes with token and base URL pre-configured.
 * 
 * @param token - Discord bot token
 * @param logger - Optional logger for debug/errors
 * @returns Pre-configured HTTP client
 * 
 * @example
 * ```typescript
 * const adapter = discord({ token: '123' })
 * const client = adapter.client
 * 
 * // Make GET request
 * const me = await client.get('/users/@me')
 * 
 * // Make POST request with body
 * const message = await client.post('/channels/123/messages', {
 *   content: 'Hello'
 * })
 * 
 * // Custom request
 * const result = await client.request({
 *   method: 'POST',
 *   endpoint: '/channels/123/messages',
 *   body: { content: 'Hello' }
 * })
 * ```
 */
export function createDiscordClient(
  token: string,
  logger?: BotLogger,
  http?: BotHttpOptions,
): AdapterClient<any> {
  return createHttpClient({
    name: 'Discord',
    baseURL: DISCORD_API_BASE,
    headers: {
      Authorization: `Bot ${token}`,
      'User-Agent': 'DiscordBot (https://igniterjs.com, 1.0)',
    },
    logger,
    http,
    toFormData,
    getError: (result) => (typeof result?.code === 'number' && result?.message ? describeError(result) : undefined),
  })
}

/** Discord explains invalid fields only in the nested `errors` object. */
const describeError = (result: any): string =>
  result.errors ? `${result.message}: ${JSON.stringify(result.errors)}` : result.message

function toFormData(body: Record<string, any>): FormData | undefined {
  const { file, files, payload_json, ...fields } = body
  const uploads: File[] = Array.isArray(files) ? files : file ? [file] : []
  if (uploads.length === 0) return undefined

  const form = new FormData()
  uploads.forEach((upload, index) => form.append(`files[${index}]`, upload))
  const payload = payload_json ?? fields
  form.append('payload_json', typeof payload === 'string' ? payload : JSON.stringify(payload))
  return form
}
