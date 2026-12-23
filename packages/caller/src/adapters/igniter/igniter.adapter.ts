/**
 * @fileoverview Igniter.js core response adapter — unwraps `{ data, error }` envelopes.
 * @module @igniter-js/caller/adapters/igniter
 */

import { IgniterCallerError } from '../../errors/caller.error'
import type {
  IgniterCallerAdaptContext,
  IgniterCallerResponseAdapter,
} from '../../types/adapter'
import { mapHttpErrorBody } from '../../utils/response-envelope'

/**
 * Built-in adapter for Igniter.js APIs that use `{ data, error }` wire envelopes.
 *
 * - Success: exposes `body.data` as `result.data`
 * - Error: prefers domain `error.data.code`, then framework `error.code`
 * - Non-envelope bodies: passthrough via {@link mapHttpErrorBody}
 *
 * @example
 * ```ts
 * import { IgniterCaller } from '@igniter-js/caller'
 * import { IgniterCallerCoreAdapter } from '@igniter-js/caller/adapters'
 *
 * const api = IgniterCaller.create()
 *   .withSchemas(schemas)
 *   .withAdapter(IgniterCallerCoreAdapter.create())
 *   .build()
 * ```
 */
export class IgniterCallerCoreAdapter
  implements IgniterCallerResponseAdapter<'igniter-core'>
{
  /** Discriminator used by AdaptSuccess / AdaptErrorBodies. */
  readonly kind: 'igniter-core' = 'igniter-core'

  /**
   * Creates a new Igniter core response adapter.
   */
  static create(): IgniterCallerCoreAdapter {
    return new IgniterCallerCoreAdapter()
  }

  private constructor() {}

  /**
   * Unwraps Igniter success envelopes; otherwise returns the body unchanged.
   */
  adaptSuccess(body: unknown, _ctx: IgniterCallerAdaptContext): unknown {
    if (this.isEnvelope(body)) {
      return body.data
    }
    return body
  }

  /**
   * Maps Igniter error envelopes to typed {@link IgniterCallerError} instances.
   */
  adaptError(
    body: unknown,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown> {
    return this.mapErrorEnvelope(body, ctx)
  }

  private isEnvelope(
    body: unknown,
  ): body is { data: unknown; error: unknown } {
    return (
      body !== null &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      'data' in body &&
      'error' in body
    )
  }

  private mapErrorEnvelope(
    body: unknown,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown> {
    if (!this.isEnvelope(body)) {
      return mapHttpErrorBody(body, {
        status: ctx.status,
        statusText: ctx.statusText,
        message: ctx.message,
        url: ctx.url,
        method: ctx.method,
        fallbackCode: ctx.fallbackCode,
      })
    }

    const errorNode = body.error
    if (
      !errorNode ||
      typeof errorNode !== 'object' ||
      Array.isArray(errorNode)
    ) {
      return mapHttpErrorBody(body, {
        status: ctx.status,
        statusText: ctx.statusText,
        message: ctx.message,
        url: ctx.url,
        method: ctx.method,
        fallbackCode: ctx.fallbackCode,
      })
    }

    const record = errorNode as Record<string, unknown>
    const baseMessage =
      typeof record.message === 'string' && record.message.length > 0
        ? record.message
        : ctx.message || `HTTP error! status: ${ctx.status}`

    const domainError = this.mapDomainError(record, baseMessage, ctx)
    if (domainError) {
      return domainError
    }

    const frameworkError = this.mapFrameworkError(record, baseMessage, ctx)
    if (frameworkError) {
      return frameworkError
    }

    return mapHttpErrorBody(body, {
      status: ctx.status,
      statusText: ctx.statusText,
      message: ctx.message,
      url: ctx.url,
      method: ctx.method,
      fallbackCode: ctx.fallbackCode,
    })
  }

  private mapDomainError(
    errorRecord: Record<string, unknown>,
    message: string,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown> | null {
    const domain = errorRecord.data
    if (
      !domain ||
      typeof domain !== 'object' ||
      Array.isArray(domain)
    ) {
      return null
    }

    const domainRecord = domain as Record<string, unknown>
    if (
      typeof domainRecord.code !== 'string' ||
      domainRecord.code.length === 0
    ) {
      return null
    }

    const details =
      'details' in domainRecord ? domainRecord.details : domainRecord

    return new IgniterCallerError({
      code: domainRecord.code,
      operation: 'execute',
      message,
      statusCode: ctx.status,
      statusText: ctx.statusText,
      details,
      metadata: {
        method: ctx.method,
        url: ctx.url,
        frameworkCode:
          typeof errorRecord.code === 'string' ? errorRecord.code : undefined,
      },
    })
  }

  private mapFrameworkError(
    errorRecord: Record<string, unknown>,
    message: string,
    ctx: IgniterCallerAdaptContext,
  ): IgniterCallerError<string, unknown> | null {
    if (
      typeof errorRecord.code !== 'string' ||
      errorRecord.code.length === 0
    ) {
      return null
    }

    return new IgniterCallerError({
      code: errorRecord.code,
      operation: 'execute',
      message,
      statusCode: ctx.status,
      statusText: ctx.statusText,
      details: errorRecord as Record<string, unknown>,
      metadata: {
        method: ctx.method,
        url: ctx.url,
      },
    }) as IgniterCallerError<string, unknown>
  }
}
