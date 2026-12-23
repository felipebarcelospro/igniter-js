/**
 * Exhaustive contract tests for IgniterCallerCoreAdapter against sample-api.
 *
 * Each case asserts both runtime values and adapted execute() types
 * (success unwrap + error code/details) for every path × status.
 */

import { describe, expect, expectTypeOf, it } from 'vitest'
import { IgniterCaller } from '../../builders/main.builder'
import { IgniterCallerMock } from '../../builders/mock.builder'
import type { IgniterCallerError } from '../../errors/caller.error'
import { IgniterCallerCoreAdapter } from './igniter.adapter'
import {
  apiCallerSchemas,
  createSampleApiCaller,
  type ApiAccountGetResponseOk,
  type ApiAccountListResponseOk,
  type ApiAccountLoginResponseOk,
  type ApiAccountRegisterResponseCreated,
  type ApiOrderCreateResponseCreated,
  type ApiOrderGetResponseOk,
  type ApiTaskCreateResponseCreated,
  type ApiTaskGetResponseOk,
  type ApiTaskListResponseOk,
} from './fixtures/sample-api'

type Account = ApiAccountGetResponseOk['data']
type Order = ApiOrderGetResponseOk['data']
type Task = ApiTaskGetResponseOk['data']
type LoginPayload = ApiAccountLoginResponseOk['data']

type BodyInvalidDetails = Array<{
  code?: string
  path?: string[]
  message?: string
}>

const accountFixture: Account = {
  id: '1',
  name: 'Ada',
  email: 'ada@example.com',
  role: 'admin',
  createdAt: '2024-01-01T00:00:00Z',
}

const orderFixture: Order = {
  id: '12',
  status: 'pending',
  productId: 'prod-1',
  quantity: 2,
}

const taskFixture: Task = {
  id: '1',
  title: 'Ship adapter',
  completed: false,
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
}

function okEnvelope<T>(data: T, status = 200) {
  return { status, response: { data, error: null } }
}

function frameworkError(
  status: number,
  code: string,
  message: string,
  data?: unknown,
) {
  return {
    status,
    response: {
      data: null,
      error: data !== undefined ? { code, message, data } : { code, message },
    },
  }
}

/**
 * Mock registry intentionally branches across multiple status codes per path.
 * Cast through `any` so handler unions don't fight schema-literal status typing;
 * execute() types under test still come from the adapted caller schemas.
 */
