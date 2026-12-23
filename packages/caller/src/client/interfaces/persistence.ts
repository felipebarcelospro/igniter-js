/**
 * Storage backend identifier for the default persistence adapter.
 */
export type IgniterCallerClientPersistenceStorage = 'localStorage' | 'sessionStorage'

/**
 * Pluggable persistence adapter for multi-tab cache sync.
 *
 * Implementations must be synchronous for `get`/`set`/`remove` and may
 * optionally broadcast changes to other tabs via {@link subscribe}.
 */
export interface IgniterCallerClientPersistenceAdapter {
  /**
   * Reads a persisted JSON string for the given key.
   *
   * @param key - Persistence key.
   * @returns Stored value or `null` when missing.
   */
  getItem: (key: string) => string | null
  /**
   * Writes a JSON string for the given key.
   *
   * @param key - Persistence key.
   * @param value - Serialized payload.
   */
  setItem: (key: string, value: string) => void
  /**
   * Removes a persisted entry.
   *
   * @param key - Persistence key.
   */
  removeItem: (key: string) => void
  /**
   * Subscribes to cross-tab updates for the persistence channel.
   *
   * @param listener - Callback invoked with the raw message payload.
   * @returns Unsubscribe function.
   */
  subscribe?: (listener: (payload: string) => void) => () => void
  /**
   * Broadcasts a payload to other tabs/subscribers.
   *
   * @param payload - Serialized message.
   */
  broadcast?: (payload: string) => void
}

/**
 * Provider-level persistence configuration.
 */
export interface IgniterCallerClientPersistenceOptions {
  /** Enables persistence and multi-tab sync. */
  enabled?: boolean
  /**
   * Built-in storage backend when no custom adapter is provided.
   * @defaultValue `'localStorage'`
   */
  storage?: IgniterCallerClientPersistenceStorage
  /**
   * Key prefix for persisted entries.
   * @defaultValue `'igniter-caller-client:'`
   */
  keyPrefix?: string
  /** Optional custom adapter (overrides `storage`). */
  adapter?: IgniterCallerClientPersistenceAdapter
}
