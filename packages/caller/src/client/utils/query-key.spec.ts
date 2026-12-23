import { describe, expect, it } from 'vitest'

import { IgniterCallerClientQueryKeyManager } from './query-key'

describe('IgniterCallerClientQueryKeyManager', () => {
  describe('build', () => {
    it('builds keys in method::path::stableJSON format', () => {
      const key = IgniterCallerClientQueryKeyManager.build({
        method: 'get',
        path: '/users',
      })

      expect(key).toBe('GET::/users::{"params":{},"query":{}}')
    })

    it('includes params and query in stable order', () => {
      const key = IgniterCallerClientQueryKeyManager.build({
        method: 'GET',
        path: '/users/:id',
        params: { id: '1' },
        query: { page: 2, active: true },
      })

      expect(key).toBe(
        'GET::/users/:id::{"params":{"id":"1"},"query":{"active":true,"page":2}}',
      )
    })

    it('includes optional resource and operationId fields', () => {
      const key = IgniterCallerClientQueryKeyManager.build({
        method: 'POST',
        path: '/users',
        resource: 'users',
        operationId: 'createUser',
      })

      expect(key).toBe(
        'POST::/users::{"operationId":"createUser","params":{},"query":{},"resource":"users"}',
      )
    })
  })

  describe('buildPrefix', () => {
    it('returns method and path when no scope fields are provided', () => {
      expect(
        IgniterCallerClientQueryKeyManager.buildPrefix({
          method: 'get',
          path: '/users',
        }),
      ).toBe('GET::/users')
    })

    it('appends scoped stable JSON when resource or operationId are provided', () => {
      expect(
        IgniterCallerClientQueryKeyManager.buildPrefix({
          method: 'GET',
          path: '/users',
          resource: 'users',
          operationId: 'listUsers',
        }),
      ).toBe('GET::/users::{"operationId":"listUsers","resource":"users"}')
    })
  })
})
