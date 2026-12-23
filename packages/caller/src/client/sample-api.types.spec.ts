import { describe, expectTypeOf, it } from 'vitest'
import { IgniterCaller, IgniterCallerCoreAdapter } from '../index'
import {
  apiCaller,
  apiCallerWithAdapter,
  createSampleApiCaller,
} from '../adapters/igniter/fixtures/sample-api'
import { apiCallerSchemas } from '../adapters/igniter/fixtures/sample-api/schema'
import type { ApiOrderGetResponseOk } from '../adapters/igniter/fixtures/sample-api/schema'
import type {
  IgniterCallerClient,
  IgniterCallerClientOperationsTree,
  IgniterCallerClientQueryOperation,
  InferCallerAdapter,
  InferCallerSchemas,
} from './interfaces/client'
import type { IgniterCallerSchemaMapFrom } from '../types/schema-builder'
import type {
  IgniterCallerClientExtractOperationId,
  IgniterCallerClientOperationEntry,
  IgniterCallerClientResolveResourceKey,
} from './interfaces/operations'

type Extracted = IgniterCallerSchemaMapFrom<typeof apiCallerSchemas>
type AccountsGet = NonNullable<Extracted['/accounts']>['GET']
type Entries = IgniterCallerClientOperationEntry<Extracted>
type Tree = IgniterCallerClientOperationsTree<Extracted>

const api = IgniterCaller.create()
  .withSchemas(apiCallerSchemas)
  .withAdapter(IgniterCallerCoreAdapter.create())
  .build()

type Client = IgniterCallerClient<typeof api>
type ClientWithAdapter = IgniterCallerClient<typeof apiCallerWithAdapter>
type ClientWithoutAdapter = IgniterCallerClient<typeof apiCaller>

type WireOk = ApiOrderGetResponseOk
type UnwrappedOrder = WireOk['data']

type IsLiteralCodeUnion<C> = string extends C ? false : true

/** Extract TResponse from a query operation (avoids broken ReturnType on generic hooks). */
type QueryResponseOf<T> = T extends IgniterCallerClientQueryOperation<
  infer R,
  any,
  any
>
  ? R
  : never

/** Extract TError from a query operation. */
type QueryErrorOf<T> = T extends IgniterCallerClientQueryOperation<
  any,
  any,
  infer E
>
  ? E
  : never

describe('sample-api schema builder reduce inference', () => {
  it('preserves literal operationId and tags on built endpoints', () => {
    expectTypeOf<AccountsGet['operationId']>().toEqualTypeOf<'list'>()
    expectTypeOf<AccountsGet['tags']>().toEqualTypeOf<readonly ['Accounts']>()
  })

  it('resolves resource + operationId helpers', () => {
    expectTypeOf<
      IgniterCallerClientExtractOperationId<AccountsGet>
    >().toEqualTypeOf<'list'>()
    expectTypeOf<
      IgniterCallerClientResolveResourceKey<'/accounts', AccountsGet>
    >().toEqualTypeOf<'accounts'>()
  })

  it('builds operation entries for accounts/orders/tasks', () => {
    expectTypeOf<Entries['resource']>().toEqualTypeOf<
      'accounts' | 'orders' | 'tasks'
    >()
    type List = Extract<
      Entries,
      { resource: 'accounts'; operationId: 'list' }
    >
    expectTypeOf<List['path']>().toEqualTypeOf<'/accounts'>()
    expectTypeOf<List['method']>().toEqualTypeOf<'GET'>()
  })

  it('exposes reduce tree accounts.list.useQuery', () => {
    expectTypeOf<keyof Tree>().toEqualTypeOf<
      'accounts' | 'orders' | 'tasks'
    >()
    expectTypeOf<Tree['accounts']['list']>().toHaveProperty('useQuery')
    expectTypeOf<keyof Tree['accounts']>().toEqualTypeOf<
      | 'list'
      | 'get'
      | 'updateProfile'
      | 'remove'
      | 'deactivate'
      | 'login'
      | 'register'
    >()
  })

  it('InferCallerSchemas + Client from built manager', () => {
    type Inferred = InferCallerSchemas<typeof api>
    expectTypeOf<
      '/accounts' extends keyof Inferred ? true : false
    >().toEqualTypeOf<true>()
    expectTypeOf<Client>().toHaveProperty('accounts')
    expectTypeOf<Client['accounts']>().toHaveProperty('list')

    const useQuery = (() => ({
      data: null,
    })) as unknown as Client['accounts']['list']['useQuery']
    expectTypeOf(useQuery()).toHaveProperty('data')
  })

  it('createSampleApiCaller factory preserves reduce API', () => {
    const sample = createSampleApiCaller({
      adapter: IgniterCallerCoreAdapter.create(),
    })
    type C = IgniterCallerClient<typeof sample>
    expectTypeOf<C>().toHaveProperty('accounts')
    expectTypeOf<C['accounts']>().toHaveProperty('list')
    expectTypeOf<C['tasks']>().toHaveProperty('list')
    expectTypeOf<C['orders']>().toHaveProperty('create')
  })
})

