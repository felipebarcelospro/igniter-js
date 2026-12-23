'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerApiResponse } from '../../types/response'
import type { IgniterCallerClientContextValue } from '../interfaces/context'
import type {
  IgniterCallerClientRequestVariables,
  IgniterCallerClientUseMutationOptions,
  IgniterCallerClientUseMutationResult,
  IgniterCallerClientUseQueryOptions,
  IgniterCallerClientUseQueryResult,
  IgniterCallerClientUseSuspenseQueryOptions,
  IgniterCallerClientUseSuspenseQueryResult,
} from '../interfaces/hooks'
import type { IgniterCallerClientOperationDescriptor } from '../interfaces/operations'
import { IgniterCallerClientStructuralShareManager } from '../utils/structural-share'
import { IgniterCallerClientVisibilityManager } from '../managers/visibility.manager'
import { IgniterCallerClientCacheManager } from '../managers/cache.manager'

/**
 * Parameters for creating a query hook bound to a method/path.
 */
export interface IgniterCallerClientCreateUseQueryParams {
  method: string
  path: string
  meta?: IgniterCallerClientOperationDescriptor['meta']
  context: IgniterCallerClientContextValue
}

/**
 * Creates a `useQuery` hook for a specific method/path.
 *
 * @typeParam TResponse - Response data type.
 * @typeParam TVariables - Variables bag type.
 * @param params - Binding parameters.
 */
