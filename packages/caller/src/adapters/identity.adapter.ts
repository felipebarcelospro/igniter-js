/**
 * @fileoverview Identity (no-op) response adapter — preserves wire shapes.
 * @module @igniter-js/caller/adapters
 */

import { IgniterCallerError } from '../errors/caller.error'
import type {
  IgniterCallerAdaptContext,
  IgniterCallerResponseAdapter,
} from '../types/adapter'
import { mapHttpErrorBody } from '../utils/response-envelope'

/**
 * Default response adapter: leave success/error bodies as the OpenAPI wire shape.
 */
export class IgniterCallerIdentityAdapter
  implements IgniterCallerResponseAdapter<'identity'>
{
  /** Discriminator used by AdaptSuccess / AdaptErrorBodies. */
  readonly kind: 'identity' = 'identity'

  /**
   * Creates a new identity response adapter.
   */
  static create(): IgniterCallerIdentityAdapter {
    return new IgniterCallerIdentityAdapter()
  }

  private constructor() {}

  /**
   * Returns the success body unchanged.
   */
  adaptSuccess(body: unknown, _ctx: IgniterCallerAdaptContext): unknown {
    return body
  }

  /**
   * Maps error bodies with the default flat `code` / HTTP_ERROR rules.
   */
  adaptError(
    body: unknown,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown> {
    return mapHttpErrorBody(body, {
      status: ctx.status,
      statusText: ctx.statusText,
      message: ctx.message,
      url: ctx.url,
      method: ctx.method,
      fallbackCode: ctx.fallbackCode,
    })
  }
}
