/**
 * Shared HTTP transport fields merged into outbound client requests.
 */
export type IgniterCallerClientHeaders = Record<string, string>

/**
 * Cookie bag serialized into the `Cookie` request header.
 */
export type IgniterCallerClientCookies = Record<string, string>

/**
 * Default query-string parameters appended to client requests.
 */
export type IgniterCallerClientQuery = Record<string, string | number | boolean>

/**
 * Fetch credentials mode forwarded to the underlying request builder.
 */
export type IgniterCallerClientCredentials = RequestCredentials

/**
 * Transport bag (headers/cookies/query/credentials) used by session resolve
 * and the runtime request overlay.
 */
export interface IgniterCallerClientTransport {
  /** Headers merged into each request. */
  headers?: IgniterCallerClientHeaders
  /** Cookies sent as the `Cookie` header. */
  cookies?: IgniterCallerClientCookies
  /** Query params appended to each request. */
  query?: IgniterCallerClientQuery
  /** Fetch credentials mode (`omit` | `same-origin` | `include`). */
  credentials?: IgniterCallerClientCredentials
}

/**
 * Strategies for resolving Provider `session.resolve`.
 *
 * - `every-request` — resolve on every query/mutation/prefetch/inline call
 * - `mount` — resolve once until {@link IgniterCallerClientSessionManager.refresh}
 * - `ttl` — resolve on demand, caching for `ttlMs` milliseconds
 */
export type IgniterCallerClientSessionStrategy =
  | 'every-request'
  | 'mount'
  | 'ttl'

/**
 * Resolved session payload from `session.resolve`.
 *
 * @typeParam TSession - Typed session `data` (from schema output or generic).
 */
export type IgniterCallerClientSessionResolved<TSession = unknown> =
  IgniterCallerClientTransport & {
    /** Application session payload (user, tenant, etc.). */
    data?: TSession
  }

/**
 * Async or sync factory that resolves session transport + data.
 *
 * @typeParam TSession - Typed session data.
 */
export type IgniterCallerClientSessionResolve<TSession = unknown> = () =>
  | IgniterCallerClientSessionResolved<TSession>
  | Promise<IgniterCallerClientSessionResolved<TSession>>

/**
 * Provider `session` configuration.
 *
 * @typeParam TSession - Typed session data (usually `z.infer<typeof schema>`).
 * @typeParam TSchema - Optional Standard Schema used to validate `data`.
 */
export interface IgniterCallerClientSessionOptions<
  TSession = unknown,
  TSchema = unknown,
> {
  /**
   * Resolution strategy.
   * @defaultValue `'ttl'`
   */
  strategy?: IgniterCallerClientSessionStrategy
  /**
   * Cache duration in milliseconds when `strategy` is `'ttl'`.
   * @defaultValue `30_000`
   */
  ttlMs?: number
  /**
   * Optional Standard Schema (`~standard`) used to validate `data` after resolve/set.
   * When provided, TypeScript consumers typically pass `z.infer<typeof schema>` as `TSession`.
   */
  schema?: TSchema
  /**
   * Resolves transport defaults + session `data` for outbound requests.
   */
  resolve: IgniterCallerClientSessionResolve<TSession>
}

/**
 * Imperative session API exposed on the React client (`api.session`).
 *
 * @typeParam TSession - Typed session data.
 */
export interface IgniterCallerClientSessionApi<TSession = unknown> {
  /** Returns the last resolved/overlaid session data (may be `null` before resolve). */
  get: () => TSession | null
  /**
   * Patches session data and/or transport overlay from the last resolve.
   * Marks the session cache dirty when transport/`data` change.
   */
  set: (patch: IgniterCallerClientSessionResolved<TSession>) => void
  /** Forces the next request to re-run `session.resolve`. */
  refresh: () => void
  /** Clears session data + session transport overlay and marks resolve dirty. */
  clear: () => void
}

/**
 * Options for {@link IgniterCallerClient.useSession}.
 *
 * @typeParam TSession - Typed session data.
 */
export interface IgniterCallerClientUseSessionOptions<TSession = unknown> {
  /** Called when session resolve/validation fails. */
  onError?: (error: unknown) => void
  /** Called after a successful resolve or `set`. */
  onSuccess?: (data: TSession | null) => void
}

/**
 * Result of {@link IgniterCallerClient.useSession}.
 *
 * @typeParam TSession - Typed session data.
 */
export interface IgniterCallerClientUseSessionResult<TSession = unknown> {
  /** Current session data. */
  data: TSession | null
  /** Last session error (resolve/validation). */
  error: unknown | null
  /** `true` while an initial or refresh resolve is in flight. */
  isLoading: boolean
  /** Patches session data/transport (same as `api.session.set`). */
  set: IgniterCallerClientSessionApi<TSession>['set']
  /** Re-runs `session.resolve`. */
  refresh: () => Promise<void>
  /** Clears session state. */
  clear: IgniterCallerClientSessionApi<TSession>['clear']
}

/**
 * Reset scopes for {@link IgniterCallerClient.reset}.
 *
 * - `cache` — clear query cache and refetch observers (ex-`invalidateAll`)
 * - `session` — refresh/clear session resolve state
 * - `request` — clear runtime request overlay
 * - `all` — cache + session + request + listeners (ex-`clear`)
 */
export type IgniterCallerClientResetScope =
  | 'cache'
  | 'session'
  | 'request'
  | 'all'

/**
 * Options for {@link IgniterCallerClient.reset}.
 */
export interface IgniterCallerClientResetOptions {
  scope: IgniterCallerClientResetScope
}
