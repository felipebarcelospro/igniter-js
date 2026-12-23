import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerApiResponse } from '../../types/response'
import type { IgniterCallerClientRequestVariables } from '../interfaces/hooks'
import type { IgniterCallerClientOperationDescriptor } from '../interfaces/operations'
import type { IgniterCallerClientTransport } from '../interfaces/session'
import { IgniterCallerClientCookiesManager } from '../utils/cookies'
import { IgniterCallerClientQueryKeyManager } from '../utils/query-key'
import { IgniterCallerClientStructuralShareManager } from '../utils/structural-share'
import { callerSuccess } from '../../utils/response-envelope'
import type { IgniterCallerClientCacheManager } from './cache.manager'
import type { IgniterCallerClientEventsManager } from './events.manager'
import type { IgniterCallerClientRequestManager } from './request.manager'
import type { IgniterCallerClientSessionManager } from './session.manager'

/**
 * Input describing how to execute a client query against the HTTP manager.
 */
export interface IgniterCallerClientQueryExecuteInput {
  /** HTTP method. */
  method: string
  /** Route path template. */
  path: string
  /** Optional schema meta defaults. */
  meta?: IgniterCallerClientOperationDescriptor['meta']
  /** Optional reduce-API resource key. */
  resource?: string
  /** Optional reduce-API operation id. */
  operationId?: string
  /** Per-call variables (params/query/headers/cookies). */
  variables?: IgniterCallerClientRequestVariables
  /** Extra options merged as request variables. */
  options?: IgniterCallerClientRequestVariables & {
    staleTime?: number
  }
  /** External abort signal. */
  signal?: AbortSignal
}

/**
 * Factory that builds an executable request from method/path/input.
 */
export type IgniterCallerClientRequestExecutor = (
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
  execute: () => Promise<IgniterCallerApiResponse<unknown>>
}

/**
 * Orchestrates query fetches with session/request merge, cache, dedupe, and events.
 *
 * @typeParam TSession - Session data type.
 */
export class IgniterCallerClientQueryManager<TSession = unknown> {
  private buildRequest: IgniterCallerClientRequestExecutor

  /**
   * Creates a query manager.
   */
  constructor(
    private readonly cache: IgniterCallerClientCacheManager,
    private readonly sessionManager: IgniterCallerClientSessionManager<TSession>,
    private readonly requestManager: IgniterCallerClientRequestManager,
    private readonly eventsManager: IgniterCallerClientEventsManager<TSession>,
    buildRequest?: IgniterCallerClientRequestExecutor,
  ) {
    this.buildRequest =
      buildRequest ??
      (() => {
        throw new Error(
          'IgniterCallerClientQueryManager: request executor is not configured',
        )
      })
  }

  /**
   * Binds (or rebinds) the HTTP request executor used by this manager.
   */
  setRequestExecutor(buildRequest: IgniterCallerClientRequestExecutor): void {
    this.buildRequest = buildRequest
  }

  /**
   * Builds a stable query key for the given operation + variables.
   */
  buildKey(input: IgniterCallerClientQueryExecuteInput): string {
    const mergedQuery = {
      ...(input.options?.query || {}),
      ...(input.variables?.query || {}),
      ...(input.options?.params || {}),
      ...(input.variables?.params || {}),
    }
    return IgniterCallerClientQueryKeyManager.build({
      method: input.method,
      path: input.path,
      query: mergedQuery,
      params: input.variables?.params || input.options?.params,
    })
  }

  /**
   * Builds an invalidation prefix for an operation path.
   */
  buildPrefix(method: string, path: string): string {
    return IgniterCallerClientQueryKeyManager.buildPrefix({ method, path })
  }

  /**
   * Resolves effective staleTime (explicit option → meta → undefined).
   */
  resolveStaleTime(input: IgniterCallerClientQueryExecuteInput): number | undefined {
    return input.options?.staleTime ?? input.meta?.staleTime
  }

