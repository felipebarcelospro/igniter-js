import { IgniterError, type IgniterLogger } from "@igniter-js/common";

/**
 * Stable error codes emitted by `IgniterCaller`.
 */
export type IgniterCallerErrorCode =
  | 'IGNITER_CALLER_HTTP_ERROR'
  | 'IGNITER_CALLER_MOCK_HTTP_ERROR'
  | 'IGNITER_CALLER_TIMEOUT'
  | 'IGNITER_CALLER_REQUEST_VALIDATION_FAILED'
  | 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED'
  | 'IGNITER_CALLER_SCHEMA_DUPLICATE'
  | 'IGNITER_CALLER_SCHEMA_INVALID'
  | 'IGNITER_CALLER_UNKNOWN_ERROR'

/**
 * Operation identifiers used to describe where an error happened.
 */
export type IgniterCallerOperation =
  | 'execute'
  | 'download'
  | 'buildRequest'
  | 'parseResponse'
  | 'validateRequest'
  | 'validateResponse'
  | 'buildSchema'

/**
 * Resolves how `details` is exposed on {@link IgniterCallerError}.
 *
 * - Default `unknown` → optional (`details?`)
 * - Concrete `TDetails` → required (`details: TDetails`)
 */
export type IgniterCallerErrorDetailsValue<TDetails> = unknown extends TDetails
  ? TDetails | undefined
  : TDetails

/**
 * Payload used to create an {@link IgniterCallerError}.
 *
 * `details` is required when `TDetails` is a concrete type; optional when
 * `TDetails` is the default `unknown`.
 */
export type IgniterCallerErrorPayload<
  TCode extends string = IgniterCallerErrorCode,
  TDetails = unknown,
> = {
  /** Machine-readable error code. */
  code: TCode
  /** Where the error happened. */
  operation: IgniterCallerOperation
  /** Human-readable message. */
  message: string
  /** Optional HTTP status code when surfacing errors through HTTP boundaries. */
  statusCode?: number
  /** Optional HTTP status text (when available). */
  statusText?: string
  /** Arbitrary metadata for debugging. */
  metadata?: Record<string, unknown>
  /** Optional original cause. */
  cause?: Error
  /** Optional logger used by IgniterError. */
  logger?: IgniterLogger
} & (unknown extends TDetails
  ? { details?: TDetails }
  : { details: TDetails })

/**
 * Typed error for predictable failures in `IgniterCaller`.
 *
 * Propagates generics from {@link IgniterError} so domain codes and details
 * can be narrowed via `error.code`.
 *
 * Overrides the base `details?` so concrete `TDetails` are required on the
 * typed instance (e.g. after adapter narrowing on `error.code`).
 */
export class IgniterCallerError<
  TCode extends string = IgniterCallerErrorCode,
  TDetails = unknown,
> extends IgniterError<TCode, TDetails> {
  /** Operation that produced the error. */
  readonly operation: IgniterCallerOperation
  /** Optional HTTP status text. */
  readonly statusText?: string
  /** Optional original error cause. */
  declare readonly cause?: Error

  /**
   * Diagnostic details.
   *
   * Required when `TDetails` is concrete; optional only for the default
   * `unknown` (untyped) case.
   */
  declare readonly details: IgniterCallerErrorDetailsValue<TDetails>

  /**
   * Creates a new typed caller error.
   *
   * @param payload - Error payload with code, message, and metadata.
   */
  constructor(payload: IgniterCallerErrorPayload<TCode, TDetails>) {
    const metadata = {
      ...payload.metadata,
      operation: payload.operation,
      statusText: payload.statusText,
    }

    const details = (
      'details' in payload ? payload.details : undefined
    ) as TDetails | undefined

    super({
      code: payload.code,
      message: payload.message,
      statusCode: payload.statusCode,
      causer: '@igniter-js/caller',
      details,
      metadata,
      logger: payload.logger,
      cause: payload.cause,
    })

    this.name = 'IgniterCallerError'
    this.operation = payload.operation
    this.statusText = payload.statusText
    this.cause = payload.cause
  }

  /**
   * Type guard for `IgniterCallerError`.
   *
   * @param error - Value to check.
   */
  static is(error: unknown): error is IgniterCallerError {
    return error instanceof IgniterCallerError
  }
}
