/**
 * @fileoverview Type-level helpers for the Igniter core response adapter.
 * @module @igniter-js/caller/adapters/igniter
 */

import type { IgniterCallerError } from '../../errors/caller.error'
import type { MapErrorBodyToCallerError } from '../../types/response'

/**
 * Unwrap Igniter success envelope `{ data: T, error: null }` → `T`.
 */
export type UnwrapIgniterSuccess<T> = T extends {
  data: infer D
  error: null
}
  ? D
  : T extends { data: infer D; error?: null }
    ? D
    : T

/**
 * Distribute domain `error.data` variants into typed caller errors.
 *
 * Prefer `details` when present (including optional); otherwise keep the domain
 * payload as details.
 */
type DistributeDomainError<D> = D extends {
  code: infer C extends string
}
  ? IgniterCallerError<
      C,
      D extends { details?: infer Det } ? Det : D
    >
  : never

/**
 * Map framework-level `error.code` (`ERR_*`) when present.
 */
type MapIgniterFrameworkError<E, TFallback> = E extends {
  code: infer C extends string
}
  ? IgniterCallerError<C, E>
  : IgniterCallerError<'IGNITER_CALLER_HTTP_ERROR', TFallback>

/**
 * Prefer domain codes from `error.data`, and always include framework `error.code`
 * for envelopes without domain payload (e.g. 500).
 */
type MapIgniterErrorObject<E, TFallback> = E extends null | undefined
  ? IgniterCallerError<'IGNITER_CALLER_HTTP_ERROR', TFallback>
  : E extends { data?: infer Domain }
    ?
        | ([NonNullable<Domain>] extends [never]
            ? never
            : DistributeDomainError<NonNullable<Domain>>)
        | MapIgniterFrameworkError<E, TFallback>
    : MapIgniterFrameworkError<E, TFallback>

/**
 * Map an Igniter error envelope to {@link IgniterCallerError}.
 *
 * Priority at runtime (see {@link IgniterCallerCoreAdapter}):
 * 1. Domain `error.data.code` (+ `details`)
 * 2. Framework `error.code` (`ERR_*`)
 * 3. `IGNITER_CALLER_HTTP_ERROR` with the full body
 *
 * At the type level, domain and framework codes are both present in the union
 * so consumers can narrow either.
 */
export type MapIgniterErrorEnvelope<T> = T extends {
  data: unknown
  error: infer E
}
  ? MapIgniterErrorObject<E, T>
  : MapErrorBodyToCallerError<T>
