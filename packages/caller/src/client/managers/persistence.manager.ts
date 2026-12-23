import type { IgniterCallerClientPersistenceAdapter } from '../interfaces/persistence'
import type { IgniterCallerClientPersistenceOptions } from '../interfaces/persistence'
import type { IgniterCallerClientCacheManager } from './cache.manager'

/**
 * Message envelope broadcast across tabs.
 */
type IgniterCallerClientPersistenceMessage =
  | { type: 'hydrate'; snapshot: Record<string, { data: unknown; timestamp: number }> }
  | { type: 'invalidate'; keys: string[] }
  | { type: 'clear' }

/**
 * Persists the client cache and syncs invalidation across browser tabs.
 *
 * Default adapter uses `localStorage` (or `sessionStorage`) plus `BroadcastChannel`.
 */
export class IgniterCallerClientPersistenceManager {
  private readonly adapter: IgniterCallerClientPersistenceAdapter
  private readonly keyPrefix: string
  private readonly storageKey: string
  private unsubscribe?: () => void

  /**
   * Creates a persistence manager.
   *
   * @param options - Persistence options from Provider props.
   */
  constructor(options: IgniterCallerClientPersistenceOptions = {}) {
    this.keyPrefix = options.keyPrefix ?? 'igniter-caller-client:'
    this.storageKey = `${this.keyPrefix}cache`
    this.adapter =
      options.adapter ??
      IgniterCallerClientPersistenceManager.createDefaultAdapter(
        options.storage ?? 'localStorage',
        `${this.keyPrefix}channel`,
      )
  }

  /**
   * Hydrates the cache from storage and starts listening for cross-tab messages.
   *
   * @param cache - Shared cache manager instance.
   * @param onInvalidate - Callback invoked when another tab invalidates keys.
   * @param onClear - Callback invoked when another tab clears the cache.
   */
  start(
    cache: IgniterCallerClientCacheManager,
    onInvalidate?: (keys: string[]) => void,
    onClear?: () => void,
  ): void {
    const raw = this.adapter.getItem(this.storageKey)
    if (raw) {
      try {
        const snapshot = JSON.parse(raw) as Record<
          string,
          { data: unknown; timestamp: number }
        >
        cache.hydrate(snapshot)
      } catch {
        // ignore corrupt storage
      }
    }

    if (!this.adapter.subscribe) return

    this.unsubscribe = this.adapter.subscribe((payload) => {
      try {
        const message = JSON.parse(payload) as IgniterCallerClientPersistenceMessage
        if (message.type === 'hydrate') {
          cache.hydrate(message.snapshot)
        } else if (message.type === 'invalidate') {
          for (const key of message.keys) {
            cache.clearPrefix(key)
          }
          onInvalidate?.(message.keys)
        } else if (message.type === 'clear') {
          cache.clearAll()
          onClear?.()
        }
      } catch {
        // ignore
      }
    })
  }

  /**
   * Persists the current cache snapshot and broadcasts it to other tabs.
   *
   * @param cache - Shared cache manager instance.
   */
  persist(cache: IgniterCallerClientCacheManager): void {
    const snapshot = cache.serialize()
    try {
      this.adapter.setItem(this.storageKey, JSON.stringify(snapshot))
      this.adapter.broadcast?.(
        JSON.stringify({ type: 'hydrate', snapshot } satisfies IgniterCallerClientPersistenceMessage),
      )
    } catch {
      // quota / private mode
    }
  }

  /**
   * Broadcasts an invalidation for the given key prefixes.
   *
   * @param keys - Key prefixes invalidated locally.
   */
  broadcastInvalidate(keys: string[]): void {
    this.adapter.broadcast?.(
      JSON.stringify({
        type: 'invalidate',
        keys,
      } satisfies IgniterCallerClientPersistenceMessage),
    )
  }

  /**
   * Clears persisted storage and broadcasts a clear event.
   */
  clear(): void {
    this.adapter.removeItem(this.storageKey)
    this.adapter.broadcast?.(
      JSON.stringify({ type: 'clear' } satisfies IgniterCallerClientPersistenceMessage),
    )
  }

  /**
   * Stops cross-tab subscription.
   */
  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  /**
   * Creates the default web storage + BroadcastChannel adapter.
   */
  private static createDefaultAdapter(
    storage: 'localStorage' | 'sessionStorage',
    channelName: string,
  ): IgniterCallerClientPersistenceAdapter {
    const store =
      typeof globalThis !== 'undefined'
        ? storage === 'sessionStorage'
          ? globalThis.sessionStorage
          : globalThis.localStorage
        : undefined

    let channel: BroadcastChannel | undefined
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(channelName)
      } catch {
        channel = undefined
      }
    }

    return {
      getItem: (key) => store?.getItem(key) ?? null,
      setItem: (key, value) => {
        store?.setItem(key, value)
      },
      removeItem: (key) => {
        store?.removeItem(key)
      },
      subscribe: (listener) => {
        if (!channel) return () => undefined
        const handler = (event: MessageEvent<string>) => {
          if (typeof event.data === 'string') listener(event.data)
        }
        channel.addEventListener('message', handler)
        return () => channel?.removeEventListener('message', handler)
      },
      broadcast: (payload) => {
        channel?.postMessage(payload)
      },
    }
  }
}
