/**
 * @fileoverview Path-first schema builder for @igniter-js/caller.
 * @module @igniter-js/caller/builders/schema-path
 */

import { z } from 'zod'
import { IgniterCallerError } from '../errors/caller.error'
import type { StandardSchemaV1 } from "@igniter-js/common";
import type {
  IgniterCallerEndpointSchema,
  IgniterCallerSchemaMethod,
} from '../types/schemas'
import type {
  IgniterCallerSchemaEndpointConfig,
  IgniterCallerSchemaRegistry,
  SchemaArray,
  SchemaNullable,
  SchemaOptional,
  SchemaRecord,
} from '../types/schema-builder'

/**
 * Builder for schema methods within a single path.
 *
 * Method configs are preserved as their inferred object types (including
 * literal `tags` / `operationId`) so the React reduce API can derive
 * `client.accounts.list` from schema builder output.
 */
export class IgniterCallerSchemaPathBuilder<
  TMethods extends Partial<
    Record<IgniterCallerSchemaMethod, IgniterCallerEndpointSchema<any, any, any, any>>
  > = {},
  TRegistry extends IgniterCallerSchemaRegistry = {},
> {
  private readonly methods: TMethods
  private readonly registry: TRegistry

  private constructor(methods: TMethods, registry: TRegistry) {
    this.methods = methods
    this.registry = registry
  }

  /**
   * Creates a new path builder for the provided registry.
   */
  static create<TRegistry extends IgniterCallerSchemaRegistry>(
    registry: TRegistry,
  ): IgniterCallerSchemaPathBuilder<{}, TRegistry> {
    return new IgniterCallerSchemaPathBuilder({}, registry)
  }

  /**
   * Returns a registry reference helper for a given key.
   * The helper exposes optional Zod-based wrappers (array/optional/nullable/record).
   */
  ref<TKey extends keyof TRegistry>(key: TKey): {
    schema: TRegistry[TKey]
    array: () => SchemaArray<TRegistry[TKey]>
    nullable: () => SchemaNullable<TRegistry[TKey]>
    optional: () => SchemaOptional<TRegistry[TKey]>
    record: (keyType?: StandardSchemaV1) => SchemaRecord<TRegistry[TKey]>
  } {
    const schema = this.registry[key]
    const zodSchema = schema as unknown as z.ZodTypeAny

    return {
      schema,
      array: () => z.array(zodSchema) as unknown as SchemaArray<TRegistry[TKey]>,
      nullable: () =>
        zodSchema.nullable() as unknown as SchemaNullable<TRegistry[TKey]>,
      optional: () =>
        zodSchema.optional() as unknown as SchemaOptional<TRegistry[TKey]>,
      record: (keyType?: StandardSchemaV1) =>
        z.record(
          z.any(),
          zodSchema,
        ) as unknown as SchemaRecord<TRegistry[TKey]>,
    }
  }

  /**
   * Defines a GET endpoint.
   */
  get<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { GET: TConfig }, TRegistry> {
    return this.addMethod('GET', config)
  }

  /**
   * Defines a POST endpoint.
   */
  post<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { POST: TConfig }, TRegistry> {
    return this.addMethod('POST', config)
  }

  /**
   * Defines a PUT endpoint.
   */
  put<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { PUT: TConfig }, TRegistry> {
    return this.addMethod('PUT', config)
  }

  /**
   * Defines a PATCH endpoint.
   */
  patch<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { PATCH: TConfig }, TRegistry> {
    return this.addMethod('PATCH', config)
  }

  /**
   * Defines a DELETE endpoint.
   */
  delete<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { DELETE: TConfig }, TRegistry> {
    return this.addMethod('DELETE', config)
  }

  /**
   * Defines a HEAD endpoint.
   */
  head<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<TMethods & { HEAD: TConfig }, TRegistry> {
    return this.addMethod('HEAD', config)
  }

  /**
   * Defines an OPTIONS endpoint.
   */
  options<TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>>(
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<
    TMethods & { OPTIONS: TConfig },
    TRegistry
  > {
    return this.addMethod('OPTIONS', config)
  }

  /**
   * Builds the accumulated method map for the path.
   */
  build(): TMethods {
    return this.methods
  }

  private addMethod<
    TMethod extends IgniterCallerSchemaMethod,
    TConfig extends IgniterCallerSchemaEndpointConfig<any, any, any, any>,
  >(
    method: TMethod,
    config: TConfig,
  ): IgniterCallerSchemaPathBuilder<
    TMethods & { [K in TMethod]: TConfig },
    TRegistry
  > {
    if (method in this.methods) {
      throw new IgniterCallerError({
        code: 'IGNITER_CALLER_SCHEMA_DUPLICATE',
        operation: 'buildSchema',
        message: `Schema for method "${method}" is already defined on this path.`,
        statusCode: 400,
        metadata: { method },
      })
    }

    return new IgniterCallerSchemaPathBuilder(
      {
        ...this.methods,
        [method]: {
          ...config,
        },
      } as TMethods & { [K in TMethod]: TConfig },
      this.registry,
    )
  }
}
