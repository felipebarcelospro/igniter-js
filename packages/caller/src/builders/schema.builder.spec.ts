/**
 * Tests for IgniterCallerSchema builder — runtime helpers and type inference.
 */

import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { IgniterCallerSchema } from './schema.builder'
import { IgniterCallerError } from '../errors/caller.error'

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

const CreateUserSchema = z.object({
  name: z.string(),
  email: z.string().email(),
})

const LegacyCreateSchema = z.object({
  legacy: z.boolean(),
})

const ErrorSchema = z.object({
  message: z.string(),
})

const AuthErrorSchema = z.object({
  code: z.literal('UNAUTHORIZED'),
  message: z.string(),
})

const NotFoundSchema = z.object({
  code: z.literal('USER_NOT_FOUND'),
  details: z.object({ id: z.string() }),
})

const ValidationErrorSchema = z.object({
  code: z.literal('VALIDATION_FAILED'),
  fields: z.array(z.string()),
})

const ServerErrorSchema = z.object({
  code: z.literal('INTERNAL_ERROR'),
  message: z.string(),
})

describe('IgniterCallerSchema — runtime', () => {
  it('builds schemas with registry and path helpers', () => {
    const userListSchema = z.array(UserSchema)

    const schemas = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .schema('Error', ErrorSchema)
      .path('/users', (path) =>
        path.get({
          responses: {
            200: userListSchema,
            401: path.ref('Error').schema,
          },
        }),
      )
      .build()

    expect(schemas.get.path('/users')).toBeDefined()
    expect(schemas.get.endpoint('/users', 'GET')).toBeDefined()
    expect(schemas.get.response('/users', 'GET', 200)).toBe(userListSchema)
    expect(schemas.get.schema('User')).toBe(UserSchema)
  })

  it('merges methods when the same path is registered twice with different methods', () => {
    const schemas = IgniterCallerSchema.create()
      .path('/users', (path) =>
        path.get({ responses: { 200: UserSchema } }),
      )
      .path('/users', (path) =>
        path.post({
          body: CreateUserSchema,
          responses: { 201: UserSchema },
        }),
      )
      .build()

    expect(schemas.get.endpoint('/users', 'GET')).toBeDefined()
    expect(schemas.get.endpoint('/users', 'POST')).toBeDefined()
  })

  it('get.request and get.body resolve body ?? request', () => {
    const bodyOnly = IgniterCallerSchema.create()
      .path('/body-only', (path) =>
        path.post({
          body: CreateUserSchema,
          responses: { 201: UserSchema },
        }),
      )
      .build()

    expect(bodyOnly.get.body('/body-only', 'POST')).toBe(CreateUserSchema)
    expect(bodyOnly.get.request('/body-only', 'POST')).toBe(CreateUserSchema)

    const legacyOnly = IgniterCallerSchema.create()
      .path('/legacy', (path) =>
        path.post({
          request: LegacyCreateSchema,
          responses: { 200: UserSchema },
        }),
      )
      .build()

    expect(legacyOnly.get.body('/legacy', 'POST')).toBe(LegacyCreateSchema)
    expect(legacyOnly.get.request('/legacy', 'POST')).toBe(LegacyCreateSchema)

    const dual = IgniterCallerSchema.create()
      .path('/dual', (path) =>
        path.post({
          body: CreateUserSchema,
          request: LegacyCreateSchema as unknown as typeof CreateUserSchema,
          responses: { 200: UserSchema },
        }),
      )
      .build()

    expect(dual.get.body('/dual', 'POST')).toBe(CreateUserSchema)
    expect(dual.get.request('/dual', 'POST')).toBe(CreateUserSchema)
  })

  it('exposes query and headers schemas via get helpers', () => {
    const querySchema = z.object({ page: z.number() })
    const headersSchema = z.object({ Authorization: z.string() })

    const schemas = IgniterCallerSchema.create()
      .path('/items', (path) =>
        path.get({
          query: querySchema,
          headers: headersSchema,
          responses: { 200: z.array(UserSchema) },
        }),
      )
      .build()

    expect(schemas.get.query('/items', 'GET')).toBe(querySchema)
    expect(schemas.get.headers('/items', 'GET')).toBe(headersSchema)
  })

  it('stores all response status schemas', () => {
    const schemas = IgniterCallerSchema.create()
      .schema('User', UserSchema)
      .schema('AuthError', AuthErrorSchema)
      .schema('NotFound', NotFoundSchema)
      .schema('ValidationError', ValidationErrorSchema)
      .schema('ServerError', ServerErrorSchema)
      .path('/coverage', (path) =>
        path
          .get({
            responses: {
              200: path.ref('User').schema,
              401: path.ref('AuthError').schema,
              404: path.ref('NotFound').schema,
              500: path.ref('ServerError').schema,
            },
          })
          .post({
            body: CreateUserSchema,
            responses: {
              201: path.ref('User').schema,
              202: z.object({ jobId: z.string() }),
              400: path.ref('ValidationError').schema,
            },
          })
          .delete({
            responses: {
              204: z.void(),
              404: path.ref('NotFound').schema,
            },
          }),
      )
      .build()

    expect(schemas.get.response('/coverage', 'GET', 200)).toBe(UserSchema)
    expect(schemas.get.response('/coverage', 'GET', 401)).toBe(AuthErrorSchema)
    expect(schemas.get.response('/coverage', 'GET', 404)).toBe(NotFoundSchema)
    expect(schemas.get.response('/coverage', 'GET', 500)).toBe(ServerErrorSchema)
    expect(schemas.get.response('/coverage', 'POST', 201)).toBe(UserSchema)
    expect(schemas.get.response('/coverage', 'POST', 202)).toBeDefined()
    expect(schemas.get.response('/coverage', 'POST', 400)).toBe(
      ValidationErrorSchema,
    )
    expect(schemas.get.response('/coverage', 'DELETE', 204)).toBeDefined()
    expect(schemas.get.response('/coverage', 'DELETE', 404)).toBe(NotFoundSchema)
  })

  it('returns immutable builder instances from schema() and path()', () => {
    const base = IgniterCallerSchema.create()
    const withUser = base.schema('User', UserSchema)
    const withPath = withUser.path('/users', (path) =>
      path.get({ responses: { 200: UserSchema } }),
    )

    expect(() => base.schema('User', UserSchema)).not.toThrow()
    expect(() =>
      withUser.path('/users', (path) =>
        path.get({ responses: { 200: UserSchema } }),
      ),
    ).not.toThrow()

    const built = withPath.build()
    expect(built.get.path('/users')).toBeDefined()
    expect(() => built.get.path('/users')).not.toThrow()
  })

  it('throws IGNITER_CALLER_SCHEMA_DUPLICATE on duplicate registry keys', () => {
    expect(() =>
      IgniterCallerSchema.create()
        .schema('User', UserSchema)
        .schema('User', UserSchema),
    ).toThrowError(/already defined/i)

    try {
      IgniterCallerSchema.create()
        .schema('User', UserSchema)
        .schema('User', UserSchema)
    } catch (error) {
      expect(IgniterCallerError.is(error)).toBe(true)
      expect((error as IgniterCallerError).code).toBe(
        'IGNITER_CALLER_SCHEMA_DUPLICATE',
      )
    }
  })

  it('throws on duplicate methods within a path builder', () => {
    expect(() =>
      IgniterCallerSchema.create().path('/users', (path) =>
        path
          .get({ responses: { 200: UserSchema } })
          .get({ responses: { 200: UserSchema } }),
      ),
    ).toThrowError(/already defined/i)
  })

  it('throws on duplicate path + method registration', () => {
    expect(() =>
      IgniterCallerSchema.create()
        .path('/users', (path) => path.get({ responses: { 200: UserSchema } }))
        .path('/users', (path) => path.get({ responses: { 200: UserSchema } })),
    ).toThrowError(/already defined/i)
  })

  it('throws IGNITER_CALLER_SCHEMA_INVALID on empty registry key', () => {
    expect(() => IgniterCallerSchema.create().schema('', UserSchema)).toThrow(
      IgniterCallerError,
    )
  })

  it('throws IGNITER_CALLER_SCHEMA_INVALID when path does not start with /', () => {
    expect(() =>
      IgniterCallerSchema.create().path('users', (path) =>
        path.get({ responses: { 200: UserSchema } }),
      ),
    ).toThrowError(/must start/i)
  })

  it('throws IGNITER_CALLER_SCHEMA_INVALID on empty path', () => {
    expect(() =>
      IgniterCallerSchema.create().path('', (path) =>
        path.get({ responses: { 200: UserSchema } }),
      ),
    ).toThrow(IgniterCallerError)
  })
})

