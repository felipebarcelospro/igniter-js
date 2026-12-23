import { afterEach, describe, expect, it, vi } from 'vitest'
import { IgniterCallerClientCacheManager } from './cache.manager'

describe('IgniterCallerClientCacheManager', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stores and reads values within staleTime', () => {
    const cache = new IgniterCallerClientCacheManager()
    cache.set('k', { id: 1 })
    expect(cache.get('k', 10_000)).toEqual({ id: 1 })
  })

  it('returns undefined when stale', () => {
    vi.useFakeTimers()
    const cache = new IgniterCallerClientCacheManager()
    cache.set('k', 'value')
    vi.advanceTimersByTime(100)
    expect(cache.get('k', 50)).toBeUndefined()
  })

  it('dedupes concurrent async work', async () => {
    const cache = new IgniterCallerClientCacheManager()
    let calls = 0
    const factory = async () => {
      calls += 1
      await Promise.resolve()
      return 'ok'
    }

    const [a, b] = await Promise.all([
      cache.dedupe('same', factory),
      cache.dedupe('same', factory),
    ])

    expect(a).toBe('ok')
    expect(b).toBe('ok')
    expect(calls).toBe(1)
  })

  it('tracks fetch ids for race handling', () => {
    const cache = new IgniterCallerClientCacheManager()
    const first = cache.nextFetchId('q')
    const second = cache.nextFetchId('q')
    expect(cache.isCurrentFetch('q', first)).toBe(false)
    expect(cache.isCurrentFetch('q', second)).toBe(true)
  })

  it('schedules GC after last observer unsubscribes', () => {
    vi.useFakeTimers()
    const cache = new IgniterCallerClientCacheManager()
    cache.set('k', 'data')
    cache.subscribe('k')
    cache.unsubscribe('k', 1000)
    expect(cache.get('k')).toBe('data')
    vi.advanceTimersByTime(1000)
    expect(cache.get('k')).toBeUndefined()
  })

  it('clears by prefix and serializes', () => {
    const cache = new IgniterCallerClientCacheManager()
    cache.set('GET::/users::{}', [1])
    cache.set('GET::/me::{}', { id: '1' })
    cache.clearPrefix('GET::/users')
    expect(cache.get('GET::/users::{}')).toBeUndefined()
    expect(cache.get('GET::/me::{}')).toEqual({ id: '1' })
    const snapshot = cache.serialize()
    expect(snapshot['GET::/me::{}']?.data).toEqual({ id: '1' })
  })
})
