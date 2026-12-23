import { describe, expect, it, vi } from 'vitest'
import { IgniterCallerClientEventsManager } from './events.manager'
import type { IgniterCallerClientEvent } from '../interfaces/events'

describe('IgniterCallerClientEventsManager', () => {
  it('emits to onEvent and matching shortcuts', () => {
    const onEvent = vi.fn()
    const onQuerySuccess = vi.fn()
    const onSessionError = vi.fn()
    const manager = new IgniterCallerClientEventsManager<{ id: string }>()
    manager.configure({
      onEvent,
      shortcuts: { onQuerySuccess, onSessionError },
    })

    const queryEvent: IgniterCallerClientEvent<{ id: string }> = {
      type: 'query',
      event: 'success',
      path: '/users',
      method: 'GET',
      fromCache: false,
      durationMs: 12,
      data: [{ id: '1' }],
      session: { id: 'u1' },
    }
    manager.emit(queryEvent)

    expect(onEvent).toHaveBeenCalledWith(queryEvent)
    expect(onQuerySuccess).toHaveBeenCalledWith(queryEvent)

    const sessionEvent: IgniterCallerClientEvent<{ id: string }> = {
      type: 'session',
      event: 'error',
      strategy: 'ttl',
      error: new Error('boom'),
    }
    manager.emit(sessionEvent)
    expect(onSessionError).toHaveBeenCalledWith(sessionEvent)
  })

  it('narrows discriminated unions for consumers', () => {
    const seen: string[] = []
    const manager = new IgniterCallerClientEventsManager()
    manager.configure({
      onEvent: (event) => {
        if (event.type === 'mutation' && event.event === 'loading') {
          seen.push(`mutation:${event.path}`)
        }
        if (event.type === 'session' && event.event === 'resolved') {
          seen.push(`session:${event.strategy}`)
        }
      },
    })

    manager.emit({
      type: 'mutation',
      event: 'loading',
      path: '/users',
      method: 'POST',
      fromCache: false,
      durationMs: 0,
    })
    manager.emit({
      type: 'session',
      event: 'resolved',
      strategy: 'mount',
      data: null,
      durationMs: 5,
    })

    expect(seen).toEqual(['mutation:/users', 'session:mount'])
  })
})
