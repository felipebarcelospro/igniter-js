/**
 * Type-level and runtime tests for IgniterCallerBuilder (main.builder).
 */

import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import { z } from 'zod'
import { IgniterCaller } from './main.builder'
import { IgniterCallerSchema } from './schema.builder'
import { IgniterCallerMock } from './mock.builder'
import { IgniterCallerManager } from '../core/manager'
import type { IgniterCallerApiResponse } from '../types/response'
import type { InferExecuteError } from '../types/infer'

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
})

const CreateUserSchema = z.object({
  name: z.string(),
  email: z.string(),
})

const ErrorSchema = z.object({
  error: z.string(),
  code: z.number(),
})

const NotFoundSchema = z.object({
  code: z.literal('USER_NOT_FOUND'),
  details: z.object({ id: z.string() }),
})

const schemas = {
  '/users': {
    GET: {
      responses: {
        200: z.array(UserSchema),
        401: ErrorSchema,
      },
    },
    POST: {
      request: CreateUserSchema,
      responses: {
        201: UserSchema,
        400: ErrorSchema,
      },
    },
  },
  '/users/:id': {
    GET: {
      responses: {
        200: UserSchema,
        404: NotFoundSchema,
      },
    },
    DELETE: {
      responses: {
        204: z.void(),
        404: NotFoundSchema,
      },
    },
  },
} as const

const api = IgniterCaller.create()
  .withBaseUrl('https://api.test')
  .withSchemas(schemas)
  .build()

