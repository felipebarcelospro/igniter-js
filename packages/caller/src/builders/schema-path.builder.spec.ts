/**
 * Tests for IgniterCallerSchemaPathBuilder — methods, ref helpers, and types.
 */

import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { IgniterCallerSchema } from './schema.builder'
import { IgniterCallerError } from '../errors/caller.error'

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const UpdateSchema = z.object({
  name: z.string().optional(),
})

describe('IgniterCallerSchemaPathBuilder — runtime', () => {
  it('stores query, headers, body, meta, doc, tags, operationId, and OPTIONS', () => {
    const schemas = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .path('/items', (path) =>
        path
          .get({
            query: z.object({ q: z.string().optional() }),
            headers: z.object({ Authorization: z.string() }),
            responses: { 200: path.ref('User').array() },
            meta: { staleTime: 1_000, timeoutMs: 2_000 },
            doc: 'List items',
            tags: ['items'],
            operationId: 'listItems',
          })
          .options({
            responses: { 204: z.void() },
          }),
      )
      .build()

    const get = schemas.get.endpoint('/items', 'GET')
    expect(get?.query).toBeDefined()
    expect(get?.headers).toBeDefined()
    expect(get?.meta).toEqual({ staleTime: 1_000, timeoutMs: 2_000 })
    expect(get?.doc).toBe('List items')
    expect(get?.tags).toEqual(['items'])
    expect(get?.operationId).toBe('listItems')
    expect(schemas.get.endpoint('/items', 'OPTIONS')).toBeDefined()
  })

  it('supports all HTTP method builders on one path', () => {
    const schemas = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .path('/resource', (path) =>
        path
          .get({ responses: { 200: path.ref('User').schema } })
          .post({
            body: z.object({ name: z.string() }),
            responses: { 201: path.ref('User').schema },
          })
          .put({
            body: z.object({ name: z.string() }),
            responses: { 200: path.ref('User').schema },
          })
          .patch({
            body: UpdateSchema,
            responses: { 200: path.ref('User').schema },
          })
          .delete({ responses: { 204: z.void() } })
          .head({ responses: { 200: z.void() } })
          .options({ responses: { 204: z.void() } }),
      )
      .build()

    expect(schemas.get.endpoint('/resource', 'GET')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'POST')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'PUT')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'PATCH')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'DELETE')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'HEAD')).toBeDefined()
    expect(schemas.get.endpoint('/resource', 'OPTIONS')).toBeDefined()
  })

  it('supports ref nullable, optional, array, and record wrappers', () => {
    const schemas = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .path('/wrap', (path) =>
        path.get({
          responses: {
            200: path.ref('User').nullable(),
            201: path.ref('User').optional(),
            202: path.ref('User').array(),
            203: path.ref('User').record(),
          },
        }),
      )
      .build()

    expect(schemas.get.response('/wrap', 'GET', 200)).toBeDefined()
    expect(schemas.get.response('/wrap', 'GET', 201)).toBeDefined()
    expect(schemas.get.response('/wrap', 'GET', 202)).toBeDefined()
    expect(schemas.get.response('/wrap', 'GET', 203)).toBeDefined()
  })

  it('prefers body over request when both are provided', () => {
    const bodySchema = z.object({ from: z.literal('body') })
    const requestSchema = z.object({ from: z.literal('request') })

    const schemas = IgniterCallerSchema.create()
      .path('/dual', (path) =>
        path.post({
          body: bodySchema,
          request: requestSchema as unknown as typeof bodySchema,
          responses: { 200: UserSchema },
        }),
      )
      .build()

    expect(schemas.get.body('/dual', 'POST')).toBe(bodySchema)
    expect(schemas.get.endpoint('/dual', 'POST')?.body).toBe(bodySchema)
  })

  it('accepts request-only legacy endpoints', () => {
    const requestSchema = z.object({ legacy: z.boolean() })

    const schemas = IgniterCallerSchema.create()
      .path('/legacy', (path) =>
        path.post({
          request: requestSchema,
          responses: { 200: UserSchema },
        }),
      )
      .build()

    expect(schemas.get.body('/legacy', 'POST')).toBe(requestSchema)
    expect(schemas.get.request('/legacy', 'POST')).toBe(requestSchema)
  })

  it('throws IGNITER_CALLER_SCHEMA_DUPLICATE on duplicate methods within a path builder', () => {
    expect(() =>
      IgniterCallerSchema.create().path('/users', (path) =>
        path
          .get({ responses: { 200: UserSchema } })
          .get({ responses: { 200: UserSchema } }),
      ),
    ).toThrowError(/already defined/i)

    try {
      IgniterCallerSchema.create().path('/users', (path) =>
        path
          .post({ responses: { 201: UserSchema } })
          .post({ responses: { 201: UserSchema } }),
      )
    } catch (error) {
      expect(IgniterCallerError.is(error)).toBe(true)
      expect((error as IgniterCallerError).code).toBe(
        'IGNITER_CALLER_SCHEMA_DUPLICATE',
      )
    }
  })

  it('returns immutable path builder instances from method chaining', () => {
    const registry = IgniterCallerSchema.create().schema('User', UserSchema)
    const first = registry.path('/a', (path) =>
      path.get({ responses: { 200: UserSchema } }),
    )

    const second = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .path('/b', (path) => path.get({ responses: { 200: UserSchema } }))

    expect(() => second).not.toThrow()

    const built = first.build()
    expect(built.get.path('/a')).toBeDefined()
    expect((built.get.path as (p: string) => unknown)('/b')).toBeUndefined()
  })
})

