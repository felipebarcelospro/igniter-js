import { describe, expect, it, vi } from 'vitest'
import { IgniterCallerClientCacheManager } from './cache.manager'
import { IgniterCallerClientPersistenceManager } from './persistence.manager'
import type { IgniterCallerClientPersistenceAdapter } from '../interfaces/persistence'

function createMemoryAdapter() {
  const store = new Map<string, string>()
  const listeners = new Set<(payload: string) => void>()

  const adapter: IgniterCallerClientPersistenceAdapter = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
    removeItem: (key) => {
      store.delete(key)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    broadcast: (payload) => {
      for (const listener of [...listeners]) {
        listener(payload)
      }
    },
  }

  return { adapter, store, listeners }
}

describe('IgniterCallerClientPersistenceManager', () => {
  it('hydrates cache from adapter storage on start', () => {
    const { adapter, store } = createMemoryAdapter()
    const cache = new IgniterCallerClientCacheManager()
    const key = 'igniter-caller-client:cache'
    store.set(
      key,
      JSON.stringify({
        'GET:/me': { data: { id: '1' }, timestamp: Date.now() },
      }),
    )

    const persistence = new IgniterCallerClientPersistenceManager({
      adapter,
      enabled: true,
    })
    persistence.start(cache)

    expect(cache.get('GET:/me')).toEqual({ id: '1' })
    persistence.stop()
  })

  it('persists cache snapshot and broadcasts hydrate', () => {
    const { adapter, store, listeners } = createMemoryAdapter()
    const received: string[] = []
    listeners.add((payload) => received.push(payload))

    const cache = new IgniterCallerClientCacheManager()
    cache.set('GET:/me', { id: '2' })

    const persistence = new IgniterCallerClientPersistenceManager({
      adapter,
      enabled: true,
    })
    persistence.persist(cache)

    const raw = store.get('igniter-caller-client:cache')
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!) as Record<
      string,
      { data: unknown; timestamp: number }
    >
    expect(parsed['GET:/me'].data).toEqual({ id: '2' })
    expect(received.some((p) => p.includes('"type":"hydrate"'))).toBe(true)
  })

  it('applies broadcast invalidate to cache and notifies callback', () => {
    const { adapter } = createMemoryAdapter()
    const cache = new IgniterCallerClientCacheManager()
    cache.set('GET:/users', [{ id: '1' }])
    cache.set('GET:/users/1', { id: '1' })

    const onInvalidate = vi.fn()
    const persistence = new IgniterCallerClientPersistenceManager({ adapter })
    persistence.start(cache, onInvalidate)

    adapter.broadcast?.(
      JSON.stringify({ type: 'invalidate', keys: ['GET:/users'] }),
    )

    expect(cache.get('GET:/users')).toBeUndefined()
    expect(onInvalidate).toHaveBeenCalledWith(['GET:/users'])
    persistence.stop()
  })

  it('applies broadcast clear to cache and notifies callback', () => {
    const { adapter } = createMemoryAdapter()
    const cache = new IgniterCallerClientCacheManager()
    cache.set('GET:/a', 1)

    const onClear = vi.fn()
    const persistence = new IgniterCallerClientPersistenceManager({ adapter })
    persistence.start(cache, undefined, onClear)

    adapter.broadcast?.(JSON.stringify({ type: 'clear' }))

    expect(cache.get('GET:/a')).toBeUndefined()
    expect(onClear).toHaveBeenCalledOnce()
    persistence.stop()
  })

  it('clear removes storage and broadcasts clear', () => {
    const { adapter, store, listeners } = createMemoryAdapter()
    const received: string[] = []
    listeners.add((p) => received.push(p))
    store.set('igniter-caller-client:cache', '{}')

    const persistence = new IgniterCallerClientPersistenceManager({ adapter })
    persistence.clear()

    expect(store.has('igniter-caller-client:cache')).toBe(false)
    expect(received.some((p) => p.includes('"type":"clear"'))).toBe(true)
  })
})
