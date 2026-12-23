/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { act, waitFor } from '@testing-library/react'
import {
  createTestCaller,
  renderCallerHook,
  useIgniterCaller,
  type TestCaller,
  type TestSession,
} from '../test/render-caller'

describe('createIgniterCallerClient integration', () => {
  it('useSession resolves session data', async () => {
    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.useSession()
      },
      {
        providerProps: {
          session: {
            strategy: 'mount',
            resolve: async () => ({
              data: { id: 's1', name: 'Session User' },
              headers: { Authorization: 'Bearer x' },
            }),
          },
        },
      },
    )

    await waitFor(() => {
      expect(result.current.data).toEqual({ id: 's1', name: 'Session User' })
    })
    expect(result.current.isLoading).toBe(false)
  })

  it('useSession refresh re-resolves', async () => {
    let tick = 0
    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.useSession()
      },
      {
        providerProps: {
          session: {
            strategy: 'mount',
            resolve: async () => {
              tick += 1
              return {
                data: { id: `s${tick}`, name: `User ${tick}` },
              }
            },
          },
        },
      },
    )

    await waitFor(() => expect(result.current.data?.id).toBe('s1'))

    await act(async () => {
      await result.current.refresh()
    })

    await waitFor(() => expect(result.current.data?.id).toBe('s2'))
  })

  it('useSession clear drops session data', async () => {
    const { result } = renderCallerHook(
      () => {
        const api = useIgniterCaller<TestCaller, TestSession>()
        return api.useSession()
      },
      {
        providerProps: {
          session: {
            strategy: 'mount',
            resolve: async () => ({
              data: { id: 's1', name: 'Ada' },
            }),
          },
        },
      },
    )

    await waitFor(() => expect(result.current.data).toBeTruthy())

    act(() => {
      result.current.clear()
    })

    expect(result.current.data).toBeNull()
  })

  it('api.request.set stores and returns transport overlay', () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api
    })

    act(() => {
      result.current.request.set({ headers: { 'X-Locale': 'pt-BR' } })
    })
    expect(result.current.request.get().headers?.['X-Locale']).toBe('pt-BR')

    act(() => {
      result.current.request.reset()
    })
    expect(result.current.request.get().headers?.['X-Locale']).toBeUndefined()
  })

  it('path-fallback get().useQuery fetches data', async () => {
    const { result } = renderCallerHook(() => {
      const api = useIgniterCaller<TestCaller, TestSession>()
      return api.get('/users').useQuery()
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual([{ id: '1', name: 'Ada' }])
  })
})
