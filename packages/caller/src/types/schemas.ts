import type { StandardSchemaV1 } from "@igniter-js/common";
import type { IgniterCallerIdentityAdapter } from "../adapters/identity.adapter";
import type {
  AdaptErrorBodies,
  AdaptSuccess,
  IgniterCallerResponseAdapter,
} from "./adapter";

/**
 * HTTP methods supported for schema mapping.
 */
export type IgniterCallerSchemaMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'HEAD'
  | 'OPTIONS'

/**
 * Optional per-endpoint runtime defaults.
 */
export type IgniterCallerEndpointMeta = {
  timeoutMs?: number
  staleTime?: number
  retry?: {
    maxAttempts?: number
    backoff?: 'linear' | 'exponential'
    baseDelay?: number
    retryOnStatus?: number[]
  }
}

/**
 * Schema definition for a single endpoint.
 *
 * Maps status codes to response schemas with optional body/query schemas.
 * `request` is a legacy alias of `body` (`body ?? request`).
 */
export type IgniterCallerEndpointSchema<
  TRequest extends StandardSchemaV1 | undefined = StandardSchemaV1 | undefined,
  TResponses extends Record<number | string, StandardSchemaV1> = Record<
    number | string,
    StandardSchemaV1
  >,
  TQuery extends StandardSchemaV1 | undefined = StandardSchemaV1 | undefined,
  THeaders extends StandardSchemaV1 | undefined = StandardSchemaV1 | undefined,
> = {
  /** Request body schema (preferred) */
  body?: TRequest
  /** Legacy alias of `body` — resolved as `body ?? request` */
  request?: TRequest
  /** Query string schema (optional) */
  query?: TQuery
  /** Request headers schema (optional) */
  headers?: THeaders
  /** Response schemas by status code */
  responses: TResponses
  /** Optional per-endpoint defaults */
  meta?: IgniterCallerEndpointMeta
  /** Optional summary or description for docs */
  doc?: string
  /** Optional tags for grouping (readonly tuples from `as const` are accepted) */
  tags?: readonly string[]
  /** Optional operation identifier */
  operationId?: string
}

/**
 * Resolves the effective body schema (`body ?? request`).
 */
export type ResolveEndpointBodySchema<T> = T extends {
  body?: infer B
  request?: infer R
}
  ? B extends StandardSchemaV1
    ? B
    : R extends StandardSchemaV1
      ? R
      : undefined
  : undefined

/**
 * Infers body input type from an endpoint schema (`body ?? request`).
 */
export type InferEndpointBodyType<T> =
  ResolveEndpointBodySchema<T> extends StandardSchemaV1
    ? StandardSchemaV1.InferInput<ResolveEndpointBodySchema<T>>
    : never

/**
 * Infers query input type from an endpoint schema.
 */
export type InferEndpointQueryType<T> = T extends { query?: infer Q }
  ? Q extends StandardSchemaV1
    ? StandardSchemaV1.InferInput<Q>
    : never
  : never

/**
 * Infers headers input type from an endpoint schema.
 */
export type InferEndpointHeadersType<T> = T extends { headers?: infer H }
  ? H extends StandardSchemaV1
    ? StandardSchemaV1.InferInput<H>
    : never
  : never

/**
 * Schema map for multiple endpoints.
 *
 * Structure: { [path]: { [method]: EndpointSchema } }
 *
 * @example
 * ```ts
 * const schemas = {
 *   '/users': {
 *     GET: {
 *       responses: {
 *         200: z.array(UserSchema),
 *         401: z.object({ error: z.string() }),
 *       },
 *     },
 *     POST: {
 *       request: CreateUserSchema,
 *       responses: {
 *         201: UserSchema,
 *         400: z.object({ errors: z.array(z.string()) }),
 *       },
 *     },
 *   },
 *   '/users/:id': {
 *     GET: {
 *       responses: {
 *         200: UserSchema,
 *         404: z.object({ error: z.string() }),
 *       },
 *     },
 *   },
 * }
 * ```
 */
export type IgniterCallerSchemaMap = Record<
  string,
  Partial<Record<IgniterCallerSchemaMethod, IgniterCallerEndpointSchema<any, any>>>
>

/**
 * Resolves a status key against a response map.
 */
export type ResolveStatusKey<
  TResponses extends Record<number | string, StandardSchemaV1>,
  TStatus extends number | string,
> = Extract<keyof TResponses, TStatus | `${TStatus}`>

/**
 * Extract path parameters from a URL pattern.
 *
 * @example
 * ```ts
 * type Params = ExtractPathParams<'/users/:id/posts/:postId'>
 * // { id: string; postId: string }
 * ```
 */
export type ExtractPathParams<T extends string> =
  T extends `${infer _Start}:${infer Param}/${infer Rest}`
    ? { [K in Param | keyof ExtractPathParams<`/${Rest}`>]: string }
    : T extends `${infer _Start}:${infer Param}`
      ? { [K in Param]: string }
      : Record<never, never>

