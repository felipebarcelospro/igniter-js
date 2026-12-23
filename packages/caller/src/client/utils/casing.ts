/**
 * String casing helpers for the Igniter Caller React client.
 */
export class IgniterCallerClientCasingManager {
  /**
   * Prevents instantiation; all helpers are static.
   */
  private constructor() {}

  /**
   * Converts a string to camelCase.
   *
   * Supports kebab-case, snake_case, space-separated words, and PascalCase inputs.
   *
   * @param input - Source string to convert.
   * @returns The camelCase representation of `input`.
   *
   * @example
   * ```ts
   * IgniterCallerClientCasingManager.toCamelCase('user-profile')
   * // 'userProfile'
   * ```
   */
  static toCamelCase(input: string): string {
    const normalized = input
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[\s_-]+/g, ' ')
      .trim()

    if (!normalized) return ''

    const segments = normalized.split(/\s+/).filter(Boolean)
    const [first, ...rest] = segments

    return [
      first.toLowerCase(),
      ...rest.map(
        (segment) =>
          segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase(),
      ),
    ].join('')
  }

  /**
   * Derives a resource name from an OpenAPI-style tag.
   *
   * @param tag - Tag value from a schema endpoint definition.
   * @returns Camel-cased resource name for client indexing.
   */
  static resourceFromTag(tag: string): string {
    return IgniterCallerClientCasingManager.toCamelCase(tag)
  }

  /**
   * Derives a resource name from a route path using the first static segment.
   *
   * Path parameters (segments starting with `:`) are skipped.
   *
   * @param path - Route path template (for example `/users/:id`).
   * @returns Camel-cased resource name derived from the first non-parameter segment.
   *
   * @example
   * ```ts
   * IgniterCallerClientCasingManager.resourceFromPath('/users/:id')
   * // 'users'
   * ```
   */
  static resourceFromPath(path: string): string {
    const segments = path.split('/').filter(Boolean)
    const firstStaticSegment = segments.find(
      (segment) => !segment.startsWith(':'),
    )

    if (!firstStaticSegment) return ''

    return IgniterCallerClientCasingManager.toCamelCase(firstStaticSegment)
  }
}
