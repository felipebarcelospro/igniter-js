'use client'

import { useCallback, useEffect, useState } from 'react'
import type { IgniterCallerManager } from '../../core/manager'
import type { IgniterCallerClient } from '../interfaces/client'
import type { IgniterCallerClientContextValue } from '../interfaces/context'
import type { IgniterCallerClientRequestVariables } from '../interfaces/hooks'
import type { IgniterCallerClientRequestApi } from '../interfaces/request'
import type {
  IgniterCallerClientSessionApi,
  IgniterCallerClientUseSessionOptions,
  IgniterCallerClientUseSessionResult,
} from '../interfaces/session'
import { buildOperationsTree } from './operations.builder'
import {
  createUseMutation,
  createUseQuery,
  createUseSuspenseQuery,
} from './hooks.builder'

/**
 * Applies merged request input onto a fluent request builder.
 */
function applyRequestInput(
  builder: {
    params: (params: Record<string, string | number | boolean>) => unknown
    query?: (query: Record<string, string | number | boolean>) => unknown
    headers: (headers: Record<string, string>) => unknown
    body: (body: unknown) => unknown
    signal?: (signal: AbortSignal) => unknown
    credentials?: (credentials: RequestCredentials) => unknown
  },
  input: {
    params?: Record<string, string | number | boolean>
    query?: Record<string, string | number | boolean>
    headers?: Record<string, string>
    body?: unknown
    signal?: AbortSignal
    credentials?: RequestCredentials
  },
) {
  if (input.query && Object.keys(input.query).length > 0) {
    if (typeof builder.query === 'function') {
      builder.query(input.query)
    } else {
      builder.params(input.query)
    }
  }

  if (input.params && Object.keys(input.params).length > 0) {
    builder.params(input.params)
  }

  if (input.headers && Object.keys(input.headers).length > 0) {
    builder.headers(input.headers)
  }

  if (input.body !== undefined) {
    builder.body(input.body)
  }

  if (input.signal && typeof builder.signal === 'function') {
    builder.signal(input.signal)
  }

  if (input.credentials && typeof builder.credentials === 'function') {
    builder.credentials(input.credentials)
  }
}

/**
 * Creates the public React client proxy for a single caller.
 *
 * @typeParam TCaller - Concrete manager type.
 * @typeParam TSession - Typed session data.
 * @param context - Provider context value.
 */
