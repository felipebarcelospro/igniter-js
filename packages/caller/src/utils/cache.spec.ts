import { beforeEach, describe, expect, it, vi } from 'vitest'

import { IgniterCallerCacheUtils } from './cache'

describe('IgniterCallerCacheUtils', () => {
  beforeEach(async () => {
    await IgniterCallerCacheUtils.clearAll()
    IgniterCallerCacheUtils.setStore(null as any)
  })

  describe('in-memory cache', () => {
    it('stores and retrieves values', async () => {
      await IgniterCallerCacheUtils.set('users', { id: '1' }, 60)

      const cached = await IgniterCallerCacheUtils.get<{ id: string }>('users')
      expect(cached).toEqual({ id: '1' })
    })

    it('returns undefined when staleTime is exceeded (milliseconds)', async () => {
      vi.useFakeTimers()
      try {
        await IgniterCallerCacheUtils.set('users', { id: '1' }, 60)
        vi.advanceTimersByTime(50)
        const cached = await IgniterCallerCacheUtils.get('users', 10)
        expect(cached).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    it('clears cache entries by key', async () => {
      await IgniterCallerCacheUtils.set('users', { id: '1' }, 60)

      await IgniterCallerCacheUtils.clear('users')
      const cached = await IgniterCallerCacheUtils.get('users')

      expect(cached).toBeUndefined()
    })

    it('clears cache entries by glob pattern', async () => {
      await IgniterCallerCacheUtils.set('users/1', { id: '1' }, 60)
      await IgniterCallerCacheUtils.set('users/2', { id: '2' }, 60)
      await IgniterCallerCacheUtils.set('posts/1', { id: 'p1' }, 60)

      await IgniterCallerCacheUtils.clearPattern('users/*')

      expect(await IgniterCallerCacheUtils.get('users/1')).toBeUndefined()
      expect(await IgniterCallerCacheUtils.get('users/2')).toBeUndefined()
      expect(await IgniterCallerCacheUtils.get('posts/1')).toEqual({ id: 'p1' })
    })

    it('clearAll removes every in-memory entry', async () => {
      await IgniterCallerCacheUtils.set('a', 1)
      await IgniterCallerCacheUtils.set('b', 2)

      await IgniterCallerCacheUtils.clearAll()

      expect(await IgniterCallerCacheUtils.get('a')).toBeUndefined()
      expect(await IgniterCallerCacheUtils.get('b')).toBeUndefined()
    })
  })

  describe('store adapter', () => {
    it('routes get/set through a store adapter with key prefix and TTL seconds', async () => {
      const store = {
        get: vi.fn(async () => ({ id: 'from-store' })),
        set: vi.fn(async () => undefined),
        delete: vi.fn(async () => undefined),
      }

      IgniterCallerCacheUtils.setStore(store as any, {
        keyPrefix: 'test:',
        ttl: 120,
      })

      expect(IgniterCallerCacheUtils.getStore()).toBe(store)

      await IgniterCallerCacheUtils.set('users', { id: '1' })
      expect(store.set).toHaveBeenCalledWith(
        'test:users',
        { id: '1' },
        { ttl: 120 },
      )

      const cached = await IgniterCallerCacheUtils.get('users')
      expect(store.get).toHaveBeenCalledWith('test:users')
      expect(cached).toEqual({ id: 'from-store' })
    })

    it('ignores staleTime on get when store returns data (store TTL governs freshness)', async () => {
      const store = {
        get: vi.fn(async () => ({ id: 'from-store' })),
        set: vi.fn(async () => undefined),
        delete: vi.fn(async () => undefined),
      }

      IgniterCallerCacheUtils.setStore(store as any, { keyPrefix: 'pfx:' })

      // Even with staleTime=1ms, store hit bypasses in-memory stale check
      const cached = await IgniterCallerCacheUtils.get('users', 1)
      expect(cached).toEqual({ id: 'from-store' })
      expect(store.get).toHaveBeenCalledWith('pfx:users')
    })

    it('falls back to memory when store get fails', async () => {
      const store = {
        get: vi.fn(async () => {
          throw new Error('boom')
        }),
        set: vi.fn(async () => {
          throw new Error('boom')
        }),
        delete: vi.fn(async () => undefined),
      }

      IgniterCallerCacheUtils.setStore(null as any)
      await IgniterCallerCacheUtils.set('users', { id: 'memory' })
      IgniterCallerCacheUtils.setStore(store as any)

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const cached = await IgniterCallerCacheUtils.get('users')
      errorSpy.mockRestore()

      expect(cached).toEqual({ id: 'memory' })
    })

    it('clears store entries via delete with prefixed key', async () => {
      const store = {
        get: vi.fn(async () => null),
        set: vi.fn(async () => undefined),
        delete: vi.fn(async () => undefined),
      }

      IgniterCallerCacheUtils.setStore(store as any, { keyPrefix: 'pfx:' })
      await IgniterCallerCacheUtils.clear('users')

      expect(store.delete).toHaveBeenCalledWith('pfx:users')
    })
  })
})
