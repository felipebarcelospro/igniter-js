import { describe, expect, it, vi } from 'vitest'
import { IgniterCallerClientCacheManager } from './cache.manager'
import { IgniterCallerClientEventsManager } from './events.manager'
import { IgniterCallerClientQueryManager } from './query.manager'
import { IgniterCallerClientRequestManager } from './request.manager'
import { IgniterCallerClientSessionManager } from './session.manager'
import { callerFailure, callerSuccess } from '../../utils/response-envelope'
import { IgniterCallerError } from '../../errors/caller.error'

function createQueryManager(
  executor?: ConstructorParameters<typeof IgniterCallerClientQueryManager>[4],
) {
  const cache = new IgniterCallerClientCacheManager()
  const session = new IgniterCallerClientSessionManager()
  const request = new IgniterCallerClientRequestManager()
  const events = new IgniterCallerClientEventsManager()
  session.setEventsManager(events)
  const manager = new IgniterCallerClientQueryManager(
    cache,
    session,
    request,
    events,
    executor,
  )
  return { manager, cache, session, request, events }
}

describe('IgniterCallerClientQueryManager', () => {
  it('dedupes and caches successful responses', async () => {
    let calls = 0
    const { manager } = createQueryManager(() => {
      calls += 1
      return {
        execute: async () => callerSuccess({ id: '1' }, 200),
      }
    })

    const [a, b] = await Promise.all([
      manager.execute({
        method: 'GET',
        path: '/me',
        options: { staleTime: 10_000 },
      }),
      manager.execute({
        method: 'GET',
        path: '/me',
        options: { staleTime: 10_000 },
      }),
    ])

    expect(a?.ok).toBe(true)
    expect(b?.ok).toBe(true)
    expect(calls).toBe(1)

    const cached = await manager.execute({
      method: 'GET',
      path: '/me',
      options: { staleTime: 10_000 },
    })
    expect(cached?.ok).toBe(true)
    expect(calls).toBe(1)
  })

  it('discards aborted in-flight requests', async () => {
    let resolveGate!: (value: unknown) => void
    const gate = new Promise((resolve) => {
      resolveGate = resolve
    })

    const { manager } = createQueryManager(() => ({
      execute: async () => {
        await gate
        return callerSuccess({ id: '1' }, 200)
      },
    }))

    const controller = new AbortController()
    const pending = manager.execute({
      method: 'GET',
      path: '/x',
      signal: controller.signal,
    })
    controller.abort()
    resolveGate(undefined)
    const result = await pending
    expect(result).toBeUndefined()
  })

  it('propagates error envelopes', async () => {
    const { manager } = createQueryManager(() => ({
      execute: async () =>
        callerFailure(
          new IgniterCallerError({
            code: 'IGNITER_CALLER_HTTP_ERROR',
            operation: 'execute',
            message: 'boom',
            statusCode: 500,
          }),
        ),
    }))

    const result = await manager.execute({ method: 'GET', path: '/err' })
    expect(result?.ok).toBe(false)
  })

  it('merges session then request overlay then call options', async () => {
    const { manager, session, request } = createQueryManager(
      (_method, _path, input) => ({
        execute: async () => callerSuccess(input, 200),
      }),
    )

    session.set({
      headers: { 'X-Session': '1', 'X-Shared': 'session' },
      query: { from: 'session' },
    })
    request.set({
      headers: { 'X-Request': '1', 'X-Shared': 'request' },
      query: { from: 'request' },
    })

    const result = await manager.execute({
      method: 'GET',
      path: '/merge',
      options: {
        headers: { 'X-Call': '1', 'X-Shared': 'call' },
        query: { from: 'call' },
      },
    })

    expect(result?.ok).toBe(true)
    if (result?.ok) {
      expect(result.data).toMatchObject({
        headers: {
          'X-Session': '1',
          'X-Request': '1',
          'X-Call': '1',
          'X-Shared': 'call',
        },
        query: { from: 'call' },
      })
    }
  })

  it('emits query lifecycle events', async () => {
    const onEvent = vi.fn()
    const { manager, events } = createQueryManager(() => ({
      execute: async () => callerSuccess({ id: '1' }, 200),
    }))
    events.configure({ onEvent })

    await manager.execute({ method: 'GET', path: '/evt' })

    const types = onEvent.mock.calls.map((c) => `${c[0].type}:${c[0].event}`)
    expect(types).toContain('query:loading')
    expect(types).toContain('query:success')
    expect(types).toContain('query:settled')
  })
})