  /**
   * Executes a query with dedupe, cache, abort, fetch-id race handling, and events.
   */
  async execute<TResponse>(
    input: IgniterCallerClientQueryExecuteInput,
  ): Promise<IgniterCallerApiResponse<TResponse> | undefined> {
    const queryKey = this.buildKey(input)
    const staleTime = this.resolveStaleTime(input)
    const meta = {
      path: input.path,
      method: input.method,
      resource: input.resource,
      operationId: input.operationId,
    }

    if (staleTime !== undefined) {
      const cached = this.cache.get<TResponse>(queryKey, staleTime)
      if (cached !== undefined) {
        this.eventsManager.emit({
          type: 'query',
          event: 'success',
          ...meta,
          fromCache: true,
          durationMs: 0,
          data: cached,
          session: this.sessionManager.getData(),
        })
        this.eventsManager.emit({
          type: 'query',
          event: 'settled',
          ...meta,
          fromCache: true,
          durationMs: 0,
          data: cached,
          session: this.sessionManager.getData(),
        })
        return callerSuccess(cached, 200)
      }
    }

    if (input.signal?.aborted) {
      return undefined
    }

    return this.cache.dedupe(queryKey, async () => {
      if (input.signal?.aborted) {
        return undefined
      }

      const fetchId = this.cache.nextFetchId(queryKey)
      const started = Date.now()

      this.eventsManager.emit({
        type: 'query',
        event: 'loading',
        ...meta,
        fromCache: false,
        durationMs: 0,
        session: this.sessionManager.getData(),
      })

      const sessionResolved = await this.sessionManager.resolve()
      const transport = this.requestManager.mergeWithSession(
        this.sessionManager.toTransport(sessionResolved),
      )
      const merged = this.mergeInput(transport, input)

      const result = await this.buildRequest(input.method, input.path, {
        ...merged,
        signal: input.signal,
        credentials: transport.credentials,
      }).execute()

      if (
        input.signal?.aborted ||
        !this.cache.isCurrentFetch(queryKey, fetchId)
      ) {
        return undefined
      }

      const durationMs = Date.now() - started
      const session = this.sessionManager.getData()

      if (result.ok) {
        const stored = this.cache.set(queryKey, result.data as TResponse)
        this.eventsManager.emit({
          type: 'query',
          event: 'success',
          ...meta,
          fromCache: false,
          durationMs,
          data: stored,
          session,
        })
        this.eventsManager.emit({
          type: 'query',
          event: 'settled',
          ...meta,
          fromCache: false,
          durationMs,
          data: stored,
          session,
        })
        return { ...result, data: stored } as IgniterCallerApiResponse<TResponse>
      }

      this.eventsManager.emit({
        type: 'query',
        event: 'error',
        ...meta,
        fromCache: false,
        durationMs,
        error: result.error,
        session,
      })
      this.eventsManager.emit({
        type: 'query',
        event: 'settled',
        ...meta,
        fromCache: false,
        durationMs,
        error: result.error,
        session,
      })

      return result as IgniterCallerApiResponse<TResponse>
    })
  }

  /**
   * Prefetches a query into the cache (ignores race discards).
   */
  async prefetch(input: IgniterCallerClientQueryExecuteInput): Promise<void> {
    await this.execute(input)
  }

  /**
   * Reads cached data for a key.
   */
  getQueryData<T>(key: string): T | undefined {
    return this.cache.get<T>(key)
  }

  /**
   * Writes cached data for a key using an updater or value.
   */
  setQueryData<T>(
    key: string,
    updater: T | ((old: T | undefined) => T),
  ): T {
    const previous = this.cache.get<T>(key)
    const next =
      typeof updater === 'function'
        ? (updater as (old: T | undefined) => T)(previous)
        : updater
    const shared = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
      previous as T,
      next,
    )
    return this.cache.set(key, shared)
  }

  /**
   * Merges transport + options + variables into a request input bag.
   */
  private mergeInput(
    transport: IgniterCallerClientTransport,
    input: IgniterCallerClientQueryExecuteInput,
  ) {
    const headers = {
      ...(transport.headers || {}),
      ...(input.options?.headers || {}),
      ...(input.variables?.headers || {}),
    }
    const cookies = {
      ...(transport.cookies || {}),
      ...(input.options?.cookies || {}),
      ...(input.variables?.cookies || {}),
    }
    const query = {
      ...(transport.query || {}),
      ...(input.options?.query || {}),
      ...(input.variables?.query || {}),
    }

    const cookieHeader = IgniterCallerClientCookiesManager.buildHeader(cookies)
    if (cookieHeader && !headers.Cookie) {
      headers.Cookie = cookieHeader
    }

    return {
      headers,
      query,
      params: input.variables?.params || input.options?.params,
      body: input.variables?.body ?? input.options?.body,
    }
  }
}

/**
 * Type guard helper for consumers checking Igniter errors after execute.
 */
export function isIgniterClientError(error: unknown): error is IgniterError {
  return Boolean(error && typeof error === 'object' && 'message' in (error as object))
}
