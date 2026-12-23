import type { IgniterError, IgniterLogger, StandardSchemaV1 } from "@igniter-js/common";
import type { IgniterTelemetryManager } from '@igniter-js/telemetry'
import type { z } from 'zod'
import { IgniterCallerError } from '../errors/caller.error'
import type { IgniterCallerHttpMethod } from '../types/http'
import type {
  IgniterCallerRequestInterceptor,
  IgniterCallerResponseInterceptor,
} from '../types/interceptors'
import type { IgniterCallerRequestOptions } from '../types/request'
import type {
  IgniterCallerApiResponse,
  IgniterCallerFileResponse,
  IgniterCallerResponseContentType,
  IgniterCallerValidatableContentType,
} from '../types/response'
import type { IgniterCallerRetryOptions } from '../types/retry'
import type {
  IgniterCallerSchemaMap,
  IgniterCallerSchemaValidationOptions,
} from '../types/schemas'
import type { IgniterCallerRequestBuilderParams } from '../types/builder'
import type { IgniterCallerResponseAdapter } from '../types/adapter'
import { IgniterCallerIdentityAdapter } from '../adapters/identity.adapter'
import type {
  IgniterCallerMockHandlerDefinition,
  IgniterCallerMockRequest,
  IgniterCallerMockResponse,
  IgniterCallerMockConfig,
} from '../types/mock'
import { IgniterCallerBodyUtils } from '../utils/body'
import { IgniterCallerCacheUtils } from '../utils/cache'
import { IgniterCallerSchemaUtils } from '../utils/schema'
import { IgniterCallerUrlUtils } from '../utils/url'
import {
  callerFailure,
  callerSuccess,
  isCallerSuccessStatus,
  parseErrorResponseBody,
} from '../utils/response-envelope'

/**
 * Content types that support schema validation.
 */
const VALIDATABLE_CONTENT_TYPES: IgniterCallerValidatableContentType[] = [
  'json',
  'xml',
  'csv',
]

/**
 * Detects the response content type from headers.
 */
function detectContentType(
  contentType: string | null,
): IgniterCallerResponseContentType {
  if (!contentType) return 'text'

  const ct = contentType.toLowerCase()

  if (ct.includes('application/json')) return 'json'
  if (ct.includes('application/xml') || ct.includes('text/xml')) return 'xml'
  if (ct.includes('text/csv')) return 'csv'
  if (ct.includes('text/html')) return 'html'
  if (ct.includes('text/plain')) return 'text'
  if (ct.includes('multipart/form-data')) return 'formdata'
  if (ct.includes('application/octet-stream')) return 'blob'

  // Check for file-like content types
  if (
    ct.includes('image/') ||
    ct.includes('audio/') ||
    ct.includes('video/') ||
    ct.includes('application/pdf') ||
    ct.includes('application/zip')
  ) {
    return 'blob'
  }

  return 'text'
}

/**
 * Checks if a content type supports schema validation.
 */
function isValidatableContentType(
  contentType: IgniterCallerResponseContentType,
): contentType is IgniterCallerValidatableContentType {
  return VALIDATABLE_CONTENT_TYPES.includes(
    contentType as IgniterCallerValidatableContentType,
  )
}

/**
 * Parse response data based on content type.
 */
async function parseResponseByContentType(
  response: Response,
  contentType: IgniterCallerResponseContentType,
): Promise<unknown> {
  switch (contentType) {
    case 'json':
      return response.json()
    case 'xml':
    case 'csv':
    case 'html':
    case 'text':
      return response.text()
    case 'blob':
      return response.blob()
    case 'stream':
      return response.body
    case 'arraybuffer':
      return response.arrayBuffer()
    case 'formdata':
      return response.formData()
    default:
      return response.text()
  }
}

/**
 * Fluent request builder for `IgniterCaller`.
 *
 * When created via specific HTTP methods (get, post, put, patch, delete),
 * the method is already set and cannot be changed.
 */
export class IgniterCallerRequestBuilder<TResponse = unknown> {
  private options: IgniterCallerRequestOptions = {
    method: 'GET',
    url: '',
    headers: {
      'Content-Type': 'application/json',
    },
    timeout: 30000,
    cache: 'default',
  }

  private logger?: IgniterLogger
  private telemetry?: IgniterTelemetryManager<{}>
  private retryOptions?: IgniterCallerRetryOptions
  private fallbackFn?: () => any
  private cacheKey?: string
  private staleTime?: number
  private timeoutExplicit = false
  private staleExplicit = false
  private retryExplicit = false
  private requestInterceptors?: IgniterCallerRequestInterceptor[]
  private responseInterceptors?: IgniterCallerResponseInterceptor[]
  private eventEmitter?: (
    url: string,
    method: string,
    result: any,
  ) => Promise<void>
  private schemas?: IgniterCallerSchemaMap
  private schemaValidation?: IgniterCallerSchemaValidationOptions
  private responseTypeSchema?: z.ZodSchema<any> | StandardSchemaV1
  private mock?: IgniterCallerMockConfig
  private adapter: IgniterCallerResponseAdapter