export function createUseQuery<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
>(params: IgniterCallerClientCreateUseQueryParams) {
  const { method, path, meta, context } = params

  return function useQuery<TSelected = TResponse>(
    options?: IgniterCallerClientUseQueryOptions<TResponse, TSelected, TVariables>,
  ): IgniterCallerClientUseQueryResult<TSelected, TVariables> {
    const optionsRef = useRef(options)
    optionsRef.current = options

    const staleTime = options?.staleTime ?? meta?.staleTime
    const gcTime = options?.gcTime ?? IgniterCallerClientCacheManager.DEFAULT_GC_TIME

    const [status, setStatus] = useState<'loading' | 'error' | 'success'>(
      options?.initialData !== undefined ? 'success' : 'loading',
    )
    const [isFetching, setIsFetching] = useState(false)
    const [isPlaceholderData, setIsPlaceholderData] = useState(false)
    const [response, setResponse] = useState<{
      data: TSelected | null
      error: IgniterError | null
    }>({
      data:
        options?.initialData !== undefined
          ? ((options.select
              ? options.select(options.initialData)
              : options.initialData) as TSelected)
          : null,
      error: null,
    })
    const [variables, setVariables] = useState<TVariables | undefined>(undefined)
    const previousDataRef = useRef<TResponse | undefined>(
      options?.initialData,
    )
    const visibleRef = useRef(true)
    const abortRef = useRef<AbortController | null>(null)
    const lastVariablesRef = useRef<TVariables | undefined>(undefined)

    const stableKey = useMemo(() => {
      return context.queryManager.buildKey({
        method,
        path,
        meta,
        variables: lastVariablesRef.current,
        options: {
          params: options?.params,
          query: options?.query,
          staleTime,
        },
      })
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [method, path, JSON.stringify(options?.params || {}), JSON.stringify(options?.query || {})])

    const applySelect = useCallback((data: TResponse): TSelected => {
      const selected = optionsRef.current?.select
        ? optionsRef.current.select(data)
        : (data as unknown as TSelected)
      return IgniterCallerClientStructuralShareManager.replaceEqualDeep(
        response.data as TSelected,
        selected,
      )
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const execute = useCallback(
      async (nextVariables?: TVariables) => {
        if (optionsRef.current?.enabled === false) return undefined

        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller

        lastVariablesRef.current = nextVariables
        setVariables(nextVariables)
        setIsFetching(true)
        if (response.data === null) setStatus('loading')
        optionsRef.current?.onLoading?.(true)

        try {
          const result = await context.queryManager.execute<TResponse>({
            method,
            path,
            meta,
            variables: nextVariables,
            options: {
              params: optionsRef.current?.params,
              query: optionsRef.current?.query,
              headers: optionsRef.current?.headers,
              cookies: optionsRef.current?.cookies,
              staleTime,
            },
            signal: controller.signal,
          })

          if (!result) return undefined

          optionsRef.current?.onRequest?.(result)

          if (!result.ok) {
            setResponse({ data: null, error: result.error })
            setStatus('error')
            setIsPlaceholderData(false)
            optionsRef.current?.onError?.(result.error)
            context.onError?.(result.error)
            optionsRef.current?.onSettled?.(null, result.error)
            return result as IgniterCallerApiResponse<TSelected>
          }

          previousDataRef.current = result.data
          const selected = applySelect(result.data)
          setResponse({ data: selected, error: null })
          setStatus('success')
          setIsPlaceholderData(false)
          optionsRef.current?.onSuccess?.(selected)
          optionsRef.current?.onSettled?.(selected, null)
          return {
            ...result,
            data: selected,
          } as IgniterCallerApiResponse<TSelected>
        } catch (error) {
          if ((error as Error)?.name === 'AbortError') return undefined
          const typed = error as IgniterError
          setResponse({ data: null, error: typed })
          setStatus('error')
          optionsRef.current?.onError?.(typed)
          context.onError?.(typed)
          optionsRef.current?.onSettled?.(null, typed)
        } finally {
          setIsFetching(false)
          optionsRef.current?.onLoading?.(false)
        }
      },
      [applySelect, context, method, path, meta, staleTime, response.data],
    )

    const refetch = useCallback(() => {
      void execute(lastVariablesRef.current)
    }, [execute])

    const invalidateQuery = useCallback(
      (data?: TSelected) => {
        const prefix = context.queryManager.buildPrefix(method, path)
        context.invalidate(prefix, data)
      },
      [context, method, path],
    )

    useEffect(() => {
      context.cache.subscribe(stableKey)
      context.register(stableKey, refetch)
      return () => {
        context.unregister(stableKey, refetch)
        context.cache.unsubscribe(stableKey, gcTime)
        abortRef.current?.abort()
      }
    }, [context, stableKey, refetch, gcTime])

    const initialFetchDoneRef = useRef(false)
    useEffect(() => {
      if (optionsRef.current?.enabled === false) return
      if (
        optionsRef.current?.refetchOnMount === false &&
        initialFetchDoneRef.current
      ) {
        return
      }

      // keepPreviousData / placeholder while key changes
      if (optionsRef.current?.keepPreviousData && previousDataRef.current !== undefined) {
        const selected = applySelect(previousDataRef.current)
        setResponse({ data: selected, error: null })
        setIsPlaceholderData(true)
        setStatus('success')
      } else if (optionsRef.current?.placeholderData !== undefined) {
        const placeholder =
          typeof optionsRef.current.placeholderData === 'function'
            ? (
                optionsRef.current.placeholderData as (
                  prev: TResponse | undefined,
                ) => TResponse | undefined
              )(previousDataRef.current)
            : optionsRef.current.placeholderData
        if (placeholder !== undefined) {
          const selected = applySelect(placeholder)
          setResponse({ data: selected, error: null })
          setIsPlaceholderData(true)
          setStatus('success')
        }
      }

      initialFetchDoneRef.current = true
      void execute(lastVariablesRef.current)
    }, [stableKey, execute, applySelect])

    useEffect(() => {
      const interval = optionsRef.current?.refetchInterval
      if (!interval) return

      const handler = setInterval(() => {
        if (!visibleRef.current) return
        if (
          optionsRef.current?.refetchIntervalInBackground === false &&
          !IgniterCallerClientVisibilityManager.isDocumentVisible()
        ) {
          return
        }
        void execute(lastVariablesRef.current)
      }, interval)

      return () => clearInterval(handler)
    }, [execute])

    useEffect(() => {
      if (optionsRef.current?.refetchOnWindowFocus === false) return
      if (typeof window === 'undefined') return

      const handler = () => {
        if (!visibleRef.current) return
        void execute(lastVariablesRef.current)
      }
      window.addEventListener('focus', handler)
      return () => window.removeEventListener('focus', handler)
    }, [execute])

    return {
      data: response.data,
      error: response.error,
      variables,
      isLoading: status === 'loading',
      isFetching,
      isSuccess: status === 'success',
      isError: status === 'error',
      isPlaceholderData,
      status,
      refetch,
      invalidate: invalidateQuery,
      execute,
    }
  }
}

/**
 * Creates a `useSuspenseQuery` hook for a specific method/path.
 */
export function createUseSuspenseQuery<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
>(params: IgniterCallerClientCreateUseQueryParams) {
  const { method, path, meta, context } = params

  return function useSuspenseQuery<TSelected = TResponse>(
    options?: IgniterCallerClientUseSuspenseQueryOptions<
      TResponse,
      TSelected,
      TVariables
    >,
  ): IgniterCallerClientUseSuspenseQueryResult<TSelected, TVariables> {
    const key = context.queryManager.buildKey({
      method,
      path,
      meta,
      options: {
        params: options?.params,
        query: options?.query,
        staleTime: options?.staleTime ?? meta?.staleTime,
      },
    })

    const cached = context.cache.get<TResponse>(
      key,
      options?.staleTime ?? meta?.staleTime,
    )

    if (cached === undefined) {
      throw context.queryManager.execute<TResponse>({
        method,
        path,
        meta,
        options: {
          params: options?.params,
          query: options?.query,
          headers: options?.headers,
          cookies: options?.cookies,
          staleTime: options?.staleTime ?? meta?.staleTime,
        },
      })
    }

    const data = (
      options?.select ? options.select(cached) : (cached as unknown as TSelected)
    ) as TSelected

    return {
      data,
      error: null,
      isFetching: false,
      isSuccess: true,
      isError: false,
      status: 'success',
      refetch: () => {
        void context.queryManager.execute<TResponse>({
          method,
          path,
          meta,
          options: {
            params: options?.params,
            query: options?.query,
            staleTime: 0,
          },
        })
      },
      invalidate: (next?: TSelected) => {
        context.invalidate(
          context.queryManager.buildPrefix(method, path),
          next,
        )
      },
    }
  }
}

/**
 * Parameters for creating a mutation hook.
 */
export interface IgniterCallerClientCreateUseMutationParams {
  method: string
  path: string
  context: IgniterCallerClientContextValue
}

/**
 * Creates a `useMutation` hook for a specific method/path.
 */
export function createUseMutation<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
>(params: IgniterCallerClientCreateUseMutationParams) {
  const { method, path, context } = params

  return function useMutation<TContext = unknown>(
    options?: IgniterCallerClientUseMutationOptions<
      TResponse,
      TVariables,
      TContext
    >,
  ): IgniterCallerClientUseMutationResult<TResponse, TVariables> {
    const optionsRef = useRef(options)
    optionsRef.current = options

    const [status, setStatus] = useState<
      'idle' | 'loading' | 'error' | 'success'
    >('idle')
    const [response, setResponse] = useState<{
      data: TResponse | null
      error: IgniterError | null
    }>({ data: null, error: null })
    const [variables, setVariables] = useState<TVariables | undefined>(undefined)
    const lastVariablesRef = useRef<TVariables | undefined>(undefined)

    const mutateAsync = useCallback(
      async (nextVariables?: TVariables) => {
        lastVariablesRef.current = nextVariables
        setVariables(nextVariables)
        setStatus('loading')

        const result = await context.mutationManager.execute<
          TResponse,
          TVariables,
          TContext
        >(
          {
            method,
            path,
            variables: nextVariables,
            options: {
              params: optionsRef.current?.params,
              query: optionsRef.current?.query,
              headers: optionsRef.current?.headers,
              cookies: optionsRef.current?.cookies,
              body: optionsRef.current?.body,
            },
          },
          optionsRef.current,
        )

        if (!result.ok) {
          setResponse({ data: null, error: result.error })
          setStatus('error')
          context.onError?.(result.error)
          return result
        }

        setResponse({ data: result.data, error: null })
        setStatus('success')
        return result
      },
      [context, method, path],
    )

    const mutate = useCallback(
      async (nextVariables?: TVariables) => {
        try {
          return await mutateAsync(nextVariables)
        } catch {
          return undefined
        }
      },
      [mutateAsync],
    )

    return {
      data: response.data,
      error: response.error,
      variables,
      isLoading: status === 'loading',
      isSuccess: status === 'success',
      isError: status === 'error',
      status,
      mutate,
      mutateAsync,
      reset: () => {
        setStatus('idle')
        setResponse({ data: null, error: null })
        setVariables(undefined)
      },
      retry: () => {
        void mutate(lastVariablesRef.current)
      },
    }
  }
}