function createAdaptedCaller() {
  type MockReq = {
    query?: Record<string, unknown>
    params: Record<string, string>
    body?: unknown
  }

  const mock = (IgniterCallerMock.create() as any)
    // ── Accounts ─────────────────────────────────────────────
    .mock('/accounts', {
      GET: ({ query }: MockReq) => {
        if (query?.asRole === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (query?.asRole === 'user') {
          return frameworkError(403, 'ERR_FORBIDDEN', 'Admin access required')
        }
        return okEnvelope([accountFixture])
      },
    })
    .mock('/accounts/:id', {
      GET: ({ params }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Account not found')
        }
        return okEnvelope({ ...accountFixture, id: String(params.id) })
      },
      PATCH: ({ params, body }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Account not found')
        }
        if ((body as { name?: string })?.name === 'invalid') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Invalid body', {
            code: 'BODY_INVALID',
            details: [
              { code: 'invalid_type', path: ['name'], message: 'Required' },
            ],
          })
        }
        return okEnvelope({
          ...accountFixture,
          id: String(params.id),
          name: (body as { name?: string })?.name ?? accountFixture.name,
        })
      },
      DELETE: ({ params }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Account not found')
        }
        return { status: 204, response: undefined }
      },
    })
    .mock('/accounts/:id/deactivate', {
      POST: ({ params }: MockReq) => {
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Account not found')
        }
        if (params.id === 'redirect') {
          return frameworkError(302, 'ERR_REDIRECT', 'Redirect', {
            destination: '/accounts',
            type: 'replace',
          })
        }
        return { status: 204, response: undefined }
      },
    })
    .mock('/accounts/login', {
      POST: ({ body }: MockReq) => {
        const b = body as { email?: string; password?: string }
        if (b?.email === 'invalid') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Invalid body', {
            code: 'BODY_INVALID',
            details: [
              { code: 'invalid_string', path: ['email'], message: 'Invalid' },
            ],
          })
        }
        if (b?.password === 'wrong') {
          return frameworkError(401, 'ERR_UNAUTHORIZED', 'Invalid credentials')
        }
        if (b?.email === 'missing@example.com') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Account not found')
        }
        if (b?.email === 'crash@example.com') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        return okEnvelope({
          token: 'jwt-token',
          account: accountFixture,
        } satisfies LoginPayload)
      },
    })
    .mock('/accounts/register', {
      POST: ({ body }: MockReq) => {
        const b = body as { email?: string; name?: string; password?: string }
        if (b?.email === 'taken@example.com') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Email already registered')
        }
        if (b?.email === 'crash@example.com') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        return okEnvelope(
          {
            ...accountFixture,
            id: '99',
            name: b?.name ?? 'New',
            email: b?.email ?? 'new@example.com',
            role: 'user',
          },
          201,
        )
      },
    })
    // ── Orders ───────────────────────────────────────────────
    .mock('/orders', {
      POST: ({ body }: MockReq) => {
        const b = body as { productId?: string; quantity?: number }
        if (b?.productId === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (b?.productId === 'bad-body') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Invalid body', {
            code: 'BODY_INVALID',
            details: [
              { code: 'too_small', path: ['quantity'], message: 'Min 1' },
            ],
          })
        }
        if ((b?.quantity ?? 0) > 100) {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Quantity exceeds limit', {
            code: 'QUANTITY_EXCEEDS_LIMIT',
            details: { maxAllowed: 100, requested: b!.quantity },
          })
        }
        if (b?.productId?.startsWith('blocked-')) {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Product is blocked', {
            code: 'PRODUCT_BLOCKED',
            details: {
              productId: b.productId,
              reason: 'This product is not available' as const,
            },
          })
        }
        return okEnvelope(
          {
            ...orderFixture,
            id: '99',
            productId: b?.productId ?? 'prod-1',
            quantity: b?.quantity ?? 1,
          },
          201,
        )
      },
    })
    .mock('/orders/:id', {
      GET: ({ params }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Order not found', {
            code: 'ORDER_NOT_FOUND',
            details: { orderId: params.id },
          })
        }
        if (params.id === 'cancelled') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Order was cancelled', {
            code: 'ORDER_CANCELLED',
            details: {
              orderId: params.id,
              cancelledAt: '2024-06-01T00:00:00Z' as const,
            },
          })
        }
        if (params.id === 'expired') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Order has expired', {
            code: 'ORDER_EXPIRED',
            details: {
              orderId: params.id,
              expiredAt: '2024-05-15T00:00:00Z' as const,
            },
          })
        }
        return okEnvelope({ ...orderFixture, id: String(params.id) })
      },
    })
    // ── Tasks ────────────────────────────────────────────────
    .mock('/tasks', {
      GET: ({ query }: MockReq) => {
        if (query?.search === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        return okEnvelope([taskFixture])
      },
      POST: ({ body }: MockReq) => {
        const b = body as { title?: string }
        if (b?.title === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (b?.title === 'invalid') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Invalid body', {
            code: 'BODY_INVALID',
            details: [
              { code: 'too_small', path: ['title'], message: 'Required' },
            ],
          })
        }
        return okEnvelope(
          { ...taskFixture, id: '99', title: b?.title ?? 'New' },
          201,
        )
      },
    })
    .mock('/tasks/:id', {
      GET: ({ params }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Task not found', {
            code: 'TASK_NOT_FOUND',
            details: { task: params.id },
          })
        }
        return okEnvelope({ ...taskFixture, id: String(params.id) })
      },
      PUT: ({ params, body }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Task not found', {
            code: 'TASK_NOT_FOUND',
            details: { task: params.id },
          })
        }
        if ((body as { title?: string })?.title === 'invalid') {
          return frameworkError(400, 'ERR_BAD_REQUEST', 'Invalid body', {
            code: 'BODY_INVALID',
            details: [
              { code: 'invalid_type', path: ['title'], message: 'Invalid' },
            ],
          })
        }
        return okEnvelope({
          ...taskFixture,
          id: String(params.id),
          title: (body as { title?: string })?.title ?? taskFixture.title,
          completed:
            (body as { completed?: boolean })?.completed ?? taskFixture.completed,
        })
      },
      DELETE: ({ params }: MockReq) => {
        if (params.id === 'crash') {
          return frameworkError(500, 'ERR_UNKNOWN_ERROR', 'Boom')
        }
        if (params.id === 'missing') {
          return frameworkError(404, 'ERR_NOT_FOUND', 'Task not found', {
            code: 'TASK_NOT_FOUND',
            details: { task: params.id },
          })
        }
        return { status: 204, response: undefined }
      },
    })
    .build()

  return IgniterCaller.create()
    .withSchemas(apiCallerSchemas, { mode: 'off' })
    .withAdapter(IgniterCallerCoreAdapter.create())
    .withMock({ enabled: true, mock })
    .build()
}

