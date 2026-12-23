import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerManager } from '../../core/manager'
import type { IgniterCallerIdentityAdapter } from '../../adapters/identity.adapter'
import type { IgniterCallerResponseAdapter } from '../../types/adapter'
import type { IgniterCallerTypedRequestBuilder } from '../../types/builder'
import type {
  InferExecuteError,
  InferResponse,
  TypedRequestBuilder,
} from '../../types/infer'
import type { IgniterCallerApiResponse } from '../../types/response'
import type {
  DeletePaths,
  EndpointInfo,
  GetPaths,
  HeadPaths,
  IgniterCallerSchemaMap,
  IgniterCallerSchemaMethod,
  OptionsPaths,
  PatchPaths,
  PostPaths,
  PutPaths,
} from '../../types/schemas'
import type { IgniterCallerClientQuery } from './config'
import type { IgniterCallerClientRequestApi } from './request'
import type {
  IgniterCallerClientResetOptions,
  IgniterCallerClientSessionApi,
  IgniterCallerClientUseSessionOptions,
  IgniterCallerClientUseSessionResult,
} from './session'
import type {
  IgniterCallerClientRequestBody,
  IgniterCallerClientRequestParams,
  IgniterCallerClientRequestVariables,
  IgniterCallerClientUseMutationOptions,
  IgniterCallerClientUseMutationResult,
  IgniterCallerClientUseQueryOptions,
  IgniterCallerClientUseQueryResult,
  IgniterCallerClientUseSuspenseQueryOptions,
  IgniterCallerClientUseSuspenseQueryResult,
} from './hooks'
import type {
  IgniterCallerClientOperationDescriptor,
  IgniterCallerClientOperationEntry,
} from './operations'

/**
 * Infers the schema map from a caller manager (via `getSchemas`).
 */
export type InferCallerSchemas<TCaller> = TCaller extends {
  getSchemas: () => infer TSchemas | undefined
}
  ? NonNullable<TSchemas> extends IgniterCallerSchemaMap
    ? NonNullable<TSchemas>
    : IgniterCallerSchemaMap
  : TCaller extends IgniterCallerManager<infer TSchemas, any>
    ? TSchemas
    : IgniterCallerSchemaMap

/**
 * Infers the response adapter from a caller manager type.
 */
export type InferCallerAdapter<TCaller> = TCaller extends {
  getAdapter: () => infer TAdapter
}
  ? TAdapter extends IgniterCallerResponseAdapter
    ? TAdapter
    : IgniterCallerIdentityAdapter
  : TCaller extends IgniterCallerManager<any, infer TAdapter>
    ? TAdapter
    : IgniterCallerIdentityAdapter

/**
 * Query surface attached to a schema operation (GET/HEAD/OPTIONS).
 */
export interface IgniterCallerClientQueryOperation<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
  TError = IgniterError,
> {
  /** Operation descriptor from the schema index. */
  readonly $descriptor: IgniterCallerClientOperationDescriptor
  /**
   * React hook that auto-fetches on mount and tracks cache state.
   */
  useQuery: <TSelected = TResponse>(
    options?: IgniterCallerClientUseQueryOptions<
      TResponse,
      TSelected,
      TVariables,
      TError
    >,
  ) => IgniterCallerClientUseQueryResult<TSelected, TVariables, TError>
  /**
   * Suspense-compatible query hook. Suspends until data is available.
   */
  useSuspenseQuery: <TSelected = TResponse>(
    options?: IgniterCallerClientUseSuspenseQueryOptions<
      TResponse,
      TSelected,
      TVariables,
      TError
    >,
  ) => IgniterCallerClientUseSuspenseQueryResult<TSelected, TVariables, TError>
  /**
   * Imperative fetch that shares the Provider cache/dedupe pipeline.
   */
  query: (
    variables?: TVariables,
  ) => Promise<IgniterCallerApiResponse<TResponse, TError>>
  /**
   * Prefetches and warms the cache without subscribing a React observer.
   */
  prefetch: (variables?: TVariables) => Promise<void>
  /**
   * Invalidates cached entries for this operation (optionally with optimistic data).
   */
  invalidate: (data?: TResponse) => void
  /** Reads cached data for the default key (no variables). */
  getQueryData: () => TResponse | undefined
  /**
   * Writes cached data for the default key (or a variables-derived key).
   */
  setQueryData: (
    updater: TResponse | ((old: TResponse | undefined) => TResponse),
    variables?: TVariables,
  ) => void
}

