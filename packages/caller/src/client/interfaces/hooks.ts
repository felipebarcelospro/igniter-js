import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerApiResponse } from '../../types/response'
import type {
  EndpointInfo,
  IgniterCallerSchemaMap,
  IgniterCallerSchemaMethod,
} from '../../types/schemas'
import type {
  IgniterCallerClientCookies,
  IgniterCallerClientHeaders,
  IgniterCallerClientQuery,
} from './config'

/**
 * Typed path params inferred from a schema endpoint.
 */
export type IgniterCallerClientRequestParams<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
> = EndpointInfo<TSchemas, TPath, TMethod>['params'] &
  Record<string, string | number | boolean>

/**
 * Typed request body inferred from a schema endpoint.
 */
export type IgniterCallerClientRequestBody<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
> = EndpointInfo<TSchemas, TPath, TMethod>['request']

/**
 * Shared request variable bag for queries and mutations.
 */
export interface IgniterCallerClientRequestVariables {
  params?: Record<string, string | number | boolean>
  query?: IgniterCallerClientQuery
  headers?: IgniterCallerClientHeaders
  cookies?: IgniterCallerClientCookies
  body?: unknown
}

/**
 * Options for {@link IgniterCallerClientQueryOperation.useQuery}.
 */
export interface IgniterCallerClientUseQueryOptions<
  TResponse,
  TSelected = TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
  TError = IgniterError,
> {
  /** When `false`, the query does not auto-fetch. @defaultValue `true` */
  enabled?: boolean
  /** Seed data used before the first successful fetch. */
  initialData?: TResponse
  /** Path params for the request. */
  params?: TVariables['params']
  /** Query-string params for the request. */
  query?: TVariables['query']
  /** Extra headers for this query. */
  headers?: IgniterCallerClientHeaders
  /** Extra cookies for this query. */
  cookies?: IgniterCallerClientCookies
  /**
   * Client-cache freshness window in milliseconds.
   * Falls back to endpoint `meta.staleTime` when omitted.
   */
  staleTime?: number
  /**
   * Garbage-collection delay after the last observer unsubscribes.
   * @defaultValue `300_000`
   */
  gcTime?: number
  /** Polling interval in milliseconds. */
  refetchInterval?: number
  /** When `false`, polling pauses while the document is hidden. */
  refetchIntervalInBackground?: boolean
  /** Refetch when the window regains focus. @defaultValue `true` */
  refetchOnWindowFocus?: boolean
  /** Refetch when the component remounts. @defaultValue `true` */
  refetchOnMount?: boolean
  /**
   * When `true`, pauses interval/focus refetch while the observed element
   * is offscreen (Intersection Observer).
   */
  notifyOnVisibility?: boolean
  /**
   * Keeps the previous successful data visible while a new key is fetching.
   */
  keepPreviousData?: boolean
  /**
   * Placeholder shown while loading when no cached/previous data exists.
   * Can be a value or a function of the previous data.
   */
  placeholderData?:
    | TResponse
    | ((previousData: TResponse | undefined) => TResponse | undefined)
  /**
   * Projects response data into a derived slice. Re-renders only when the
   * selected value changes (with structural sharing).
   */
  select?: (data: TResponse) => TSelected
  onLoading?: (isLoading: boolean) => void
  onRequest?: (response: IgniterCallerApiResponse<TResponse, TError>) => void
  onSuccess?: (data: TSelected) => void
  onError?: (error: TError) => void
  onSettled?: (data: TSelected | null, error?: TError | null) => void
}

/**
 * Result returned by {@link IgniterCallerClientQueryOperation.useQuery}.
 */
export interface IgniterCallerClientUseQueryResult<
  TData,
  TVariables = unknown,
  TError = IgniterError,