describe('IgniterCallerBuilder — runtime', () => {
  it('builds a manager instance', () => {
    const builder = IgniterCaller.create().withBaseUrl('https://api.test')
    const manager = builder.build()
    expect(manager).toBeInstanceOf(IgniterCallerManager)
  })

  it('withHeaders MERGES headers across calls (does not replace)', async () => {
    const fetchMock = vi.fn(
      async (_url, init) =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as any

    try {
      const manager = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withHeaders({ 'X-First': '1', 'X-Shared': 'a' })
        .withHeaders({ 'X-Second': '2', 'X-Shared': 'b' })
        .build()

      await manager.get('/merge-test').execute()

      const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<
        string,
        string
      >
      expect(headers['X-First']).toBe('1')
      expect(headers['X-Second']).toBe('2')
      expect(headers['X-Shared']).toBe('b')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('withSchemas clears previously configured mock', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(schemas)
      .mock('/users', { GET: { response: [] } })
      .build()

    const withMock = IgniterCaller.create()
      .withSchemas(schemas)
      .withMock({ enabled: true, mock })
      .withSchemas(schemas)

    const manager = withMock.build() as IgniterCallerManager<typeof schemas> & {
      mock?: unknown
    }

    expect((manager as any).mock).toBeUndefined()
  })

  it('accumulates request interceptors immutably', async () => {
    const order: string[] = []
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as any

    try {
      const first = IgniterCaller.create().withRequestInterceptor(async (req) => {
        order.push('first')
        return req
      })

      const second = first.withRequestInterceptor(async (req) => {
        order.push('second')
        return req
      })

      expect(first).not.toBe(second)

      const manager = second.build()
      await manager.get('/interceptors').execute()

      expect(order).toEqual(['first', 'second'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns new instances from each with* call (immutability)', () => {
    const base = IgniterCaller.create()
    const withUrl = base.withBaseUrl('https://a.test')
    const withHeaders = withUrl.withHeaders({ Authorization: 'Bearer x' })
    const withCookies = withHeaders.withCookies({ sid: 'abc' })

    expect(base).not.toBe(withUrl)
    expect(withUrl).not.toBe(withHeaders)
    expect(withHeaders).not.toBe(withCookies)

    expect(withCookies.build()).toBeInstanceOf(IgniterCallerManager)
    expect(base.build()).toBeInstanceOf(IgniterCallerManager)
  })
})

describe('IgniterCaller Type Inference', () => {
  it('should infer GET response type from schema', () => {
    const builder = api.get('/users')
    expect(builder).toBeDefined()
    expect(typeof builder.execute).toBe('function')
    type Response = Awaited<ReturnType<typeof builder.execute>>
    expectTypeOf<Response>().toMatchTypeOf<
      IgniterCallerApiResponse<
        Array<{
          id: string
          name: string
          email: string
        }>
      >
    >()
  })

  it('should infer POST request body type from schema (request legacy)', () => {
    const builder = api
      .post('/users')
      .body({ name: 'John', email: 'john@example.com' })
    expect(builder).toBeDefined()
    expect(typeof builder.execute).toBe('function')
    type Response = Awaited<ReturnType<typeof builder.execute>>
    expectTypeOf<Response>().toMatchTypeOf<
      IgniterCallerApiResponse<{
        id: string
        name: string
        email: string
      }>
    >()
  })

  it('should infer path params from URL pattern', () => {
    const builder = api.get('/users/:id').params({ id: '123' })
    expect(builder).toBeDefined()
    expect(typeof builder.execute).toBe('function')
    expectTypeOf(builder.params)
      .parameter(0)
      .toEqualTypeOf<{ id: string } & Record<string, string | number | boolean>>()
  })

  it('should infer DELETE response type with void 204', () => {
    const builder = api.delete('/users/:id').params({ id: '123' })
    expect(builder).toBeDefined()
    expect(typeof builder.execute).toBe('function')
    type Response = Awaited<ReturnType<typeof builder.execute>>
    type Success = Extract<Response, { ok: true }>
    expectTypeOf<Success['data']>().toEqualTypeOf<void>()
  })

  it('should return unknown for paths not in schema', () => {
    const builder = api.get('/unknown/path')
    expect(builder).toBeDefined()
    expect(typeof builder.execute).toBe('function')
  })

  it('should allow generic string paths', () => {
    const builder = api.get('/any/path/here')
    expect(builder).toBeDefined()
  })

  it('types mock builder paths from schemas', () => {
    const mockBuilder = IgniterCallerMock.create().withSchemas(schemas)
    type MockPath = Parameters<typeof mockBuilder.mock>[0]

    expectTypeOf<MockPath>().toEqualTypeOf<'/users' | '/users/:id'>()
  })
})

const CascadeUserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const CascadeNotFoundSchema = z.object({
  code: z.literal('USER_NOT_FOUND'),
  details: z.object({ id: z.string() }),
})

describe('IgniterCaller schema type cascade', () => {
  const apiSchemas = IgniterCallerSchema.create()
    .schema('User', CascadeUserSchema)
    .schema('NotFound', CascadeNotFoundSchema)
    .path('/users', (path) =>
      path
        .get({
          query: z.object({
            page: z.number().optional(),
            tags: z.array(z.string()).optional(),
          }),
          headers: z.object({
            'X-Trace-Id': z.string().optional(),
          }),
          responses: {
            200: path.ref('User').array(),
          },
          meta: { timeoutMs: 5_000 },
        })
        .post({
          body: z.object({
            name: z.string(),
            email: z.string().email(),
          }),
          responses: {
            201: path.ref('User').schema,
            400: z.object({ message: z.string() }),
          },
        })
        .options({
          responses: {
            204: z.void(),
          },
        }),
    )
    .path('/users/:id', (path) =>
      path
        .get({
          responses: {
            200: path.ref('User').schema,
            404: path.ref('NotFound').schema,
          },
        })
        .put({
          body: z.object({ name: z.string() }),
          responses: {
            200: path.ref('User').schema,
          },
        })
        .patch({
          body: z.object({ name: z.string().optional() }),
          responses: {
            200: path.ref('User').schema,
          },
        })
        .delete({
          responses: {
            204: z.void(),
            404: path.ref('NotFound').schema,
          },
        }),
    )
    .path('/jobs', (path) =>
      path.post({
        body: z.object({ title: z.string() }),
        responses: {
          202: z.object({ jobId: z.string() }),
        },
      }),
    )
    .build()

  const cascadeApi = IgniterCaller.create()
    .withBaseUrl('https://api.test')
    .withSchemas(apiSchemas)
    .build()

  it('exposes $Infer helpers for Body Query Response', () => {
    type Body = ReturnType<typeof apiSchemas.$Infer.Body<'/users', 'POST'>>
    type Query = ReturnType<typeof apiSchemas.$Infer.Query<'/users', 'GET'>>
    type Ok = ReturnType<typeof apiSchemas.$Infer.Response<'/users', 'GET', 200>>
    type Accepted = ReturnType<
      typeof apiSchemas.$Infer.Response<'/jobs', 'POST', 202>
    >

    expectTypeOf<Body>().toEqualTypeOf<{ name: string; email: string }>()
    expectTypeOf<Query>().toEqualTypeOf<{
      page?: number
      tags?: string[]
    }>()
    expectTypeOf<Ok>().toEqualTypeOf<Array<{ id: string; name: string }>>()
    expectTypeOf<Accepted>().toEqualTypeOf<{ jobId: string }>()
  })

  it('exposes runtime getters for body query headers request response endpoint', () => {
    expect(apiSchemas.get.query('/users', 'GET')).toBeDefined()
    expect(apiSchemas.get.headers('/users', 'GET')).toBeDefined()
    expect(apiSchemas.get.body('/users', 'POST')).toBeDefined()
    expect(apiSchemas.get.request('/users', 'POST')).toBe(
      apiSchemas.get.body('/users', 'POST'),
    )
    expect(apiSchemas.get.endpoint('/users', 'GET')).toBeDefined()
    expect(apiSchemas.get.response('/users', 'GET', 200)).toBeDefined()
    expect(apiSchemas.get.path('/users')).toBeDefined()
  })

  it('types TypedRequestBuilder query headers body and params', () => {
    const list = cascadeApi.get('/users')
    expectTypeOf(list.query).toBeCallableWith({ page: 1, tags: ['a'] })
    expectTypeOf(list.headers).toBeCallableWith({ 'X-Trace-Id': 't1' })
    expectTypeOf(list.query).parameter(0).not.toMatchTypeOf({ page: '1' })

    const create = cascadeApi.post('/users')
    expectTypeOf(create.body).toBeCallableWith({
      name: 'Ada',
      email: 'ada@example.com',
    })
    expectTypeOf(create.body).parameter(0).not.toMatchTypeOf({ name: 1 })

    const byId = cascadeApi.get('/users/:id')
    expectTypeOf(byId.params).toBeCallableWith({ id: '1' })
    expectTypeOf(byId.params)
      .parameter(0)
      .toMatchTypeOf<{ id: string } & Record<string, string | number | boolean>>()
  })

  it('types execute success envelope with ok discriminant', () => {
    const builder = cascadeApi.get('/users')
    type Response = Awaited<ReturnType<typeof builder.execute>>

    expectTypeOf<Response>().toMatchTypeOf<
      IgniterCallerApiResponse<Array<{ id: string; name: string }>>
    >()

    type Success = Extract<Response, { ok: true }>
    expectTypeOf<Success['data']>().toEqualTypeOf<
      Array<{ id: string; name: string }>
    >()
    expectTypeOf<Success['ok']>().toEqualTypeOf<true>()
  })

  it('types InferExecuteError with domain code literals', () => {
    type SchemaMap = typeof apiSchemas extends infer T
      ? T extends { $Infer: unknown }
        ? Omit<T, '$Infer' | 'get'>
        : never
      : never
    type ByIdError = InferExecuteError<SchemaMap, '/users/:id', 'GET'>
    type ErrorCode = ByIdError extends { code: infer C } ? C : never
    expectTypeOf<'USER_NOT_FOUND'>().toMatchTypeOf<ErrorCode>()
    type DomainOnly = Extract<ErrorCode, 'USER_NOT_FOUND'>
    expectTypeOf<DomainOnly>().toEqualTypeOf<'USER_NOT_FOUND'>()
  })

  it('types PUT PATCH DELETE HEAD and OPTIONS paths', () => {
    expectTypeOf(cascadeApi.put('/users/:id').body).toBeCallableWith({
      name: 'Ada',
    })
    expectTypeOf(cascadeApi.patch('/users/:id').body).toBeCallableWith({})
    expectTypeOf(cascadeApi.delete('/users/:id').params).toBeCallableWith({
      id: '1',
    })
    expectTypeOf(cascadeApi.options('/users')).toHaveProperty('execute')
    expectTypeOf(cascadeApi.head).toBeFunction()
  })

  it('prefers body over request alias when both are present', () => {
    const dualSchemas = IgniterCallerSchema.create()
      .path('/dual', (path) =>
        path.post({
          body: z.object({ name: z.string() }),
          request: z.object({ name: z.string() }),
          responses: { 200: z.object({ ok: z.boolean() }) },
        }),
      )
      .build()

    expect(dualSchemas.get.body('/dual', 'POST')).toBe(
      dualSchemas.get.endpoint('/dual', 'POST')?.body,
    )
    expect(dualSchemas.get.request('/dual', 'POST')).toBe(
      dualSchemas.get.body('/dual', 'POST'),
    )

    type Body = ReturnType<typeof dualSchemas.$Infer.Body<'/dual', 'POST'>>
    expectTypeOf<Body>().toEqualTypeOf<{ name: string }>()

    const dualApi = IgniterCaller.create().withSchemas(dualSchemas).build()
    expectTypeOf(dualApi.post('/dual').body).toBeCallableWith({ name: 'x' })
  })

  it('infers 204 void success responses', () => {
    type Deleted = Awaited<
      ReturnType<ReturnType<typeof cascadeApi.delete<'/users/:id'>>['execute']>
    >
    type Success = Extract<Deleted, { ok: true }>
    expectTypeOf<Success['data']>().toEqualTypeOf<void>()
  })

  it('preserves concrete paths through build → withSchemas', () => {
    type Api = typeof cascadeApi
    expectTypeOf<Api>().toMatchTypeOf<{
      get(url: '/users'): unknown
      post(url: '/users'): unknown
      options(url: '/users'): unknown
    }>()
  })

  it('keeps runtime builders wired for cascade endpoints', () => {
    expect(typeof cascadeApi.get('/users').query).toBe('function')
    expect(typeof cascadeApi.get('/users').headers).toBe('function')
    expect(typeof cascadeApi.post('/users').body).toBe('function')
    expect(typeof cascadeApi.get('/users/:id').params).toBe('function')
    expect(typeof cascadeApi.options('/users').execute).toBe('function')
  })

  it('preserves concrete schema types through .build() → .withSchemas()', () => {
    const loginSchemas = IgniterCallerSchema.create()
      .path('/auth/login', (path) =>
        path.post({
          request: z.object({
            email: z.string().email(),
            password: z.string(),
          }),
          responses: {
            200: z.object({
              token: z.string(),
              userId: z.string(),
            }),
          },
        }),
      )
      .build()

    const loginApi = IgniterCaller.create()
      .withBaseUrl('http://localhost:3000')
      .withSchemas(loginSchemas)
      .build()

    expectTypeOf(loginApi).toHaveProperty('post')
    expectTypeOf<typeof loginApi>().toMatchTypeOf<{
      post(url: '/auth/login'): unknown
    }>()
  })
})