  /**
   * Creates a new request builder instance.
   *
   * @param params - Builder configuration from the manager.
   */
  constructor(params: IgniterCallerRequestBuilderParams) {
    if (params.baseURL) this.options.baseURL = params.baseURL

    if (params.defaultHeaders) {
      this.options.headers = {
        ...this.options.headers,
        ...params.defaultHeaders,
      }
    }

    if (params.defaultCookies) {
      const cookieStr = Object.entries(params.defaultCookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
      this.options.headers = { ...this.options.headers, Cookie: cookieStr }
    }

    this.logger = params.logger
    this.telemetry = params.telemetry
    this.requestInterceptors = params.requestInterceptors
    this.responseInterceptors = params.responseInterceptors
    this.eventEmitter = params.eventEmitter
    this.schemas = params.schemas
    this.schemaValidation = params.schemaValidation
    this.mock = params.mock
    this.adapter = params.adapter ?? IgniterCallerIdentityAdapter.create()
  }

  /**
   * Sets the HTTP method for this request.
   * @internal Used by IgniterCaller.request() for generic requests.
   *
   * @param method - HTTP method for the request.
   */
  _setMethod(method: IgniterCallerHttpMethod): this {
    this.options.method = method
    return this
  }

  /**
   * Sets the URL for this request.
   * @internal Used when URL is passed to HTTP method directly.
   *
   * @param url - Request URL or path.
   */
  _setUrl(url: string): this {
    this.options.url = url
    this.applyEndpointMetaDefaults()
    return this
  }

  /**
   * Sets the request URL.
   *
   * @param url - Request URL or path.
   */
  url(url: string): this {
    this.options.url = url
    this.applyEndpointMetaDefaults()
    return this
  }

  /**
   * Applies endpoint `meta` defaults (timeout / stale / retry) when present.
   * Explicit builder calls still win over meta defaults.
   */
  private applyEndpointMetaDefaults(): void {
    if (!this.schemas || !this.options.url) return

    const { schema } = IgniterCallerSchemaUtils.findSchema(
      this.schemas,
      this.normalizeMockPath(this.options.url, this.options.baseURL),
      this.options.method,
    )
    const meta = schema?.meta
    if (!meta) return

    if (meta.timeoutMs !== undefined && !this.timeoutExplicit) {
      this.options.timeout = meta.timeoutMs
    }
    if (meta.staleTime !== undefined && !this.staleExplicit) {
      this.staleTime = meta.staleTime
    }
    if (meta.retry && !this.retryExplicit) {
      this.retryOptions = {
        maxAttempts: meta.retry.maxAttempts ?? 3,
        backoff: meta.retry.backoff,
        baseDelay: meta.retry.baseDelay,
        retryOnStatus: meta.retry.retryOnStatus,
      }
    }
  }

  /**
   * Overrides the logger for this request chain.
   *
   * @param logger - Logger implementation from `@igniter-js/common`.
   */
  withLogger(logger: IgniterLogger): this {
    this.logger = logger
    return this
  }

  /**
   * Sets the request body.
   * For GET/HEAD requests, body will be automatically converted to query params.
   * Plain objects containing File/Blob fields are converted to FormData at execute time.
   *
   * @param body - Body payload for the request.
   */
  body<TBody>(body: TBody): this {
    this.options.body = body
    return this
  }

  /**
   * Sets URL path parameters (and legacy mixed query for compatibility).
   * Prefer `.params({ id }).query({ page })` for new code.
   *
   * @param params - Path parameters and/or query extras.
   */
  params(params: Record<string, string | number | boolean>): this {
    this.options.params = { ...this.options.params, ...params }
    return this
  }

  /**
   * Sets URL query string parameters.
   *
   * @param query - Query string parameters (arrays become repeated keys).
   */
  query(
    query: Record<
      string,
      string | number | boolean | readonly (string | number | boolean)[] | null | undefined
    >,
  ): this {
    this.options.query = { ...this.options.query, ...query }
    return this
  }

  /**
   * Merges additional headers into the request.
   *
   * @param headers - Header map merged into existing headers.
   */
  headers(headers: Record<string, string>): this {
    this.options.headers = { ...this.options.headers, ...headers }
    return this
  }

  /**
   * Sets request timeout in milliseconds.
   *
   * @param timeout - Timeout in milliseconds.
   */
  timeout(timeout: number): this {
    this.options.timeout = timeout
    this.timeoutExplicit = true
    return this
  }

  /**
   * Attaches an external {@link AbortSignal} that cancels the request
   * when aborted. The internal timeout controller still applies and is
   * linked to the external signal via `AbortSignal.any` when available,
   * otherwise via an `abort` listener.
   *
   * @param signal - External abort signal (e.g. from React unmount).
   * @returns The same builder instance for chaining.
   *
   * @example
   * ```ts
   * const controller = new AbortController()
   * await api.get('/users').signal(controller.signal).execute()
   * controller.abort()
   * ```
   */
  signal(signal: AbortSignal): this {
    this.options.signal = signal
    return this
  }

  /**
   * Sets the Fetch {@link RequestCredentials} mode for this request.
   *
   * @param credentials - Credentials mode (`omit`, `same-origin`, or `include`).
   * @returns The same builder instance for chaining.
   *
   * @example
   * ```ts
   * await api.get('/me').credentials('include').execute()
   * ```
   */
  credentials(credentials: RequestCredentials): this {
    this.options.credentials = credentials
    return this
  }

  /**
   * Sets cache strategy and optional cache key.
   *
   * @param cache - Cache strategy for the request.
   * @param key - Optional cache key override.
   */
  cache(cache: RequestCache, key?: string): this {
    this.options.cache = cache
    this.cacheKey = key
    return this
  }

  /**
   * Configures retry behavior for failed requests.
   *
   * @param maxAttempts - Maximum number of attempts.
   * @param options - Retry options excluding `maxAttempts`.
   */
  retry(
    maxAttempts: number,
    options?: Omit<IgniterCallerRetryOptions, 'maxAttempts'>,
  ): this {
    this.retryOptions = { maxAttempts, ...options }
    this.retryExplicit = true
    return this
  }

  /**
   * Provides a fallback value if the request fails.
   *
   * @param fn - Fallback factory called when the request fails.
   */
  fallback<T>(fn: () => T): this {
    this.fallbackFn = fn
    return this
  }

  /**
   * Sets cache stale time in milliseconds.
   *
   * @param milliseconds - Stale time in milliseconds.
   */
  stale(milliseconds: number): this {
    this.staleTime = milliseconds
    this.staleExplicit = true
    return this
  }

  /**
   * Sets the expected response type for TypeScript inference.
   *
   * - If a Zod/StandardSchema is passed, it will validate the response (only for JSON/XML/CSV)
   * - If a type parameter is passed (e.g., `responseType<File>()`), it's for typing only
   *
   * The actual parsing is based on Content-Type headers, not this setting.
   *
   * @param schema - Zod/StandardSchema instance for validation (optional).
   *
   * @example
   * ```ts
   * // With Zod schema (validates JSON response)
   * const result = await api.get('/users').responseType(UserSchema).execute()
   *
   * // With type marker (typing only, no validation)
   * const result = await api.get('/file').responseType<Blob>().execute()
   * ```
   */
  responseType<T>(
    schema?: z.ZodSchema<T> | StandardSchemaV1,
  ): IgniterCallerRequestBuilder<T> {
    if (schema) {
      this.responseTypeSchema = schema
    }
    return this as unknown as IgniterCallerRequestBuilder<T>
  }

  /**
   * Downloads a file via GET request.
   * @deprecated Use `.responseType<File>().execute()` instead. The response type is auto-detected.
   *
   * @param url - URL or path to download.
   */
  getFile(url: string) {
    this.options.method = 'GET'
    this.options.url = url

    return {
      execute: async (): Promise<IgniterCallerFileResponse> => {
        const {
          url: finalUrl,
          requestInit,
          controller,
          timeoutId,
        } = this.buildRequest()

        this.logger?.debug('IgniterCaller.getFile started', { url: finalUrl })

        try {
          const response = await fetch(finalUrl, {
            ...requestInit,
            signal: controller.signal,
          })

          clearTimeout(timeoutId)

          if (!response.ok) {
            const errorText = await response.text().catch(() => '')

            return {
              file: null,
              error: new IgniterCallerError({
                code: 'IGNITER_CALLER_HTTP_ERROR',
                operation: 'download',
                message: errorText || `HTTP error! status: ${response.status}`,
                statusText: response.statusText,
                statusCode: response.status,
                logger: this.logger,
                metadata: { url: finalUrl },
              }),
            }
          }

          const data = await response.blob()

          const contentType = response.headers.get('content-type')
          const extension = contentType?.split('/')[1]

          const filenameHeader = response.headers.get('content-disposition')
          const filename = filenameHeader?.split('filename=')[1]
          const filenameExtension = filename?.split('.').pop()

          // NOTE: Node 20+ includes `File` via undici. In older runtimes, this may not exist.
          if (typeof File === 'undefined') {
            return {
              file: null,
              error: new IgniterCallerError({
                code: 'IGNITER_CALLER_UNKNOWN_ERROR',
                operation: 'download',
                message:
                  '`File` is not available in this runtime. Consider using `response.blob()` directly.',
                logger: this.logger,
                metadata: { url: finalUrl },
              }),
            }
          }

          const file = new File(
            [data],
            filename || `file.${extension || filenameExtension || 'unknown'}`,
          )

          this.logger?.info('IgniterCaller.getFile success', {
            url: finalUrl,
            size: file.size,
            type: file.type,
          })

          return { file, error: null }
        } catch (error) {
          clearTimeout(timeoutId)

          if (error instanceof Error && error.name === 'AbortError') {
            return {
              file: null,
              error: new IgniterCallerError({
                code: 'IGNITER_CALLER_TIMEOUT',
                operation: 'download',
                message: `Request timeout after ${this.options.timeout || 30000}ms`,
                statusCode: 408,
                logger: this.logger,
                metadata: { url: finalUrl },
                cause: error instanceof Error ? error : undefined,
              }),
            }
          }

          return {
            file: null,
            error: new IgniterCallerError({
              code: 'IGNITER_CALLER_UNKNOWN_ERROR',
              operation: 'download',
              message: (error as Error)?.message || 'Failed to download file',
              logger: this.logger,
              metadata: { url: finalUrl },
              cause: error instanceof Error ? error : undefined,
            }),
          }
        }
      },
    }
  }

  /**
   * Executes the HTTP request.
   *
   * Response parsing is automatic based on Content-Type headers:
   * - `application/json` → parsed as JSON
   * - `text/xml`, `application/xml` → returned as text (parse with your XML library)
   * - `text/csv` → returned as text
   * - `text/html`, `text/plain` → returned as text
   * - `image/*`, `audio/*`, `video/*`, `application/pdf`, etc. → returned as Blob
   * - `application/octet-stream` → returned as Blob
   *
   * Schema validation (if configured) only runs for validatable content types (JSON, XML, CSV).
   *
   * @returns Response envelope with data or error.
   */
  async execute(): Promise<IgniterCallerApiResponse<TResponse>> {
    const startTime = Date.now()
    const { safeUrl } = this.resolveUrl()
    const method = this.options.method
    const baseURL = this.options.baseURL
    const timeoutMs = this.options.timeout

    // TODO: @ts-expect-error DTS build hit TS2589 (type instantiation too deep) on this emit call.
    this.telemetry?.emit(
      'igniter.caller.request.execute.started',
      {
        level: 'debug',
        attributes: {
          'ctx.request.method': method,
          'ctx.request.url': safeUrl,
          'ctx.request.baseUrl': baseURL,
          'ctx.request.timeoutMs': timeoutMs,
        },
      },
    )

    this.logger?.debug('IgniterCaller.request.execute started', {
      method,
      url: safeUrl,
      baseURL,
    })

    // Check cache first if cache key is provided
    const effectiveCacheKey = this.cacheKey || this.options.url
    if (effectiveCacheKey && this.staleTime) {
      const cached = await IgniterCallerCacheUtils.get<TResponse>(
        effectiveCacheKey,
        this.staleTime,
      )
      if (cached !== undefined) {
        this.telemetry?.emit(
          'igniter.caller.cache.read.hit',
          {
            level: 'debug',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.cache.key': effectiveCacheKey,
              'ctx.cache.staleTime': this.staleTime,
            },
          },
        )

        const durationMs = Date.now() - startTime
        this.telemetry?.emit(
          'igniter.caller.request.execute.success',
          {
            level: 'info',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.request.durationMs': durationMs,
              'ctx.cache.hit': true,
            },
          },
        )

        this.logger?.info('IgniterCaller.request.execute success (cache)', {
          key: effectiveCacheKey,
          method,
          url: safeUrl,
          durationMs,
        })
        const cachedResult: IgniterCallerApiResponse<TResponse> =
          callerSuccess(cached)
        // Emit event for cached response
        await this.emitEvent(cachedResult)
        return cachedResult
      }
    }

