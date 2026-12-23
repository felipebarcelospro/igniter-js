import type { IgniterError } from "@igniter-js/common";
import type { IgniterCallerError, IgniterCallerErrorCode } from "../errors/caller.error";

/**
 * Discriminated response envelope for `execute()`.
 *
 * - Success: `ok: true` with typed `data` (never `error`)
 * - Failure: `ok: false` with typed `error` (never `data`)
 */
export type IgniterCallerApiResponse<TData, TError = IgniterError> =
  | {
      ok: true
      data: TData
      error?: undefined
      status: number
      headers?: Headers
    }
  | {
      ok: false
      data?: undefined
      error: TError
      status: number
      headers?: Headers
    }

/**
 * Response object for file downloads.
 * @deprecated Use execute() with responseType<File>() instead
 */
export interface IgniterCallerFileResponse {
  /** File instance when download succeeds. */
  file: File | null
  /** Error instance when download fails. */
  error: Error | null
}

/**
 * Supported response content types that can be auto-detected.
 */
export type IgniterCallerResponseContentType =
  | 'json'
  | 'xml'
  | 'csv'
  | 'text'
  | 'html'
  | 'blob'
  | 'stream'
  | 'arraybuffer'
  | 'formdata'

/**
 * Content types that support schema validation.
 */
export type IgniterCallerValidatableContentType = 'json' | 'xml' | 'csv'

/**
 * Marker types for responseType() to indicate expected response format.
 * These are used for typing only and don't affect runtime behavior.
 */
export type IgniterCallerResponseMarker =
  | File
  | Blob
  | ReadableStream
  | ArrayBuffer
  | FormData

/**
 * Extract a literal `code` field from an error body schema output, when present.
 */
export type ExtractErrorCode<T> = T extends { code: infer C }
  ? C extends string
    ? C
    : never
  : never

/**
 * Extract `details` from an Igniter-style error body, falling back to the body itself.
 */
export type ExtractErrorDetails<T> = T extends { details: infer D }
  ? D
  : T

/**
 * Map a validated error body to a typed {@link IgniterCallerError}.
 *
 * - Bodies with a string `code` become domain errors (`IgniterError<code, details>`)
 * - Otherwise wrap as `IGNITER_CALLER_HTTP_ERROR` with the body as details
 */
export type MapErrorBodyToCallerError<TBody> =
  ExtractErrorCode<TBody> extends never
    ? IgniterCallerError<'IGNITER_CALLER_HTTP_ERROR', TBody>
    : IgniterCallerError<ExtractErrorCode<TBody>, ExtractErrorDetails<TBody>>

/**
 * Transport / framework errors always available on failed execute results.
 */
export type IgniterCallerTransportError = IgniterCallerError<
  IgniterCallerErrorCode,
  unknown
>
