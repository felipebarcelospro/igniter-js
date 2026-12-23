import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { IgniterCallerClientEventsManager } from './events.manager'
import { IgniterCallerClientSessionManager } from './session.manager'

const SessionSchema = z.object({
  id: z.string(),
  name: z.string(),
})

type AppSession = z.infer<typeof SessionSchema>

describe('IgniterCallerClientSessionManager', () => {
  it('resolves with ttl caching', async () => {
    let calls = 0
    const manager = new IgniterCallerClientSessionManager<AppSession>({
      strategy: 'ttl',
      ttlMs: 60_000,
      resolve: async () => {
        calls += 1
        return {
          headers: { Authorization: 'Bearer x' },
          data: { id: '1', name: 'Ada' },
        }
      },
    })

    const a = await manager.resolve()
    const b = await manager.resolve()
    expect(calls).toBe(1)
    expect(a.data).toEqual({ id: '1', name: 'Ada' })
    expect(b.headers?.Authorization).toBe('Bearer x')
  })

  it('re-resolves on every-request', async () => {
    let calls = 0
    const manager = new IgniterCallerClientSessionManager({
      strategy: 'every-request',
      resolve: async () => {
        calls += 1
        return { data: { n: calls } }
      },
    })

    await manager.resolve()
    await manager.resolve()
    expect(calls).toBe(2)
  })

  it('mount strategy caches until refresh', async () => {
    let calls = 0
    const manager = new IgniterCallerClientSessionManager({
      strategy: 'mount',
      resolve: async () => {
        calls += 1
        return { data: { n: calls } }
      },
    })

    await manager.resolve()
    await manager.resolve()
    expect(calls).toBe(1)
    manager.refresh()
    await manager.resolve()
    expect(calls).toBe(2)
  })

  it('validates data with Standard Schema', async () => {
    const manager = new IgniterCallerClientSessionManager<AppSession>({
      schema: SessionSchema,
      resolve: async () => ({
        data: { id: '1', name: 'Ada' },
      }),
    })

    const resolved = await manager.resolve()
    expect(resolved.data).toEqual({ id: '1', name: 'Ada' })

    const bad = new IgniterCallerClientSessionManager<AppSession>({
      schema: SessionSchema,
      resolve: async () =>
        ({
          data: { id: 1, name: 'Ada' },
        }) as any,
    })

    await expect(bad.resolve()).rejects.toThrow(/validation failed/)
  })

  it('set overlays data/transport and clear resets', async () => {
    const events = new IgniterCallerClientEventsManager<AppSession>()
    const onEvent = vi.fn()
    events.configure({ onEvent })

    const manager = new IgniterCallerClientSessionManager<AppSession>({
      resolve: async () => ({
        headers: { Authorization: 'Bearer a' },
        data: { id: '1', name: 'Ada' },
      }),
    })
    manager.setEventsManager(events)

    await manager.resolve()
    manager.set({
      headers: { Authorization: 'Bearer b' },
      data: { id: '1', name: 'Ada Lovelace' },
    })

    const merged = await manager.resolve()
    expect(merged.headers?.Authorization).toBe('Bearer b')
    expect(manager.getData()?.name).toBe('Ada Lovelace')

    manager.clear()
    expect(manager.getData()).toBeNull()
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'session', event: 'cleared' }),
    )
  })
})