    // Execute with retry logic
    const result = await this.executeWithRetry()

    // Apply fallback if request failed
    if (result.error && this.fallbackFn) {
      this.logger?.debug('IgniterCaller.request.execute applying fallback', {
        method,
        url: safeUrl,
        error: result.error,
      })
      const fallbackResult: IgniterCallerApiResponse<TResponse> =
        callerSuccess(this.fallbackFn() as TResponse)
      const durationMs = Date.now() - startTime
      this.telemetry?.emit(
        'igniter.caller.request.execute.success',
        {
          level: 'info',
          attributes: {
            'ctx.request.method': method,
            'ctx.request.url': safeUrl,
            'ctx.request.durationMs': durationMs,
            'ctx.request.fallback': true,
          },
        },
      )
      this.logger?.info('IgniterCaller.request.execute success (fallback)', {
        method,
        url: safeUrl,
        durationMs,
      })
      await this.emitEvent(fallbackResult)
      return fallbackResult
    }

    // Store in cache if successful and cache key is provided
    // Store TTL is in seconds; staleTime is milliseconds.
    if (result.ok && result.data !== undefined && effectiveCacheKey) {
      const ttlSeconds =
        this.staleTime !== undefined
          ? Math.max(1, Math.ceil(this.staleTime / 1000))
          : undefined
      await IgniterCallerCacheUtils.set(
        effectiveCacheKey,
        result.data,
        ttlSeconds,
      )
    }