describe('IgniterCallerCoreAdapter — sample-api exhaustive', () => {
  const caller = createAdaptedCaller()

  // ═══════════════════════════════════════════════════════════
  // ACCOUNTS
  // ═══════════════════════════════════════════════════════════

  describe('GET /accounts', () => {
    it('200 unwraps Account[]', async () => {
      const result = await caller.get('/accounts').execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual([accountFixture])
        expectTypeOf(result.data).toEqualTypeOf<ApiAccountListResponseOk['data']>()
        expect(result.data).not.toHaveProperty('error')
      }
    })

    it('403 → ERR_FORBIDDEN', async () => {
      const result = await caller
        .get('/accounts')
        .query({ asRole: 'user' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_FORBIDDEN')
        expectTypeOf<'ERR_FORBIDDEN'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_FORBIDDEN') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_FORBIDDEN'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .get('/accounts')
        .query({ asRole: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('GET /accounts/:id', () => {
    it('200 unwraps Account', async () => {
      const result = await caller
        .get('/accounts/:id')
        .params({ id: '1' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual({ ...accountFixture, id: '1' })
        expectTypeOf(result.data).toEqualTypeOf<Account>()
      }
    })

    it('404 → ERR_NOT_FOUND', async () => {
      const result = await caller
        .get('/accounts/:id')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_NOT_FOUND')
        expectTypeOf<'ERR_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_NOT_FOUND'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .get('/accounts/:id')
        .params({ id: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('PATCH /accounts/:id', () => {
    it('200 unwraps Account', async () => {
      const result = await caller
        .patch('/accounts/:id')
        .params({ id: '1' })
        .body({ name: 'Grace' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data.name).toBe('Grace')
        expectTypeOf(result.data).toEqualTypeOf<Account>()
      }
    })

    it('400 → BODY_INVALID domain', async () => {
      const result = await caller
        .patch('/accounts/:id')
        .params({ id: '1' })
        .body({ name: 'invalid' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('BODY_INVALID')
        expectTypeOf<'BODY_INVALID'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'BODY_INVALID') {
          expectTypeOf(result.error.code).toEqualTypeOf<'BODY_INVALID'>()
          expect(result.error.details).toEqual([
            { code: 'invalid_type', path: ['name'], message: 'Required' },
          ])
          expectTypeOf(result.error.details).toEqualTypeOf<BodyInvalidDetails>()
        }
      }
    })

    it('404 → ERR_NOT_FOUND', async () => {
      const result = await caller
        .patch('/accounts/:id')
        .params({ id: 'missing' })
        .body({ name: 'x' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_NOT_FOUND')
        expectTypeOf<'ERR_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_NOT_FOUND'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .patch('/accounts/:id')
        .params({ id: 'crash' })
        .body({ name: 'x' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('DELETE /accounts/:id', () => {
    it('204 passthrough void', async () => {
      const result = await caller
        .delete('/accounts/:id')
        .params({ id: '1' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toBeUndefined()
        expectTypeOf(result.data).toEqualTypeOf<void>()
      }
    })

    it('404 → ERR_NOT_FOUND', async () => {
      const result = await caller
        .delete('/accounts/:id')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_NOT_FOUND')
        expectTypeOf<'ERR_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_NOT_FOUND'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .delete('/accounts/:id')
        .params({ id: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('POST /accounts/:id/deactivate', () => {
    it('204 passthrough void', async () => {
      const result = await caller
        .post('/accounts/:id/deactivate')
        .params({ id: '1' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toBeUndefined()
        expectTypeOf(result.data).toEqualTypeOf<void>()
      }
    })

    it('302 → ERR_REDIRECT with destination details', async () => {
      const result = await caller
        .post('/accounts/:id/deactivate')
        .params({ id: 'redirect' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_REDIRECT')
        expectTypeOf<'ERR_REDIRECT'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_REDIRECT') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_REDIRECT'>()
          expect(result.error.details).toEqual({
            code: 'ERR_REDIRECT',
            message: 'Redirect',
            data: {
              destination: '/accounts',
              type: 'replace',
            },
          })
        }
      }
    })

    it('404 → ERR_NOT_FOUND', async () => {
      const result = await caller
        .post('/accounts/:id/deactivate')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_NOT_FOUND')
        expectTypeOf<'ERR_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_NOT_FOUND'>()
        }
      }
    })
  })

  describe('POST /accounts/login', () => {
    it('200 unwraps { token, account }', async () => {
      const result = await caller
        .post('/accounts/login')
        .body({ email: 'ada@example.com', password: 'password123' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual({
          token: 'jwt-token',
          account: accountFixture,
        })
        expectTypeOf(result.data).toEqualTypeOf<LoginPayload>()
        expect(result.data).not.toHaveProperty('error')
      }
    })

    it('400 → BODY_INVALID', async () => {
      const result = await caller
        .post('/accounts/login')
        .body({ email: 'invalid', password: 'password123' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('BODY_INVALID')
        expectTypeOf<'BODY_INVALID'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'BODY_INVALID') {
          expectTypeOf(result.error.code).toEqualTypeOf<'BODY_INVALID'>()
          expectTypeOf(result.error.details).toEqualTypeOf<BodyInvalidDetails>()
        }
      }
    })

    it('401 → ERR_UNAUTHORIZED', async () => {
      const result = await caller
        .post('/accounts/login')
        .body({ email: 'ada@example.com', password: 'wrong' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNAUTHORIZED')
        expectTypeOf<'ERR_UNAUTHORIZED'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNAUTHORIZED') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNAUTHORIZED'>()
        }
      }
    })

    it('404 → ERR_NOT_FOUND', async () => {
      const result = await caller
        .post('/accounts/login')
        .body({ email: 'missing@example.com', password: 'password123' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_NOT_FOUND')
        expectTypeOf<'ERR_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_NOT_FOUND'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .post('/accounts/login')
        .body({ email: 'crash@example.com', password: 'password123' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('POST /accounts/register', () => {
    it('201 unwraps Account', async () => {
      const result = await caller
        .post('/accounts/register')
        .body({
          name: 'New',
          email: 'new@example.com',
          password: 'password123',
        })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data.email).toBe('new@example.com')
        expectTypeOf(result.data).toEqualTypeOf<
          ApiAccountRegisterResponseCreated['data']
        >()
      }
    })

    it('400 → ERR_BAD_REQUEST (no domain data)', async () => {
      const result = await caller
        .post('/accounts/register')
        .body({
          name: 'X',
          email: 'taken@example.com',
          password: 'password123',
        })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_BAD_REQUEST')
        expectTypeOf<'ERR_BAD_REQUEST'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_BAD_REQUEST') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_BAD_REQUEST'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .post('/accounts/register')
        .body({
          name: 'X',
          email: 'crash@example.com',
          password: 'password123',
        })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  // ═══════════════════════════════════════════════════════════
  // ORDERS
  // ═══════════════════════════════════════════════════════════

  describe('POST /orders', () => {
    it('201 unwraps Order', async () => {
      const result = await caller
        .post('/orders')
        .body({ productId: 'prod-1', quantity: 2 })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data.productId).toBe('prod-1')
        expectTypeOf(result.data).toEqualTypeOf<
          ApiOrderCreateResponseCreated['data']
        >()
      }
    })

    it('400 → QUANTITY_EXCEEDS_LIMIT', async () => {
      const result = await caller
        .post('/orders')
        .body({ productId: 'prod-1', quantity: 150 })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('QUANTITY_EXCEEDS_LIMIT')
        expectTypeOf<'QUANTITY_EXCEEDS_LIMIT'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'QUANTITY_EXCEEDS_LIMIT') {
          expectTypeOf(result.error.code).toEqualTypeOf<'QUANTITY_EXCEEDS_LIMIT'>()
          expect(result.error.details).toEqual({
            maxAllowed: 100,
            requested: 150,
          })
          expectTypeOf(result.error.details).toEqualTypeOf<{
            maxAllowed: unknown
            requested: number
          }>()
        }
      }
    })

    it('400 → PRODUCT_BLOCKED', async () => {
      const result = await caller
        .post('/orders')
        .body({ productId: 'blocked-9', quantity: 1 })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('PRODUCT_BLOCKED')
        expectTypeOf<'PRODUCT_BLOCKED'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'PRODUCT_BLOCKED') {
          expectTypeOf(result.error.code).toEqualTypeOf<'PRODUCT_BLOCKED'>()
          expect(result.error.details).toEqual({
            productId: 'blocked-9',
            reason: 'This product is not available',
          })
          expectTypeOf(result.error.details).toEqualTypeOf<{
            productId: string
            reason: 'This product is not available'
          }>()
        }
      }
    })

    it('400 → BODY_INVALID', async () => {
      const result = await caller
        .post('/orders')
        .body({ productId: 'bad-body', quantity: 1 })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('BODY_INVALID')
        expectTypeOf<'BODY_INVALID'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'BODY_INVALID') {
          expectTypeOf(result.error.code).toEqualTypeOf<'BODY_INVALID'>()
          expectTypeOf(result.error.details).toEqualTypeOf<BodyInvalidDetails>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .post('/orders')
        .body({ productId: 'crash', quantity: 1 })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('GET /orders/:id', () => {
    it('200 unwraps Order', async () => {
      const result = await caller
        .get('/orders/:id')
        .params({ id: '12' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual({ ...orderFixture, id: '12' })
        expectTypeOf(result.data).toEqualTypeOf<Order>()
      }
    })

    it('404 → ORDER_NOT_FOUND', async () => {
      const result = await caller
        .get('/orders/:id')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ORDER_NOT_FOUND')
        expectTypeOf<'ORDER_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ORDER_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ORDER_NOT_FOUND'>()
          expect(result.error.details).toEqual({ orderId: 'missing' })
          expectTypeOf(result.error.details).toEqualTypeOf<{ orderId: string }>()
        }
      }
    })

    it('404 → ORDER_CANCELLED', async () => {
      const result = await caller
        .get('/orders/:id')
        .params({ id: 'cancelled' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ORDER_CANCELLED')
        expectTypeOf<'ORDER_CANCELLED'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ORDER_CANCELLED') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ORDER_CANCELLED'>()
          expect(result.error.details).toEqual({
            orderId: 'cancelled',
            cancelledAt: '2024-06-01T00:00:00Z',
          })
          expectTypeOf(result.error.details).toEqualTypeOf<{
            orderId: string
            cancelledAt: '2024-06-01T00:00:00Z'
          }>()
        }
      }
    })

    it('404 → ORDER_EXPIRED', async () => {
      const result = await caller
        .get('/orders/:id')
        .params({ id: 'expired' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ORDER_EXPIRED')
        expectTypeOf<'ORDER_EXPIRED'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ORDER_EXPIRED') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ORDER_EXPIRED'>()
          expect(result.error.details).toEqual({
            orderId: 'expired',
            expiredAt: '2024-05-15T00:00:00Z',
          })
          expectTypeOf(result.error.details).toEqualTypeOf<{
            orderId: string
            expiredAt: '2024-05-15T00:00:00Z'
          }>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .get('/orders/:id')
        .params({ id: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  // ═══════════════════════════════════════════════════════════
  // TASKS
  // ═══════════════════════════════════════════════════════════

  describe('GET /tasks', () => {
    it('200 unwraps Task[]', async () => {
      const result = await caller.get('/tasks').execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual([taskFixture])
        expectTypeOf(result.data).toEqualTypeOf<ApiTaskListResponseOk['data']>()
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .get('/tasks')
        .query({ search: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('POST /tasks', () => {
    it('201 unwraps Task', async () => {
      const result = await caller
        .post('/tasks')
        .body({ title: 'New task' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data.title).toBe('New task')
        expectTypeOf(result.data).toEqualTypeOf<
          ApiTaskCreateResponseCreated['data']
        >()
      }
    })

    it('400 → BODY_INVALID', async () => {
      const result = await caller
        .post('/tasks')
        .body({ title: 'invalid' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('BODY_INVALID')
        expectTypeOf<'BODY_INVALID'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'BODY_INVALID') {
          expectTypeOf(result.error.code).toEqualTypeOf<'BODY_INVALID'>()
          expectTypeOf(result.error.details).toEqualTypeOf<BodyInvalidDetails>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .post('/tasks')
        .body({ title: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('GET /tasks/:id', () => {
    it('200 unwraps Task', async () => {
      const result = await caller
        .get('/tasks/:id')
        .params({ id: '1' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expectTypeOf(result.data).toEqualTypeOf<ApiTaskGetResponseOk['data']>()
      }
    })

    it('404 → TASK_NOT_FOUND', async () => {
      const result = await caller
        .get('/tasks/:id')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('TASK_NOT_FOUND')
        expectTypeOf<'TASK_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'TASK_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'TASK_NOT_FOUND'>()
          expect(result.error.details).toEqual({ task: 'missing' })
          expectTypeOf(result.error.details).toEqualTypeOf<{ task: string }>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .get('/tasks/:id')
        .params({ id: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('PUT /tasks/:id', () => {
    it('200 unwraps Task', async () => {
      const result = await caller
        .put('/tasks/:id')
        .params({ id: '1' })
        .body({ title: 'Updated', completed: true })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data.title).toBe('Updated')
        expect(result.data.completed).toBe(true)
        expectTypeOf(result.data).toEqualTypeOf<Task>()
      }
    })

    it('400 → BODY_INVALID', async () => {
      const result = await caller
        .put('/tasks/:id')
        .params({ id: '1' })
        .body({ title: 'invalid' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('BODY_INVALID')
        expectTypeOf<'BODY_INVALID'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'BODY_INVALID') {
          expectTypeOf(result.error.code).toEqualTypeOf<'BODY_INVALID'>()
        }
      }
    })

    it('404 → TASK_NOT_FOUND', async () => {
      const result = await caller
        .put('/tasks/:id')
        .params({ id: 'missing' })
        .body({ title: 'x' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('TASK_NOT_FOUND')
        expectTypeOf<'TASK_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'TASK_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'TASK_NOT_FOUND'>()
          expectTypeOf(result.error.details).toEqualTypeOf<{ task: string }>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .put('/tasks/:id')
        .params({ id: 'crash' })
        .body({ title: 'x' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  describe('DELETE /tasks/:id', () => {
    it('204 passthrough void', async () => {
      const result = await caller
        .delete('/tasks/:id')
        .params({ id: '1' })
        .execute()
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toBeUndefined()
        expectTypeOf(result.data).toEqualTypeOf<void>()
      }
    })

    it('404 → TASK_NOT_FOUND', async () => {
      const result = await caller
        .delete('/tasks/:id')
        .params({ id: 'missing' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('TASK_NOT_FOUND')
        expectTypeOf<'TASK_NOT_FOUND'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'TASK_NOT_FOUND') {
          expectTypeOf(result.error.code).toEqualTypeOf<'TASK_NOT_FOUND'>()
        }
      }
    })

    it('500 → ERR_UNKNOWN_ERROR', async () => {
      const result = await caller
        .delete('/tasks/:id')
        .params({ id: 'crash' })
        .execute()
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('ERR_UNKNOWN_ERROR')
        expectTypeOf<'ERR_UNKNOWN_ERROR'>().toMatchTypeOf(result.error.code)
        if (result.error.code === 'ERR_UNKNOWN_ERROR') {
          expectTypeOf(result.error.code).toEqualTypeOf<'ERR_UNKNOWN_ERROR'>()
        }
      }
    })
  })

  // ═══════════════════════════════════════════════════════════
  // IDENTITY / REGRESSION
  // ═══════════════════════════════════════════════════════════

  describe('without adapter (identity)', () => {
    it('keeps wire success envelope for GET /orders/:id', async () => {
      const mock = (IgniterCallerMock.create() as any)
        .mock('/orders/:id', {
          GET: {
            status: 200,
            response: { data: orderFixture, error: null },
          },
        })
        .build()

      const wireCaller = IgniterCaller.create()
        .withSchemas(apiCallerSchemas, { mode: 'off' })
        .withMock({ enabled: true, mock: mock as any })
        .build()

      const result = await wireCaller
        .get('/orders/:id')
        .params({ id: '12' })
        .execute()

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toEqual({ data: orderFixture, error: null })
        expectTypeOf(result.data).toEqualTypeOf<ApiOrderGetResponseOk>()
      }
    })

    it('createSampleApiCaller factory works', () => {
      expect(createSampleApiCaller()).toBeTruthy()
    })
  })
})
