import type { IgniterCallerApiResponse } from '../../types/response'
import type { IgniterCallerClientContextValue } from '../interfaces/context'
import type {
  IgniterCallerClientMutationOperation,
  IgniterCallerClientQueryOperation,
} from '../interfaces/client'
import type { IgniterCallerClientRequestVariables } from '../interfaces/hooks'
import type {
  IgniterCallerClientOperationDescriptor,
  IgniterCallerClientOperationsIndex,
} from '../interfaces/operations'
import {
  createUseMutation,
  createUseQuery,
  createUseSuspenseQuery,
} from './hooks.builder'

/**
 * Builds a typed query operation surface for a schema descriptor.
 *
 * @typeParam TResponse - Response data type.
 * @param context - Provider context value.
 * @param descriptor - Operation descriptor from the schema index.
 */
export function createQueryOperation<TResponse = unknown>(
  context: IgniterCallerClientContextValue,
  descriptor: IgniterCallerClientOperationDescriptor,
): IgniterCallerClientQueryOperation<TResponse> {
  const { method, path, meta } = descriptor

  return {
    $descriptor: descriptor,
    useQuery: createUseQuery<TResponse>({
      method,
      path,
      meta,
      context,
    }),
    useSuspenseQuery: createUseSuspenseQuery<TResponse>({
      method,
      path,
      meta,
      context,
    }),
    query: async (variables?: IgniterCallerClientRequestVariables) => {
      const result = await context.queryManager.execute<TResponse>({
        method,
        path,
        meta,
        variables,
      })
      if (!result) {
        throw new Error('IgniterCallerClient: query discarded due to a stale race')
      }
      return result
    },
    prefetch: async (variables?: IgniterCallerClientRequestVariables) => {
      await context.queryManager.prefetch({
        method,
        path,
        meta,
        variables,
      })
    },
    invalidate: (data?: TResponse) => {
      context.invalidate(
        context.queryManager.buildPrefix(method, path),
        data,
      )
    },
    getQueryData: () => {
      const key = context.queryManager.buildKey({ method, path, meta })
      return context.queryManager.getQueryData<TResponse>(key)
    },
    setQueryData: (updater, variables) => {
      const key = context.queryManager.buildKey({
        method,
        path,
        meta,
        variables,
      })
      context.queryManager.setQueryData(key, updater)
    },
  }
}

/**
 * Builds a typed mutation operation surface for a schema descriptor.
 *
 * @typeParam TResponse - Response data type.
 * @param context - Provider context value.
 * @param descriptor - Operation descriptor from the schema index.
 */
export function createMutationOperation<TResponse = unknown>(
  context: IgniterCallerClientContextValue,
  descriptor: IgniterCallerClientOperationDescriptor,
): IgniterCallerClientMutationOperation<TResponse> {
  const { method, path } = descriptor

  return {
    $descriptor: descriptor,
    useMutation: createUseMutation<TResponse>({
      method,
      path,
      context,
    }),
    mutate: async (variables?: IgniterCallerClientRequestVariables) => {
      return context.mutationManager.execute<TResponse>({
        method,
        path,
        variables,
      }) as Promise<IgniterCallerApiResponse<TResponse>>
    },
  }
}

/**
 * Builds the nested `resource.operationId` reduce tree from an operations index.
 *
 * @param context - Provider context value.
 * @param index - Runtime operations index.
 */
export function buildOperationsTree(
  context: IgniterCallerClientContextValue,
  index: IgniterCallerClientOperationsIndex,
): Record<
  string,
  Record<
    string,
    | IgniterCallerClientQueryOperation<any>
    | IgniterCallerClientMutationOperation<any>
  >
> {
  const tree: Record<
    string,
    Record<
      string,
      | IgniterCallerClientQueryOperation<any>
      | IgniterCallerClientMutationOperation<any>
    >
  > = {}

  for (const [resource, operations] of Object.entries(index)) {
    tree[resource] = {}
    for (const [operationId, descriptor] of Object.entries(operations)) {
      tree[resource][operationId] =
        descriptor.kind === 'query'
          ? createQueryOperation(context, descriptor)
          : createMutationOperation(context, descriptor)
    }
  }

  return tree
}
