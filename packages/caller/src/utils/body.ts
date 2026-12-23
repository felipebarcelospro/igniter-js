/**
 * Body utilities for `IgniterCaller`.
 */
export class IgniterCallerBodyUtils {
  /**
   * Returns true when the request body should be passed to `fetch` as-is.
   */
  static isRawBody(body: unknown): boolean {
    if (!body) return false

    if (typeof FormData !== 'undefined' && body instanceof FormData) return true
    if (typeof Blob !== 'undefined' && body instanceof Blob) return true
    if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer)
      return true
    if (
      typeof URLSearchParams !== 'undefined' &&
      body instanceof URLSearchParams
    )
      return true
    if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream)
      return true

    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) return true

    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(body as any))
      return true

    return false
  }

  /**
   * Returns true when a plain object contains File/Blob values (multipart candidate).
   */
  static hasFileFields(body: unknown): boolean {
    if (!body || typeof body !== 'object' || IgniterCallerBodyUtils.isRawBody(body)) {
      return false
    }

    for (const value of Object.values(body as Record<string, unknown>)) {
      if (typeof File !== 'undefined' && value instanceof File) return true
      if (typeof Blob !== 'undefined' && value instanceof Blob) return true
    }

    return false
  }

  /**
   * Converts a plain object with File/Blob fields into FormData.
   */
  static toFormData(body: Record<string, unknown>): FormData {
    const form = new FormData()
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined || value === null) continue
      if (typeof File !== 'undefined' && value instanceof File) {
        form.append(key, value)
      } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
        form.append(key, value)
      } else if (Array.isArray(value)) {
        for (const item of value) {
          form.append(key, item instanceof Blob ? item : String(item))
        }
      } else if (typeof value === 'object') {
        form.append(key, JSON.stringify(value))
      } else {
        form.append(key, String(value))
      }
    }
    return form
  }

  /**
   * Normalizes body for fetch: auto-converts file-bearing objects to FormData.
   */
  static normalizeBodyForFetch(body: unknown): unknown {
    if (
      body &&
      typeof body === 'object' &&
      !IgniterCallerBodyUtils.isRawBody(body) &&
      IgniterCallerBodyUtils.hasFileFields(body)
    ) {
      return IgniterCallerBodyUtils.toFormData(body as Record<string, unknown>)
    }
    return body
  }

  /**
   * Removes Content-Type for FormData so fetch can set boundaries automatically.
   */
  static normalizeHeadersForBody(
    headers: Record<string, string> | undefined,
    body: unknown,
  ): Record<string, string> | undefined {
    if (!headers) return headers

    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
    if (!isFormData) return headers

    const contentTypeKey = Object.keys(headers).find(
      (key) => key.toLowerCase() === 'content-type',
    )
    if (!contentTypeKey) return headers

    const { [contentTypeKey]: _contentType, ...rest } = headers
    return rest
  }
}