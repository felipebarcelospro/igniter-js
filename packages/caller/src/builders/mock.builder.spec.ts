/**
 * Tests for IgniterCallerMockBuilder — registry, types, and immutability.
 */

import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { IgniterCallerMock } from './mock.builder'
import { IgniterCallerSchema } from './schema.builder'
import { IgniterCallerMockManager } from '../core/mock'

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const NotFoundSchema = z.object({
  code: z.literal('USER_NOT_FOUND'),
  details: z.object({ id: z.string() }),
})

const rawSchemas = {
  '/me': {
    GET: {
      responses: {
        200: UserSchema,
      },
    },
  },
  '/users/:id': {
    GET: {
      responses: {
        200: UserSchema,
        404: NotFoundSchema,
      },
    },
    DELETE: {
      responses: {
        204: z.void(),
      },
    },
  },
} as const

const builtSchemas = IgniterCallerSchema.create()
  .schema('User', UserSchema)
  .schema('NotFound', NotFoundSchema)
  .path('/me', (path) =>
    path.get({ responses: { 200: path.ref('User').schema } }),
  )
  .path('/users/:id', (path) =>
    path
      .get({
        responses: {
          200: path.ref('User').schema,
          404: path.ref('NotFound').schema,
        },
      })
      .delete({ responses: { 204: z.void() } }),
  )
  .build()

describe('IgniterCallerMockBuilder — runtime', () => {
  it('builds a mock manager with static handlers', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(rawSchemas)
      .mock('/me', {
        GET: { response: { id: 'user_1', name: 'Ada' } },
      })
      .build()

    expect(mock).toBeInstanceOf(IgniterCallerMockManager)
    const resolved = mock.resolve('/me', 'GET')
    expect(resolved).not.toBeNull()
    expect(resolved?.path).toBe('/me')
  })

  it('accepts function handlers with request context', async () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(rawSchemas)
      .mock('/users/:id', {
        GET: (request) => ({
          status: 200,
          response: { id: request.params.id, name: 'From mock' },
        }),
      })
      .build()

    const resolved = mock.resolve('/users/42', 'GET')
    expect(resolved).not.toBeNull()
    expect(resolved?.params).toEqual({ id: '42' })

    const handler = resolved!.handler
    const result =
      typeof handler === 'function'
        ? await handler({
            method: 'GET',
            path: '/users/:id',
            url: 'https://api.test/users/42',
            safeUrl: 'https://api.test/users/42',
            headers: {},
            query: {},
            params: { id: '42' },
          } as any)
        : handler

    expect(result).toMatchObject({
      status: 200,
      response: { id: '42', name: 'From mock' },
    })
  })

  it('merges handlers when mock() is called twice on the same path', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(rawSchemas)
      .mock('/users/:id', {
        GET: { response: { id: '1', name: 'A' }, status: 200 },
      })
      .mock('/users/:id', {
        DELETE: { status: 204, response: undefined },
      })
      .build()

    expect(mock.resolve('/users/1', 'GET')).not.toBeNull()
    expect(mock.resolve('/users/1', 'DELETE')).not.toBeNull()
  })

  it('accepts IgniterCallerSchema.build() output via withSchemas', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(builtSchemas)
      .mock('/me', {
        GET: { response: { id: 'built', name: 'Schema' } },
      })
      .build()

    expect(mock.resolve('/me', 'GET')).not.toBeNull()
  })

  it('returns immutable builder instances from mock()', () => {
    const base = IgniterCallerMock.create().withSchemas(rawSchemas)
    const withMe = base.mock('/me', {
      GET: { response: { id: '1', name: 'A' } },
    })

    const withBoth = withMe.mock('/users/:id', {
      GET: { response: { id: '2', name: 'B' } },
    })

    const builtBase = base.build()
    const builtBoth = withBoth.build()

    expect(builtBase.resolve('/me', 'GET')).toBeNull()
    expect(builtBoth.resolve('/me', 'GET')).not.toBeNull()
    expect(builtBoth.resolve('/users/x', 'GET')).not.toBeNull()
  })
})

describe('IgniterCallerMockBuilder — type inference', () => {
  it('narrows mock paths from raw schema map', () => {
    const mockBuilder = IgniterCallerMock.create().withSchemas(rawSchemas)
    type MockPath = Parameters<typeof mockBuilder.mock>[0]

    expectTypeOf<MockPath>().toEqualTypeOf<'/me' | '/users/:id'>()
  })

  it('narrows mock paths from IgniterCallerSchema.build() result', () => {
    const mockBuilder = IgniterCallerMock.create().withSchemas(builtSchemas)
    type MockPath = Parameters<typeof mockBuilder.mock>[0]

    expectTypeOf<MockPath>().toEqualTypeOf<'/me' | '/users/:id'>()
  })

  it('types GET handler response from schema', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(rawSchemas)
      .mock('/me', {
        GET: {
          status: 200,
          response: { id: 'typed', name: 'User' },
        },
      })

    expectTypeOf(mock.mock).toBeCallableWith('/me', {
      GET: { response: { id: 'x', name: 'y' }, status: 200 },
    })
  })

  it('types 404 error response body with code literal', () => {
    const mock = IgniterCallerMock.create()
      .withSchemas(rawSchemas)
      .mock('/users/:id', {
        GET: () => ({
          status: 404,
          response: {
            code: 'USER_NOT_FOUND' as const,
            details: { id: 'missing' },
          },
        }),
      })

    expectTypeOf(mock.mock).toBeCallableWith('/users/:id', {
      GET: expect.any(Function) as any,
    })
  })
})
