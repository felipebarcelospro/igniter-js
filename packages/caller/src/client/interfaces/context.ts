import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerManager } from '../../core/manager'
import type { IgniterCallerClientOperationsIndex } from './operations'
import type { IgniterCallerClientCacheManager } from '../managers/cache.manager'
import type { IgniterCallerClientEventsManager } from '../managers/events.manager'
import type { IgniterCallerClientMutationManager } from '../managers/mutation.manager'
import type { IgniterCallerClientPersistenceManager } from '../managers/persistence.manager'
import type { IgniterCallerClientQueryManager } from '../managers/query.manager'
import type { IgniterCallerClientRequestManager } from '../managers/request.manager'
import type { IgniterCallerClientSessionManager } from '../managers/session.manager'
import type {
  IgniterCallerClientResetOptions,
  IgniterCallerClientTransport,
} from './session'

/**
 * Refetch callback registered by query observers for invalidation.
 *
 * @param hard - When `true`, bypasses stale-time and forces a network fetch.
 */
export type IgniterCallerClientRefetchFn = (hard?: boolean) => void

/**
 * Map of query-key prefixes to subscribed refetch callbacks.
 */
export type IgniterCallerClientListeners = Map<
  string,
  Set<IgniterCallerClientRefetchFn>
>

/**
 * Shared React context value for the single-caller Provider.
 *
 * @typeParam TCaller - Concrete manager type.
 * @typeParam TSession - Typed session data.
 */
export interface IgniterCallerClientContextValue<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
> {
  /** Underlying HTTP manager instance. */
  caller: TCaller
  /** Runtime operations index built from schemas (may be empty). */
  operationsIndex: IgniterCallerClientOperationsIndex
  /** Shared cache manager instance. */
  cache: IgniterCallerClientCacheManager
  /** Session resolution manager. */
  sessionManager: IgniterCallerClientSessionManager<TSession>
  /** Runtime request overlay manager. */
  requestManager: IgniterCallerClientRequestManager
  /** Lifecycle event bus. */
  eventsManager: IgniterCallerClientEventsManager<TSession>
  /** Query orchestration manager. */
  queryManager: IgniterCallerClientQueryManager<TSession>
  /** Mutation orchestration manager. */
  mutationManager: IgniterCallerClientMutationManager<TSession>
  /** Optional persistence manager. */
  persistenceManager?: IgniterCallerClientPersistenceManager
  /** Legacy global error handler. */
  onError?: (error: IgniterError) => void
  /** Registers a refetch listener for a query key. */
  register: (key: string, refetch: IgniterCallerClientRefetchFn) => void
  /** Unregisters a refetch listener. */
  unregister: (key: string, refetch: IgniterCallerClientRefetchFn) => void
  /** Invalidates cache entries by key prefix and notifies listeners. */
  invalidate: (keys: string | string[], data?: unknown) => void
  /** Unified reset for cache / session / request / all. */
  reset: (options: IgniterCallerClientResetOptions) => void
  /** Bumps React state when session/request overlays change. */
  notifyState: () => void
  /** Active refetch listeners. */
  listeners: IgniterCallerClientListeners
  /**
   * Resolves merged transport for the next HTTP call
   * (session → request overlay). Does not include per-call options.
   */
  resolveTransport: () => Promise<IgniterCallerClientTransport>
}
