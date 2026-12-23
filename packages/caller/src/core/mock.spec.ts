import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { IgniterCallerMockManager } from './mock'

const UserSchema = z.object({ id: z.string(), name: z.string() })

const schemas = {
  '/users/:id': {
    GET: {
      responses: { 200: UserSchema },
    },
    PUT: {
      request: z.object({ name: z.string() }),
      responses: { 200: UserSchema },
    },
  },
  '/users': {
    GET: {
      responses: { 200: z.array(UserSchema) },
    },
  },
} as const

describe('IgniterCallerMockManager', () => {
  const getHandler = () => ({ response: { id: '1', name: 'Ada' } })
  const listHandler = () => ({ response: [{ id: '1', name: 'Ada' }] })

  it('resolves a direct registry key with :param in the path', () => {
    const registry = {
      '/users/:id': {
        GET: getHandler,
      },
    }

    const manager = new IgniterCallerMockManager(registry as any)
    const resolved = manager.resolve('/users/:id', 'GET')

    expect(resolved).not.toBeNull()
    expect(resolved?.path).toBe('/users/:id')
    expect(resolved?.method).toBe('GET')
    expect(resolved?.params).toEqual({})
    expect(resolved?.handler).toBe(getHandler)
  })

  it('resolves parameterized paths by matching actual request paths', () => {
    const registry = {
      '/users/:id': {
        GET: getHandler,
        PUT: getHandler,
      },
    }

    const manager = new IgniterCallerMockManager(registry as any)
    const resolved = manager.resolve('/users/42', 'GET')

    expect(resolved).not.toBeNull()
    expect(resolved?.path).toBe('/users/:id')
    expect(resolved?.method).toBe('GET')
    expect(resolved?.params).toEqual({ id: '42' })
  })

  it('returns null when no handler matches the path', () => {
    const registry = {
      '/users': { GET: listHandler },
    }

    const manager = new IgniterCallerMockManager(registry as any)
    expect(manager.resolve('/posts/1', 'GET')).toBeNull()
  })

  it('returns null when path matches but method is missing', () => {
    const registry = {
      '/users/:id': { GET: getHandler },
    }

    const manager = new IgniterCallerMockManager(registry as any)
    expect(manager.resolve('/users/1', 'DELETE')).toBeNull()
  })

  it('returns null for an empty registry', () => {
    const manager = new IgniterCallerMockManager({})
    expect(manager.resolve('/users', 'GET')).toBeNull()
  })

  it('prefers exact path match before parameterized scan', () => {
    const exactHandler = () => ({ response: { id: 'exact', name: 'Exact' } })
    const paramHandler = () => ({ response: { id: 'param', name: 'Param' } })

    const registry = {
      '/users/42': { GET: exactHandler },
      '/users/:id': { GET: paramHandler },
    }

    const manager = new IgniterCallerMockManager(registry as any)
    const resolved = manager.resolve('/users/42', 'GET')

    expect(resolved?.handler).toBe(exactHandler)
    expect(resolved?.params).toEqual({})
  })

  it('types resolved handler params from schema path', () => {
    type Resolved = ReturnType<
      IgniterCallerMockManager<typeof schemas>['resolve']
    >
    expectTypeOf<NonNullable<Resolved>['params']>().toEqualTypeOf<
      Record<string, string>
    >()
    expectTypeOf<NonNullable<Resolved>['path']>().toEqualTypeOf<
      '/users' | '/users/:id'
    >()
  })
})
