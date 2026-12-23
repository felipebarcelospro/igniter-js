import type { IgniterCallerClientCookies } from '../interfaces/config'

/**
 * Cookie header helpers for the Igniter Caller React client.
 */
export class IgniterCallerClientCookiesManager {
  /**
   * Prevents instantiation; all helpers are static.
   */
  private constructor() {}

  /**
   * Serializes cookie records into a `Cookie` request header value.
   *
   * @param cookies - Optional cookie map to serialize.
   * @returns Semicolon-delimited cookie header value, or `undefined` when empty.
   *
   * @example
   * ```ts
   * IgniterCallerClientCookiesManager.buildHeader({ session: 'abc123' })
   * // 'session=abc123'
   * ```
   */
  static buildHeader(
    cookies?: IgniterCallerClientCookies,
  ): string | undefined {
    if (!cookies || Object.keys(cookies).length === 0) return undefined

    return Object.entries(cookies)
      .map(([key, value]) => `${key}=${value}`)
      .join('; ')
  }
}
