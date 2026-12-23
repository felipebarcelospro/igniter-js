import { afterEach, describe, expect, it, vi } from 'vitest'
import { IgniterCallerEvents } from './events'
import { IgniterCallerManager } from './manager'
import { callerSuccess } from '../utils/response-envelope'

describe('IgniterCallerEvents', () => {
  it('invokes exact URL listeners and cleanup removes them', async () => {
    const events = new IgniterCallerEvents()
    const callback = vi.fn()

    const cleanup = events.on('/users', callback)
    await events.emit('/users', 'GET', callerSuccess([]))
    expect(callback).toHaveBeenCalledTimes(1)

    cleanup()
    await events.emit('/users', 'GET', callerSuccess([]))
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('invokes RegExp pattern listeners', async () => {
    const events = new IgniterCallerEvents()
    const callback = vi.fn()

    events.on(/^\/users\/\d+$/, callback)
    await events.emit('/users/12', 'GET', callerSuccess({ id: '12' }))
    await events.emit('/posts/12', 'GET', callerSuccess({ id: '12' }))

    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('off removes a specific callback without removing siblings', async () => {
    const events = new IgniterCallerEvents()
    const first = vi.fn()
    const second = vi.fn()

    events.on('/health', first)
    events.on('/health', second)
    events.off('/health', first)

    await events.emit('/health', 'GET', callerSuccess({ ok: true }))

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('off removes all listeners for a pattern when callback is omitted', async () => {
    const events = new IgniterCallerEvents()
    const callback = vi.fn()

    events.on('/health', callback)
    events.off('/health')
    await events.emit('/health', 'GET', callerSuccess({ ok: true }))

    expect(callback).not.toHaveBeenCalled()
  })

  it('off removes RegExp listeners selectively', async () => {
    const events = new IgniterCallerEvents()
    const pattern = /^\/users/
    const first = vi.fn()
    const second = vi.fn()

    events.on(pattern, first)
    events.on(pattern, second)
    events.off(pattern, first)

    await events.emit('/users/1', 'GET', callerSuccess({ id: '1' }))

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('passes context with url, method, and timestamp', async () => {
    const events = new IgniterCallerEvents()
    const callback = vi.fn()
    const before = Date.now()

    events.on('/items', callback)
    await events.emit('/items', 'POST', callerSuccess({ id: '1' }))

    const [, context] = callback.mock.calls[0]
    expect(context).toMatchObject({ url: '/items', method: 'POST' })
    expect(context.timestamp).toBeGreaterThanOrEqual(before)
  })

  it('swallows listener errors without interrupting other listeners', async () => {
    const events = new IgniterCallerEvents()
    const failing = vi.fn(async () => {
      throw new Error('listener boom')
    })
    const succeeding = vi.fn()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    events.on('/x', failing)
    events.on('/x', succeeding)

    await events.emit('/x', 'GET', callerSuccess(null))

    expect(failing).toHaveBeenCalled()
    expect(succeeding).toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('clear removes every listener', async () => {
    const events = new IgniterCallerEvents()
    const callback = vi.fn()

    events.on('/a', callback)
    events.on(/\/b/, callback)
    events.clear()

    await events.emit('/a', 'GET', callerSuccess(1))
    await events.emit('/b', 'GET', callerSuccess(1))

    expect(callback).not.toHaveBeenCalled()
  })
})

describe('IgniterCallerManager static events', () => {
  afterEach(() => {
    IgniterCallerManager.off('/users')
    IgniterCallerManager.off(/^\/users\//)
  })

  it('routes on/off through the manager using relative URL patterns', async () => {
    const callback = vi.fn()
    const cleanup = IgniterCallerManager.on('/users', callback)

    await IgniterCallerManager.emitEvent(
      '/users',
      'GET',
      callerSuccess([{ id: '1' }]),
    )

    expect(callback).toHaveBeenCalledTimes(1)
    expect(callback.mock.calls[0][1]).toMatchObject({
      url: '/users',
      method: 'GET',
    })

    cleanup()
    await IgniterCallerManager.emitEvent(
      '/users',
      'GET',
      callerSuccess([{ id: '1' }]),
    )
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('matches RegExp patterns via manager.on', async () => {
    const callback = vi.fn()
    IgniterCallerManager.on(/^\/users\/\d+$/, callback)

    await IgniterCallerManager.emitEvent(
      '/users/99',
      'GET',
      callerSuccess({ id: '99' }),
    )
    await IgniterCallerManager.emitEvent(
      '/users/abc',
      'GET',
      callerSuccess({ id: 'abc' }),
    )

    expect(callback).toHaveBeenCalledTimes(1)
  })
})
