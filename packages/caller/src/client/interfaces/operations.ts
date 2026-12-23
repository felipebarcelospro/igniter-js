import type {
  IgniterCallerEndpointMeta,
  IgniterCallerSchemaMap,
  IgniterCallerSchemaMethod,
} from '../../types/schemas'

/**
 * Classifies an operation as a cacheable read (`query`) or a state-changing write (`mutation`).
 */
export type IgniterCallerClientOperationKind = 'query' | 'mutation'

/**
 * Runtime descriptor for a single schema operation exposed through the React client.
 */
export interface IgniterCallerClientOperationDescriptor {
  /** Resource namespace derived from the first tag or the request path. */
  resource: string
  /** Stable operation identifier from the schema definition. */
  operationId: string
  /** HTTP method for the operation. */
  method: IgniterCallerSchemaMethod
  /** Route path template for the operation. */
  path: string
  /** Optional per-endpoint runtime defaults from the schema. */
  meta?: IgniterCallerEndpointMeta
  /** Optional OpenAPI-style tags from the schema. */
  tags?: readonly string[]
  /** Optional human-readable documentation string from the schema. */
  doc?: string
  /** Whether the operation should be treated as a query or mutation by the client. */
  kind: IgniterCallerClientOperationKind
}

/**
 * Nested runtime index of operations keyed by resource and operation identifier.
 */
export type IgniterCallerClientOperationsIndex = Record<
  string,
  Record<string, IgniterCallerClientOperationDescriptor>
>

/**
 * Word separators recognized by the type-level camelCase helper.
 */
type IgniterCallerClientCaseSeparator = '-' | '_' | ' '

/**
 * Type-level camelCase conversion for resource keys.
 *
 * Handles PascalCase (`Users` → `users`), kebab/snake/space
 * (`user-profile` → `userProfile`), and already-camel strings.
 */
export type IgniterCallerClientToCamelCase<S extends string> =
  S extends `${infer Head}${IgniterCallerClientCaseSeparator}${infer Tail}`
    ? `${Lowercase<Head>}${Capitalize<IgniterCallerClientToCamelCase<Tail>>}`
    : Uncapitalize<S>

/**
 * Derives a resource key from the first schema tag (camelCased).
 */
export type IgniterCallerClientResourceFromTag<TTag extends string> =
  IgniterCallerClientToCamelCase<TTag>

/**
 * Derives a resource key from the first static path segment.
 *
 * @example
 * ```ts
 * type R = IgniterCallerClientResourceFromPath<'/users/:id'>
 * // 'users'
 * ```
 */
export type IgniterCallerClientResourceFromPath<TPath extends string> =
  TPath extends `/${infer Segment}/${infer Rest}`
    ? Segment extends `:${string}`
      ? IgniterCallerClientResourceFromPath<`/${Rest}`>
      : IgniterCallerClientToCamelCase<Segment>
    : TPath extends `/${infer Segment}`
      ? Segment extends `:${string}`
        ? never
        : IgniterCallerClientToCamelCase<Segment>
      : IgniterCallerClientToCamelCase<TPath>

/**
 * Resolves the resource key for an endpoint (first tag, otherwise path segment).
 */
export type IgniterCallerClientResolveResourceKey<
  TPath extends string,
  TEndpoint,
> = 'tags' extends keyof TEndpoint
  ? NonNullable<TEndpoint[Extract<'tags', keyof TEndpoint>]> extends readonly [
      infer TTag extends string,
      ...unknown[],
    ]
    ? IgniterCallerClientResourceFromTag<TTag>
    : NonNullable<TEndpoint[Extract<'tags', keyof TEndpoint>]> extends [
          infer TTag extends string,
          ...unknown[],
        ]
      ? IgniterCallerClientResourceFromTag<TTag>
      : IgniterCallerClientResourceFromPath<TPath>
  : IgniterCallerClientResourceFromPath<TPath>

/**
 * Extracts a literal `operationId` from an endpoint schema, when present.
 *
 * Widened `string` (from erased schema types) is rejected so the reduce tree
 * only includes endpoints with a concrete operation id.
 */
export type IgniterCallerClientExtractOperationId<TEndpoint> =
  'operationId' extends keyof TEndpoint
    ? NonNullable<
        TEndpoint[Extract<'operationId', keyof TEndpoint>]
      > extends infer TId
      ? TId extends string
        ? string extends TId
          ? never
          : TId
        : never
      : never
    : never

/**
 * Flat union of operation entries derived from a schema map.
 */
export type IgniterCallerClientOperationEntry<
  TSchemas extends IgniterCallerSchemaMap,
> = {
  [TPath in keyof TSchemas & string]: {
    [TMethod in keyof NonNullable<TSchemas[TPath]> &
      IgniterCallerSchemaMethod]: IgniterCallerClientExtractOperationId<
      NonNullable<TSchemas[TPath]>[TMethod]
    > extends infer TOperationId
      ? TOperationId extends string
        ? {
            resource: IgniterCallerClientResolveResourceKey<
              TPath,
              NonNullable<TSchemas[TPath]>[TMethod]
            >
            operationId: TOperationId
            path: TPath
            method: TMethod
          }
        : never
      : never
  }[keyof NonNullable<TSchemas[TPath]> & IgniterCallerSchemaMethod]
}[keyof TSchemas & string]
