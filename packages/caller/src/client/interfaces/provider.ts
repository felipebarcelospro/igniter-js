import type { IgniterError } from '@igniter-js/common'
import type { ReactNode } from 'react'
import type { IgniterCallerManager } from '../../core/manager'
import type {
  IgniterCallerClientEventShortcuts,
  IgniterCallerClientOnEvent,
} from './events'
import type { IgniterCallerClientPersistenceOptions } from './persistence'
import type { IgniterCallerClientSessionOptions } from './session'

/**
 * Props for {@link IgniterCallerProvider}.
 *
 * @typeParam TCaller - Concrete {@link IgniterCallerManager} instance type.
 * @typeParam TSession - Typed session data (pass as second generic on hooks).
 */
export interface IgniterCallerClientProviderProps<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
> extends IgniterCallerClientEventShortcuts<TSession> {
  /** Single HTTP caller manager instance. */
  caller: TCaller
  /**
   * Optional typed session configuration (resolve + strategy + schema).
   * When omitted, requests only use the runtime `api.request` overlay + call options.
   */
  session?: IgniterCallerClientSessionOptions<TSession, unknown>
  /** Optional multi-tab persistence configuration. */
  persistence?: IgniterCallerClientPersistenceOptions
  /**
   * Canonical lifecycle listener (query / mutation / session).
   * Prefer this for DevTools and analytics; shortcuts also forward here.
   */
  onEvent?: IgniterCallerClientOnEvent<TSession>
  /**
   * Global error handler for failed queries/mutations (in addition to events).
   * @deprecated Prefer `onEvent` / `onQueryError` / `onMutationError`.
   */
  onError?: (error: IgniterError) => void
  /** React children. */
  children: ReactNode
}