/**
 * Mutation surface attached to a schema operation (POST/PUT/PATCH/DELETE).
 */
export interface IgniterCallerClientMutationOperation<
  TResponse,
  TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
  TError = IgniterError,
> {
  /** Operation descriptor from the schema index. */
  readonly $descriptor: IgniterCallerClientOperationDescriptor
  /**
   * React mutation hook (manual trigger via `mutate`).
   */
  useMutation: <TContext = unknown>(
    options?: IgniterCallerClientUseMutationOptions<
      TResponse,
      TVariables,
      TContext,
      TError
    >,
  ) => IgniterCallerClientUseMutationResult<TResponse, TVariables, TError>
  /**
   * Imperative mutate that shares the Provider pipeline (optimistic helpers included).
   */
  mutate: (
    variables?: TVariables,
  ) => Promise<IgniterCallerApiResponse<TResponse, TError>>
}

/**
 * Builds the typed variables bag for a schema endpoint.
 */
export type IgniterCallerClientTypedVariables<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = {
  params?: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>['params'] &
    Record<string, string | number | boolean>
  /**
   * Prefer the endpoint `query` schema when present.
   *
   * Do **not** intersect schema query types with {@link IgniterCallerClientQuery}
   * (`Record<string, string | number | boolean>`): Zod optional fields include
   * `| undefined`, and that intersection collapses to `never`.
   */
  query?: [EndpointInfo<TSchemas, TPath, TMethod, TAdapter>['query']] extends [
    never,
  ]
    ? IgniterCallerClientQuery
    : EndpointInfo<TSchemas, TPath, TMethod, TAdapter>['query']
  body?: [EndpointInfo<TSchemas, TPath, TMethod, TAdapter>['body']] extends [
    never,
  ]
    ? unknown
    : EndpointInfo<TSchemas, TPath, TMethod, TAdapter>['body']
  headers?: Record<string, string>
  cookies?: Record<string, string>
}

type IgniterCallerClientQueryMethods = 'GET' | 'HEAD' | 'OPTIONS'

/**
 * Maps a single operation entry to its query or mutation surface.
 */
export type IgniterCallerClientOperationSurfaceForEntry<
  TSchemas extends IgniterCallerSchemaMap,
  TEntry extends {
    path: string
    method: IgniterCallerSchemaMethod
  },
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = TEntry['method'] extends IgniterCallerClientQueryMethods
  ? IgniterCallerClientQueryOperation<
      EndpointInfo<
        TSchemas,
        TEntry['path'],
        TEntry['method'],
        TAdapter
      >['response'],
      IgniterCallerClientTypedVariables<
        TSchemas,
        TEntry['path'],
        TEntry['method'],
        TAdapter
      >,
      InferExecuteError<TSchemas, TEntry['path'], TEntry['method'], TAdapter>
    >
  : IgniterCallerClientMutationOperation<
      EndpointInfo<
        TSchemas,
        TEntry['path'],
        TEntry['method'],
        TAdapter
      >['response'],
      IgniterCallerClientTypedVariables<
        TSchemas,
        TEntry['path'],
        TEntry['method'],
        TAdapter
      >,
      InferExecuteError<TSchemas, TEntry['path'], TEntry['method'], TAdapter>
    >

/**
 * Nested reduce-API tree inferred from a schema map.
 *
 * @example
 * ```ts
 * // schemas with tags: ['Users'], operationId: 'list' | 'create'
 * type Tree = IgniterCallerClientOperationsTree<typeof schemas>
 * // { users: { list: QueryOp; create: MutationOp } }
 * ```
 */
export type IgniterCallerClientOperationsTree<
  TSchemas extends IgniterCallerSchemaMap,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
  TEntries extends IgniterCallerClientOperationEntry<TSchemas> =
    IgniterCallerClientOperationEntry<TSchemas>,
