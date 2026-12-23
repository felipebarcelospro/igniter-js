import type { IgniterError } from '@igniter-js/common'
import type { IgniterCallerApiResponse } from '../../types/response'
import type {
  IgniterCallerClientRequestVariables,
  IgniterCallerClientUseMutationOptions,
} from '../interfaces/hooks'
import type { IgniterCallerClientTransport } from '../interfaces/session'
import { IgniterCallerClientCookiesManager } from '../utils/cookies'
import type { IgniterCallerClientEventsManager } from './events.manager'
import type { IgniterCallerClientRequestManager } from './request.manager'
import type { IgniterCallerClientSessionManager } from './session.manager'
import type { IgniterCallerClientRequestExecutor } from './query.manager'

/**
 * Input for an imperative or hook-driven mutation.
 */
export interface IgniterCallerClientMutationExecuteInput {
  method: string
  path: string
  resource?: string
  operationId?: string
  variables?: IgniterCallerClientRequestVariables
  options?: IgniterCallerClientRequestVariables
  signal?: AbortSignal
}

/**
 * Orchestrates mutations with session/request merge, optimistic lifecycle, and events.
 *
 * @typeParam TSession - Session data type.
 */
export class IgniterCallerClientMutationManager<TSession = unknown> {
  private buildRequest: IgniterCallerClientRequestExecutor

  /**
   * Creates a mutation manager.
   */
  constructor(
    private readonly sessionManager: IgniterCallerClientSessionManager<TSession>,
    private readonly requestManager: IgniterCallerClientRequestManager,
    private readonly eventsManager: IgniterCallerClientEventsManager<TSession>,
    buildRequest?: IgniterCallerClientRequestExecutor,
  ) {
    this.buildRequest =
      buildRequest ??
      (() => {
        throw new Error(
          'IgniterCallerClientMutationManager: request executor is not configured',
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
   * Executes a mutation, optionally running optimistic lifecycle callbacks.
   */
  async execute<
    TResponse,
    TVariables extends IgniterCallerClientRequestVariables = IgniterCallerClientRequestVariables,
    TContext = unknown,
  >(
    input: IgniterCallerClientMutationExecuteInput,
    lifecycle?: IgniterCallerClientUseMutationOptions<
      TResponse,
      TVariables,
      TContext
    >,
  ): Promise<IgniterCallerApiResponse<TResponse>> {
    const variables = {
      ...(lifecycle || {}),
      ...(input.variables || {}),
    } as TVariables

    const meta = {
      path: input.path,
      method: input.method,
      resource: input.resource,
      operationId: input.operationId,
    }

    let context: TContext | undefined
    const started = Date.now()
    try {
      if (lifecycle?.onMutate) {
        context = await lifecycle.onMutate(variables)
      }

      lifecycle?.onLoading?.(true)
      this.eventsManager.emit({
        type: 'mutation',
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
      const merged = this.mergeInput(transport, input, variables)

      const result = (await this.buildRequest(input.method, input.path, {
        ...merged,
        signal: input.signal,
        credentials: transport.credentials,
      }).execute()) as IgniterCallerApiResponse<TResponse>

      lifecycle?.onRequest?.(result)
      const durationMs = Date.now() - started
      const session = this.sessionManager.getData()

      if (!result.ok) {
        lifecycle?.onError?.(result.error, variables, context)
        lifecycle?.onSettled?.(null, result.error, variables, context)
        this.eventsManager.emit({
          type: 'mutation',
          event: 'error',
          ...meta,
          fromCache: false,
          durationMs,
          error: result.error,
          session,
        })
        this.eventsManager.emit({
          type: 'mutation',
          event: 'settled',
          ...meta,
          fromCache: false,
          durationMs,
          error: result.error,
          session,
        })
        return result
      }

      lifecycle?.onSuccess?.(result.data, variables, context)
      lifecycle?.onSettled?.(result.data, null, variables, context)
      this.eventsManager.emit({
        type: 'mutation',
        event: 'success',
        ...meta,
        fromCache: false,
        durationMs,
        data: result.data,
        session,
      })
      this.eventsManager.emit({
        type: 'mutation',
        event: 'settled',
        ...meta,
        fromCache: false,
        durationMs,
        data: result.data,
        session,
      })
      return result
    } catch (error) {
      const typed = error as IgniterError
      const durationMs = Date.now() - started
      const session = this.sessionManager.getData()
      lifecycle?.onError?.(typed, variables, context)
      lifecycle?.onSettled?.(null, typed, variables, context)
      this.eventsManager.emit({
        type: 'mutation',
        event: 'error',
        ...meta,
        fromCache: false,
        durationMs,
        error: typed,
        session,
      })
      this.eventsManager.emit({
        type: 'mutation',
        event: 'settled',
        ...meta,
        fromCache: false,
        durationMs,
        error: typed,
        session,
      })
      throw error
    } finally {
      lifecycle?.onLoading?.(false)
    }
  }

  /**
   * Merges transport + options + variables into a request input bag.
   */
  private mergeInput(
    transport: IgniterCallerClientTransport,
    input: IgniterCallerClientMutationExecuteInput,
    variables: IgniterCallerClientRequestVariables,
  ) {
    const headers = {
      ...(transport.headers || {}),
      ...(input.options?.headers || {}),
      ...(variables.headers || {}),
    }
    const cookies = {
      ...(transport.cookies || {}),
      ...(input.options?.cookies || {}),
      ...(variables.cookies || {}),
    }
    const query = {
      ...(transport.query || {}),
      ...(input.options?.query || {}),
      ...(variables.query || {}),
    }

    const cookieHeader = IgniterCallerClientCookiesManager.buildHeader(cookies)
    if (cookieHeader && !headers.Cookie) {
      headers.Cookie = cookieHeader
    }

    return {
      headers,
      query,
      params: variables.params || input.options?.params,
      body: variables.body ?? input.options?.body,
    }
  }
}
