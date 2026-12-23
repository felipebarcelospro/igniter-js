import { describe, expect, it } from 'vitest'
import { IgniterCallerError } from '../errors/caller.error'
import {
  callerFailure,
  callerSuccess,
  mapHttpErrorBody,
  parseErrorResponseBody,
} from './response-envelope'

describe('response envelope helpers', () => {
  describe('callerSuccess', () => {
    it('builds success envelope with default status 200', () => {
      const ok = callerSuccess({ id: '1' })
      expect(ok).toEqual({
        ok: true,
        data: { id: '1' },
        status: 200,
        headers: undefined,
      })
      expect(ok.error).toBeUndefined()
    })

    it('accepts custom status and headers', () => {
      const headers = new Headers({ 'x-test': '1' })
      const ok = callerSuccess({ id: '1' }, 201, headers)
      expect(ok).toEqual({
        ok: true,
        data: { id: '1' },
        status: 201,
        headers,
      })
    })
  })

  describe('callerFailure', () => {
    it('builds failure envelope with error status from error object', () => {
      const err = callerFailure(
        new IgniterCallerError({
          code: 'IGNITER_CALLER_TIMEOUT',
          operation: 'execute',
          message: 'timeout',
          statusCode: 408,
        }),
      )
      expect(err.ok).toBe(false)
      expect(err.error.code).toBe('IGNITER_CALLER_TIMEOUT')
      expect(err.status).toBe(408)
      expect(err.data).toBeUndefined()
    })

    it('allows overriding status and attaching headers', () => {
      const headers = new Headers({ 'x-error': 'true' })
      const err = callerFailure(
        new IgniterCallerError({
          code: 'IGNITER_CALLER_HTTP_ERROR',
          operation: 'execute',
          message: 'bad',
        }),
        502,
        headers,
      )
      expect(err.status).toBe(502)
      expect(err.headers).toBe(headers)
    })

    it('defaults status to 500 when error has no statusCode', () => {
      const err = callerFailure(
        new IgniterCallerError({
          code: 'IGNITER_CALLER_UNKNOWN_ERROR',
          operation: 'execute',
          message: 'unknown',
        }),
      )
      expect(err.status).toBe(500)
    })
  })

  describe('mapHttpErrorBody', () => {
    it('maps domain error bodies with string code and details field', () => {
      const error = mapHttpErrorBody(
        {
          code: 'PROJECT_NOT_FOUND',
          message: 'missing',
          details: { projectId: 'p1' },
        },
        {
          status: 404,
          statusText: 'Not Found',
          method: 'GET',
          url: '/projects/1',
        },
      )

      expect(error.code).toBe('PROJECT_NOT_FOUND')
      expect(error.message).toBe('missing')
      expect(error.details).toEqual({ projectId: 'p1' })
      expect(error.statusCode).toBe(404)
      expect(error.statusText).toBe('Not Found')
      expect(error.metadata).toMatchObject({
        method: 'GET',
        url: '/projects/1',
      })
    })

    it('uses body as details when code is present but details field is absent', () => {
      const body = { code: 'CUSTOM', message: 'oops', extra: true }
      const error = mapHttpErrorBody(body, { status: 400 })
      expect(error.code).toBe('CUSTOM')
      expect(error.details).toEqual(body)
    })

    it('falls back to IGNITER_CALLER_HTTP_ERROR for objects without code', () => {
      const body = { message: 'bad request', field: 'email' }
      const error = mapHttpErrorBody(body, { status: 400 })
      expect(error.code).toBe('IGNITER_CALLER_HTTP_ERROR')
      expect(error.details).toEqual(body)
    })

    it('uses string body as message when provided', () => {
      const error = mapHttpErrorBody('plain text error', { status: 500 })
      expect(error.code).toBe('IGNITER_CALLER_HTTP_ERROR')
      expect(error.message).toBe('plain text error')
      expect(error.details).toBe('plain text error')
    })

    it('treats empty code as fallback HTTP error', () => {
      const error = mapHttpErrorBody({ code: '', message: 'nope' }, { status: 422 })
      expect(error.code).toBe('IGNITER_CALLER_HTTP_ERROR')
    })

    it('treats array bodies as generic HTTP errors', () => {
      const error = mapHttpErrorBody(['a', 'b'], { status: 400 })
      expect(error.code).toBe('IGNITER_CALLER_HTTP_ERROR')
      expect(error.details).toEqual(['a', 'b'])
    })

    it('supports custom fallback codes', () => {
      const error = mapHttpErrorBody(
        { message: 'nope' },
        { status: 500, fallbackCode: 'IGNITER_CALLER_MOCK_HTTP_ERROR' },
      )
      expect(error.code).toBe('IGNITER_CALLER_MOCK_HTTP_ERROR')
    })

    it('uses body message when code is present even if options.message is set', () => {
      const error = mapHttpErrorBody(
        { code: 'X', message: 'from body' },
        { status: 400, message: 'override' },
      )
      expect(error.message).toBe('from body')
    })

    it('uses options.message for non-domain error bodies', () => {
      const error = mapHttpErrorBody(
        { field: 'email' },
        { status: 400, message: 'override' },
      )
      expect(error.message).toBe('override')
    })

    it('narrows by error.code at runtime', () => {
      const error = mapHttpErrorBody(
        {
          code: 'PROJECT_NOT_FOUND',
          message: 'missing',
          details: { projectId: 'abc' },
        },
        { status: 404 },
      )

      expect(error.code).toBe('PROJECT_NOT_FOUND')
      if (error.code === 'PROJECT_NOT_FOUND') {
        expect((error.details as { projectId: string }).projectId).toBe('abc')
      }
    })
  })

  describe('parseErrorResponseBody', () => {
    it('parses JSON bodies', async () => {
      const response = new Response(JSON.stringify({ code: 'X' }), {
        status: 400,
      })
      await expect(parseErrorResponseBody(response)).resolves.toEqual({
        code: 'X',
      })
    })

    it('returns text when not JSON', async () => {
      const response = new Response('plain failure', { status: 500 })
      await expect(parseErrorResponseBody(response)).resolves.toBe(
        'plain failure',
      )
    })

    it('returns undefined for empty bodies', async () => {
      const response = new Response('', { status: 404 })
      await expect(parseErrorResponseBody(response)).resolves.toBeUndefined()
    })
  })
})
