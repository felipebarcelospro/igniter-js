/**
 * @fileoverview Response adapter contract for `@igniter-js/caller`.
 * @module @igniter-js/caller/types/adapter
 */

import type { IgniterCallerError } from '../errors/caller.error'
import type {
  MapIgniterErrorEnvelope,
  UnwrapIgniterSuccess,
} from '../adapters/igniter/igniter.adapter.types'
import type { MapErrorBodyToCallerError } from './response'
/**
 * Context passed to response adapters during `execute()`.
 */
export type IgniterCallerAdaptContext = {
  /** HTTP status code of the response. */
  status: number
  /** Optional HTTP status text. */
  statusText?: string
  /** HTTP method of the request. */
  method?: string
  /** Resolved request URL. */
  url?: string
  /** Fallback human-readable message. */
  message?: string
  /** Optional transport fallback error code for mocks. */
  fallbackCode?: 'IGNITER_CALLER_HTTP_ERROR' | 'IGNITER_CALLER_MOCK_HTTP_ERROR'
}

/**
 * Pluggable adapter that remaps OpenAPI/wire response bodies to the `execute()` DX.
 *
 * Validation always runs against wire schemas first; the adapter runs afterward.
 * Implementations must expose a stable `kind` string used by {@link AdaptSuccess}
 * and {@link AdaptErrorBodies} for compile-time discrimination.
 *
 * @example
 * ```ts
 * const api = IgniterCaller.create()
 *   .withSchemas(schemas)
 *   .withAdapter(IgniterCallerCoreAdapter.create())
 *   .build()
 * ```
 */
export interface IgniterCallerResponseAdapter<TKind extends string = string> {
  /**
   * Stable discriminator for type-level adaptation helpers.
   * Built-ins: `'identity'` | `'igniter-core'`.
   */
  readonly kind: TKind

  /**
   * Transform a validated success body into the value exposed as `result.data`.
   *
   * @param body - Validated wire success body.
   * @param ctx - Request/response context.
   */
  adaptSuccess(body: unknown, ctx: IgniterCallerAdaptContext): unknown

  /**
   * Transform an error body into a typed {@link IgniterCallerError}.
   *
   * @param body - Parsed (and optionally validated) error body.
   * @param ctx - Request/response context.
   */
  adaptError(
    body: unknown,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown>
}

/**
 * Adapt a success wire body using the adapter `kind`.
 */
export type AdaptSuccess<TAdapter, TWire> = TAdapter extends {
  readonly kind: 'igniter-core'
}
  ? UnwrapIgniterSuccess<TWire>
  : TWire

/**
 * Adapt a single error wire body using the adapter `kind`.
 */
export type AdaptErrorBody<TAdapter, TWire> = TAdapter extends {
  readonly kind: 'igniter-core'
}
  ? MapIgniterErrorEnvelope<TWire>
  : MapErrorBodyToCallerError<TWire>

/**
 * Distribute {@link AdaptErrorBody} over a union of wire error bodies.
 */
export type AdaptErrorBodies<TAdapter, TWire> = [TWire] extends [never]
  ? never
  : TWire extends any
    ? AdaptErrorBody<TAdapter, TWire>
    : never