    const durationMs = Date.now() - startTime
    if (result.error) {
      this.telemetry?.emit(
        'igniter.caller.request.execute.error',
        {
          level: 'error',
          attributes: {
            'ctx.request.method': method,
            'ctx.request.url': safeUrl,
            'ctx.request.durationMs': durationMs,
            'ctx.error.code':
              result.error instanceof IgniterCallerError
                ? result.error.code
                : 'IGNITER_CALLER_UNKNOWN_ERROR',
            'ctx.error.message': result.error.message,
            'ctx.response.status': result.status,
          },
        },
      )
      this.logger?.error('IgniterCaller.request.execute failed', {
        method,
        url: safeUrl,
        durationMs,
        error: result.error,
      })
    } else {
      const contentType = result.headers?.get('content-type') || undefined
      this.telemetry?.emit(
        'igniter.caller.request.execute.success',
        {
          level: 'info',
          attributes: {
            'ctx.request.method': method,
            'ctx.request.url': safeUrl,
            'ctx.request.durationMs': durationMs,
            'ctx.response.status': result.status,
            'ctx.response.contentType': contentType,
            'ctx.cache.hit': false,
          },
        },
      )
      this.logger?.info('IgniterCaller.request.execute success', {
        method,
        url: safeUrl,
        durationMs,
        status: result.status,
      })
    }

    // Emit event for response
    await this.emitEvent(result)

