import { describe, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { IgniterCaller } from '../builders/main.builder'
import type {
  IgniterCallerClient,
  IgniterCallerClientOperationsTree,
  IgniterCallerClientQueryOperation,
  IgniterCallerClientMutationOperation,
  InferCallerSchemas,
} from './interfaces/client'
import type {
  IgniterCallerClientResourceFromPath,
  IgniterCallerClientResourceFromTag,
  IgniterCallerClientToCamelCase,
  IgniterCallerClientOperationEntry,
} from './interfaces/operations'
import type { IgniterCallerClientUseQueryResult } from './interfaces/hooks'
import type { IgniterCallerApiResponse } from '../types/response'

type User = { id: string; name: string; email: string }

const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
})

const CreateUserSchema = z.object({
  name: z.string(),
  email: z.string(),
})

const ErrorSchema = z.object({
  message: z.string(),
})

/**
 * Schema map with literal `tags` / `operationId` (via `as const` on those fields).
 * Mirrors real consumer DX without forcing a deep `as const` on the whole map.
 */
const schemas = {
  '/users': {
    GET: {
      query: z.object({
        page: z.string().optional(),
        search: z.string().optional(),
      }),
      responses: {
        200: z.array(UserSchema),
        401: ErrorSchema,
      },
      tags: ['Users'] as const,
      operationId: 'list' as const,
      meta: { staleTime: 30_000 },
    },
    POST: {
      body: CreateUserSchema,
      responses: {
        201: UserSchema,
        400: ErrorSchema,
      },
      tags: ['Users'] as const,
      operationId: 'create' as const,
    },
  },
  '/users/:id': {
    GET: {
      responses: {
        200: UserSchema,
        404: ErrorSchema,
      },
      tags: ['Users'] as const,
      operationId: 'get' as const,
    },
    PATCH: {
      body: z.object({
        name: z.string().optional(),
        email: z.string().optional(),
      }),
      responses: {
        200: UserSchema,
        404: ErrorSchema,
      },
      tags: ['Users'] as const,
      operationId: 'update' as const,
    },
    DELETE: {
      responses: {
        204: z.void(),
        404: ErrorSchema,
      },
      tags: ['Users'] as const,
      operationId: 'remove' as const,
    },
  },
  '/accounts': {
    GET: {
      responses: {
        200: z.array(z.object({ id: z.string() })),
      },
      tags: ['Accounts'] as const,
      operationId: 'list' as const,
    },
  },
  '/legacy/items': {
    GET: {
      responses: {
        200: z.array(z.string()),
      },
      // no tags / no operationId → excluded from reduce tree
    },
  },
  '/path-only/widgets': {
    GET: {
      responses: {
        200: z.array(z.object({ id: z.string() })),
      },
      // no tags → resource key derived from path (`pathOnly`)
      operationId: 'list' as const,
    },
  },
}

type Schemas = typeof schemas
type Tree = IgniterCallerClientOperationsTree<Schemas>
type Entries = IgniterCallerClientOperationEntry<Schemas>

const api = IgniterCaller.create().withSchemas(schemas).build()
type Client = IgniterCallerClient<typeof api>

describe('IgniterCallerClient casing helpers', () => {
  it('camelCases PascalCase tags', () => {
    expectTypeOf<IgniterCallerClientToCamelCase<'Users'>>().toEqualTypeOf<'users'>()
    expectTypeOf<IgniterCallerClientResourceFromTag<'Accounts'>>().toEqualTypeOf<'accounts'>()
  })

  it('camelCases kebab and snake tags', () => {
    expectTypeOf<
      IgniterCallerClientToCamelCase<'user-profile'>
    >().toEqualTypeOf<'userProfile'>()
    expectTypeOf<
      IgniterCallerClientToCamelCase<'user_profile'>
    >().toEqualTypeOf<'userProfile'>()
  })

  it('derives resource from path segments', () => {
    expectTypeOf<
      IgniterCallerClientResourceFromPath<'/users/:id'>
    >().toEqualTypeOf<'users'>()
    expectTypeOf<
      IgniterCallerClientResourceFromPath<'/accounts'>
    >().toEqualTypeOf<'accounts'>()
    expectTypeOf<
      IgniterCallerClientResourceFromPath<'/path-only/widgets'>
    >().toEqualTypeOf<'pathOnly'>()
  })
})

