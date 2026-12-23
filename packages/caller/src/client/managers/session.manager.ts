import type { StandardSchemaV1 } from '@igniter-js/common'
import type {
  IgniterCallerClientSessionOptions,
  IgniterCallerClientSessionResolved,
  IgniterCallerClientSessionStrategy,
  IgniterCallerClientTransport,
} from '../interfaces/session'
import type { IgniterCallerClientEventsManager } from './events.manager'

/**
 * Resolves and caches Provider `session.resolve` according to strategy/TTL,
 * optionally validating `data` with a Standard Schema.
 *
 * @typeParam TSession - Typed session data.
 */
export class IgniterCallerClientSessionManager<TSession = unknown> {
  private cached: IgniterCallerClientSessionResolved<TSession> | undefined
  private cachedAt = 0
  private dirty = true
  private overlay: IgniterCallerClientSessionResolved<TSession> = {}
  private lastError: unknown | null = null
  private readonly resolveFn?: IgniterCallerClientSessionOptions<TSession>['resolve']
  private readonly strategy: IgniterCallerClientSessionStrategy
  private readonly ttlMs: number
  private readonly schema?: StandardSchemaV1
  private events?: IgniterCallerClientEventsManager<TSession>

  /**
   * Creates a session manager.
   *
   * @param options - Provider `session` options (optional).
   */
  constructor(options?: IgniterCallerClientSessionOptions<TSession, unknown>) {
    this.resolveFn = options?.resolve
    this.strategy = options?.strategy ?? 'ttl'
    this.ttlMs = options?.ttlMs ?? 30_000
    this.schema = options?.schema as StandardSchemaV1 | undefined
  }

  /**
   * Attaches the event bus used for session lifecycle events.
   */
  setEventsManager(events: IgniterCallerClientEventsManager<TSession>): void {
    this.events = events
  }

  /** Current resolution strategy. */
  getStrategy(): IgniterCallerClientSessionStrategy {
    return this.strategy
  }

  /** Last session error from resolve/validation. */
  getError(): unknown | null {
    return this.lastError
  }

  /**
   * Returns the effective session data (overlay `data` wins over cached resolve).
   */
  getData(): TSession | null {
    if (this.overlay.data !== undefined) {
      return this.overlay.data ?? null
    }
    return this.cached?.data ?? null
  }

  /**
   * Forces the next {@link resolve} call to re-run the factory.
   */
  refresh(): void {
    this.dirty = true
    this.cached = undefined
    this.cachedAt = 0
  }

  /**
   * Clears session data + session transport overlay and marks resolve dirty.
   */
  clear(): void {
    this.overlay = {}
    this.cached = undefined
    this.cachedAt = 0
    this.dirty = true
    this.lastError = null
    this.events?.emit({
      type: 'session',
      event: 'cleared',
      strategy: this.strategy,
      data: null,
    })
  }

  /**
   * Patches session overlay (data and/or transport). Does not re-run resolve.
   *
   * @param patch - Partial session resolved payload.
   */
  set(patch: IgniterCallerClientSessionResolved<TSession>): void {
    if (patch.data !== undefined && this.schema) {
      patch = {
        ...patch,
        data: this.validateData(patch.data),
      }
    }

    this.overlay = IgniterCallerClientSessionManager.mergeResolved(
      this.overlay,
      patch,
    )

    this.events?.emit({
      type: 'session',
      event: 'updated',
      strategy: this.strategy,
      data: this.getData(),
    })
  }

  /**
   * Resolves session according to strategy and merges with local overlay.
   *
   * Merge order (later wins): resolve output → overlay.
   */
  async resolve(): Promise<IgniterCallerClientSessionResolved<TSession>> {
    const fromFactory = await this.resolveFactory()
    return IgniterCallerClientSessionManager.mergeResolved(
      fromFactory,
      this.overlay,
    )
  }

  /**
   * Returns transport-only fields from the last {@link resolve} merge.
   */
  toTransport(
    resolved: IgniterCallerClientSessionResolved<TSession>,
  ): IgniterCallerClientTransport {
    return {
      headers: resolved.headers,
      cookies: resolved.cookies,
      query: resolved.query,
      credentials: resolved.credentials,
    }
  }

  /**
   * Shallow-merges two resolved session payloads.
   */
  static mergeResolved<TSession>(
    base: IgniterCallerClientSessionResolved<TSession>,
    override: IgniterCallerClientSessionResolved<TSession>,
  ): IgniterCallerClientSessionResolved<TSession> {
    return {
      ...base,
      ...override,
      headers: {
        ...(base.headers || {}),
        ...(override.headers || {}),
      },
      cookies: {
        ...(base.cookies || {}),
        ...(override.cookies || {}),
      },
      query: {
        ...(base.query || {}),
        ...(override.query || {}),
      },
      credentials: override.credentials ?? base.credentials,
      data: override.data !== undefined ? override.data : base.data,
    }
  }

  private validateData(data: TSession): TSession {
    if (!this.schema) return data
    const result = this.schema['~standard'].validate(data)
    if (result instanceof Promise) {
      throw new Error(
        'IgniterCallerClientSessionManager: async Standard Schema validation is not supported for session.data',
      )
    }
    if (result.issues) {
      const error = new Error(
        `IgniterCallerClientSessionManager: session.data validation failed (${result.issues.length} issue(s))`,
      )
      ;(error as Error & { issues: unknown }).issues = result.issues
      throw error
    }
    return result.value as TSession
  }

  private async resolveFactory(): Promise<
    IgniterCallerClientSessionResolved<TSession>
  > {
    if (!this.resolveFn) return {}

    const run = async () => {
      const started = Date.now()
      this.events?.emit({
        type: 'session',
        event: 'resolving',
        strategy: this.strategy,
      })
      try {
        const raw = (await this.resolveFn!()) || {}
        const data =
          raw.data !== undefined && this.schema
            ? this.validateData(raw.data)
            : raw.data
        const resolved = { ...raw, data }
        this.lastError = null
        this.events?.emit({
          type: 'session',
          event: 'resolved',
          strategy: this.strategy,
          durationMs: Date.now() - started,
          data: data ?? null,
        })
        return resolved
      } catch (error) {
        this.lastError = error
        this.events?.emit({
          type: 'session',
          event: 'error',
          strategy: this.strategy,
          durationMs: Date.now() - started,
          error,
        })
        throw error
      }
    }

    if (this.strategy === 'every-request') {
      return run()
    }

    if (this.strategy === 'mount') {
      if (!this.dirty && this.cached) return this.cached
      this.cached = await run()
      this.dirty = false
      this.cachedAt = Date.now()
      return this.cached
    }

    const isFresh =
      !this.dirty &&
      this.cached &&
      Date.now() - this.cachedAt < this.ttlMs

    if (isFresh) return this.cached!

    this.cached = await run()
    this.dirty = false
    this.cachedAt = Date.now()
    return this.cached
  }
}
