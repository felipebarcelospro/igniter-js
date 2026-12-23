/**
 * URL utilities for `IgniterCaller`.
 */

export type IgniterCallerQueryValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number | boolean)[]

export type IgniterCallerQueryRecord = Record<string, IgniterCallerQueryValue>

/**
 * URL utilities for `IgniterCaller`.
 */
export class IgniterCallerUrlUtils {
  /**
   * Builds a full URL with optional base URL, path params, and query parameters.
   *
   * @param params - URL construction parameters.
   * @returns Full URL string.
   */
  static buildUrl(options: {
    url: string
    baseURL?: string
    /** Explicit path parameter substitutions (`:id` → value). */
    pathParams?: Record<string, string | number | boolean>
    /** Query string values (arrays become repeated keys). */
    query?: IgniterCallerQueryRecord
    /**
     * Legacy mixed bag: keys matching `:key` replace path placeholders;
     * remaining keys become query params. Prefer `pathParams` + `query`.
     */
    params?: Record<string, string | number | boolean>
    /** When true (default), throw if `:param` placeholders remain. */
    strictPathParams?: boolean
  }): string {
    const {
      url,
      baseURL,
      pathParams,
      query,
      params,
      strictPathParams = true,
    } = options

    let fullUrl = url
    if (baseURL && !/^https?:\/\//i.test(url)) {
      fullUrl = baseURL + url
    }

    const resolvedPathParams: Record<string, string | number | boolean> = {
      ...(pathParams || {}),
    }
    const queryParams: IgniterCallerQueryRecord = {}

    // Explicit query bag: path placeholders still win when present (compat)
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        const placeholder = `:${key}`
        if (fullUrl.includes(placeholder)) {
          if (
            value !== undefined &&
            value !== null &&
            !Array.isArray(value)
          ) {
            resolvedPathParams[key] = value as string | number | boolean
          }
        } else {
          queryParams[key] = value
        }
      }
    }

    // Legacy mixed `params`: split into path vs query
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        const placeholder = `:${key}`
        if (fullUrl.includes(placeholder) || key in resolvedPathParams) {
          resolvedPathParams[key] = value
        } else if (!(key in queryParams)) {
          queryParams[key] = value
        }
      }
    }

    for (const [key, value] of Object.entries(resolvedPathParams)) {
      const placeholder = `:${key}`
      if (fullUrl.includes(placeholder)) {
        fullUrl = fullUrl
          .split(placeholder)
          .join(encodeURIComponent(String(value)))
      }
    }

    // Fail fast if unresolved path placeholders remain
    if (strictPathParams !== false) {
      const unresolved = fullUrl.match(/:([A-Za-z_][A-Za-z0-9_]*)/g)
      if (unresolved?.length) {
        throw new Error(
          `Missing path parameter(s): ${unresolved
            .map((p) => p.slice(1))
            .join(', ')} for URL "${url}"`,
        )
      }
    }

    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(queryParams)) {
      if (value === undefined || value === null) continue
      if (Array.isArray(value)) {
        for (const item of value) {
          search.append(key, String(item))
        }
      } else {
        search.append(key, String(value))
      }
    }

    const queryString = search.toString()
    if (queryString) {
      fullUrl += (fullUrl.includes('?') ? '&' : '?') + queryString
    }

    return fullUrl
  }
}