describe('IgniterCallerClientOperationsTree reduce API', () => {
  it('exposes resources from tags and path fallback', () => {
    expectTypeOf<keyof Tree>().toEqualTypeOf<
      'users' | 'accounts' | 'pathOnly'
    >()
  })

  it('exposes operation ids under users', () => {
    expectTypeOf<keyof Tree['users']>().toEqualTypeOf<
      'list' | 'create' | 'get' | 'update' | 'remove'
    >()
  })

  it('exposes list under accounts without colliding with users.list', () => {
    expectTypeOf<keyof Tree['accounts']>().toEqualTypeOf<'list'>()
  })

  it('derives pathOnly.list when tags are omitted', () => {
    expectTypeOf<keyof Tree['pathOnly']>().toEqualTypeOf<'list'>()
  })

  it('types users.list as a query operation with array response', () => {
    type List = Tree['users']['list']
    expectTypeOf<List>().toMatchTypeOf<
      IgniterCallerClientQueryOperation<User[], any>
    >()

    // Runtime stub — expectTypeOf still checks the typed call signature.
    const useQuery = (() => ({
      data: null,
    })) as unknown as List['useQuery']
    expectTypeOf(useQuery()).toMatchTypeOf<
      IgniterCallerClientUseQueryResult<User[], any>
    >()
    expectTypeOf(useQuery().data).toEqualTypeOf<User[] | null>()
  })

  it('types users.list query variables (page/search)', () => {
    type List = Tree['users']['list']
    type Vars = Parameters<List['query']>[0]
    expectTypeOf<NonNullable<Vars>['query']>().toEqualTypeOf<
      | {
          page?: string | undefined
          search?: string | undefined
        }
      | undefined
    >()
  })

  it('types users.get path params from :id', () => {
    type Get = Tree['users']['get']
    type Vars = Parameters<Get['query']>[0]
    expectTypeOf<NonNullable<Vars>['params']>().toEqualTypeOf<
      ({ id: string } & Record<string, string | number | boolean>) | undefined
    >()
  })

  it('types users.create as a mutation with typed body', () => {
    type Create = Tree['users']['create']
    expectTypeOf<Create>().toMatchTypeOf<
      IgniterCallerClientMutationOperation<User, any>
    >()

    type Vars = Parameters<Create['mutate']>[0]
    expectTypeOf<NonNullable<Vars>['body']>().toEqualTypeOf<
      { name: string; email: string } | undefined
    >()
  })

  it('types users.update mutation body as partial fields', () => {
    type Update = Tree['users']['update']
    type Vars = Parameters<Update['mutate']>[0]
    expectTypeOf<NonNullable<Vars>['body']>().toEqualTypeOf<
      { name?: string | undefined; email?: string | undefined } | undefined
    >()
    expectTypeOf<NonNullable<Vars>['params']>().toEqualTypeOf<
      ({ id: string } & Record<string, string | number | boolean>) | undefined
    >()
  })

  it('types users.remove mutation response as void', () => {
    type Remove = Tree['users']['remove']
    type Result = Awaited<ReturnType<Remove['mutate']>>
    expectTypeOf<Extract<Result, { ok: true }>['data']>().toEqualTypeOf<void>()
  })

  it('types select projection on useQuery via generic', () => {
    type List = Tree['users']['list']
    const useQuery = (() => ({
      data: null,
    })) as unknown as List['useQuery']

    expectTypeOf(useQuery().data).toEqualTypeOf<User[] | null>()
    expectTypeOf(useQuery<number>()).toMatchTypeOf<
      IgniterCallerClientUseQueryResult<number, any>
    >()
    expectTypeOf(useQuery<number>().data).toEqualTypeOf<number | null>()
  })

  it('types useSuspenseQuery data as non-null', () => {
    type List = Tree['users']['list']
    const useSuspenseQuery = (() => ({
      data: [] as User[],
    })) as unknown as List['useSuspenseQuery']
    expectTypeOf(useSuspenseQuery().data).toEqualTypeOf<User[]>()
  })

  it('types inline query/prefetch/invalidate/getQueryData/setQueryData', () => {
    type List = Tree['users']['list']
    type QueryResult = Awaited<ReturnType<List['query']>>
    expectTypeOf<Extract<QueryResult, { ok: true }>['data']>().toEqualTypeOf<
      User[]
    >()
    expectTypeOf<Extract<QueryResult, { ok: false }>['error']>().not.toEqualTypeOf<never>()
    expectTypeOf<List['prefetch']>().returns.toEqualTypeOf<Promise<void>>()
    expectTypeOf<List['invalidate']>().parameters.toEqualTypeOf<[data?: User[]]>()
    expectTypeOf<List['getQueryData']>().returns.toEqualTypeOf<
      User[] | undefined
    >()
    expectTypeOf<List['setQueryData']>().parameters.toMatchTypeOf<
      [
        updater: User[] | ((old: User[] | undefined) => User[]),
        variables?: unknown,
      ]
    >()
  })

  it('keeps operation entries resource+operationId pairs', () => {
    expectTypeOf<Entries['resource']>().toEqualTypeOf<
      'users' | 'accounts' | 'pathOnly'
    >()
    expectTypeOf<Entries['operationId']>().toEqualTypeOf<
      'list' | 'create' | 'get' | 'update' | 'remove'
    >()
  })

  it('excludes endpoints without operationId from the reduce tree', () => {
    // `/legacy/items` has no operationId — must not appear under any resource key
    type LegacyKeys = Extract<keyof Tree, 'legacy' | 'items' | 'legacyItems'>
    expectTypeOf<LegacyKeys>().toEqualTypeOf<never>()
  })
})

