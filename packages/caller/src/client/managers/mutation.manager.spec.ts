import { describe, expect, it, vi } from 'vitest'
import { IgniterCallerClientEventsManager } from './events.manager'
import { IgniterCallerClientMutationManager } from './mutation.manager'
import { IgniterCallerClientRequestManager } from './request.manager'
import { IgniterCallerClientSessionManager } from './session.manager'
import { callerFailure, callerSuccess } from '../../utils/response-envelope'
import { IgniterCallerError } from '../../errors/caller.error'

function createMutationManager(
  executor?: ConstructorParameters<typeof IgniterCallerClientMutationManager>[3],
) {
  const session = new IgniterCallerClientSessionManager()
  const request = new IgniterCallerClientRequestManager()
  const events = new IgniterCallerClientEventsManager()
  session.setEventsManager(events)
  const manager = new IgniterCallerClientMutationManager(
    session,
    request,
    events,
    executor,
  )
  return { manager, session, request, events }
}

describe('IgniterCallerClientMutationManager', () => {
  it('executes successful mutations and returns data', async () => {
    const { manager } = createMutationManager(() => ({
      execute: async () => callerSuccess({ id: 'created' }, 201),
    }))

    const result = await manager.execute({
      method: 'POST',
      path: '/users',
      variables: { body: { name: 'Ada' } },
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toEqual({ id: 'created' })
    }
  })

  it('propagates error envelopes and invokes onError', async () => {
    const onError = vi.fn()
    const onSettled = vi.fn()
    const { manager } = createMutationManager(() => ({
      execute: async () =>
        callerFailure(
          new IgniterCallerError({
            code: 'IGNITER_CALLER_HTTP_ERROR',
            operation: 'execute',
            message: 'boom',
            statusCode: 500,
          }),
        ),
    }))

    const result = await manager.execute(
      { method: 'POST', path: '/users' },
      { onError, onSettled },
    )

    expect(result.ok).toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    expect(onSettled).toHaveBeenCalledOnce()
  })

  it('merges session then request overlay then call options', async () => {
    const { manager, session, request } = createMutationManager(
      (_method, _path, input) => ({
        execute: async () => callerSuccess(input, 200),
      }),
    )

    session.set({
      headers: { 'X-Session': '1', 'X-Shared': 'session' },
      query: { from: 'session' },
    })
    request.set({
      headers: { 'X-Request': '1', 'X-Shared': 'request' },
      query: { from: 'request' },
    })

    const result = await manager.execute({
      method: 'POST',
      path: '/merge',
      variables: {
        headers: { 'X-Call': '1', 'X-Shared': 'call' },
        query: { from: 'call' },
        body: { ok: true },
      },
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toMatchObject({
        headers: {
          'X-Session': '1',
          'X-Request': '1',
          'X-Call': '1',
          'X-Shared': 'call',
        },
        query: { from: 'call' },
        body: { ok: true },
      })
    }
  })

  it('emits mutation lifecycle events on success', async () => {
    const onEvent = vi.fn()
    const { manager, events } = createMutationManager(() => ({
      execute: async () => callerSuccess({ id: '1' }, 201),
    }))
    events.configure({ onEvent })

    await manager.execute({
      method: 'POST',
      path: '/evt',
      resource: 'users',
      operationId: 'create',
    })

    const types = onEvent.mock.calls.map((c) => `${c[0].type}:${c[0].event}`)
    expect(types).toContain('mutation:loading')
    expect(types).toContain('mutation:success')
    expect(types).toContain('mutation:settled')
  })

  it('runs onMutate before request and passes context to onSuccess', async () => {
    const onMutate = vi.fn(async () => ({ rollback: true }))
    const onSuccess = vi.fn()
    const { manager } = createMutationManager(() => ({
      execute: async () => callerSuccess({ id: '1' }, 201),
    }))

    await manager.execute(
      { method: 'POST', path: '/opt' },
      { onMutate, onSuccess },
    )

    expect(onMutate).toHaveBeenCalledOnce()
    expect(onSuccess).toHaveBeenCalledWith(
      { id: '1' },
      expect.anything(),
      { rollback: true },
    )
  })

  it('invokes onError with mutate context when request fails', async () => {
    const onMutate = vi.fn(async () => ({ snapshot: 'old' }))
    const onError = vi.fn()
    const { manager } = createMutationManager(() => ({
      execute: async () =>
        callerFailure(
          new IgniterCallerError({
            code: 'IGNITER_CALLER_HTTP_ERROR',
            operation: 'execute',
            message: 'fail',
            statusCode: 400,
          }),
        ),
    }))

    await manager.execute(
      { method: 'POST', path: '/opt-fail' },
      { onMutate, onError },
    )

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'IGNITER_CALLER_HTTP_ERROR' }),
      expect.anything(),
      { snapshot: 'old' },
    )
  })
})