    return result
  }

  private async executeWithRetry(): Promise<IgniterCallerApiResponse<TResponse>> {
    const maxAttempts = this.retryOptions?.maxAttempts || 1
    const baseDelay = this.retryOptions?.baseDelay ?? 1000
    const backoff = this.retryOptions?.backoff || 'linear'
    const retryOnStatus = this.retryOptions?.retryOnStatus || [
      408, 429, 500, 502, 503, 504,
    ]
    const { safeUrl } = this.resolveUrl()
    const method = this.options.method

    let lastError: IgniterError | undefined

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        const delay =
          backoff === 'exponential'
            ? baseDelay * 2 ** (attempt - 1)
            : baseDelay * attempt

        this.telemetry?.emit(
          'igniter.caller.retry.attempt.started',
          {
            level: 'debug',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.retry.attempt': attempt + 1,
              'ctx.retry.maxAttempts': maxAttempts,
              'ctx.retry.delayMs': delay,
            },
          },
        )
        this.logger?.debug('IgniterCaller.request.execute retrying', {
          method,
          url: safeUrl,
          attempt: attempt + 1,
          delayMs: delay,
        })

        await new Promise((resolve) => setTimeout(resolve, delay))
      }

      const result = await this.executeSingleRequest()

      // Success case
      if (!result.error) {
        return result
      }

      // Check if we should retry based on status code
      const shouldRetry =
        result.error instanceof IgniterCallerError &&
        result.error.statusCode &&
        retryOnStatus.includes(result.error.statusCode)

      if (!shouldRetry || attempt === maxAttempts - 1) {
        return result
      }

      lastError = result.error
    }

    return callerFailure(lastError as IgniterCallerError)
  }

  private async executeSingleRequest(): Promise<IgniterCallerApiResponse<TResponse>> {
    let { url, requestInit, controller, timeoutId } = this.buildRequest()
    const { safeUrl } = this.resolveUrl()
    const method = this.options.method

    // Apply request interceptors
    if (this.requestInterceptors && this.requestInterceptors.length > 0) {
      let modifiedOptions = { ...this.options, url }
      for (const interceptor of this.requestInterceptors) {
        modifiedOptions = await interceptor(modifiedOptions)
      }
      // Rebuild request with intercepted options
      this.options = modifiedOptions
      const rebuilt = this.buildRequest()
      url = rebuilt.url
      requestInit = rebuilt.requestInit
      controller = rebuilt.controller
      timeoutId = rebuilt.timeoutId
    }

    // Validate query + request body if schemas exist
    if (this.schemas) {
      const { schema: endpointSchema } = IgniterCallerSchemaUtils.findSchema(
        this.schemas,
        url,
        this.options.method,
      )

      if (endpointSchema?.query && this.options.query) {
        try {
          await IgniterCallerSchemaUtils.validateQuery(
            this.options.query,
            endpointSchema.query as any,
            this.schemaValidation,
            { url, method: this.options.method },
            this.logger,
          )
        } catch (error) {
          clearTimeout(timeoutId)
          const err = error as IgniterCallerError
          this.telemetry?.emit('igniter.caller.validation.query.error', {
            level: 'error',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.validation.type': 'query',
              'ctx.validation.error': err.message,
            },
          })
          return callerFailure(err)
        }
      }

      if (endpointSchema?.headers && this.options.headers) {
        try {
          await IgniterCallerSchemaUtils.validateRequest(
            this.options.headers,
            endpointSchema.headers as any,
            this.schemaValidation,
            { url, method: this.options.method },
            this.logger,
          )
        } catch (error) {
          clearTimeout(timeoutId)
          return callerFailure(error as IgniterCallerError)
        }
      }

      const bodySchema =
        IgniterCallerSchemaUtils.resolveBodySchema(endpointSchema)
      if (bodySchema && this.options.body) {
        try {
          await IgniterCallerSchemaUtils.validateRequest(
            this.options.body,
            bodySchema,
            this.schemaValidation,
            { url, method: this.options.method },
            this.logger,
          )
        } catch (error) {
          clearTimeout(timeoutId)
          const err = error as IgniterCallerError
          this.telemetry?.emit('igniter.caller.validation.request.error', {
            level: 'error',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.validation.type': 'request',
              'ctx.validation.error': err.message,
            },
          })
          this.logger?.error('IgniterCaller.request.validation failed', {
            method,
            url: safeUrl,
            error: err,
          })
          return callerFailure(err)
        }
      }
    }

    const mockResult = await this.executeMockRequest(url, safeUrl)
    if (mockResult) {
      clearTimeout(timeoutId)
      return mockResult
    }

    try {
      const httpResponse = await fetch(url, {
        ...requestInit,
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      if (!httpResponse.ok) {
        let errorBody: unknown = await parseErrorResponseBody(httpResponse)

        // Validate against endpoint error response schema when available
        if (this.schemas && errorBody !== undefined) {
          const { schema: endpointSchema } = IgniterCallerSchemaUtils.findSchema(
            this.schemas,
            url,
            this.options.method,
          )
          const errorSchema =
            endpointSchema?.responses?.[httpResponse.status]
          if (errorSchema) {
            try {
              errorBody = await IgniterCallerSchemaUtils.validateResponse(
                errorBody,
                errorSchema,
                httpResponse.status,
                this.schemaValidation,
                { url, method: this.options.method },
                this.logger,
              )
            } catch {
              // Keep raw body when error schema validation fails
            }
          }
        }

        const err = this.adapter.adaptError(errorBody, {
          status: httpResponse.status,
          statusText: httpResponse.statusText,
          message:
            typeof errorBody === 'string' && errorBody
              ? errorBody
              : `HTTP error! status: ${httpResponse.status}`,
          url,
          method: this.options.method,
        })

        return callerFailure(err, httpResponse.status, httpResponse.headers)
      }

      // Detect content type from headers
      const contentTypeHeader = httpResponse.headers.get('content-type')
      const detectedContentType = detectContentType(contentTypeHeader)

      // Parse response based on detected content type
      let data = await parseResponseByContentType(httpResponse, detectedContentType)

      // Validate response if:
      // 1. Content type is validatable (json, xml, csv)
      // 2. Either schemas are configured OR responseTypeSchema is set
      const shouldValidate = isValidatableContentType(detectedContentType)

      if (shouldValidate) {
        // First, try schema map validation
        if (this.schemas) {
          const { schema: endpointSchema } = IgniterCallerSchemaUtils.findSchema(
            this.schemas,
            url,
            this.options.method,
          )

          const responseSchema = endpointSchema?.responses?.[httpResponse.status]

          if (responseSchema) {
            try {
              data = await IgniterCallerSchemaUtils.validateResponse(
                data,
                responseSchema,
                httpResponse.status,
                this.schemaValidation,
                { url, method: this.options.method },
                this.logger,
              )
            } catch (error) {
              const err = error as IgniterCallerError
              this.telemetry?.emit(
                'igniter.caller.validation.response.error',
                {
                  level: 'error',
                  attributes: {
                    'ctx.request.method': method,
                    'ctx.request.url': safeUrl,
                    'ctx.validation.type': 'response',
                    'ctx.validation.error': err.message,
                    'ctx.response.status': httpResponse.status,
                  },
                },
              )
              this.logger?.error('IgniterCaller.response.validation failed', {
                method,
                url: safeUrl,
                status: httpResponse.status,
                error: err,
              })
              return callerFailure(err, httpResponse.status, httpResponse.headers)
            }
          }
        }

        // Then, try responseType schema validation (Zod or StandardSchema)
        if (this.responseTypeSchema) {
          // Check if it's a Zod schema
          if ('safeParse' in this.responseTypeSchema) {
            const zodSchema = this.responseTypeSchema as z.ZodSchema<any>
            const result = zodSchema.safeParse(data)
            if (!result.success) {
              const err = new IgniterCallerError({
                code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
                operation: 'parseResponse',
                message: `Response validation failed: ${result.error.message}`,
                logger: this.logger,
                statusCode: httpResponse.status,
                metadata: {
                  method: this.options.method,
                  url,
                },
                cause: result.error,
              })
              this.telemetry?.emit(
                'igniter.caller.validation.response.error',
                {
                  level: 'error',
                  attributes: {
                    'ctx.request.method': method,
                    'ctx.request.url': safeUrl,
                    'ctx.validation.type': 'response',
                    'ctx.validation.error': err.message,
                    'ctx.response.status': httpResponse.status,
                  },
                },
              )
              this.logger?.error('IgniterCaller.response.validation failed', {
                method,
                url: safeUrl,
                status: httpResponse.status,
                error: err,
              })
              return callerFailure(err, httpResponse.status, httpResponse.headers)
            }
            data = result.data
          }
          // Check if it's a StandardSchema
          else if ('~standard' in this.responseTypeSchema) {
            try {
              const standardSchema = this.responseTypeSchema as StandardSchemaV1
              const result = await standardSchema['~standard'].validate(data)
              if (result.issues) {
                const err = new IgniterCallerError({
                  code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
                  operation: 'parseResponse',
                  message: `Response validation failed`,
                  logger: this.logger,
                  statusCode: httpResponse.status,
                  metadata: {
                    method: this.options.method,
                    url,
                    issues: result.issues,
                  },
                })
                this.telemetry?.emit(
                  'igniter.caller.validation.response.error',
                  {
                    level: 'error',
                    attributes: {
                      'ctx.request.method': method,
                      'ctx.request.url': safeUrl,
                      'ctx.validation.type': 'response',
                      'ctx.validation.error': err.message,
                      'ctx.response.status': httpResponse.status,
                    },
                  },
                )
                this.logger?.error('IgniterCaller.response.validation failed', {
                  method,
                  url: safeUrl,
                  status: httpResponse.status,
                  error: err,
                })
                return callerFailure(err, httpResponse.status, httpResponse.headers)
              }
              data = result.value
            } catch (error) {
              const err = new IgniterCallerError({
                code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
                operation: 'parseResponse',
                message: (error as Error)?.message || 'Response validation failed',
                logger: this.logger,
                statusCode: httpResponse.status,
                metadata: {
                  method: this.options.method,
                  url,
                },
                cause: error instanceof Error ? error : undefined,
              })
              this.telemetry?.emit(
                'igniter.caller.validation.response.error',
                {
                  level: 'error',
                  attributes: {
                    'ctx.request.method': method,
                    'ctx.request.url': safeUrl,
                    'ctx.validation.type': 'response',
                    'ctx.validation.error': err.message,
                    'ctx.response.status': httpResponse.status,
                  },
                },
              )
              this.logger?.error('IgniterCaller.response.validation failed', {
                method,
                url: safeUrl,
                status: httpResponse.status,
                error: err,
              })
              return callerFailure(err, httpResponse.status, httpResponse.headers)
            }
          }
        }
      }

      let response: IgniterCallerApiResponse<TResponse> = callerSuccess(
        this.adapter.adaptSuccess(data, {
          status: httpResponse.status,
          statusText: httpResponse.statusText,
          method: this.options.method,
          url,
        }) as TResponse,
        httpResponse.status,
        httpResponse.headers,
      )

      // Apply response interceptors
      if (this.responseInterceptors && this.responseInterceptors.length > 0) {
        for (const interceptor of this.responseInterceptors) {
          response = await interceptor(response)
        }
      }

      return response
    } catch (error) {
      clearTimeout(timeoutId)

      if (error instanceof Error && error.name === 'AbortError') {
        const err = new IgniterCallerError({
          code: 'IGNITER_CALLER_TIMEOUT',
          operation: 'execute',
          message: `Request timeout after ${this.options.timeout || 30000}ms`,
          statusCode: 408,
          logger: this.logger,
          metadata: {
            method: this.options.method,
            url,
          },
          cause: error instanceof Error ? error : undefined,
        })
        this.telemetry?.emit(
          'igniter.caller.request.timeout.error',
          {
            level: 'error',
            attributes: {
              'ctx.request.method': method,
              'ctx.request.url': safeUrl,
              'ctx.request.timeoutMs': this.options.timeout || 30000,
            },
          },
        )
        this.logger?.error('IgniterCaller.request.execute timeout', {
          method,
          url: safeUrl,
          timeoutMs: this.options.timeout || 30000,
          error: err,
        })
        return callerFailure(err)
      }

      return callerFailure(
        new IgniterCallerError({
          code: 'IGNITER_CALLER_UNKNOWN_ERROR',
          operation: 'execute',
          message:
            (error as Error)?.message ||
            'Unknown error occurred during request',
          statusCode: 500,
          logger: this.logger,
          metadata: {
            method: this.options.method,
            url,
          },
          cause: error instanceof Error ? error : undefined,
        }),
      )
    }
  }

  private resolveUrl(): { url: string; safeUrl: string } {
    const { method, url, body, params, query, baseURL } = this.options

    // For GET/HEAD requests, convert body to query params
    let finalQuery = { ...(query || {}) }
    if ((method === 'GET' || method === 'HEAD') && body && typeof body === 'object' && !IgniterCallerBodyUtils.isRawBody(body)) {
      for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        if (value !== undefined && value !== null && !(key in finalQuery)) {
          finalQuery[key] = value as any
        }
      }
    }

    try {
      const fullUrl = IgniterCallerUrlUtils.buildUrl({
        url,
        baseURL,
        params,
        query: finalQuery,
      })

      return {
        url: fullUrl,
        safeUrl: fullUrl.split('?')[0],
      }
    } catch (error) {
      throw new IgniterCallerError({
        code: 'IGNITER_CALLER_SCHEMA_INVALID',
        operation: 'buildRequest',
        message: error instanceof Error ? error.message : String(error),
        statusCode: 400,
        metadata: { url, method },
      })
    }
  }

  private buildRequest() {
    const { method, body, headers, timeout, cache } = this.options
    const { url } = this.resolveUrl()

    // Only include body for non-GET/HEAD methods
    const shouldIncludeBody = body && method !== 'GET' && method !== 'HEAD'
    const normalizedBody = shouldIncludeBody
      ? IgniterCallerBodyUtils.normalizeBodyForFetch(body)
      : undefined
    const rawBody =
      shouldIncludeBody && IgniterCallerBodyUtils.isRawBody(normalizedBody)
    const finalHeaders = IgniterCallerBodyUtils.normalizeHeadersForBody(
      headers,
      shouldIncludeBody ? normalizedBody : undefined,
    )

    const requestInit: RequestInit = {
      method,
      headers: finalHeaders,
      cache,
      ...(this.options.credentials
        ? { credentials: this.options.credentials }
        : {}),
      ...(shouldIncludeBody
        ? {
            body: rawBody
              ? (normalizedBody as any)
              : JSON.stringify(normalizedBody),
          }
        : {}),
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout || 30000)

    if (this.options.signal) {
      if (this.options.signal.aborted) {
        controller.abort(this.options.signal.reason)
      } else {
        this.options.signal.addEventListener(
          'abort',
          () => controller.abort(this.options.signal?.reason),
          { once: true },
        )
      }
    }

    return {
      url,
      requestInit,
      controller,
      timeoutId,
    }
  }

  /**
   * Normalizes a URL into a path for mock matching.
   */
  private normalizeMockPath(url: string, baseURL?: string): string {
    if (/^https?:\/\//i.test(url)) {
      try {
        return new URL(url).pathname
      } catch {
        return url
      }
    }

    if (baseURL && /^https?:\/\//i.test(baseURL)) {
      try {
        const resolved = IgniterCallerUrlUtils.buildUrl({
          url,
          baseURL,
          strictPathParams: false,
        })
        return new URL(resolved).pathname
      } catch {
        return url
      }
    }

    return url.startsWith('/') ? url : `/${url}`
  }

  /**
   * Resolves the final query object (merges GET/HEAD body into query).
   */
  private getFinalQuery(): Record<string, string | number | boolean> {
    const { method, body, params, query } = this.options
    const merged: Record<string, string | number | boolean> = {}

    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue
        if (Array.isArray(value)) {
          // Flatten first value for mock context compatibility
          merged[key] = value[0] as any
        } else {
          merged[key] = value as any
        }
      }
    }

    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (!(key in merged)) merged[key] = value
      }
    }

    if (
      (method === 'GET' || method === 'HEAD') &&
      body &&
      typeof body === 'object' &&
      !IgniterCallerBodyUtils.isRawBody(body)
    ) {
      for (const [key, value] of Object.entries(
        body as Record<string, unknown>,
      )) {
        if (value !== undefined && value !== null && !(key in merged)) {
          merged[key] = String(value)
        }
      }
    }

    return merged
  }

  /**
   * Executes a mock handler when enabled and matched.
   */
  private async executeMockRequest(
    url: string,
    safeUrl: string,
  ): Promise<IgniterCallerApiResponse<TResponse> | null> {
    if (!this.mock?.enabled) return null

    const path = this.normalizeMockPath(this.options.url, this.options.baseURL)
    const method = this.options.method
    const resolved = this.mock.mock.resolve(path, method)

    if (!resolved) return null

    const query = this.getFinalQuery()
    const mockRequest: IgniterCallerMockRequest<any, any, any> = {
      method: method as any,
      path: resolved.path,
      url,
      safeUrl,
      baseURL: this.options.baseURL,
      headers: this.options.headers || {},
      query,
      params: {
        ...(this.options.params || {}),
        ...(resolved.params || {}),
      },
      body: this.options.body as any,
      timeoutMs: this.options.timeout,
      cache: this.options.cache,
      cacheKey: this.cacheKey,
      staleTime: this.staleTime,
      responseTypeSchema: this.responseTypeSchema as
        | StandardSchemaV1
        | z.ZodSchema<any>
        | undefined,
    }

    const response = await this.resolveMockResponse(
      resolved.handler,
      mockRequest,
    )

    const delayMs = response.delayMs ?? this.mock?.delay
    if (delayMs && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }

    const status = response.status
    const headers = new Headers(response.headers)

    if (!isCallerSuccessStatus(status)) {
      const mockBody = response.response
      const err = this.adapter.adaptError(mockBody, {
        status,
        message:
          response.errorMessage ||
          `Mocked request failed with status ${status}`,
        url,
        method,
        fallbackCode: 'IGNITER_CALLER_MOCK_HTTP_ERROR',
      })
      return callerFailure(err, status, headers)
    }

    let data = response.response as TResponse

    if (this.schemas) {
      const { schema: endpointSchema } = IgniterCallerSchemaUtils.findSchema(
        this.schemas,
        path,
        method,
      )
      const responseSchema = endpointSchema?.responses?.[status]
      if (responseSchema) {
        try {
          data = await IgniterCallerSchemaUtils.validateResponse(
            data,
            responseSchema,
            status,
            this.schemaValidation,
            { url: safeUrl, method },
            this.logger,
          )
        } catch (error) {
          const err = error as IgniterCallerError
          this.telemetry?.emit(
            'igniter.caller.validation.response.error',
            {
              level: 'error',
              attributes: {
                'ctx.request.method': method,
                'ctx.request.url': safeUrl,
                'ctx.validation.type': 'response',
                'ctx.validation.error': err.message,
                'ctx.response.status': status,
              },
            },
          )
          this.logger?.error('IgniterCaller.response.validation failed', {
            method,
            url: safeUrl,
            status,
            error: err,
          })
          return callerFailure(err, status, headers)
        }
      }
    }

    if (this.responseTypeSchema) {
      if ('safeParse' in this.responseTypeSchema) {
        const zodSchema = this.responseTypeSchema as z.ZodSchema<any>
        const result = zodSchema.safeParse(data)
        if (!result.success) {
          const err = new IgniterCallerError({
            code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
            operation: 'parseResponse',
            message: `Response validation failed: ${result.error.message}`,
            logger: this.logger,
            statusCode: status,
            metadata: {
              method,
              url,
            },
            cause: result.error,
          })
          this.telemetry?.emit(
            'igniter.caller.validation.response.error',
            {
              level: 'error',
              attributes: {
                'ctx.request.method': method,
                'ctx.request.url': safeUrl,
                'ctx.validation.type': 'response',
                'ctx.validation.error': err.message,
                'ctx.response.status': status,
              },
            },
          )
          this.logger?.error('IgniterCaller.response.validation failed', {
            method,
            url: safeUrl,
            status,
            error: err,
          })
          return callerFailure(err, status, headers)
        }
        data = result.data
      } else if ('~standard' in this.responseTypeSchema) {
        try {
          const standardSchema = this.responseTypeSchema as StandardSchemaV1
          const result = await standardSchema['~standard'].validate(data)
          if (result.issues) {
            const err = new IgniterCallerError({
              code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
              operation: 'parseResponse',
              message: `Response validation failed`,
              logger: this.logger,
              statusCode: status,
              metadata: {
                method,
                url,
                issues: result.issues,
              },
            })
            this.telemetry?.emit(
              'igniter.caller.validation.response.error',
              {
                level: 'error',
                attributes: {
                  'ctx.request.method': method,
                  'ctx.request.url': safeUrl,
                  'ctx.validation.type': 'response',
                  'ctx.validation.error': err.message,
                  'ctx.response.status': status,
                },
              },
            )
            this.logger?.error('IgniterCaller.response.validation failed', {
              method,
              url: safeUrl,
              status,
              error: err,
            })
            return callerFailure(err, status, headers)
          }
          data = result.value as TResponse
        } catch (error) {
          const err = error as IgniterCallerError
          this.telemetry?.emit(
            'igniter.caller.validation.response.error',
            {
              level: 'error',
              attributes: {
                'ctx.request.method': method,
                'ctx.request.url': safeUrl,
                'ctx.validation.type': 'response',
                'ctx.validation.error': err.message,
                'ctx.response.status': status,
              },
            },
          )
          this.logger?.error('IgniterCaller.response.validation failed', {
            method,
            url: safeUrl,
            status,
            error: err,
          })
          return callerFailure(err, status, headers)
        }
      }
    }

    let responseResult: IgniterCallerApiResponse<TResponse> = callerSuccess(
      this.adapter.adaptSuccess(data, {
        status,
        method,
        url,
      }) as TResponse,
      status,
      headers,
    )

    if (this.responseInterceptors && this.responseInterceptors.length > 0) {
      for (const interceptor of this.responseInterceptors) {
        responseResult = await interceptor(responseResult)
      }
    }

    return responseResult
  }

  /**
   * Normalizes a mock handler result into a response payload with status.
   */
  private async resolveMockResponse(
    handler: IgniterCallerMockHandlerDefinition<any, any, any>,
    request: IgniterCallerMockRequest<any, any, any>,
  ): Promise<IgniterCallerMockResponse<any, any, any> & { status: number }> {
    const result =
      typeof handler === 'function' ? await handler(request) : handler

    const hasStatus = typeof (result as any).status === 'number'
    if (hasStatus) {
      return result as IgniterCallerMockResponse<any, any, any> & {
        status: number
      }
    }

    const schemas = this.schemas
    const schemaMatch = schemas
      ? IgniterCallerSchemaUtils.findSchema(
          schemas,
          request.path,
          request.method,
        ).schema
      : undefined

    const fallbackStatus = schemaMatch?.responses?.[200]
      ? 200
      : schemaMatch?.responses?.[201]
        ? 201
        : 200

    return {
      ...(result as IgniterCallerMockResponse<any, any, any>),
      status: fallbackStatus,
    }
  }

  /**
   * Emits event for this response using injected emitter.
   */
  private async emitEvent(
    result: IgniterCallerApiResponse<TResponse>,
  ): Promise<void> {
    if (this.eventEmitter) {
      try {
        await this.eventEmitter(this.options.url, this.options.method, result)
      } catch (error) {
        // Silently fail if event emission fails
        this.logger?.debug('Failed to emit event', { error })
      }
    }
  }
}