/**
 * Infer request/body type from endpoint schema (`body ?? request`).
 */
export type InferRequestType<T> = InferEndpointBodyType<T>

/**
 * Infer response type by status code from endpoint schema.
 */
export type InferResponseType<
  T,
  Status extends number | string,
> = T extends IgniterCallerEndpointSchema<any, infer Responses>
  ? ResolveStatusKey<Responses, Status> extends keyof Responses
    ? Responses[ResolveStatusKey<Responses, Status>] extends StandardSchemaV1
      ? StandardSchemaV1.InferOutput<
          Responses[ResolveStatusKey<Responses, Status>]
        >
      : never
    : never
  : never

/**
 * Infer the success response type (status 200 or 201) from endpoint schema.
 */
export type InferSuccessResponseType<T> = T extends IgniterCallerEndpointSchema<any, infer Responses>
  ? ResolveStatusKey<Responses, 200> extends keyof Responses
    ? Responses[ResolveStatusKey<Responses, 200>] extends StandardSchemaV1
      ? StandardSchemaV1.InferOutput<
          Responses[ResolveStatusKey<Responses, 200>]
        >
      : never
    : ResolveStatusKey<Responses, 201> extends keyof Responses
      ? Responses[ResolveStatusKey<Responses, 201>] extends StandardSchemaV1
        ? StandardSchemaV1.InferOutput<
            Responses[ResolveStatusKey<Responses, 201>]
          >
        : never
      : never
  : never

/**
 * Infer all possible response types (union) from endpoint schema.
 */
export type InferAllResponseTypes<T> = T extends IgniterCallerEndpointSchema<
  any,
  infer Responses
>
  ? Responses extends Record<number | string, StandardSchemaV1>
    ? {
        [K in keyof Responses]: Responses[K] extends StandardSchemaV1
          ? { status: K; data: StandardSchemaV1.InferOutput<Responses[K]> }
          : never
      }[keyof Responses]
    : never
  : never

/**
 * Get all available paths from a schema map.
 */
export type SchemaMapPaths<TSchemas extends IgniterCallerSchemaMap> = keyof TSchemas & string

/**
 * Get available methods for a specific path.
 */
export type SchemaMapMethods<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
> = keyof TSchemas[TPath] & IgniterCallerSchemaMethod

/**
 * Get all paths that have a specific method defined.
 */
export type PathsForMethod<
  TSchemas extends IgniterCallerSchemaMap,
  TMethod extends IgniterCallerSchemaMethod,
> = {
  [K in keyof TSchemas]: TMethod extends keyof TSchemas[K] ? K : never
}[keyof TSchemas] & string

/**
 * Get paths available for GET method.
 */
export type GetPaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'GET'>

/**
 * Get paths available for POST method.
 */
export type PostPaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'POST'>

/**
 * Get paths available for PUT method.
 */
export type PutPaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'PUT'>

/**
 * Get paths available for PATCH method.
 */
export type PatchPaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'PATCH'>

/**
 * Get paths available for DELETE method.
 */
export type DeletePaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'DELETE'>

/**
 * Get paths available for HEAD method.
 */
export type HeadPaths<TSchemas extends IgniterCallerSchemaMap> = PathsForMethod<TSchemas, 'HEAD'>

/**
 * Get paths available for OPTIONS method.
 */
export type OptionsPaths<TSchemas extends IgniterCallerSchemaMap> =
  PathsForMethod<TSchemas, 'OPTIONS'>

/**
 * Get endpoint schema for a specific path and method.
 */
export type SchemaMapEndpoint<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
  TMethod extends keyof TSchemas[TPath],
> = TSchemas[TPath][TMethod]

/**
 * Infer response type from schema map for a specific path, method, and status.
 */
export type SchemaMapResponseType<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
  TMethod extends keyof TSchemas[TPath],
  TStatus extends number | string = 200,
> = TSchemas[TPath][TMethod] extends IgniterCallerEndpointSchema<any, infer Responses>
  ? ResolveStatusKey<Responses, TStatus> extends keyof Responses
    ? Responses[ResolveStatusKey<Responses, TStatus>] extends StandardSchemaV1
      ? StandardSchemaV1.InferOutput<
          Responses[ResolveStatusKey<Responses, TStatus>]
        >
      : never
    : never
  : never

/**
 * Infer request/body type from schema map for a specific path and method.
 */
export type SchemaMapRequestType<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
  TMethod extends keyof TSchemas[TPath],
> = InferEndpointBodyType<TSchemas[TPath][TMethod]>

/**
 * Infer query type from schema map for a specific path and method.
 */
export type SchemaMapQueryType<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
  TMethod extends keyof TSchemas[TPath],
