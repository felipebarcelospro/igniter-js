import type { IgniterCallerSchemaMap, IgniterCallerSchemaMethod } from '../../types/schemas'
import type {
  IgniterCallerClientOperationDescriptor,
  IgniterCallerClientOperationKind,
  IgniterCallerClientOperationsIndex,
} from '../interfaces/operations'
import { IgniterCallerClientCasingManager } from './casing'

/**
 * Builds and classifies schema operations for the Igniter Caller React client.
 */
export class IgniterCallerClientOperationsIndexManager {
  /**
   * Prevents instantiation; all helpers are static.
   */
  private constructor() {}

  /**
   * Builds a runtime index of schema operations keyed by resource and operation id.
   *
   * Endpoints without an `operationId` are skipped. Duplicate `(resource, operationId)`
   * pairs throw an error to prevent ambiguous client bindings.
   *
   * @param schemas - Caller schema map to index.
   * @returns Nested index of operation descriptors.
   */
  static build(
    schemas: IgniterCallerSchemaMap,
  ): IgniterCallerClientOperationsIndex {
    const index: IgniterCallerClientOperationsIndex = {}

    for (const [path, methods] of Object.entries(schemas)) {
      if (!methods) continue

      for (const [method, endpoint] of Object.entries(methods)) {
        if (!endpoint?.operationId) continue

        const resource =
          endpoint.tags?.[0] !== undefined
            ? IgniterCallerClientCasingManager.resourceFromTag(endpoint.tags[0])
            : IgniterCallerClientCasingManager.resourceFromPath(path)

        const operationId = endpoint.operationId
        const descriptor: IgniterCallerClientOperationDescriptor = {
          resource,
          operationId,
          method: method as IgniterCallerSchemaMethod,
          path,
          kind: IgniterCallerClientOperationsIndexManager.resolveKind(
            method as IgniterCallerSchemaMethod,
          ),
          ...(endpoint.meta !== undefined ? { meta: endpoint.meta } : {}),
          ...(endpoint.tags !== undefined ? { tags: endpoint.tags } : {}),
          ...(endpoint.doc !== undefined ? { doc: endpoint.doc } : {}),
        }

        if (!index[resource]) {
          index[resource] = {}
        }

        if (index[resource][operationId]) {
          throw new Error(
            `Duplicate operation "${operationId}" for resource "${resource}" at ${method} ${path}`,
          )
        }

        index[resource][operationId] = descriptor
      }
    }

    return index
  }

  /**
   * Determines whether an HTTP method should be treated as a query operation.
   *
   * @param method - HTTP method to inspect.
   * @returns `true` for `GET`, `HEAD`, and `OPTIONS`.
   */
  static isQueryMethod(method: IgniterCallerSchemaMethod | string): boolean {
    const normalized = method.toUpperCase()
    return normalized === 'GET' || normalized === 'HEAD' || normalized === 'OPTIONS'
  }

  /**
   * Determines whether an HTTP method should be treated as a mutation operation.
   *
   * @param method - HTTP method to inspect.
   * @returns `true` for `POST`, `PUT`, `PATCH`, and `DELETE`.
   */
  static isMutationMethod(method: IgniterCallerSchemaMethod | string): boolean {
    const normalized = method.toUpperCase()
    return (
      normalized === 'POST'
      || normalized === 'PUT'
      || normalized === 'PATCH'
      || normalized === 'DELETE'
    )
  }

  /**
   * Resolves the client operation kind for a schema method.
   *
   * @param method - HTTP method to classify.
   * @returns `'query'` or `'mutation'`.
   */
  private static resolveKind(
    method: IgniterCallerSchemaMethod,
  ): IgniterCallerClientOperationKind {
    return IgniterCallerClientOperationsIndexManager.isQueryMethod(method)
      ? 'query'
      : 'mutation'
  }
}
