import { describe, expect, it } from 'vitest'
import { IgniterCallerClientRequestManager } from './request.manager'

describe('IgniterCallerClientRequestManager', () => {
  it('set/get/reset headers cookies query credentials', () => {
    const manager = new IgniterCallerClientRequestManager()

    manager.set({
      headers: { 'X-A': '1' },
      cookies: { sid: 'abc' },
      query: { page: '1' },
      credentials: 'include',
    })

    expect(manager.getAll()).toEqual({
      headers: { 'X-A': '1' },
      cookies: { sid: 'abc' },
      query: { page: '1' },
      credentials: 'include',
    })

    manager.set({ headers: { 'X-B': '2' } })
    expect(manager.getAll().headers).toEqual({ 'X-A': '1', 'X-B': '2' })

    manager.reset()
    expect(manager.getAll()).toEqual({})
  })

  it('mergeWithSession lets overlay win', () => {
    const manager = new IgniterCallerClientRequestManager()
    manager.set({
      headers: { 'X-Shared': 'request', 'X-Request': '1' },
      credentials: 'omit',
    })

    const merged = manager.mergeWithSession({
      headers: { 'X-Shared': 'session', 'X-Session': '1' },
      credentials: 'include',
    })

    expect(merged).toEqual({
      headers: {
        'X-Shared': 'request',
        'X-Session': '1',
        'X-Request': '1',
      },
      cookies: {},
      query: {},
      credentials: 'omit',
    })
  })
})
