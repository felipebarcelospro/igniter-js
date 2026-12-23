import type { IgniterCallerClientTransport } from '../interfaces/session'

/**
 * Holds the runtime request transport overlay (`api.request`).
 *
 * Merged after session transport and before per-call options.
 */
export class IgniterCallerClientRequestManager {
  private state: IgniterCallerClientTransport = {}

  /**
   * Returns a shallow copy of the current overlay.
   */
  getAll(): IgniterCallerClientTransport {
    return {
      ...this.state,
      headers: this.state.headers ? { ...this.state.headers } : undefined,
      cookies: this.state.cookies ? { ...this.state.cookies } : undefined,
      query: this.state.query ? { ...this.state.query } : undefined,
    }
  }

  /**
   * Merges a partial transport overlay.
   *
   * @param patch - Partial headers/cookies/query/credentials.
   */
  set(patch: IgniterCallerClientTransport): void {
    this.state = {
      ...this.state,
      ...patch,
      headers: {
        ...(this.state.headers || {}),
        ...(patch.headers || {}),
      },
      cookies: {
        ...(this.state.cookies || {}),
        ...(patch.cookies || {}),
      },
      query: {
        ...(this.state.query || {}),
        ...(patch.query || {}),
      },
      credentials: patch.credentials ?? this.state.credentials,
    }
  }

  /**
   * Clears the entire request overlay.
   */
  reset(): void {
    this.state = {}
  }

  /**
   * Merges session transport with this overlay (overlay wins).
   *
   * @param session - Transport from session resolve.
   */
  mergeWithSession(
    session: IgniterCallerClientTransport,
  ): IgniterCallerClientTransport {
    return {
      headers: {
        ...(session.headers || {}),
        ...(this.state.headers || {}),
      },
      cookies: {
        ...(session.cookies || {}),
        ...(this.state.cookies || {}),
      },
      query: {
        ...(session.query || {}),
        ...(this.state.query || {}),
      },
      credentials: this.state.credentials ?? session.credentials,
    }
  }
}
