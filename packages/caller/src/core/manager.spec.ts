import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'
import { IgniterCaller } from '../builders/main.builder'
import { IgniterCallerManager } from './manager'
import { IgniterCallerCacheUtils } from '../utils/cache'
import type { IgniterCallerApiResponse } from '../types/response'

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const CreateUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
})

const relativeSchemas = {
  '/users': {
    GET: {
      query: z.object({ page: z.coerce.number().optional() }),
      responses: { 200: z.array(UserSchema) },
    },
    POST: {
      request: CreateUserSchema,
      responses: { 201: UserSchema },
    },
    OPTIONS: {
      responses: { 204: z.void() },
    },
  },
  '/users/:id': {
    GET: {
      responses: { 200: UserSchema },
    },
    PUT: {
      request: z.object({ name: z.string() }),
      responses: { 200: UserSchema },
    },
    PATCH: {
      request: z.object({ name: z.string().optional() }),
      responses: { 200: UserSchema },
    },
    DELETE: {
      responses: { 204: z.void() },
    },
    HEAD: {
      responses: { 200: z.void() },
    },
  },
} as const

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      ...extraHeaders,
    },
  })
}

describe('IgniterCallerManager', () => {
  const originalFetch = globalThis.fetch

  afterEach(async () => {
    globalThis.fetch = originalFetch
    await IgniterCallerCacheUtils.clearAll()
    IgniterCallerManager.off('/users')
    IgniterCallerManager.off('/health')
    IgniterCallerManager.off('/cached')
    IgniterCallerManager.off(/^\/users\//)
    vi.useRealTimers()
  })

  describe('HTTP method runtime', () => {
    const methods = [
      {
        name: 'GET',
        run: (api: IgniterCallerManager<any>) => api.get('/users/:id').params({ id: '1' }),
        response: { id: '1', name: 'Ada' },
        status: 200,
      },
      {
        name: 'POST',
        run: (api: IgniterCallerManager<any>) =>
          api.post('/users').body({ name: 'Ada', email: 'ada@test.com' }),
        response: { id: '2', name: 'Ada' },
        status: 201,
      },
      {
        name: 'PUT',
        run: (api: IgniterCallerManager<any>) =>
          api.put('/users/:id').params({ id: '1' }).body({ name: 'Updated' }),
        response: { id: '1', name: 'Updated' },
        status: 200,
      },
      {
        name: 'PATCH',
        run: (api: IgniterCallerManager<any>) =>
          api.patch('/users/:id').params({ id: '1' }).body({ name: 'Patched' }),
        response: { id: '1', name: 'Patched' },
        status: 200,
      },
      {
        name: 'DELETE',
        run: (api: IgniterCallerManager<any>) =>
          api.delete('/users/:id').params({ id: '1' }),
        response: null,
        status: 204,
      },
      {
        name: 'HEAD',
        run: (api: IgniterCallerManager<any>) =>
          api.head('/users/:id').params({ id: '1' }),
        response: '',
        status: 200,
      },
      {
        name: 'OPTIONS',
        run: (api: IgniterCallerManager<any>) => api.options('/users'),
        response: null,
        status: 204,
      },
    ] as const

    it.each(methods)('$name executes against fetch', async ({ run, response, status }) => {
      const fetchMock = vi.fn(async () => {
        if (status === 204) {
          return new Response(null, { status: 204 })
        }
        if (status === 200 && response === '') {
          return new Response(null, { status: 200 })
        }
        return jsonResponse(response, status)
      })
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas)
        .build()

      const result = await run(api as IgniterCallerManager<any>).execute()

      expect(result.ok).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(call[0]).toContain('https://api.test')
      expect(call[1]?.method).toBeDefined()
    })
  })

  describe('type inference with relative schema paths', () => {
    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(relativeSchemas)
      .build()

    it('infers GET list response type', () => {
      const builder = api.get('/users')
      expectTypeOf(builder.params).toBeFunction()
      type Result = Awaited<ReturnType<typeof builder.execute>>
      expectTypeOf<Result['data']>().toEqualTypeOf<
        { id: string; name: string }[] | undefined
      >()
    })

    it('infers POST body and response types', () => {
      const builder = api.post('/users')
      expectTypeOf(builder.body).parameter(0).toEqualTypeOf<{
        name: string
        email: string
      }>()
      type Result = Awaited<ReturnType<typeof builder.execute>>
      expectTypeOf<Result['data']>().toEqualTypeOf<
        { id: string; name: string } | undefined
      >()
    })

    it('infers path params for parameterized routes', () => {
      const builder = api.get('/users/:id')
      expectTypeOf(builder.params).toBeCallableWith({ id: '1' })
    })
  })

  describe('request()', () => {
    it('forwards body, params, query, timeout, staleTime, retry, and fallback', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('fail', { status: 500, headers: { 'content-type': 'text/plain' } }),
        )
        .mockResolvedValueOnce(jsonResponse({ ok: true }))

      globalThis.fetch = fetchMock as any
      vi.useFakeTimers()

      const api = new IgniterCallerManager('https://api.test')

      const fallback = vi.fn(() => ({ fallback: true }))
      const promise = api.request({
        method: 'GET',
        url: '/search/:term',
        params: { term: 'hello' },
        query: { page: 2, active: true },
        timeout: 5_000,
        staleTime: 30_000,
        retry: { maxAttempts: 2, baseDelay: 0, retryOnStatus: [500] },
        fallback,
      })

      await vi.runAllTimersAsync()
      const result = await promise

      expect(result.ok).toBe(true)
      expect(result.data).toEqual({ ok: true })
      expect(fetchMock).toHaveBeenCalledTimes(2)

      const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ]
      expect(calledUrl).toContain('/search/hello')
      expect(calledUrl).toContain('page=2')
      expect(calledUrl).toContain('active=true')
      expect(init?.method).toBe('GET')
      expect(fallback).not.toHaveBeenCalled()
    })

    it('treats staleTime 0 as disabled caching (always hits network)', async () => {
      const fetchMock = vi.fn(async () => jsonResponse({ n: 1 }))
      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')

      await api.request({ method: 'GET', url: '/volatile', staleTime: 0 })
      await api.request({ method: 'GET', url: '/volatile', staleTime: 0 })

      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('uses fallback when all attempts fail', async () => {
      const fetchMock = vi.fn(async () =>
        new Response('fail', { status: 500, headers: { 'content-type': 'text/plain' } }),
      )
      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')
      const result = await api.request({
        method: 'GET',
        url: '/down',
        retry: { maxAttempts: 1 },
        fallback: () => ({ recovered: true }),
      })

      expect(result.ok).toBe(true)
      expect(result.data).toEqual({ recovered: true })
    })
  })

  describe('batch()', () => {
    it('preserves tuple order at runtime', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ id: '1' }))
        .mockResolvedValueOnce(jsonResponse({ id: '2' }))

      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')
      const [first, second] = await IgniterCallerManager.batch([
        api.get('/a').execute(),
        api.get('/b').execute(),
      ] as const)

      expect(first.data).toEqual({ id: '1' })
      expect(second.data).toEqual({ id: '2' })
    })

    it('preserves tuple types', () => {
      type BatchResult = Awaited<
        ReturnType<
          typeof IgniterCallerManager.batch<
            readonly [
              Promise<IgniterCallerApiResponse<{ a: number }>>,
              Promise<IgniterCallerApiResponse<{ b: number }>>,
            ]
          >
        >
      >

      expectTypeOf<BatchResult[0]['data']>().toEqualTypeOf<
        { a: number } | undefined
      >()
      expectTypeOf<BatchResult[1]['data']>().toEqualTypeOf<
        { b: number } | undefined
      >()
    })
  })

  describe('cache invalidation', () => {
    it('invalidate clears a specific execute() cache entry', async () => {
      const fetchMock = vi.fn(async () => jsonResponse([{ id: '1', name: 'Ada' }]))
      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')

      await api.get('/users').stale(60_000).execute()
      await api.get('/users').stale(60_000).execute()
      expect(fetchMock).toHaveBeenCalledTimes(1)

      await IgniterCallerManager.invalidate('/users')
      await api.get('/users').stale(60_000).execute()
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('invalidatePattern clears matching execute() cache entries', async () => {
      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('/users/1')) return jsonResponse({ id: '1', name: 'A' })
        if (url.includes('/users/2')) return jsonResponse({ id: '2', name: 'B' })
        return jsonResponse({ id: 'p', name: 'Post' })
      })
      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')

      await api.get('/users/1').stale(60_000).execute()
      await api.get('/users/2').stale(60_000).execute()
      await api.get('/posts/1').stale(60_000).execute()
      expect(fetchMock).toHaveBeenCalledTimes(3)

      await api.get('/users/1').stale(60_000).execute()
      await api.get('/users/2').stale(60_000).execute()
      await api.get('/posts/1').stale(60_000).execute()
      expect(fetchMock).toHaveBeenCalledTimes(3)

      await IgniterCallerManager.invalidatePattern('/users/*')

      await api.get('/users/1').stale(60_000).execute()
      await api.get('/users/2').stale(60_000).execute()
      await api.get('/posts/1').stale(60_000).execute()
      expect(fetchMock).toHaveBeenCalledTimes(5)
    })
  })

  describe('events', () => {
    it('emits events for network and cache-hit responses via static on()', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse([{ id: '1', name: 'Ada' }]),
      )
      globalThis.fetch = fetchMock as any

      const events: Array<{ url: string; method: string; ok: boolean }> = []
      const cleanup = IgniterCallerManager.on('/users', (result, ctx) => {
        events.push({ url: ctx.url, method: ctx.method, ok: result.ok })
      })

      const api = new IgniterCallerManager('https://api.test')

      await api.get('/users').stale(10_000).execute()
      await api.get('/users').stale(10_000).execute()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(events).toHaveLength(2)
      expect(events.every((e) => e.url === '/users' && e.method === 'GET')).toBe(
        true,
      )

      cleanup()
    })
  })

  describe('schema validation with relative paths + baseURL', () => {
    it('blocks request validation in strict mode using relative schema keys', async () => {
      const fetchMock = vi.fn()
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas, { mode: 'strict' })
        .build()

      const result = await api
        .post('/users')
        .body({ name: 'a', email: 'not-an-email' })
        .execute()

      expect(fetchMock).toHaveBeenCalledTimes(0)
      expect(result.ok).toBe(false)
      expect(result.error?.code).toBe('IGNITER_CALLER_REQUEST_VALIDATION_FAILED')
    })

    it('blocks response validation in strict mode using relative schema keys', async () => {
      const fetchMock = vi.fn(async () => jsonResponse({ id: '1' }))
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas, { mode: 'strict' })
        .build()

      const result = await api.get('/users/:id').params({ id: '1' }).execute()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(result.ok).toBe(false)
      expect(result.error?.code).toBe('IGNITER_CALLER_RESPONSE_VALIDATION_FAILED')
    })

    it('soft mode allows invalid request bodies through to fetch', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({ id: '1', name: 'Ada' }, 201),
      )
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas, { mode: 'soft' })
        .build()

      const result = await api
        .post('/users')
        .body({ name: 'a', email: 'bad' })
        .execute()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(result.ok).toBe(true)
    })

    it('off mode skips request validation entirely', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({ id: '1', name: 'Ada' }, 201),
      )
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas, { mode: 'off' })
        .build()

      const result = await api
        .post('/users')
        .body({ name: 'a', email: 'bad' })
        .execute()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(result.ok).toBe(true)
    })

    it('soft mode returns invalid response data without error', async () => {
      const fetchMock = vi.fn(async () => jsonResponse({ id: '1' }))
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withSchemas(relativeSchemas, { mode: 'soft' })
        .build()

      const result = await api.get('/users/:id').params({ id: '1' }).execute()

      expect(result.ok).toBe(true)
      expect(result.data).toEqual({ id: '1' })
    })
  })

  describe('telemetry', () => {
    const findEmitPayload = (
      telemetry: { emit: ReturnType<typeof vi.fn> },
      event: string,
      position: 'first' | 'last' = 'last',
    ) => {
      const calls = telemetry.emit.mock.calls.filter(([key]) => key === event)
      expect(calls.length).toBeGreaterThan(0)
      const call = position === 'first' ? calls[0] : calls[calls.length - 1]
      return call?.[1] as { level: string; attributes: Record<string, unknown> }
    }

    it('emits validation.query.error for query validation failures', async () => {
      const telemetry = { emit: vi.fn() }
      const fetchMock = vi.fn()
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withTelemetry(telemetry as any)
        .withSchemas(relativeSchemas, { mode: 'strict' })
        .build()

      const result = await api.get('/users').query({ page: 'bad' as any }).execute()
      expect(result.ok).toBe(false)
      expect(fetchMock).toHaveBeenCalledTimes(0)

      const payload = findEmitPayload(
        telemetry,
        'igniter.caller.validation.query.error',
      )
      expect(payload.level).toBe('error')
      expect(payload.attributes).toMatchObject({
        'ctx.request.method': 'GET',
        'ctx.validation.type': 'query',
      })
    })

    it('emits cache.read.hit on cached responses', async () => {
      const telemetry = { emit: vi.fn() }
      const fetchMock = vi.fn(async () => jsonResponse({ ok: true }))
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withTelemetry(telemetry as any)
        .build()

      await api.get('/cached').stale(10_000).execute()
      await api.get('/cached').stale(10_000).execute()

      const payload = findEmitPayload(
        telemetry,
        'igniter.caller.cache.read.hit',
      )
      expect(payload.attributes).toMatchObject({
        'ctx.cache.key': '/cached',
        'ctx.cache.staleTime': 10_000,
      })
    })

    it('emits request.execute.success with status and headers', async () => {
      const telemetry = { emit: vi.fn() }
      const fetchMock = vi.fn(async () =>
        jsonResponse({ id: '1' }, 200, { 'x-request-id': 'abc' }),
      )
      globalThis.fetch = fetchMock as any

      const api = IgniterCaller.create()
        .withBaseUrl('https://api.test')
        .withTelemetry(telemetry as any)
        .build()

      await api.get('/users').execute()

      const payload = findEmitPayload(
        telemetry,
        'igniter.caller.request.execute.success',
      )
      expect(payload.attributes).toMatchObject({
        'ctx.response.status': 200,
        'ctx.cache.hit': false,
      })
    })
  })

  describe('response envelope', () => {
    it('includes status and headers in successful responses', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({ id: '1' }, 200, { 'x-request-id': '123' }),
      )
      globalThis.fetch = fetchMock as any

      const api = new IgniterCallerManager('https://api.test')
      const result = await api.get('/users').execute()

      expect(result.ok).toBe(true)
      expect(result.status).toBe(200)
      expect(result.headers?.get('x-request-id')).toBe('123')
    })

    it('auto-detects blob and text content types', async () => {
      const blobFetch = vi.fn(async () =>
        new Response(new Blob(['test']), {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        }),
      )
      globalThis.fetch = blobFetch as any

      const api = new IgniterCallerManager('https://api.test')
      const blobResult = await api.get('/file').responseType<Blob>().execute()
      expect(blobResult.ok).toBe(true)
      expect(blobResult.data).toBeInstanceOf(Blob)

      const textFetch = vi.fn(async () =>
        new Response('<html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      )
      globalThis.fetch = textFetch as any

      const textResult = await api.get('/page').execute()
      expect(textResult.ok).toBe(true)
      expect(textResult.data).toBe('<html></html>')
    })
  })
})
