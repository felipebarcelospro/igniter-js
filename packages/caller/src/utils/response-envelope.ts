import type { IgniterError } from '@igniter-js/common'
import {
  IgniterCallerError,
  type IgniterCallerErrorCode,
} from '../errors/caller.error'
import type { IgniterCallerApiResponse } from '../types/response'
import type { IgniterCallerSuccessStatus } from '../types/schemas'

/**
 * Runtime check for schema-defined success HTTP statuses (200 | 201 | 202 | 204).
 */
export function isCallerSuccessStatus(
  status: number,
): status is IgniterCallerSuccessStatus {
  return status === 200 || status === 201 || status === 202 || status === 204
}

/**
 * Build a successful execute() envelope.
 */
export function callerSuccess<TData>(
  data: TData,
  status = 200,
  headers?: Headers,
): Extract<IgniterCallerApiResponse<TData>, { ok: true }> {
  return {
    ok: true,
    data,
    status,
    headers,
  }
}

/**
 * Build a failed execute() envelope.
 */
export function callerFailure<TData = never, TError extends IgniterError = IgniterError>(
  error: TError,
  status?: number,
  headers?: Headers,
): Extract<IgniterCallerApiResponse<TData, TError>, { ok: false }> {
  return {
    ok: false,
    error,
    status: status ?? error.statusCode ?? 500,
    headers,
  }
}

/**
 * Map a validated (or raw) HTTP error body into an {@link IgniterCallerError}.
 *
 * - Object with string `code` → domain error; `details` field used when present
 * - Otherwise → `IGNITER_CALLER_HTTP_ERROR` with the body as details
 */
export function mapHttpErrorBody(
  body: unknown,
  options: {
    status: number
    statusText?: string
    message?: string
    url?: string
    method?: string
    fallbackCode?: IgniterCallerErrorCode
  },
): IgniterCallerError<string, unknown> {
  const fallbackCode = options.fallbackCode ?? 'IGNITER_CALLER_HTTP_ERROR'
  const baseMessage =
    options.message ||
    (typeof body === 'string' && body
      ? body
      : `HTTP error! status: ${options.status}`)

  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const record = body as Record<string, unknown>
    if (typeof record.code === 'string' && record.code.length > 0) {
      const details =
        'details' in record ? record.details : body
      const message =
        typeof record.message === 'string' ? record.message : baseMessage
      return new IgniterCallerError({
        code: record.code,
        operation: 'execute',
        message,
        statusCode: options.status,
        statusText: options.statusText,
        details,
        metadata: {
          method: options.method,
          url: options.url,
        },
      })
    }
  }

  return new IgniterCallerError({
    code: fallbackCode,
    operation: 'execute',
    message: baseMessage,
    statusCode: options.status,
    statusText: options.statusText,
    details: body,
    metadata: {
      method: options.method,
      url: options.url,
    },
  })
}

/**
 * Try to parse an error response body as JSON; fall back to text.
 */
export async function parseErrorResponseBody(
  response: Response,
): Promise<unknown> {
  const text = await response.text().catch(() => '')
  if (!text) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}
