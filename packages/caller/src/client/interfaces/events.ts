import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerClientSessionStrategy } from './session'

/**
 * Shared request metadata attached to query/mutation events.
 */
export interface IgniterCallerClientEventRequestMeta {
  /** Route path template. */
  path: string
  /** HTTP method. */
  method: string
  /** Reduce-API resource key when known. */
  resource?: string
  /** Reduce-API operation id when known. */
  operationId?: string
  /** Whether the response was served from cache. */
  fromCache: boolean
  /** Wall-clock duration in milliseconds. */
  durationMs: number
}

/**
 * Query lifecycle event.
 *
 * @typeParam TSession - Session data type when attached.
 */
export type IgniterCallerClientQueryEvent<TSession = unknown> =
  IgniterCallerClientEventRequestMeta & {
    type: 'query'
    event: 'loading' | 'success' | 'error' | 'settled'
    data?: unknown
    error?: IgniterError
    session?: TSession | null
  }

/**
 * Mutation lifecycle event.
 *
 * @typeParam TSession - Session data type when attached.
 */
export type IgniterCallerClientMutationEvent<TSession = unknown> =
  IgniterCallerClientEventRequestMeta & {
    type: 'mutation'
    event: 'loading' | 'success' | 'error' | 'settled'
    data?: unknown
    error?: IgniterError
    session?: TSession | null
  }

/**
 * Session lifecycle event.
 *
 * @typeParam TSession - Session data type.
 */
export type IgniterCallerClientSessionEvent<TSession = unknown> = {
  type: 'session'
  event: 'resolving' | 'resolved' | 'error' | 'cleared' | 'updated'
  strategy: IgniterCallerClientSessionStrategy
  durationMs?: number
  data?: TSession | null
  error?: unknown
}

/**
 * Discriminated union of all client lifecycle events (DevTools-ready).
 *
 * @typeParam TSession - Session data type.
 */
export type IgniterCallerClientEvent<TSession = unknown> =
  | IgniterCallerClientQueryEvent<TSession>
  | IgniterCallerClientMutationEvent<TSession>
  | IgniterCallerClientSessionEvent<TSession>

/**
 * Canonical event listener for {@link IgniterCallerProvider}.
 *
 * @typeParam TSession - Session data type.
 */
export type IgniterCallerClientOnEvent<TSession = unknown> = (
  event: IgniterCallerClientEvent<TSession>,
) => void

/**
 * Ergonomic Provider shortcuts that receive narrow event slices.
 * All shortcuts also flow through {@link IgniterCallerClientOnEvent} when set.
 *
 * @typeParam TSession - Session data type.
 */
export interface IgniterCallerClientEventShortcuts<TSession = unknown> {
  onQueryLoading?: (event: IgniterCallerClientQueryEvent<TSession>) => void
  onQuerySuccess?: (event: IgniterCallerClientQueryEvent<TSession>) => void
  onQueryError?: (event: IgniterCallerClientQueryEvent<TSession>) => void
  onQuerySettled?: (event: IgniterCallerClientQueryEvent<TSession>) => void
  onMutationLoading?: (
    event: IgniterCallerClientMutationEvent<TSession>,
  ) => void
  onMutationSuccess?: (
    event: IgniterCallerClientMutationEvent<TSession>,
  ) => void
  onMutationError?: (event: IgniterCallerClientMutationEvent<TSession>) => void
  onMutationSettled?: (
    event: IgniterCallerClientMutationEvent<TSession>,
  ) => void
  onSessionResolving?: (
    event: IgniterCallerClientSessionEvent<TSession>,
  ) => void
  onSessionResolved?: (
    event: IgniterCallerClientSessionEvent<TSession>,
  ) => void
  onSessionError?: (event: IgniterCallerClientSessionEvent<TSession>) => void
  onSessionCleared?: (event: IgniterCallerClientSessionEvent<TSession>) => void
  onSessionUpdated?: (event: IgniterCallerClientSessionEvent<TSession>) => void
}