describe('IgniterCallerSchema — $Infer and get type helpers', () => {
  const schemas = IgniterCallerSchema.create()
    .schema('User', UserSchema)
    .schema('CreateUser', CreateUserSchema)
    .schema('AuthError', AuthErrorSchema)
    .schema('NotFound', NotFoundSchema)
    .path('/users', (path) =>
      path
        .get({
          query: z.object({
            page: z.number().optional(),
            tags: z.array(z.string()).optional(),
          }),
          headers: z.object({ 'X-Trace-Id': z.string().optional() }),
          responses: {
            200: path.ref('User').array(),
            401: path.ref('AuthError').schema,
          },
        })
        .post({
          body: path.ref('CreateUser').schema,
          responses: {
            201: path.ref('User').schema,
            400: z.object({ message: z.string() }),
          },
        }),
    )
    .path('/users/:id', (path) =>
      path
        .get({
          responses: {
            200: path.ref('User').schema,
            404: path.ref('NotFound').schema,
          },
        })
        .delete({
          responses: {
            204: z.void(),
            404: path.ref('NotFound').schema,
          },
        }),
    )
    .path('/jobs', (path) =>
      path.post({
        body: z.object({ title: z.string() }),
        responses: {
          202: z.object({ jobId: z.string() }),
        },
      }),
    )
    .path('/legacy', (path) =>
      path.post({
        request: LegacyCreateSchema,
        responses: { 200: UserSchema },
      }),
    )
    .build()

  it('infers Path union', () => {
    type Paths = (typeof schemas.$Infer)['Path']
    expectTypeOf<Paths>().toEqualTypeOf<
      '/users' | '/users/:id' | '/jobs' | '/legacy'
    >()
  })

  it('infers Endpoint info', () => {
    type Info = ReturnType<typeof schemas.$Infer.Endpoint<'/users', 'GET'>>
    expectTypeOf<Info['response']>().toEqualTypeOf<
      Array<{ id: string; name: string }>
    >()
    expectTypeOf<Info['query']>().toEqualTypeOf<{
      page?: number
      tags?: string[]
    }>()
    expectTypeOf<Info['headers']>().toEqualTypeOf<{
      'X-Trace-Id'?: string
    }>()
    expectTypeOf<Info['params']>().toEqualTypeOf<Record<never, never>>()
  })

  it('infers Body and Request (body ?? request)', () => {
    type PostBody = ReturnType<typeof schemas.$Infer.Body<'/users', 'POST'>>
    type PostRequest = ReturnType<
      typeof schemas.$Infer.Request<'/users', 'POST'>
    >
    expectTypeOf<PostBody>().toEqualTypeOf<{
      name: string
      email: string
    }>()
    expectTypeOf<PostRequest>().toEqualTypeOf<{
      name: string
      email: string
    }>()

    type LegacyBody = ReturnType<typeof schemas.$Infer.Body<'/legacy', 'POST'>>
    expectTypeOf<LegacyBody>().toEqualTypeOf<{ legacy: boolean }>()
  })

  it('infers Query type', () => {
    type Query = ReturnType<typeof schemas.$Infer.Query<'/users', 'GET'>>
    expectTypeOf<Query>().toEqualTypeOf<{
      page?: number
      tags?: string[]
    }>()
  })

  it('infers Response by status (200, 201, 202, 204, 400, 401, 404)', () => {
    type Ok200 = ReturnType<
      typeof schemas.$Infer.Response<'/users', 'GET', 200>
    >
    type Created201 = ReturnType<
      typeof schemas.$Infer.Response<'/users', 'POST', 201>
    >
    type Accepted202 = ReturnType<
      typeof schemas.$Infer.Response<'/jobs', 'POST', 202>
    >
    type NoContent204 = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'DELETE', 204>
    >
    type Bad400 = ReturnType<
      typeof schemas.$Infer.Response<'/users', 'POST', 400>
    >
    type Unauthorized401 = ReturnType<
      typeof schemas.$Infer.Response<'/users', 'GET', 401>
    >
    type NotFound404 = ReturnType<
      typeof schemas.$Infer.Response<'/users/:id', 'GET', 404>
    >

    expectTypeOf<Ok200>().toEqualTypeOf<Array<{ id: string; name: string }>>()
    expectTypeOf<Created201>().toEqualTypeOf<{ id: string; name: string }>()
    expectTypeOf<Accepted202>().toEqualTypeOf<{ jobId: string }>()
    expectTypeOf<NoContent204>().toEqualTypeOf<void>()
    expectTypeOf<Bad400>().toEqualTypeOf<{ message: string }>()
    expectTypeOf<Unauthorized401>().toEqualTypeOf<{
      code: 'UNAUTHORIZED'
      message: string
    }>()
    expectTypeOf<NotFound404>().toEqualTypeOf<{
      code: 'USER_NOT_FOUND'
      details: { id: string }
    }>()
  })

  it('infers Responses map for an endpoint', () => {
    type Responses = ReturnType<
      typeof schemas.$Infer.Responses<'/users', 'POST'>
    >
    expectTypeOf<Responses>().toEqualTypeOf<{
      201: { id: string; name: string }
      400: { message: string }
    }>()
  })

  it('infers registry Schema output', () => {
    type User = ReturnType<typeof schemas.$Infer.Schema<'User'>>
    expectTypeOf<User>().toEqualTypeOf<{ id: string; name: string }>()
  })

  it('maps error bodies with code literal to domain error shape via Endpoint', () => {
    type Error = ReturnType<
      typeof schemas.$Infer.Endpoint<'/users/:id', 'GET'>
    >['error']
    expectTypeOf<Error>().toMatchTypeOf<{
      code: 'USER_NOT_FOUND'
    }>()
  })
})