describe('IgniterCallerSchemaPathBuilder — type inference', () => {
  const schemas = IgniterCallerSchema.create()
    .schema('User', UserSchema)
    .path('/users/:id', (path) =>
      path
        .get({
          query: z.object({ expand: z.string().optional() }),
          headers: z.object({ 'X-Api-Key': z.string() }),
          responses: {
            200: path.ref('User').schema,
            404: z.object({
              code: z.literal('NOT_FOUND'),
              id: z.string(),
            }),
          },
        })
        .put({
          body: z.object({ name: z.string() }),
          responses: { 200: path.ref('User').schema },
        })
        .patch({
          body: UpdateSchema,
          responses: { 200: path.ref('User').schema },
        })
        .delete({
          responses: {
            204: z.void(),
            500: z.object({ code: z.literal('SERVER_ERROR') }),
          },
        })
        .head({
          responses: { 200: z.void() },
        })
        .options({
          responses: { 204: z.void() },
        }),
    )
    .build()

  it('infers body, query, headers, and params via $Infer', () => {
    type Body = ReturnType<typeof schemas.$Infer.Body<'/users/:id', 'PUT'>>
    type Query = ReturnType<typeof schemas.$Infer.Query<'/users/:id', 'GET'>>
    type Headers = ReturnType<
      typeof schemas.$Infer.Endpoint<'/users/:id', 'GET'>
    >['headers']
    type Params = ReturnType<
      typeof schemas.$Infer.Endpoint<'/users/:id', 'GET'>
    >['params']

    expectTypeOf<Body>().toEqualTypeOf<{ name: string }>()
    expectTypeOf<Query>().toEqualTypeOf<{ expand?: string }>()
    expectTypeOf<Headers>().toEqualTypeOf<{ 'X-Api-Key': string }>()
    expectTypeOf<Params>().toEqualTypeOf<{ id: string }>()
  })

  it('infers responses by status including void and error literals', () => {
    type Ok = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'GET', 200>
    >
    type NotFound = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'GET', 404>
    >
    type NoContent = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'DELETE', 204>
    >
    type Server = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'DELETE', 500>
    >
    type HeadOk = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'HEAD', 200>
    >
    type OptionsNoContent = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'OPTIONS', 204>
    >

    expectTypeOf<Ok>().toEqualTypeOf<{ id: string; name: string }>()
    expectTypeOf<NotFound>().toEqualTypeOf<{
      code: 'NOT_FOUND'
      id: string
    }>()
    expectTypeOf<NoContent>().toEqualTypeOf<void>()
    expectTypeOf<Server>().toEqualTypeOf<{ code: 'SERVER_ERROR' }>()
    expectTypeOf<HeadOk>().toEqualTypeOf<void>()
    expectTypeOf<OptionsNoContent>().toEqualTypeOf<void>()
  })

  it('infers PATCH body as partial update shape', () => {
    type PatchBody = ReturnType<
      typeof schemas.$Infer.Body<'/users/:id', 'PATCH'>
    >
    expectTypeOf<PatchBody>().toEqualTypeOf<{ name?: string }>()
  })

  it('infers domain error code from response schema', () => {
    type Error = ReturnType<
      typeof schemas.$Infer.Endpoint<'/users/:id', 'GET'>
    >['error']
    expectTypeOf<Error>().toMatchTypeOf<{ code: 'NOT_FOUND' }>()
  })
})
