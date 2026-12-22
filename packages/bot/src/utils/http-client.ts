import type { AdapterClient } from '../types/adapter'
import type { BotLogger } from '../types/bot.types'

/** Network behavior shared by every platform client. */
export interface BotHttpOptions {
  /** Request timeout in milliseconds. Default: 60 seconds. */
  timeout?: number
  /** Retries after the platform answers "too many requests". Default: 2. */
  retries?: number
}

/** Error answered by a platform API. */
export class BotApiError extends Error {
  constructor(
    message: string,
    /** HTTP status code. */
    public status: number,
    /** Response body, as sent by the platform. */
    public response?: unknown,
    /** Seconds to wait before trying again, when rate limited. */
    public retryAfter?: number,
  ) {
    super(message)
    this.name = 'BotApiError'
  }
}

/** Longer waits are reported to the caller instead of blocking the handler. */
const MAX_RETRY_WAIT_SECONDS = 60

/**
 * Creates the HTTP client used by webhook-based adapters.
 *
 * Only rate-limited requests are retried: the platform did not run them, so
 * retrying never sends the same message twice.
 */
export function createHttpClient(params: {
  /** Name used in errors, e.g. "Telegram". */
  name: string
  baseURL: string
  headers?: Record<string, string>
  logger?: BotLogger
  http?: BotHttpOptions
  /** Converts a body to multipart when the platform needs it. */
  toFormData?: (body: Record<string, any>) => FormData | undefined
  /** Extracts the error message from a response, or undefined when it succeeded. */
  getError?: (result: any) => string | undefined
  /** Extracts the relevant part of a successful response. */
  getResult?: (result: any) => any
}): AdapterClient<any> {
  const { name, baseURL, logger, http = {}, toFormData, getError, getResult = (r) => r } = params
  const label = `[${name.toLowerCase()}-client]`

  const request = async <T = any>(options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
    endpoint: string
    body?: Record<string, any>
    params?: Record<string, any>
    headers?: Record<string, string>
  }): Promise<T> => {
    const { method, endpoint, body } = options
    const query = options.params
      ? `?${new URLSearchParams(Object.entries(options.params).map(([k, v]) => [k, String(v)]))}`
      : ''

    const headers: Record<string, string> = { ...params.headers }
    let payload: BodyInit | undefined
    if (method !== 'GET' && body) {
      const form = body instanceof FormData ? body : toFormData?.(body)
      payload = form ?? JSON.stringify(body)
      // For multipart, fetch sets the content type with its boundary
      if (!form) headers['Content-Type'] = 'application/json'
    }

    const maxRetries = http.retries ?? 2
    for (let attempt = 0; ; attempt++) {
      logger?.debug?.(`${label} request`, { method, endpoint })
      const response = await fetch(`${baseURL}${endpoint}${query}`, {
        method,
        headers: { ...headers, ...options.headers },
        body: payload,
        signal: AbortSignal.timeout(http.timeout ?? 60_000),
      })

      // Gateways may answer errors with HTML, and some endpoints answer nothing
      const text = await response.text()
      let result: any = {}
      if (text) {
        try {
          result = JSON.parse(text)
        } catch {
          result = { data: text }
        }
      }

      const failure = getError?.(result)
      if (response.ok && failure === undefined) return getResult(result) as T

      const retryAfter = Number(
        result?.parameters?.retry_after ?? result?.retry_after ?? response.headers.get('retry-after') ?? NaN,
      )
      const waitSeconds = Number.isFinite(retryAfter) ? retryAfter : 2 ** attempt
      if (response.status === 429 && attempt < maxRetries && waitSeconds <= MAX_RETRY_WAIT_SECONDS) {
        logger?.warn?.(`${label} rate limited, retrying in ${waitSeconds}s`, { endpoint })
        await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000))
        continue
      }

      const message = failure || response.statusText || `HTTP ${response.status}`
      logger?.error?.(`${label} request failed`, { endpoint, status: response.status, error: message })
      throw new BotApiError(
        `${name} API error: ${message}`,
        response.status,
        result,
        Number.isFinite(retryAfter) ? retryAfter : undefined,
      )
    }
  }

  return {
    get: (endpoint, query) => request({ method: 'GET', endpoint, params: query }),
    post: (endpoint, body) => request({ method: 'POST', endpoint, body }),
    put: (endpoint, body) => request({ method: 'PUT', endpoint, body }),
    patch: (endpoint, body) => request({ method: 'PATCH', endpoint, body }),
    delete: (endpoint, query) => request({ method: 'DELETE', endpoint, params: query }),
    request,
  }
}