> = [TEntries] extends [never]
  ? {}
  : {
      [TResource in TEntries['resource'] & string]: {
        [TEntry in Extract<
          TEntries,
          { resource: TResource }
        > as TEntry['operationId'] & string]: IgniterCallerClientOperationSurfaceForEntry<
          TSchemas,
          TEntry,
          TAdapter
        >
      }
    }

/**
 * Path-based query builder with React hooks attached.
 */
export type IgniterCallerClientQueryBuilder<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TAdapter = unknown,
> = TypedRequestBuilder<TSchemas, TPath, 'GET', TAdapter & any> & {
  useQuery: <TSelected = InferResponse<TSchemas, TPath, 'GET', TAdapter & any>>(
    options?: IgniterCallerClientUseQueryOptions<
      InferResponse<TSchemas, TPath, 'GET', TAdapter & any>,
      TSelected,
      {
        params?: IgniterCallerClientRequestParams<TSchemas, TPath, 'GET'>
        query?: IgniterCallerClientQuery
      },
      InferExecuteError<TSchemas, TPath, 'GET', TAdapter & any>
    >,
  ) => IgniterCallerClientUseQueryResult<
    TSelected,
    {
      params?: IgniterCallerClientRequestParams<TSchemas, TPath, 'GET'>
      query?: IgniterCallerClientQuery
    },
    InferExecuteError<TSchemas, TPath, 'GET', TAdapter & any>
  >
  useSuspenseQuery: <
    TSelected = InferResponse<TSchemas, TPath, 'GET', TAdapter & any>,
  >(
    options?: IgniterCallerClientUseSuspenseQueryOptions<
      InferResponse<TSchemas, TPath, 'GET', TAdapter & any>,
      TSelected,
      {
        params?: IgniterCallerClientRequestParams<TSchemas, TPath, 'GET'>
        query?: IgniterCallerClientQuery
      },
      InferExecuteError<TSchemas, TPath, 'GET', TAdapter & any>
    >,
  ) => IgniterCallerClientUseSuspenseQueryResult<
    TSelected,
    {
      params?: IgniterCallerClientRequestParams<TSchemas, TPath, 'GET'>
      query?: IgniterCallerClientQuery
    },
    InferExecuteError<TSchemas, TPath, 'GET', TAdapter & any>
  >
}

/**
 * Path-based mutation builder with React hooks attached.
 */
export type IgniterCallerClientMutateBuilder<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  TAdapter = unknown,
> = TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter & any> & {
  useMutation: <TContext = unknown>(
    options?: IgniterCallerClientUseMutationOptions<
      InferResponse<TSchemas, TPath, TMethod, TAdapter & any>,
      {
        params?: IgniterCallerClientRequestParams<TSchemas, TPath, TMethod>
        query?: IgniterCallerClientQuery
        body?: IgniterCallerClientRequestBody<TSchemas, TPath, TMethod>
      },
      TContext,
      InferExecuteError<TSchemas, TPath, TMethod, TAdapter & any>
    >,
  ) => IgniterCallerClientUseMutationResult<
    InferResponse<TSchemas, TPath, TMethod, TAdapter & any>,
    {
      params?: IgniterCallerClientRequestParams<TSchemas, TPath, TMethod>
      query?: IgniterCallerClientQuery
      body?: IgniterCallerClientRequestBody<TSchemas, TPath, TMethod>
    },
    InferExecuteError<TSchemas, TPath, TMethod, TAdapter & any>
  >
}

/**
 * Untyped path query builder (no schema match).
 */
export type IgniterCallerClientUntypedQueryBuilder =
  IgniterCallerTypedRequestBuilder<unknown> & {
    useQuery: (
      options?: IgniterCallerClientUseQueryOptions<unknown>,
    ) => IgniterCallerClientUseQueryResult<unknown>
    useSuspenseQuery: (
      options?: IgniterCallerClientUseSuspenseQueryOptions<unknown>,
    ) => IgniterCallerClientUseSuspenseQueryResult<unknown>
  }

