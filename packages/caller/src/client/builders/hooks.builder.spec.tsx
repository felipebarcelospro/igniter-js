/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import {
  createTestCaller,
  renderCallerHook,
  useIgniterCaller,
  type TestCaller,
  type TestSession,
} from '../test/render-caller'

describe('hooks.builder integration', () => {
  it('useQuery loads data to success', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api.users.list.useQuery()
    })

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })

    expect(result.current.data).toEqual([{ id: '1', name: 'Ada' }])
    expect(result.current.error).toBeNull()
  })

  it('useQuery respects enabled: false', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api.users.list.useQuery({ enabled: false })
    })

    await act(async () => {
      await Promise.resolve()
    })

    expect(result.current.data).toBeNull()
    expect(result.current.isSuccess).toBe(false)
  })

  it('useQuery select projects data', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api.users.list.useQuery({
        select: (rows) => rows.length,
      })
    })

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })

    expect(result.current.data).toBe(1)
  })

  it('useQuery refetch reloads data', async () => {
    let calls = 0
    const caller = createTestCaller()
    const originalGet = caller.get.bind(caller)
    caller.get = ((path?: string) => {
      const builder = originalGet(path as any)
      const originalExecute = builder.execute.bind(builder)
      builder.execute = async () => {
        calls += 1
        return originalExecute()
      }
      return builder
    }) as typeof caller.get

    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.users.list.useQuery()
      },
      { caller },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    const firstCalls = calls

    await act(async () => {
      result.current.refetch()
    })

    await waitFor(() => expect(calls).toBeGreaterThan(firstCalls))
    expect(result.current.isSuccess).toBe(true)
  })

  it('useQuery surfaces error state', async () => {
    const { IgniterCaller } = await import('../../builders/main.builder')
    const { IgniterCallerMock } = await import('../../builders/mock.builder')
    const { z } = await import('zod')
    const schemas = {
      '/boom': {
        GET: {
          responses: {
            200: z.array(z.object({ id: z.string() })),
            500: z.object({ message: z.string() }),
          },
          tags: ['Boom'] as const,
          operationId: 'list' as const,
        },
      },
    }
    const errorMock = IgniterCallerMock.create()
      .withSchemas(schemas)
      .mock('/boom', {
        GET: { status: 500, response: { message: 'boom' } },
      })
      .build()
    const errorCaller = IgniterCaller.create()
      .withBaseUrl('https://api.test')
      .withSchemas(schemas, { mode: 'off' })
      .withMock({ enabled: true, mock: errorMock })
      .build()

    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<typeof errorCaller, TestSession>()
        return (api as any).boom.list.useQuery()
      },
      { caller: errorCaller as any },
    )

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
    expect(result.current.error).toBeTruthy()
  })

  it('useMutation transitions idle → success', async () => {
    const onSuccess = vi.fn()
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api.users.create.useMutation({ onSuccess })
    })

    expect(result.current.status).toBe('idle')

    await act(async () => {
      await result.current.mutate({ body: { name: 'Grace' } })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ id: '2', name: 'Grace' })
    expect(onSuccess).toHaveBeenCalled()
  })

  it('useMutation invokes onError on failure', async () => {
    const onError = vi.fn()
    const caller = createTestCaller({ failCreate: true })

    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.users.create.useMutation({ onError })
      },
      { caller },
    )

    await act(async () => {
      await result.current.mutate({ body: { name: 'x' } })
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(onError).toHaveBeenCalled()
  })
})
