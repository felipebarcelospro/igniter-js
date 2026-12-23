import type { IgniterCallerClientQuery } from '../interfaces/config'

const EMPTY_KEY = '{}'

/**
 * Builds stable React client cache keys for Igniter Caller requests.
 */
export class IgniterCallerClientQueryKeyManager {
  /**
   * Prevents instantiation; all helpers are static.
   */
  private constructor() {}

  /**
   * Builds a fully qualified cache key for a request.
   *
   * Key format: `${method}::${path}::${stableJSON}`.
   *
   * @param params - Request identity and variable inputs used to derive the key.
   * @param params.method - HTTP method for the request.
   * @param params.path - Route path template or resolved path.
   * @param params.query - Optional query string variables.
   * @param params.params - Optional path parameters.
   * @param params.resource - Optional resource namespace for operation-based keys.
   * @param params.operationId - Optional operation identifier for operation-based keys.
   * @returns Stable cache key string.
   */
  static build(params: {
    method: string
    path: string
    query?: IgniterCallerClientQuery
    params?: Record<string, string | number | boolean>
    resource?: string
    operationId?: string
  }): string {
    const method = params.method.toUpperCase()
    const payload: Record<string, unknown> = {
      params: params.params || {},
      query: params.query || {},
    }

    if (params.resource !== undefined) {
      payload.resource = params.resource
    }

    if (params.operationId !== undefined) {
      payload.operationId = params.operationId
    }

    return `${method}::${params.path}::${IgniterCallerClientQueryKeyManager.stableStringify(payload)}`
  }

  /**
   * Builds a cache key prefix used for invalidation and prefix matching.
   *
   * When `resource` or `operationId` are provided, the prefix includes a
   * stable JSON suffix so invalidation can be scoped to a specific operation.
   *
   * @param params - Request identity inputs used to derive the prefix.
   * @param params.method - HTTP method for the request.
   * @param params.path - Route path template or resolved path.
   * @param params.resource - Optional resource namespace for scoped invalidation.
   * @param params.operationId - Optional operation identifier for scoped invalidation.
   * @returns Cache key prefix string.
   */
  static buildPrefix(params: {
    method: string
    path: string
    resource?: string
    operationId?: string
  }): string {
    const method = params.method.toUpperCase()
    const base = `${method}::${params.path}`

    if (
      params.resource === undefined &&
      params.operationId === undefined
    ) {
      return base
    }

    const scoped: Record<string, unknown> = {}

    if (params.resource !== undefined) {
      scoped.resource = params.resource
    }

    if (params.operationId !== undefined) {
      scoped.operationId = params.operationId
    }

    return `${base}::${IgniterCallerClientQueryKeyManager.stableStringify(scoped)}`
  }

  /**
   * Serializes a value into deterministic JSON for stable cache keys.
   *
   * @param value - Value to serialize.
   * @returns Stable JSON string with sorted object keys.
   */
  private static stableStringify(value: unknown): string {
    if (value === null || value === undefined) return EMPTY_KEY
    if (typeof value !== 'object') return JSON.stringify(value)

    if (Array.isArray(value)) {
      return `[${value.map((item) => IgniterCallerClientQueryKeyManager.stableStringify(item)).join(',')}]`
    }

    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => a.localeCompare(b),
    )

    return `{${entries
      .map(
        ([key, val]) =>
          `${JSON.stringify(key)}:${IgniterCallerClientQueryKeyManager.stableStringify(val)}`,
      )
      .join(',')}}`
  }
}