describe('sample-api adapter unwrap + typed errors on React client', () => {
  it('InferCallerAdapter resolves igniter-core from apiCallerWithAdapter', () => {
    type Adapter = InferCallerAdapter<typeof apiCallerWithAdapter>
    expectTypeOf<Adapter['kind']>().toEqualTypeOf<'igniter-core'>()
  })

  it('InferCallerAdapter resolves identity from apiCaller without adapter', () => {
    type Adapter = InferCallerAdapter<typeof apiCaller>
    expectTypeOf<Adapter['kind']>().toEqualTypeOf<'identity'>()
  })

  it('orders.get TResponse is unwrapped with core adapter', () => {
    type R = QueryResponseOf<ClientWithAdapter['orders']['get']>
    expectTypeOf<R>().toEqualTypeOf<UnwrappedOrder>()
    type IsEnvelope = R extends { error: null; data: unknown } ? true : false
    expectTypeOf<IsEnvelope>().toEqualTypeOf<false>()
  })

  it('orders.get TResponse stays wire envelope without adapter', () => {
    type R = QueryResponseOf<ClientWithoutAdapter['orders']['get']>
    expectTypeOf<R>().toEqualTypeOf<WireOk>()
  })

  it('useQuery call-site data is unwrapped with core adapter', () => {
    const useQuery = (() => ({
      data: null as UnwrappedOrder | null,
      error: null,
    })) as unknown as ClientWithAdapter['orders']['get']['useQuery']
    expectTypeOf(useQuery().data).toEqualTypeOf<UnwrappedOrder | null>()
  })

  it('useQuery error matches raw execute error (typed codes)', () => {
    type HookError = QueryErrorOf<ClientWithAdapter['orders']['get']>
    type Codes = HookError['code']

    expectTypeOf<IsLiteralCodeUnion<Codes>>().toEqualTypeOf<true>()
    expectTypeOf<
      'ORDER_EXPIRED' extends Codes ? true : false
    >().toEqualTypeOf<true>()
    expectTypeOf<
      'ORDER_NOT_FOUND' extends Codes ? true : false
    >().toEqualTypeOf<true>()
    expectTypeOf<
      'ORDER_CANCELLED' extends Codes ? true : false
    >().toEqualTypeOf<true>()
    expectTypeOf<
      'ERR_NOT_FOUND' extends Codes ? true : false
    >().toEqualTypeOf<true>()

    type RawError = Extract<
      Awaited<
        ReturnType<
          ReturnType<typeof apiCallerWithAdapter.get<'/orders/:id'>>['execute']
        >
      >,
      { ok: false }
    >['error']
    type RawCodes = RawError['code']
    expectTypeOf<
      'ORDER_EXPIRED' extends RawCodes ? true : false
    >().toEqualTypeOf<true>()
    // Same literal domain codes on hook vs raw (parity signal).
    expectTypeOf<
      'ORDER_EXPIRED' extends Codes & RawCodes ? true : false
    >().toEqualTypeOf<true>()
  })

  it('imperative query() success data is unwrapped with core adapter', () => {
    type QueryRes = Awaited<
      ReturnType<ClientWithAdapter['orders']['get']['query']>
    >
    type OkData = Extract<QueryRes, { ok: true }>['data']
    expectTypeOf<OkData>().toEqualTypeOf<UnwrappedOrder>()
  })

  it('raw execute and client operation response stay in parity', () => {
    type RawOk = Extract<
      Awaited<
        ReturnType<
          ReturnType<typeof apiCallerWithAdapter.get<'/orders/:id'>>['execute']
        >
      >,
      { ok: true }
    >['data']
    type OpResponse = QueryResponseOf<ClientWithAdapter['orders']['get']>
    expectTypeOf<OpResponse>().toEqualTypeOf<RawOk>()
  })
})