> = InferEndpointQueryType<TSchemas[TPath][TMethod]>

/**
 * Infer body type from schema map (alias of request/body resolution).
 */
export type SchemaMapBodyType<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends keyof TSchemas,
  TMethod extends keyof TSchemas[TPath],
> = SchemaMapRequestType<TSchemas, TPath, TMethod>

/**
 * Infer success response output (200 | 201 | 202 | 204).
 */
export type InferEndpointSuccessResponse<T> = T extends {
  responses: infer R
}
  ? R extends Record<number | string, StandardSchemaV1>
    ? 200 extends keyof R
      ? R[200] extends StandardSchemaV1
        ? StandardSchemaV1.InferOutput<R[200]>
        : unknown
      : "200" extends keyof R
        ? R["200"] extends StandardSchemaV1
          ? StandardSchemaV1.InferOutput<R["200"]>
          : unknown
        : 201 extends keyof R
          ? R[201] extends StandardSchemaV1
            ? StandardSchemaV1.InferOutput<R[201]>
            : unknown
          : "201" extends keyof R
            ? R["201"] extends StandardSchemaV1
              ? StandardSchemaV1.InferOutput<R["201"]>
              : unknown
            : 202 extends keyof R
              ? R[202] extends StandardSchemaV1
                ? StandardSchemaV1.InferOutput<R[202]>
                : unknown
              : "202" extends keyof R
                ? R["202"] extends StandardSchemaV1
                  ? StandardSchemaV1.InferOutput<R["202"]>
                  : unknown
                : 204 extends keyof R | "204"
                  ? void
                  : unknown
    : unknown
  : unknown

/**
 * HTTP success status codes used for response inference.
 */
export type IgniterCallerSuccessStatus = 200 | 201 | 202 | 204

/**
 * Infer union of error body outputs from non-success response schemas.
 */
export type InferEndpointErrorBodies<T> = T extends {
  responses: infer R
}
  ? R extends Record<number | string, StandardSchemaV1>
    ? {
        [K in keyof R]: K extends IgniterCallerSuccessStatus | `${IgniterCallerSuccessStatus}`
          ? never
          : R[K] extends StandardSchemaV1
            ? StandardSchemaV1.InferOutput<R[K]>
            : never
      }[keyof R]
    : never
  : never

/**
 * Map error body union to typed caller errors (domain code or HTTP_ERROR).
 */
export type InferEndpointMappedErrors<T> =
  InferEndpointErrorBodies<T> extends never
    ? never
    : InferEndpointErrorBodies<T> extends infer Body
      ? Body extends unknown
        ? ExtractErrorCodeFromBody<Body> extends never
          ? import("../errors/caller.error").IgniterCallerError<
              "IGNITER_CALLER_HTTP_ERROR",
              Body
            >
          : import("../errors/caller.error").IgniterCallerError<
              ExtractErrorCodeFromBody<Body>,
              ExtractErrorDetailsFromBody<Body>
            >
        : never
      : never

type ExtractErrorCodeFromBody<T> = T extends { code: infer C }
  ? C extends string
    ? C
    : never
  : never

type ExtractErrorDetailsFromBody<T> = T extends { details: infer D } ? D : T

/**
 * Infer endpoint info for a specific path and method.
 */
export type EndpointInfo<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = TPath extends keyof TSchemas
  ? TMethod extends keyof TSchemas[TPath]
    ? {
        response: AdaptSuccess<
          TAdapter,
          InferEndpointSuccessResponse<TSchemas[TPath][TMethod]>
        >
        error: AdaptErrorBodies<
          TAdapter,
          InferEndpointErrorBodies<TSchemas[TPath][TMethod]>
        >
        /** @deprecated Use `body` — legacy alias resolved as `body ?? request` */
        request: InferEndpointBodyType<TSchemas[TPath][TMethod]>
        body: InferEndpointBodyType<TSchemas[TPath][TMethod]>
        query: InferEndpointQueryType<TSchemas[TPath][TMethod]>
        headers: InferEndpointHeadersType<TSchemas[TPath][TMethod]>
        params: ExtractPathParams<TPath & string>
      }
    : {
        response: unknown
        error: never
        request: never
        body: never
        query: never
        headers: never
        params: Record<never, never>
      }
  : {
      response: unknown
      error: never
      request: never
      body: never
      query: never
      headers: never
      params: Record<never, never>
    }

/**
 * Options for schema validation behavior.
 */
export interface IgniterCallerSchemaValidationOptions {
  /**
   * Validation mode:
   * - 'strict': Throw error on validation failure (default)
   * - 'soft': Log error but return raw data
   * - 'off': Skip validation entirely
   */
  mode?: 'strict' | 'soft' | 'off'

  /**
   * Custom error handler for validation failures.
   */
  onValidationError?: (error: any, context: {
    url: string
    method: string
    statusCode: number
  }) => void
}