> {
  data: TData | null
  error: TError | null
  variables?: TVariables
  isLoading: boolean
  isFetching: boolean
  isSuccess: boolean
  isError: boolean
  isPlaceholderData: boolean
  status: 'loading' | 'error' | 'success'
  refetch: () => void
  invalidate: (data?: TData) => void
  execute: (
    variables?: TVariables,
  ) => Promise<IgniterCallerApiResponse<TData, TError> | undefined>
}

/**
 * Options for {@link IgniterCallerClientQueryOperation.useSuspenseQuery}.
 */
export type IgniterCallerClientUseSuspenseQueryOptions<
  TResponse,
  TSelected = TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
  TError = IgniterError,
> = Omit<
  IgniterCallerClientUseQueryOptions<TResponse, TSelected, TVariables, TError>,
  'enabled' | 'placeholderData' | 'keepPreviousData' | 'initialData'
>

/**
 * Result returned by suspense queries (data is always defined on success).
 */
export interface IgniterCallerClientUseSuspenseQueryResult<
  TData,
  TVariables = unknown,
  TError = IgniterError,
> {
  data: TData
  error: TError | null
  variables?: TVariables
  isFetching: boolean
  isSuccess: true
  isError: false
  status: 'success'
  refetch: () => void
  invalidate: (data?: TData) => void
}

/**
 * Options for {@link IgniterCallerClientMutationOperation.useMutation}.
 */
export interface IgniterCallerClientUseMutationOptions<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
  TContext = unknown,
  TError = IgniterError,
> {
  params?: TVariables['params']
  query?: TVariables['query']
  body?: TVariables['body']
  headers?: IgniterCallerClientHeaders
  cookies?: IgniterCallerClientCookies
  /**
   * Runs before the network request. Return a context value used for rollback.
   */
  onMutate?: (variables: TVariables) => TContext | Promise<TContext>
  onLoading?: (isLoading: boolean) => void
  onRequest?: (response: IgniterCallerApiResponse<TResponse, TError>) => void
  onSuccess?: (
    data: TResponse,
    variables: TVariables,
    context: TContext | undefined,
  ) => void
  onError?: (
    error: TError,
    variables: TVariables,
    context: TContext | undefined,
  ) => void
  onSettled?: (
    data: TResponse | null,
    error: TError | null,
    variables: TVariables,
    context: TContext | undefined,
  ) => void
}

/**
 * Result returned by {@link IgniterCallerClientMutationOperation.useMutation}.
 */
export interface IgniterCallerClientUseMutationResult<
  TResponse,
  TVariables = unknown,
  TError = IgniterError,
> {
  data: TResponse | null
  error: TError | null
  variables?: TVariables
  isLoading: boolean
  isSuccess: boolean
  isError: boolean
  status: 'idle' | 'loading' | 'error' | 'success'
  mutate: (
    variables?: TVariables,
  ) => Promise<IgniterCallerApiResponse<TResponse, TError> | undefined>
  mutateAsync: (
    variables?: TVariables,
  ) => Promise<IgniterCallerApiResponse<TResponse, TError>>
  reset: () => void
  retry: () => void
}

/** @deprecated Use {@link IgniterCallerClientUseQueryOptions}. */
export type IgniterCallerUseQueryOptions<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
> = IgniterCallerClientUseQueryOptions<TResponse, TResponse, TVariables>

/** @deprecated Use {@link IgniterCallerClientUseQueryResult}. */
export type IgniterCallerUseQueryResult<
  TResponse,
  TVariables = unknown,
> = IgniterCallerClientUseQueryResult<TResponse, TVariables>

/** @deprecated Use {@link IgniterCallerClientUseMutationOptions}. */
export type IgniterCallerUseMutateOptions<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
> = IgniterCallerClientUseMutationOptions<TResponse, TVariables>

/** @deprecated Use {@link IgniterCallerClientUseMutationResult}. */
export type IgniterCallerUseMutateResult<
  TResponse,
  TVariables = unknown,
> = IgniterCallerClientUseMutationResult<TResponse, TVariables>
