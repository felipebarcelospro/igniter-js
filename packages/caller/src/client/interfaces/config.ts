/**
 * @fileoverview Transport type re-exports for the React client.
 *
 * Prefer importing from `./session` for new code. This module keeps
 * `IgniterCallerClientQuery` and related names stable for hook option types.
 */

export type {
  IgniterCallerClientHeaders,
  IgniterCallerClientCookies,
  IgniterCallerClientQuery,
  IgniterCallerClientCredentials,
  IgniterCallerClientTransport,
} from './session'