export function createIgniterCallerClient<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
>(
  context: IgniterCallerClientContextValue<TCaller, TSession>,
): IgniterCallerClient<TCaller, TSession> {
  const caller = context.caller as IgniterCallerManager<any, any>

  const buildRequest = (
    method: string,
    path: string,
    input: {
      params?: Record<string, string | number | boolean>
      query?: Record<string, string | number | boolean>
      headers?: Record<string, string>
      body?: unknown
      signal?: AbortSignal
      credentials?: RequestCredentials
    },
  ) => {
    if (!path) {
      throw new Error(
        'IgniterCallerClient: path is required when using hooks with the Caller client.',
      )
    }

    const methodKey = method.toLowerCase() as
      | 'get'
      | 'post'
      | 'put'
      | 'patch'
      | 'delete'
      | 'head'
      | 'options'

    const builder = (caller as any)[methodKey]?.(path)
    if (!builder) {
      throw new Error(`IgniterCallerClient: unsupported method "${method}"`)
    }

    applyRequestInput(builder, input)
    return builder as { execute: () => Promise<any> }
  }

  context.queryManager.setRequestExecutor(buildRequest)
  context.mutationManager.setRequestExecutor(buildRequest)

  const ctx = context as IgniterCallerClientContextValue<
    IgniterCallerManager<any, any>,
    TSession
  >

  const sessionApi: IgniterCallerClientSessionApi<TSession> = {
    get: () => context.sessionManager.getData(),
    set: (patch) => {
      context.sessionManager.set(patch)
      context.notifyState()
    },
    refresh: () => {
      context.sessionManager.refresh()
      context.notifyState()
    },
    clear: () => {
      context.sessionManager.clear()
      context.notifyState()
    },
  }

  const requestApi: IgniterCallerClientRequestApi = {
    get: () => context.requestManager.getAll(),
    set: (patch) => {
      context.requestManager.set(patch)
      context.notifyState()
    },
    reset: () => {
      context.requestManager.reset()
      context.notifyState()
    },
  }

  function useSession(
    options?: IgniterCallerClientUseSessionOptions<TSession>,
  ): IgniterCallerClientUseSessionResult<TSession> {
    const [data, setData] = useState<TSession | null>(() =>
      context.sessionManager.getData(),
    )
    const [error, setError] = useState<unknown | null>(() =>
      context.sessionManager.getError(),
    )
    const [isLoading, setIsLoading] = useState(false)

    const sync = useCallback(() => {
      setData(context.sessionManager.getData())
      setError(context.sessionManager.getError())
    }, [])

    const refresh = useCallback(async () => {
      setIsLoading(true)
      context.sessionManager.refresh()
      try {
        await context.sessionManager.resolve()
        sync()
        options?.onSuccess?.(context.sessionManager.getData())
      } catch (err) {
        setError(err)
        options?.onError?.(err)
      } finally {
        setIsLoading(false)
        context.notifyState()
      }
    }, [options, sync])

    useEffect(() => {
      let cancelled = false
      const run = async () => {
        if (context.sessionManager.getData() !== null) {
          sync()
          return
        }
        setIsLoading(true)
        try {
          await context.sessionManager.resolve()
          if (!cancelled) {
            sync()
            options?.onSuccess?.(context.sessionManager.getData())
          }
        } catch (err) {
          if (!cancelled) {
            setError(err)
            options?.onError?.(err)
          }
        } finally {
          if (!cancelled) setIsLoading(false)
        }
      }
      void run()
      return () => {
        cancelled = true
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return {
      data,
      error,
      isLoading,
      set: (patch) => {
        sessionApi.set(patch)
        sync()
        options?.onSuccess?.(context.sessionManager.getData())
      },
      refresh,
      clear: () => {
        sessionApi.clear()
        sync()
      },
    }
  }

  const attachQueryHooks = (method: string, path: string, builder: any) => {
    builder.useQuery = createUseQuery({
      method,
      path: path || '',
      context: ctx as any,
    })
    builder.useSuspenseQuery = createUseSuspenseQuery({
      method,
      path: path || '',
      context: ctx as any,
    })
    return builder
  }

  const attachMutationHooks = (method: string, path: string, builder: any) => {
    builder.useMutation = createUseMutation({
      method,
      path: path || '',
      context: ctx as any,
    })
    builder.useMutate = builder.useMutation
    return builder
  }

  const get = (path?: string) =>
    attachQueryHooks('GET', path || '', caller.get(path as any))
  const head = (path?: string) =>
    attachQueryHooks('HEAD', path || '', caller.head(path as any))
  const options = (path?: string) => {
    const builder =
      typeof (caller as any).options === 'function'
        ? (caller as any).options(path)
        : caller.head(path as any)
    return attachQueryHooks('OPTIONS', path || '', builder)
  }
  const post = (path?: string) =>
    attachMutationHooks('POST', path || '', caller.post(path as any))
  const put = (path?: string) =>
    attachMutationHooks('PUT', path || '', caller.put(path as any))
  const patch = (path?: string) =>
    attachMutationHooks('PATCH', path || '', caller.patch(path as any))
  const del = (path?: string) =>
    attachMutationHooks('DELETE', path || '', caller.delete(path as any))

  const operationsTree = buildOperationsTree(ctx as any, context.operationsIndex)

  const client = {
    ...operationsTree,
    raw: caller,
    session: sessionApi,
    useSession,
    request: requestApi,
    reset: (opts: { scope: 'cache' | 'session' | 'request' | 'all' }) =>
      context.reset(opts),
    get: get as any,
    post: post as any,
    put: put as any,
    patch: patch as any,
    delete: del as any,
    head: head as any,
    options: options as any,
  }

  return client as IgniterCallerClient<TCaller, TSession>
}

/**
 * Imperative helper used by operation `.query()` / `.mutate()` typings.
 */
export type IgniterCallerClientInlineVariables = IgniterCallerClientRequestVariables
