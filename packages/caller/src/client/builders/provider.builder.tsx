'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import type { IgniterCallerManager } from '../../core/manager'
import type { IgniterCallerClient } from '../interfaces/client'
import type {
  IgniterCallerClientContextValue,
  IgniterCallerClientListeners,
  IgniterCallerClientRefetchFn,
} from '../interfaces/context'
import type { IgniterCallerClientEventShortcuts } from '../interfaces/events'
import type { IgniterCallerClientProviderProps } from '../interfaces/provider'
import type { IgniterCallerClientResetOptions } from '../interfaces/session'
import { IgniterCallerClientOperationsIndexManager } from '../utils/operations-index'
import { IgniterCallerClientCacheManager } from '../managers/cache.manager'
import { IgniterCallerClientEventsManager } from '../managers/events.manager'
import { IgniterCallerClientMutationManager } from '../managers/mutation.manager'
import { IgniterCallerClientPersistenceManager } from '../managers/persistence.manager'
import { IgniterCallerClientQueryManager } from '../managers/query.manager'
import { IgniterCallerClientRequestManager } from '../managers/request.manager'
import { IgniterCallerClientSessionManager } from '../managers/session.manager'
import { createIgniterCallerClient } from './client.builder'

const IgniterCallerClientReactContext = createContext<
  IgniterCallerClientContextValue<any, any> | undefined
>(undefined)

/**
 * React Provider that wires a single {@link IgniterCallerManager} into
 * the Igniter Caller React client (reduce API, hooks, cache, session).
 *
 * @typeParam TCaller - Concrete manager instance type.
 * @typeParam TSession - Typed session data (match `useIgniterCaller` second generic).
 *
 * @example
 * ```tsx
 * <IgniterCallerProvider
 *   caller={api}
 *   session={{
 *     strategy: 'ttl',
 *     ttlMs: 30_000,
 *     schema: AppSessionSchema,
 *     resolve: async () => ({
 *       headers: { Authorization: `Bearer ${token}` },
 *       data: { id: '1', name: 'Ada' },
 *     }),
 *   }}
 *   onEvent={(e) => console.log(e)}
 * >
 *   <App />
 * </IgniterCallerProvider>
 * ```
 */
export function IgniterCallerProvider<
  TCaller extends IgniterCallerManager<any, any> | object,
  TSession = unknown,
