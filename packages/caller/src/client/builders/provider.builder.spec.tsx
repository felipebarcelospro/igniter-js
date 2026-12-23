/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  createTestCaller,
  renderCallerHook,
  useIgniterCaller,
  type TestCaller,
  type TestSession,
} from '../test/render-caller'

describe('IgniterCallerProvider integration', () => {
  it('throws when useIgniterCaller is used outside Provider', () => {
    expect(() => {
      renderHook(() => useIgniterCaller<TestCaller, TestSession>())
    }).toThrow(/IgniterCallerProvider is missing/)
  })

  it('exposes reduce API via useIgniterCaller', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return {
        hasList: typeof api.users?.list?.useQuery === 'function',
        hasCreate: typeof api.users?.create?.useMutation === 'function',
      }
    })

    expect(result.current.hasList).toBe(true)
    expect(result.current.hasCreate).toBe(true)
  })

  it('fires onEvent for query lifecycle', async () => {
    const onEvent = vi.fn()
    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.users.list.useQuery()
      },
      { providerProps: { onEvent } },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const types = onEvent.mock.calls.map((c) => `${c[0].type}:${c[0].event}`)
    expect(types).toContain('query:loading')
    expect(types).toContain('query:success')
  })

  it('fires onQuerySuccess shortcut', async () => {
    const onQuerySuccess = vi.fn()
    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.users.list.useQuery()
      },
      { providerProps: { onQuerySuccess } },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(onQuerySuccess).toHaveBeenCalled()
  })

  it('reset({ scope: "cache" }) clears cached query data', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      const query = api.users.list.useQuery({ staleTime: 60_000 })
      return { api, query }
    })

    await waitFor(() => expect(result.current.query.isSuccess).toBe(true))
    expect(result.current.api.users.list.getQueryData()).toEqual([
      { id: '1', name: 'Ada' },
    ])

    act(() => {
      result.current.api.reset({ scope: 'cache' })
    })

    expect(result.current.api.users.list.getQueryData()).toBeUndefined()
  })

  it('session resolve headers are applied on requests', async () => {
    const seenHeaders: Record<string, string>[] = []
    const caller = createTestCaller()
    const originalGet = caller.get.bind(caller)
    caller.get = ((path?: string) => {
      const builder = originalGet(path as any)
      const originalHeaders = builder.headers.bind(builder)
      builder.headers = (headers: Record<string, string>) => {
        seenHeaders.push(headers)
        return originalHeaders(headers)
      }
      return builder
    }) as typeof caller.get

    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.users.list.useQuery()
      },
      {
        caller,
        providerProps: {
          session: {
            strategy: 'mount',
            resolve: async () => ({
              headers: { Authorization: 'Bearer test-token' },
              data: { id: 'u1', name: 'Ada' },
            }),
          },
        },
      },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(
      seenHeaders.some((h) => h.Authorization === 'Bearer test-token'),
    ).toBe(true)
  })

  it('reset({ scope: "request" }) clears request overlay', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api
    })

    act(() => {
      result.current.request.set({ headers: { 'X-Locale': 'pt-BR' } })
    })
    expect(result.current.request.get().headers?.['X-Locale']).toBe('pt-BR')

    act(() => {
      result.current.reset({ scope: 'request' })
    })
    expect(result.current.request.get().headers?.['X-Locale']).toBeUndefined()
  })
})