/**
 * Untyped path mutation builder (no schema match).
 */
export type IgniterCallerClientUntypedMutateBuilder =
  IgniterCallerTypedRequestBuilder<unknown> & {
    useMutation: (
      options?: IgniterCallerClientUseMutationOptions<unknown>,
    ) => IgniterCallerClientUseMutationResult<unknown>
  }

/**
 * @deprecated Prefer {@link IgniterCallerClientOperationsTree} for typed reduce API.
 */
export type IgniterCallerClientResourceMap = Record<
  string,
  Record<
    string,
    | IgniterCallerClientQueryOperation<any>
    | IgniterCallerClientMutationOperation<any>
  >
>

/**
 * Shared session/request/lifecycle + path-fallback surface (without reduce API keys).
 *
 * @typeParam TCaller - Concrete manager type.
 * @typeParam TSession - Typed session data (second generic on `useIgniterCaller`).
 */
export type IgniterCallerClientBase<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
> = {
  /** Underlying HTTP manager. */
  raw: TCaller
  /** Imperative session API (`get` / `set` / `refresh` / `clear`). */
  session: IgniterCallerClientSessionApi<TSession>
  /**
   * React hook that observes session state.
   *
   * Prefer wrapping once: `const useAppCaller = () => useIgniterCaller<AppCaller, AppSession>()`.
   */
  useSession: (
    options?: IgniterCallerClientUseSessionOptions<TSession>,
  ) => IgniterCallerClientUseSessionResult<TSession>
  /** Runtime transport overlay (`headers` / `cookies` / `query` / `credentials`). */
  request: IgniterCallerClientRequestApi
  /**
   * Resets client state by scope:
   * - `cache` — clear query cache + refetch observers
   * - `session` — clear session overlay and re-resolve on next request
   * - `request` — clear request overlay
   * - `all` — cache + session + request + listeners
   */
  reset: (options: IgniterCallerClientResetOptions) => void
  get: {
    <TPath extends GetPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientQueryBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(path?: TPath): IgniterCallerClientUntypedQueryBuilder
  }
  post: {
    <TPath extends PostPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientMutateBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      'POST',
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(
      path?: TPath,
    ): IgniterCallerClientUntypedMutateBuilder
  }
  put: {
    <TPath extends PutPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientMutateBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      'PUT',
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(
      path?: TPath,
    ): IgniterCallerClientUntypedMutateBuilder
  }
  patch: {
    <TPath extends PatchPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientMutateBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      'PATCH',
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(
      path?: TPath,
    ): IgniterCallerClientUntypedMutateBuilder
  }
  delete: {
    <TPath extends DeletePaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientMutateBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      'DELETE',
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(
      path?: TPath,
    ): IgniterCallerClientUntypedMutateBuilder
  }
  head: {
    <TPath extends HeadPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientQueryBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(path?: TPath): IgniterCallerClientUntypedQueryBuilder
  }
  options: {
    <TPath extends OptionsPaths<InferCallerSchemas<TCaller>>>(
      path: TPath,
    ): IgniterCallerClientQueryBuilder<
      InferCallerSchemas<TCaller>,
      TPath,
      InferCallerAdapter<TCaller>
    >
    <TPath extends string>(path?: TPath): IgniterCallerClientUntypedQueryBuilder
  }
}

/**
 * Public React client surface for a single {@link IgniterCallerManager}.
 *
 * Combines:
 * - Reduce API: `client.users.list.useQuery()` (when schemas define tags + operationId)
 * - Path fallback: `client.get('/x').useQuery()`
 * - Session / request overlay / `reset`
 *
 * @typeParam TCaller - Concrete manager type (`typeof apiManager`).
 * @typeParam TSession - Session data type (recommend `z.infer<typeof schema>`).
 */
export type IgniterCallerClient<
  TCaller = IgniterCallerManager<any, any>,
  TSession = unknown,
> = IgniterCallerClientOperationsTree<
  InferCallerSchemas<TCaller>,
  InferCallerAdapter<TCaller>
> &
  IgniterCallerClientBase<TCaller, TSession>
