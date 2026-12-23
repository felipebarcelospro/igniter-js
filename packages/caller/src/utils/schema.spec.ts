import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { IgniterCallerSchemaUtils } from './schema'
import type { IgniterCallerSchemaMap } from '../types/schemas'

const UserSchema = z.object({ id: z.string() })

const schemas: IgniterCallerSchemaMap = {
  '/users': {
    GET: {
      query: z.object({ page: z.number().optional() }),
      responses: {
        200: z.array(UserSchema),
      },
    },
    POST: {
      body: z.object({ name: z.string().min(2) }),
      request: z.object({ name: z.string(), ignored: z.string() }),
      responses: {
        201: UserSchema,
      },
    },
    OPTIONS: {
      responses: {
        204: z.void(),
      },
    },
  },
  '/users/:id': {
    GET: {
      headers: z.object({ Authorization: z.string() }),
      responses: {
        200: UserSchema,
      },
    },
  },
}

describe('IgniterCallerSchemaUtils', () => {
  describe('matchPath', () => {
    it('matches exact paths', () => {
      expect(IgniterCallerSchemaUtils.matchPath('/users', '/users')).toEqual({
        matched: true,
        params: {},
      })
    })

    it('matches path parameters', () => {
      const match = IgniterCallerSchemaUtils.matchPath('/users/123', '/users/:id')
      expect(match).toEqual({ matched: true, params: { id: '123' } })
    })

    it('returns unmatched for non-matching paths', () => {
      expect(
        IgniterCallerSchemaUtils.matchPath('/posts/1', '/users/:id'),
      ).toEqual({ matched: false })
    })

    it('extracts multiple path parameters', () => {
      const match = IgniterCallerSchemaUtils.matchPath(
        '/orgs/acme/users/7',
        '/orgs/:org/users/:userId',
      )
      expect(match).toEqual({
        matched: true,
        params: { org: 'acme', userId: '7' },
      })
    })
  })

  describe('findSchema', () => {
    it('finds schemas by exact path', () => {
      const exact = IgniterCallerSchemaUtils.findSchema(schemas, '/users', 'GET')
      expect(exact.schema).toBeDefined()
      expect(exact.params).toEqual({})
    })

    it('finds schemas by parameterized path', () => {
      const param = IgniterCallerSchemaUtils.findSchema(
        schemas,
        '/users/42',
        'GET',
      )
      expect(param.schema).toBeDefined()
      expect(param.params).toEqual({ id: '42' })
    })

    it('finds schemas from absolute URLs with query strings using relative keys', () => {
      const found = IgniterCallerSchemaUtils.findSchema(
        schemas,
        'https://api.test/users/99?page=2',
        'GET',
      )
      expect(found.schema).toBeDefined()
      expect(found.params).toEqual({ id: '99' })
    })

    it('finds OPTIONS method schemas', () => {
      const found = IgniterCallerSchemaUtils.findSchema(
        schemas,
        '/users',
        'OPTIONS',
      )
      expect(found.schema).toBeDefined()
      expect(found.schema?.responses?.[204]).toBeDefined()
    })

    it('returns undefined schema when path or method is unknown', () => {
      expect(
        IgniterCallerSchemaUtils.findSchema(schemas, '/unknown', 'GET').schema,
      ).toBeUndefined()
      expect(
        IgniterCallerSchemaUtils.findSchema(schemas, '/users', 'DELETE').schema,
      ).toBeUndefined()
      expect(
        IgniterCallerSchemaUtils.findSchema(undefined, '/users', 'GET').schema,
      ).toBeUndefined()
    })
  })

  describe('resolveBodySchema', () => {
    it('prefers body over request', () => {
      const endpoint = schemas['/users']?.POST
      const resolved = IgniterCallerSchemaUtils.resolveBodySchema(endpoint)
      expect(resolved).toBe(endpoint?.body)
    })

    it('falls back to request when body is absent', () => {
      const endpoint = {
        request: z.object({ title: z.string() }),
        responses: { 200: UserSchema },
      }
      expect(IgniterCallerSchemaUtils.resolveBodySchema(endpoint)).toBe(
        endpoint.request,
      )
    })

    it('returns undefined for missing endpoint', () => {
      expect(IgniterCallerSchemaUtils.resolveBodySchema(undefined)).toBeUndefined()
    })
  })

  describe('validateRequest', () => {
    it('validates in strict mode', async () => {
      const requestSchema = z.object({ name: z.string().min(2) })

      await expect(
        IgniterCallerSchemaUtils.validateRequest(
          { name: 'a' },
          requestSchema,
          { mode: 'strict' },
          { url: '/users', method: 'POST' },
        ),
      ).rejects.toMatchObject({
        code: 'IGNITER_CALLER_REQUEST_VALIDATION_FAILED',
      })
    })

    it('soft mode returns raw data and calls onValidationError', async () => {
      const requestSchema = z.object({ name: z.string().min(2) })
      const onValidationError = vi.fn()
      const raw = { name: 'a' }

      const result = await IgniterCallerSchemaUtils.validateRequest(
        raw,
        requestSchema,
        { mode: 'soft', onValidationError },
        { url: '/users', method: 'POST' },
      )

      expect(result).toEqual(raw)
      expect(onValidationError).toHaveBeenCalled()
    })

    it('off mode skips validation', async () => {
      const requestSchema = z.object({ name: z.string().min(2) })
      const raw = { name: 'a' }

      const result = await IgniterCallerSchemaUtils.validateRequest(
        raw,
        requestSchema,
        { mode: 'off' },
        { url: '/users', method: 'POST' },
      )

      expect(result).toEqual(raw)
    })

    it('passthrough when schema has no ~standard.validate', async () => {
      const result = await IgniterCallerSchemaUtils.validateRequest(
        { ok: true },
        {} as any,
        { mode: 'strict' },
        { url: '/x', method: 'POST' },
      )
      expect(result).toEqual({ ok: true })
    })
  })

  describe('validateQuery', () => {
    it('validates in strict mode with validationType metadata', async () => {
      const querySchema = z.object({ page: z.number() })

      await expect(
        IgniterCallerSchemaUtils.validateQuery(
          { page: '1' },
          querySchema,
          { mode: 'strict' },
          { url: '/users', method: 'GET' },
        ),
      ).rejects.toMatchObject({
        code: 'IGNITER_CALLER_REQUEST_VALIDATION_FAILED',
        metadata: { validationType: 'query' },
      })
    })

    it('soft mode returns raw query', async () => {
      const querySchema = z.object({ page: z.number() })
      const raw = { page: '1' }

      const result = await IgniterCallerSchemaUtils.validateQuery(
        raw,
        querySchema,
        { mode: 'soft' },
        { url: '/users', method: 'GET' },
      )

      expect(result).toEqual(raw)
    })

    it('off mode skips validation', async () => {
      const querySchema = z.object({ page: z.number() })
      const raw = { page: 'nope' }

      const result = await IgniterCallerSchemaUtils.validateQuery(
        raw,
        querySchema,
        { mode: 'off' },
        { url: '/users', method: 'GET' },
      )

      expect(result).toEqual(raw)
    })
  })

  describe('validateResponse', () => {
    it('validates in strict mode', async () => {
      const responseSchema = z.object({ id: z.string().uuid() })

      await expect(
        IgniterCallerSchemaUtils.validateResponse(
          { id: 'not-a-uuid' },
          responseSchema,
          200,
          { mode: 'strict' },
          { url: '/users', method: 'GET' },
        ),
      ).rejects.toMatchObject({
        code: 'IGNITER_CALLER_RESPONSE_VALIDATION_FAILED',
      })
    })

    it('soft mode returns raw data', async () => {
      const responseSchema = z.object({ id: z.string().uuid() })
      const raw = { id: 'not-a-uuid' }

      const result = await IgniterCallerSchemaUtils.validateResponse(
        raw,
        responseSchema,
        200,
        { mode: 'soft' },
        { url: '/users', method: 'GET' },
      )

      expect(result).toEqual(raw)
    })

    it('off mode skips validation', async () => {
      const responseSchema = z.object({ id: z.string().uuid() })
      const raw = { id: 'not-a-uuid' }

      const result = await IgniterCallerSchemaUtils.validateResponse(
        raw,
        responseSchema,
        200,
        { mode: 'off' },
        { url: '/users', method: 'GET' },
      )

      expect(result).toEqual(raw)
    })
  })
})
