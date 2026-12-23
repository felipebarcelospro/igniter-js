import { IgniterCallerClientStructuralShareManager } from '../utils/structural-share'

/**
 * Cached entry stored by {@link IgniterCallerClientCacheManager}.
 */
export interface IgniterCallerClientCacheEntry<T = unknown> {
  /** Cached payload. */
  data: T
  /** Epoch milliseconds when the entry was written. */
  timestamp: number
  /** Number of active React observers. */
  observers: number
  /** Pending GC timer handle. */
  gcTimer?: ReturnType<typeof setTimeout>
}

/**
 * In-memory query cache with observer tracking, GC, inflight dedupe, and fetch ids.
 *
 * Business logic for the React client cache lives here. Hooks and managers
 * should not maintain separate Maps for the same concerns.
 */
export class IgniterCallerClientCacheManager {
  private readonly cache = new Map<string, IgniterCallerClientCacheEntry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private readonly fetchIds = new Map<string, number>()

  /**
   * Default garbage-collection delay after the last observer unsubscribes.
   */
  static readonly DEFAULT_GC_TIME = 300_000

  /**
   * Reads a cached value when it is still within `staleTime`.
   *
   * @typeParam T - Expected data type.
   * @param key - Cache key.
   * @param staleTime - Freshness window in milliseconds. When omitted, any entry is returned.
   * @returns Cached data or `undefined` when missing/stale.
   */
  get<T>(key: string, staleTime?: number): T | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined

    if (
      staleTime !== undefined &&
      Date.now() - entry.timestamp > staleTime
    ) {
      return undefined
    }

    return entry.data as T
  }

  /**
   * Writes data into the cache with structural sharing against the previous value.
   *
   * @param key - Cache key.
   * @param data - Data to store.
   * @returns The stored value (possibly reused via structural sharing).
   */
  set<T>(key: string, data: T): T {
    const previous = this.cache.get(key)
    const nextData = previous
      ? IgniterCallerClientStructuralShareManager.replaceEqualDeep(
          previous.data,
          data,
        )
      : data

    this.cache.set(key, {
      data: nextData,
      timestamp: Date.now(),
      observers: previous?.observers ?? 0,
      gcTimer: previous?.gcTimer,
    })

    return nextData as T
  }

  /**
   * Replaces data for every key that starts with `prefix`, preserving timestamps.
   *
   * @param prefix - Key prefix to match.
   * @param data - Replacement payload.
   */
  replacePrefix(prefix: string, data: unknown): void {
    for (const [key, entry] of this.cache.entries()) {
      if (!key.startsWith(prefix)) continue
      const nextData = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
        entry.data,
        data,
      )
      this.cache.set(key, {
        ...entry,
        data: nextData,
      })
    }
  }

  /**
   * Deletes every key that starts with `prefix`.
   *
   * @param prefix - Key prefix to match.
   */
  clearPrefix(prefix: string): void {
    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(prefix)) {
        this.delete(key)
      }
    }
  }

  /**
   * Deletes a single cache entry and cancels its GC timer.
   *
   * @param key - Cache key.
   */
  delete(key: string): void {
    const entry = this.cache.get(key)
    if (entry?.gcTimer) clearTimeout(entry.gcTimer)
    this.cache.delete(key)
  }

  /**
   * Clears the entire cache, inflight map, and fetch ids.
   */
  clearAll(): void {
    for (const entry of this.cache.values()) {
      if (entry.gcTimer) clearTimeout(entry.gcTimer)
    }
    this.cache.clear()
    this.inflight.clear()
    this.fetchIds.clear()
  }

  /**
   * Increments the observer count and cancels any pending GC for the key.
   *
   * @param key - Cache key.
   */
  subscribe(key: string): void {
    const entry = this.cache.get(key)
    if (!entry) {
      this.cache.set(key, {
        data: undefined as unknown,
        timestamp: 0,
        observers: 1,
      })
      return
    }

    if (entry.gcTimer) {
      clearTimeout(entry.gcTimer)
      entry.gcTimer = undefined
    }
    entry.observers += 1
  }

  /**
   * Decrements the observer count and schedules GC when it reaches zero.
   *
   * @param key - Cache key.
   * @param gcTime - Delay before deletion. @defaultValue {@link DEFAULT_GC_TIME}
   */
  unsubscribe(key: string, gcTime = IgniterCallerClientCacheManager.DEFAULT_GC_TIME): void {
    const entry = this.cache.get(key)
    if (!entry) return

    entry.observers = Math.max(0, entry.observers - 1)
    if (entry.observers > 0) return

    if (entry.gcTimer) clearTimeout(entry.gcTimer)
    entry.gcTimer = setTimeout(() => {
      const current = this.cache.get(key)
      if (current && current.observers === 0) {
        this.cache.delete(key)
      }
    }, gcTime)
  }

  /**
   * Deduplicates concurrent async work for the same key.
   *
   * @typeParam T - Promise result type.
   * @param key - Inflight key (usually the query key).
   * @param factory - Factory that performs the real work.
   * @returns Shared promise for concurrent callers.
   */
  async dedupe<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<T>

    const promise = factory().finally(() => {
      this.inflight.delete(key)
    })
    this.inflight.set(key, promise)
    return promise
  }

  /**
   * Allocates a monotonic fetch id for race handling.
   *
   * @param key - Query key.
   * @returns The new fetch id for this invocation.
   */
  nextFetchId(key: string): number {
    const next = (this.fetchIds.get(key) ?? 0) + 1
    this.fetchIds.set(key, next)
    return next
  }

  /**
   * Returns whether `fetchId` is still the latest for `key`.
   *
   * @param key - Query key.
   * @param fetchId - Fetch id to validate.
   */
  isCurrentFetch(key: string, fetchId: number): boolean {
    return this.fetchIds.get(key) === fetchId
  }

  /**
   * Returns all cache keys (for persistence / invalidateAll).
   */
  keys(): string[] {
    return [...this.cache.keys()]
  }

  /**
   * Serializes cache entries that have real data (timestamp > 0).
   */
  serialize(): Record<string, { data: unknown; timestamp: number }> {
    const out: Record<string, { data: unknown; timestamp: number }> = {}
    for (const [key, entry] of this.cache.entries()) {
      if (entry.timestamp <= 0) continue
      out[key] = { data: entry.data, timestamp: entry.timestamp }
    }
    return out
  }

  /**
   * Hydrates cache entries from a previously serialized snapshot.
   *
   * @param snapshot - Serialized cache map.
   */
  hydrate(snapshot: Record<string, { data: unknown; timestamp: number }>): void {
    for (const [key, value] of Object.entries(snapshot)) {
      const existing = this.cache.get(key)
      this.cache.set(key, {
        data: value.data,
        timestamp: value.timestamp,
        observers: existing?.observers ?? 0,
      })
    }
  }
}
