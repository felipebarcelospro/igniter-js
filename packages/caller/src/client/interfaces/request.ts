import type { IgniterCallerClientTransport } from './session'

/**
 * Runtime request overlay API (`api.request`).
 *
 * Merged after session transport and before per-call options.
 */
export interface IgniterCallerClientRequestApi {
  /** Returns a shallow copy of the current overlay. */
  get: () => IgniterCallerClientTransport
  /** Merges a partial transport overlay (headers/cookies/query shallow-merge). */
  set: (patch: IgniterCallerClientTransport) => void
  /** Clears the entire request overlay. */
  reset: () => void
}
