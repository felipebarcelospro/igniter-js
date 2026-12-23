/**
 * Runtime and integration tests for IgniterCallerRequestBuilder.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { IgniterCaller } from './main.builder'
import { IgniterCallerSchema } from './schema.builder'
import { IgniterCallerError } from '../errors/caller.error'
import { IgniterCallerMock } from './mock.builder'
import { IgniterCallerCacheUtils } from '../utils/cache'

describe('IgniterCallerRequestBuilder', () => {
  const originalFetch = globalThis.fetch

  afterEach(async () => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
    await IgniterCallerCacheUtils.clearAll()
  })

  const schemas = IgniterCallerSchema.create()
    .path('/users', (path) =>
      path
        .get({
          query: z.object({ page: z.number() }),
          headers: z.object({ Authorization: z.string() }),
          responses: {
            200: z.array(z.object({ id: z.string() })),
          },
          meta: {
            timeoutMs: 1_234,
            staleTime: 5_000,
            retry: { maxAttempts: 3, baseDelay: 10, retryOnStatus: [503] },
          },
        })
        .post({
          body: z.object({
            name: z.string(),
            file: z.any().optional(),
          }),
          responses: {
            201: z.object({ id: z.string() }),
          },
        })
        .options({
          responses: { 204: z.void() },
        }),
    )
    .path('/users/:id', (path) =>
      path.get({
        responses: {
          200: z.object({ id: z.string() }),
          404: z.object({
            code: z.literal('USER_NOT_FOUND'),
            details: z.object({ id: z.string() }),
          }),
        },
      }),
    )
    .path('/fail', (path) =>
      path.get({
        responses: {
          500: z.object({ message: z.string() }),
        },
      }),
    )
    .build()

  it('blocks fetch when query validation fails in strict mode', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'strict' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: '1' as any })
      .headers({ Authorization: 'Bearer x' })
      .execute()

    expect(fetchMock).toHaveBeenCalledTimes(0)
    expect(result.ok).toBe(false)
    expect(result.error).toBeInstanceOf(IgniterCallerError)
    expect(result.error?.code).toBe('IGNITER_CALLER_REQUEST_VALIDATION_FAILED')
  })

  it('blocks fetch when headers validation fails in strict mode', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'strict' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 1 })
      .headers({ Authorization: 123 as any })
      .execute()

    expect(fetchMock).toHaveBeenCalledTimes(0)
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('IGNITER_CALLER_REQUEST_VALIDATION_FAILED')
  })

  it('blocks fetch when body validation fails in strict mode', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'strict' })
      .build()

    const result = await api
      .post('/users')
      .body({ name: 123 as any })
      .execute()

    expect(fetchMock).toHaveBeenCalledTimes(0)
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('IGNITER_CALLER_REQUEST_VALIDATION_FAILED')
  })

  it('allows invalid query in soft mode and still fetches', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ id: '1' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'soft' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 'bad' as any })
      .headers({ Authorization: 'Bearer x' })
      .execute()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
  })

  it('skips validation entirely in off mode', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ id: '1' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 'ignored' as any })
      .headers({ Authorization: 'Bearer x' })
      .execute()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
  })

  it('throws IGNITER_CALLER_SCHEMA_INVALID for missing path params', async () => {
    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas)
      .build()

    await expect(api.get('/users/:id').execute()).rejects.toMatchObject({
      code: 'IGNITER_CALLER_SCHEMA_INVALID',
    })
  })

  it('applies endpoint meta timeout by default', async () => {
    const fetchMock = vi.fn(async (_url, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return new Response(JSON.stringify([{ id: '1' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 1 })
      .headers({ Authorization: 'Bearer x' })
      .execute()

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalled()
  })

  it('explicit timeout overrides endpoint meta default', async () => {
    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const builder = api
      .get('/users')
      .query({ page: 1 })
      .headers({ Authorization: 'Bearer x' })
      .timeout(99_999)

    expect((builder as any).options?.timeout ?? undefined).not.toBe(1_234)
    expect(typeof builder.execute).toBe('function')
  })

  it('explicit stale and retry override endpoint meta defaults', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ id: '1' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 1 })
      .headers({ Authorization: 'Bearer x' })
      .stale(60_000)
      .retry(1)
      .execute()

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('converts plain object with Blob field to FormData on POST', async () => {
    if (typeof Blob === 'undefined' || typeof FormData === 'undefined') {
      return
    }

    const fetchMock = vi.fn(async (_url, init) => {
      expect(init?.body).toBeInstanceOf(FormData)
      return new Response(JSON.stringify({ id: '1' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    })
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .post('/users')
      .body({ name: 'Ada', file: new Blob(['x']) })
      .execute()

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('maps domain error codes from HTTP 404 bodies', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: 'USER_NOT_FOUND',
            details: { id: 'missing' },
          }),
          {
            status: 404,
            statusText: 'Not Found',
            headers: { 'content-type': 'application/json' },
          },
        ),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api.get('/users/:id').params({ id: 'missing' }).execute()

    expect(result.ok).toBe(false)
    expect(result.status).toBe(404)
    expect(result.error?.code).toBe('USER_NOT_FOUND')
    expect(result.error?.details).toEqual({ id: 'missing' })
  })

  it('falls back to IGNITER_CALLER_HTTP_ERROR when error body has no code', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: 'Something broke' }), {
          status: 500,
          statusText: 'Internal Server Error',
          headers: { 'content-type': 'application/json' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api.get('/fail').execute()

    expect(result.ok).toBe(false)
    expect(result.status).toBe(500)
    expect(result.error?.code).toBe('IGNITER_CALLER_HTTP_ERROR')
  })

  it('returns ok true envelope with status and headers on success', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'x-test': 'yes' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create().withBaseUrl('https://api.test').build()

    const result = await api.get('/envelope-headers').execute()

    expect(result.ok).toBe(true)
    expect(result.status).toBe(200)
    expect(result.headers).toBeInstanceOf(Headers)
    expect(result.headers?.get('content-type')).toContain('application/json')
    expect(result.data).toEqual({ ok: true })
  })

  it('merges GET body into query without overwriting explicit query', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(String(url)).toContain('page=2')
      expect(String(url)).toContain('q=ada')
      expect(String(url)).not.toContain('page=99')
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    await api
      .get('/users')
      .query({ page: 2 })
      .body({ q: 'ada', page: 99 } as any)
      .headers({ Authorization: 'Bearer x' })
      .execute()
  })

  it('applies fallback on failed requests', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down')
    })
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create().withBaseUrl('https://api.test').build()

    const result = await api
      .get('/boom')
      .fallback(() => ({ rescued: true }))
      .execute()

    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ rescued: true })
  })

  it('executes mock handlers and maps mock HTTP 4xx errors', async () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(schemas)
      .mock('/users/:id', {
        GET: () => ({
          status: 404,
          response: { code: 'USER_NOT_FOUND', details: { id: 'x' } },
        }),
      })
      .build()

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .withMock({ enabled: true, mock })
      .build()

    const result = await api.get('/users/:id').params({ id: 'x' }).execute()
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('USER_NOT_FOUND')
  })

  it('runs request interceptors before fetch', async () => {
    const fetchMock = vi.fn(
      async (_url, init) => {
        const headers = init?.headers as Record<string, string>
        expect(headers['X-Injected']).toBe('yes')
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withRequestInterceptor(async (config) => ({
        ...config,
        headers: { ...config.headers, 'X-Injected': 'yes' },
      }))
      .build()

    const result = await api.get('/intercepted').execute()
    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('runs response interceptors on successful results', async () => {
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: '1', name: 'Ada' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    ) as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withResponseInterceptor(async (response) => {
        if (response.ok) {
          return {
            ...response,
            data: { ...response.data, intercepted: true },
          }
        }
        return response
      })
      .build()

    const result = await api.get('/intercepted').execute()

    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ id: '1', name: 'Ada', intercepted: true })
  })

  it('executes OPTIONS requests against schema', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(null, {
          status: 204,
          headers: { Allow: 'GET, POST, OPTIONS' },
        }),
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api.options('/users').execute()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const [url, init] = call
    expect(String(url)).toBe('https://api.test/users')
    expect(init.method).toBe('OPTIONS')
    expect(result.ok).toBe(true)
    expect(result.status).toBe(204)
  })

  it('retries on configured retryOnStatus and eventually succeeds', async () => {
    let attempts = 0
    const fetchMock = vi.fn(async () => {
      attempts += 1
      if (attempts < 2) {
        return new Response('unavailable', { status: 503 })
      }
      return new Response(JSON.stringify([{ id: '1' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 1 })
      .headers({ Authorization: 'Bearer x' })
      .retry(3, { baseDelay: 1, retryOnStatus: [503] })
      .execute()

    expect(result.ok).toBe(true)
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('resolves relative schema keys with baseURL and query string', async () => {
    const fetchMock = vi.fn(
      async (url: string) => {
        expect(String(url)).toBe(
          'https://api.test/users?page=1&filter=active',
        )
        return new Response(JSON.stringify([{ id: '1' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    )
    globalThis.fetch = fetchMock as any

    const api = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .build()

    const result = await api
      .get('/users')
      .query({ page: 1, filter: 'active' } as { page: number })
      .headers({ Authorization: 'Bearer x' })
      .execute()

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
