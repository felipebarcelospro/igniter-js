/**
 * Preconfigured IgniterCaller fixtures for Api (internal test fixture).
 * Regenerate schema via `igniter generate caller` when the OpenAPI spec changes.
 *
 * Reduce API inference smoke (type-only):
 * ```ts
 * import { useIgniterCaller } from '@igniter-js/caller/client'
 * const caller = useIgniterCaller<typeof apiCaller>()
 * caller.accounts.list.useQuery()
 * caller.tasks.create.useMutation()
 * caller.orders.get.useQuery({ params: { id: '1' } })
 * ```
 */
import { IgniterCaller, IgniterCallerCoreAdapter } from '../../../../index'
import type { IgniterCallerManager } from '../../../../core/manager'
import type { IgniterCallerResponseAdapter } from '../../../../types/adapter'
import type { IgniterCallerSchemaMapFrom } from '../../../../types/schema-builder'
import { apiCallerSchemas } from './schema'

export { apiCallerSchemas }
export type { ApiCallerSchemas } from './schema'
export type * from './schema'

type SampleSchemas = IgniterCallerSchemaMapFrom<typeof apiCallerSchemas>

/**
 * Builds a sample-api caller. Pass an adapter to exercise Igniter envelope unwrapping.
 *
 * Overloads keep `TAdapter` precise — a single conditional return would widen to
 * `Identity | Core` and break {@link AdaptSuccess} on the React client.
 */
export function createSampleApiCaller(): IgniterCallerManager<SampleSchemas>
export function createSampleApiCaller<TAdapter extends IgniterCallerResponseAdapter>(options: {
  adapter: TAdapter
}): IgniterCallerManager<SampleSchemas, TAdapter>
export function createSampleApiCaller<
  TAdapter extends IgniterCallerResponseAdapter,
>(options?: { adapter?: TAdapter }) {
  const builder = IgniterCaller.create()
    .withBaseUrl('http://localhost:3000/api/v1')
    .withSchemas(apiCallerSchemas, { mode: 'strict' })

  if (options?.adapter) {
    return builder.withAdapter(options.adapter).build()
  }

  return builder.build()
}

/** Caller without response adapter (wire envelope types). */
export const apiCaller = createSampleApiCaller()

/** Caller with Igniter core adapter (unwrapped success / mapped errors). */
export const apiCallerWithAdapter = createSampleApiCaller({
  adapter: IgniterCallerCoreAdapter.create(),
})
