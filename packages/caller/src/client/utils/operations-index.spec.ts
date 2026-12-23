import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import type { IgniterCallerSchemaMap } from '../../types/schemas'
import { IgniterCallerClientOperationsIndexManager } from './operations-index'

const UserSchema = z.object({ id: z.string() })

const schemas: IgniterCallerSchemaMap = {
  '/users': {
    GET: {
      operationId: 'listUsers',
      tags: ['User Accounts'],
      responses: { 200: z.array(UserSchema) },
    },
    POST: {
      operationId: 'createUser',
      responses: { 201: UserSchema },
    },
  },
  '/users/:id': {
    GET: {
      operationId: 'getUser',
      doc: 'Fetch a user by id',
      responses: { 200: UserSchema },
    },
    DELETE: {
      operationId: 'deleteUser',
      responses: { 204: z.void() },
    },
    OPTIONS: {
      operationId: 'userOptions',
      responses: { 204: z.void() },
    },
  },
  '/health': {
    GET: {
      responses: { 200: z.object({ ok: z.boolean() }) },
    },
  },
}

describe('IgniterCallerClientOperationsIndexManager', () => {
  describe('build', () => {
    it('indexes operations by resource and operationId', () => {
      const index = IgniterCallerClientOperationsIndexManager.build(schemas)

      expect(index.userAccounts.listUsers).toEqual({
        resource: 'userAccounts',
        operationId: 'listUsers',
        method: 'GET',
        path: '/users',
        kind: 'query',
        tags: ['User Accounts'],
      })

      expect(index.users.getUser).toEqual({
        resource: 'users',
        operationId: 'getUser',
        method: 'GET',
        path: '/users/:id',
        kind: 'query',
        doc: 'Fetch a user by id',
      })
    })

    it('skips endpoints without operationId', () => {
      const index = IgniterCallerClientOperationsIndexManager.build(schemas)

      expect(index.health).toBeUndefined()
    })

    it('throws on duplicate resource and operationId pairs', () => {
      const duplicateSchemas: IgniterCallerSchemaMap = {
        '/users': {
          GET: {
            operationId: 'listUsers',
            tags: ['Users'],
            responses: { 200: z.array(UserSchema) },
          },
        },
        '/accounts': {
          GET: {
            operationId: 'listUsers',
            tags: ['Users'],
            responses: { 200: z.array(UserSchema) },
          },
        },
      }

      expect(() =>
        IgniterCallerClientOperationsIndexManager.build(duplicateSchemas),
      ).toThrow('Duplicate operation "listUsers" for resource "users"')
    })
  })

  describe('isQueryMethod', () => {
    it('returns true for GET, HEAD, and OPTIONS', () => {
      expect(IgniterCallerClientOperationsIndexManager.isQueryMethod('GET')).toBe(
        true,
      )
      expect(IgniterCallerClientOperationsIndexManager.isQueryMethod('head')).toBe(
        true,
      )
      expect(
        IgniterCallerClientOperationsIndexManager.isQueryMethod('OPTIONS'),
      ).toBe(true)
    })
  })

  describe('isMutationMethod', () => {
    it('returns true for POST, PUT, PATCH, and DELETE', () => {
      expect(
        IgniterCallerClientOperationsIndexManager.isMutationMethod('POST'),
      ).toBe(true)
      expect(
        IgniterCallerClientOperationsIndexManager.isMutationMethod('put'),
      ).toBe(true)
      expect(
        IgniterCallerClientOperationsIndexManager.isMutationMethod('PATCH'),
      ).toBe(true)
      expect(
        IgniterCallerClientOperationsIndexManager.isMutationMethod('DELETE'),
      ).toBe(true)
    })
  })
})