>(
  props: IgniterCallerClientProviderProps<TCaller, TSession> &
    PropsWithChildren,
) {
  const {
    caller,
    session,
    persistence,
    onEvent,
    onError,
    children,
    onQueryLoading,
    onQuerySuccess,
    onQueryError,
    onQuerySettled,
    onMutationLoading,
    onMutationSuccess,
    onMutationError,
    onMutationSettled,
    onSessionResolving,
    onSessionResolved,
    onSessionError,
    onSessionCleared,
    onSessionUpdated,
  } = props

  const shortcuts = useMemo<IgniterCallerClientEventShortcuts<TSession>>(
    () => ({
      onQueryLoading,
      onQuerySuccess,
      onQueryError,
      onQuerySettled,
      onMutationLoading,
      onMutationSuccess,
      onMutationError,
      onMutationSettled,
      onSessionResolving,
      onSessionResolved,
      onSessionError,
      onSessionCleared,
      onSessionUpdated,
    }),
    [
      onQueryLoading,
      onQuerySuccess,
      onQueryError,
      onQuerySettled,
      onMutationLoading,
      onMutationSuccess,
      onMutationError,
      onMutationSettled,
      onSessionResolving,
      onSessionResolved,
      onSessionError,
      onSessionCleared,
      onSessionUpdated,
    ],
  )

  const [listeners] = useState<IgniterCallerClientListeners>(() => new Map())
  const [stateVersion, setStateVersion] = useState(0)

  const [managers] = useState(() => {
    const cache = new IgniterCallerClientCacheManager()
    const sessionManager = new IgniterCallerClientSessionManager<TSession>(
      session,
    )
    const requestManager = new IgniterCallerClientRequestManager()
    const eventsManager = new IgniterCallerClientEventsManager<TSession>()
    sessionManager.setEventsManager(eventsManager)

    const queryManager = new IgniterCallerClientQueryManager<TSession>(
      cache,
      sessionManager,
      requestManager,
      eventsManager,
    )
    const mutationManager = new IgniterCallerClientMutationManager<TSession>(
      sessionManager,
      requestManager,
      eventsManager,
    )
    const persistenceManager =
      persistence?.enabled === true
        ? new IgniterCallerClientPersistenceManager(persistence)
        : undefined

    const schemas =
      typeof (caller as IgniterCallerManager<any, any>).getSchemas === 'function'
        ? (caller as IgniterCallerManager<any, any>).getSchemas()
        : undefined
    const operationsIndex = schemas
      ? IgniterCallerClientOperationsIndexManager.build(schemas)
      : {}

    return {
      cache,
      sessionManager,
      requestManager,
      eventsManager,
      queryManager,
      mutationManager,
      persistenceManager,
      operationsIndex,
    }
  })

  useEffect(() => {
    managers.eventsManager.configure({ onEvent, shortcuts })
  }, [managers, onEvent, shortcuts])

  const notifyState = useCallback(() => {
    setStateVersion((v) => v + 1)
  }, [])

  const register = useCallback(
    (key: string, refetch: IgniterCallerClientRefetchFn) => {
      const current = listeners.get(key) || new Set()
      current.add(refetch)
      listeners.set(key, current)
    },
    [listeners],
  )

  const unregister = useCallback(
    (key: string, refetch: IgniterCallerClientRefetchFn) => {
      const current = listeners.get(key)
      if (!current) return
      current.delete(refetch)
      if (current.size === 0) listeners.delete(key)
    },
    [listeners],
  )

  const notifyPrefix = useCallback(
    (prefix: string) => {
      listeners.forEach((refetchFns, registeredKey) => {
        if (registeredKey.startsWith(prefix)) {
          refetchFns.forEach((refetch) => refetch(true))
        }
      })
    },
    [listeners],
  )

  const invalidate = useCallback(
    (keys: string | string[], data?: unknown) => {
      const keysArray = Array.isArray(keys) ? keys : [keys]
      keysArray.forEach((prefix) => {
        if (data !== undefined) {
          managers.cache.replacePrefix(prefix, data)
        } else {
          managers.cache.clearPrefix(prefix)
        }
        listeners.forEach((refetchFns, registeredKey) => {
          if (registeredKey.startsWith(prefix)) {
            refetchFns.forEach((refetch) => refetch(true))
          }
        })
      })
      managers.persistenceManager?.broadcastInvalidate(keysArray)
      managers.persistenceManager?.persist(managers.cache)
    },
    [listeners, managers],
  )

  const reset = useCallback(
    (options: IgniterCallerClientResetOptions) => {
      const { scope } = options

      if (scope === 'cache' || scope === 'all') {
        managers.cache.clearAll()
        listeners.forEach((refetchFns) => {
          refetchFns.forEach((refetch) => refetch(true))
        })
        managers.persistenceManager?.broadcastInvalidate([''])
        managers.persistenceManager?.clear()
      }

      if (scope === 'session' || scope === 'all') {
        if (scope === 'all') {
          managers.sessionManager.clear()
        } else {
          managers.sessionManager.clear()
          managers.sessionManager.refresh()
        }
      }

      if (scope === 'request' || scope === 'all') {
        managers.requestManager.reset()
      }

      if (scope === 'all') {
        listeners.clear()
      }

      notifyState()
    },
    [listeners, managers, notifyState],
  )

  const resolveTransport = useCallback(async () => {
    const resolved = await managers.sessionManager.resolve()
    return managers.requestManager.mergeWithSession(
      managers.sessionManager.toTransport(resolved),
    )
  }, [managers])

  useEffect(() => {
    const persistenceManager = managers.persistenceManager
    if (!persistenceManager) return

    persistenceManager.start(
      managers.cache,
      (keys) => {
        keys.forEach((prefix) => notifyPrefix(prefix))
      },
      () => {
        listeners.forEach((refetchFns) => {
          refetchFns.forEach((refetch) => refetch(true))
        })
      },
    )

    return () => persistenceManager.stop()
  }, [managers, listeners, notifyPrefix])

  const value = useMemo<IgniterCallerClientContextValue<TCaller, TSession>>(
    () => ({
      caller,
      operationsIndex: managers.operationsIndex,
      cache: managers.cache,
      sessionManager: managers.sessionManager,
      requestManager: managers.requestManager,
      eventsManager: managers.eventsManager,
      queryManager: managers.queryManager,
      mutationManager: managers.mutationManager,
      persistenceManager: managers.persistenceManager,
      onError,
      register,
      unregister,
      invalidate,
      reset,
      notifyState,
      listeners,
      resolveTransport,
    }),
    [
      caller,
      managers,
      onError,
      register,
      unregister,
      invalidate,
      reset,
      notifyState,
      listeners,
      resolveTransport,
      stateVersion,
    ],
  )

  return (
    <IgniterCallerClientReactContext.Provider value={value}>
      {children}
    </IgniterCallerClientReactContext.Provider>
  )
}

/**
 * Returns the raw Provider context value.
 *
 * @throws When used outside {@link IgniterCallerProvider}.
 */
export function useIgniterCallerContext<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
>(): IgniterCallerClientContextValue<TCaller, TSession> {
  const context = useContext(
    IgniterCallerClientReactContext,
  ) as IgniterCallerClientContextValue<TCaller, TSession> | undefined

  if (!context) {
    throw new Error(
      'IgniterCallerProvider is missing. Wrap your app with <IgniterCallerProvider>.',
    )
  }

  return context
}

/**
 * Returns the typed React client for the Provider's single caller.
 *
 * @typeParam TCaller - Concrete manager type (pass `typeof api`).
 * @typeParam TSession - Session data type (recommend `z.infer<typeof schema>`).
 *
 * @example
 * ```tsx
 * // lib/caller.ts
 * export type AppSession = z.infer<typeof AppSessionSchema>
 * export const useAppCaller = () => useIgniterCaller<typeof apiManager, AppSession>()
 *
 * const api = useAppCaller()
 * api.accounts.list.useQuery()
 * api.useSession()
 * ```
 */
export function useIgniterCaller<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
>(): IgniterCallerClient<TCaller, TSession> {
  const context = useIgniterCallerContext<TCaller, TSession>()
  return useMemo(
    () => createIgniterCallerClient<TCaller, TSession>(context),
    [context],
  )
}
