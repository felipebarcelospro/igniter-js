import type { IgniterLogger, StandardSchemaV1 } from "@igniter-js/common";
import { IgniterCallerError } from '../errors/caller.error'
import type {
  IgniterCallerEndpointSchema,
  IgniterCallerSchemaMap,
  IgniterCallerSchemaMethod,
  IgniterCallerSchemaValidationOptions,
} from '../types/schemas'

/**
 * Utilities for schema matching and validation.
 *
 * @internal
 */
export class IgniterCallerSchemaUtils {
  /**
   * Resolves the effective body schema (`body ?? request`).
   */
  static resolveBodySchema(
    endpoint: IgniterCallerEndpointSchema | undefined,
  ): StandardSchemaV1 | undefined {
    if (!endpoint) return undefined
    return (endpoint.body ?? endpoint.request) as StandardSchemaV1 | undefined
  }

  /**
   * Matches a URL path against schema map paths (supports path parameters).
   */
  static matchPath(
    actualPath: string,
    schemaPath: string,
  ): { matched: boolean; params?: Record<string, string> } {
    if (actualPath === schemaPath) {
      return { matched: true, params: {} }
    }

    const paramNames: string[] = []
    const regexPattern = schemaPath
      .replace(/:[^/]+/g, (match) => {
        paramNames.push(match.slice(1))
        return '([^/]+)'
      })
      .replace(/\//g, '\\/')

    const regex = new RegExp(`^${regexPattern}$`)
    const match = actualPath.match(regex)

    if (!match) {
      return { matched: false }
    }

    const params: Record<string, string> = {}
    for (let i = 0; i < paramNames.length; i++) {
      params[paramNames[i]] = match[i + 1]
    }

    return { matched: true, params }
  }

  /**
   * Finds the schema for a given path and method from the schema map.
   *
   * Accepts relative paths (`/users/:id`) or absolute URLs
   * (`https://api.test/users/1?page=1`). Absolute URLs are normalized to
   * pathname before matching so schema maps can stay relative.
   */
  static findSchema(
    schemaMap: IgniterCallerSchemaMap | undefined,
    path: string,
    method: string,
  ): {
    schema: IgniterCallerEndpointSchema | undefined
    params: Record<string, string>
  } {
    if (!schemaMap) {
      return { schema: undefined, params: {} }
    }

    const lookupPath = IgniterCallerSchemaUtils.normalizeLookupPath(path)

    const exactMatch =
      schemaMap[lookupPath]?.[method as IgniterCallerSchemaMethod]
    if (exactMatch) {
      return { schema: exactMatch, params: {} }
    }

    // Also try the raw path for callers that keyed schemas with absolute URLs
    if (lookupPath !== path) {
      const rawExact =
        schemaMap[path.split('?')[0]]?.[method as IgniterCallerSchemaMethod]
      if (rawExact) {
        return { schema: rawExact, params: {} }
      }
    }

    for (const [schemaPath, methods] of Object.entries(schemaMap)) {
      const matchResult = IgniterCallerSchemaUtils.matchPath(
        lookupPath,
        schemaPath,
      )
      if (matchResult.matched) {
        const schema = methods?.[method as IgniterCallerSchemaMethod]
        if (schema) {
          return { schema, params: matchResult.params || {} }
        }
      }
    }

    return { schema: undefined, params: {} }
  }

  /**
   * Strips query string and absolute origin so schema maps can use relative paths.
   */
  private static normalizeLookupPath(path: string): string {
    const withoutQuery = path.split('?')[0] || path
    if (/^https?:\/\//i.test(withoutQuery)) {
      try {
        return new URL(withoutQuery).pathname
      } catch {
        return withoutQuery
      }
    }
    return withoutQuery
  }

  private static async validateWithStandardSchema<
    TSchema extends StandardSchemaV1,
  >(
    schema: TSchema,
    input: unknown,
  ): Promise<StandardSchemaV1.InferInput<TSchema>> {
    const standard = (schema as any)?.['~standard'] as
      | {
          validate: (
            value: unknown,
          ) =>
            | { value?: unknown; issues?: unknown[] }
            | Promise<{ value?: unknown; issues?: unknown[] }>
        }
      | undefined

    if (!standard?.validate) {
      return input as StandardSchemaV1.InferInput<TSchema>
    }

    const result = await standard.validate(input)

    if ((result as any)?.issues?.length) {
      throw {
        issues: (result as any).issues,
        _standardSchemaValidationError: true,
      }
    }

    return ((result as any)?.value ??
      input) as StandardSchemaV1.InferInput<TSchema>
  }

  /**
   * Validates request body against schema.
   */
  static async validateRequest<T>(
    data: unknown,
    schema: StandardSchemaV1 | undefined,
    options: IgniterCallerSchemaValidationOptions | undefined,
    context: { url: string; method: string },
    logger?: IgniterLogger,
  ): Promise<T> {
    if (!schema || options?.mode === 'off') {
      return data as T
    }

    try {
      const validated =
        await IgniterCallerSchemaUtils.validateWithStandardSchema(schema, data)
      return validated as T
    } catch (error: any) {
      if (options?.onValidationError && error?._standardSchemaValidationError) {
        options.onValidationError(error, { ...context, statusCode: 0 })
      }

      if (options?.mode === 'soft') {
        logger?.warn('Request validation failed (soft mode)', {
          url: context.url,
          method: context.method,
          errors: error?.issues,
        })
        return data as T
      }

      throw new IgniterCallerError({
        code: 'IGNITER_CALLER_REQUEST_VALIDATION_FAILED',
        message: `Request validation failed for ${context.method} ${context.url}`,
        statusCode: 400,
        details: error?.issues,
        operation: 'validateRequest',
      })
    }
  }

  /**
   * Validates query parameters against schema.
   */
  static async validateQuery<T>(
    data: unknown,
    schema: StandardSchemaV1 | undefined,
    options: IgniterCallerSchemaValidationOptions | undefined,
    context: { url: string; method: string },
    logger?: IgniterLogger,
  ): Promise<T> {
    if (!schema || options?.mode === 'off') {
      return data as T
    }

    try {
      const validated =
        await IgniterCallerSchemaUtils.validateWithStandardSchema(schema, data)
      return validated as T
    } catch (error: any) {
      if (options?.onValidationError && error?._standardSchemaValidationError) {
        options.onValidationError(error, { ...context, statusCode: 0 })
      }

      if (options?.mode === 'soft') {
        logger?.warn('Query validation failed (soft mode)', {
          url: context.url,
          method: context.method,
          errors: error?.issues,
        })
        return data as T
      }

      throw new IgniterCallerError({
        code: 'IGNITER_CALLER_REQUEST_VALIDATION_FAILED',
        message: `Query validation failed for ${context.method} ${context.url}`,
        statusCode: 400,
        details: error?.issues,
        operation: 'validateRequest',
        metadata: { validationType: 'query' },
      })
    }
  }

  /**
   * Validates response data against schema.
   */
  static async validateResponse<T>(
    data: unknown,
    schema: StandardSchemaV1 | undefined,
    statusCode: number,
    options: IgniterCallerSchemaValidationOptions | undefined,
    context: { url: string; method: string },
    logger?: IgniterLogger,
  ): Promise<T> {
    if (!schema || options?.mode === 'off') {
      return data as T
    }

    try {
      const validated =
        await IgniterCallerSchemaUtils.validateWithStandardSchema(schema, data)
      return validated as T
    } catch (error: any) {
      if (options?.onValidationError && error?._standardSchemaValidationError) {
        options.onValidationError(error, { ...context, statusCode })
      }

      if (options?.mode === 'soft') {
        logger?.warn('Response validation failed (soft mode)', {
          url: context.url,
          method: context.method,
          statusCode,
          errors: error?.issues,
        })
        return data as T
      }

      throw new IgniterCallerError({
        code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
        message: `Response validation failed for ${context.method} ${context.url} (${statusCode})`,
        statusCode,
        details: error?.issues,
        operation: 'validateResponse',
      })
    }
  }
}