describe('IgniterCallerClient path fallback inference', () => {
  it('infers schemas from typeof api via getSchemas', () => {
    type Inferred = InferCallerSchemas<typeof api>
    expectTypeOf<Inferred>().toEqualTypeOf<Schemas>()
  })

  it('types get(/users) builder hooks at call site', () => {
    // Overload resolution must be tested via call sites — `infer` on overloaded
    // `get` picks the last (untyped) overload and falsely yields `unknown`.
    const client = {
      get: ((_path?: string) => ({
        useQuery: () => ({ data: null }),
        useSuspenseQuery: () => ({ data: [] }),
      })) as Client['get'],
    }
    expectTypeOf(client.get('/users')).toHaveProperty('useQuery')
    expectTypeOf(client.get('/users')).toHaveProperty('useSuspenseQuery')
    expectTypeOf(client.get('/users').useQuery().data).toEqualTypeOf<
      User[] | null
    >()
  })

  it('types post(/users) useMutation body at call site', () => {
    const client = {
      post: ((_path?: string) => ({
        useMutation: () => ({}),
      })) as Client['post'],
    }
    expectTypeOf(client.post('/users').useMutation)
      .parameter(0)
      .toMatchTypeOf<
        { body?: { name: string; email: string } } | undefined
      >()
  })

  it('types get(/users/:id) params at call site', () => {
    const client = {
      get: ((_path?: string) => ({
        useQuery: () => ({ data: null }),
      })) as Client['get'],
    }
    expectTypeOf(client.get('/users/:id').useQuery)
      .parameter(0)
      .toMatchTypeOf<{ params?: { id: string } } | undefined>()
  })

  it('falls back to untyped builder for unknown paths at call site', () => {
    const client = {
      get: ((_path?: string) => ({
        useQuery: () => ({ data: null }),
      })) as Client['get'],
    }
    expectTypeOf(client.get('/unknown').useQuery().data).toEqualTypeOf<
      unknown | null
    >()
  })
})

describe('IgniterCallerClient lifecycle helpers', () => {
  it('types session, request, and reset APIs', () => {
    expectTypeOf<Client['session']['get']>().toEqualTypeOf<() => unknown | null>()
    expectTypeOf<Client['session']['refresh']>().toEqualTypeOf<() => void>()
    expectTypeOf<Client['session']['clear']>().toEqualTypeOf<() => void>()
    expectTypeOf<Client['request']['set']>().toBeFunction()
    expectTypeOf<Client['request']['get']>().toBeFunction()
    expectTypeOf<Client['request']['reset']>().toEqualTypeOf<() => void>()
    expectTypeOf<Client['reset']>().parameters.toEqualTypeOf<
      [{ scope: 'cache' | 'session' | 'request' | 'all' }]
    >()
    expectTypeOf<Client['useSession']>().toBeFunction()
  })

  it('exposes reduce API on Client from typeof api', () => {
    expectTypeOf<Client['users']['list']>().toHaveProperty('useQuery')
    expectTypeOf<Client['users']['create']>().toHaveProperty('useMutation')
    expectTypeOf<Client['accounts']['list']>().toHaveProperty('useQuery')
    expectTypeOf<Client['pathOnly']['list']>().toHaveProperty('useQuery')
  })

  it('types Client.users.list.useQuery data end-to-end', () => {
    const useQuery = (() => ({
      data: null,
      isLoading: false,
      refetch: () => {},
    })) as unknown as Client['users']['list']['useQuery']
    expectTypeOf(useQuery().data).toEqualTypeOf<User[] | null>()
    expectTypeOf(useQuery().isLoading).toEqualTypeOf<boolean>()
    expectTypeOf(useQuery().refetch).toEqualTypeOf<() => void>()
  })

  it('types Client.users.create.mutate body end-to-end', () => {
    type Vars = Parameters<Client['users']['create']['mutate']>[0]
    expectTypeOf<NonNullable<Vars>['body']>().toEqualTypeOf<
      { name: string; email: string } | undefined
    >()
  })

  it('types Client.users.get.query params end-to-end', () => {
    type Vars = Parameters<Client['users']['get']['query']>[0]
    expectTypeOf<NonNullable<Vars>['params']>().toEqualTypeOf<
      ({ id: string } & Record<string, string | number | boolean>) | undefined
    >()
  })

  it('types useQuery error from endpoint error schema (not bare IgniterError)', () => {
    type HookError = NonNullable<
      ReturnType<Client['users']['list']['useQuery']>['error']
    >
    type Codes = HookError['code']
    type Widened = string extends Codes ? true : false
    // Without core adapter, errors still map via MapErrorBodyToCallerError /
    // transport codes — code must not widen to bare `string`.
    expectTypeOf<Widened>().toEqualTypeOf<false>()
  })
})
