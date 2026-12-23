/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { IgniterCallerClientVisibilityManager } from './visibility.manager'

describe('IgniterCallerClientVisibilityManager', () => {
  const originalVisibility = Object.getOwnPropertyDescriptor(
    Document.prototype,
    'visibilityState',
  )

  afterEach(() => {
    if (originalVisibility) {
      Object.defineProperty(document, 'visibilityState', originalVisibility)
    }
    vi.unstubAllGlobals()
  })

  it('isDocumentVisible returns true when document is visible', () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    expect(IgniterCallerClientVisibilityManager.isDocumentVisible()).toBe(true)
  })

  it('isDocumentVisible returns false when document is hidden', () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    expect(IgniterCallerClientVisibilityManager.isDocumentVisible()).toBe(false)
  })

  it('observe with null element immediately reports visible and cleans up', () => {
    const onChange = vi.fn()
    const cleanup = IgniterCallerClientVisibilityManager.observe(null, onChange)
    expect(onChange).toHaveBeenCalledWith(true)
    expect(() => cleanup()).not.toThrow()
  })

  it('observe uses IntersectionObserver when available', () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    let callback: IntersectionObserverCallback | undefined

    class FakeIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb
      }
      observe = observe
      disconnect = disconnect
      unobserve = vi.fn()
      takeRecords = () => []
      root = null
      rootMargin = ''
      thresholds = []
    }

    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)

    const el = document.createElement('div')
    const onChange = vi.fn()
    const cleanup = IgniterCallerClientVisibilityManager.observe(el, onChange)

    expect(observe).toHaveBeenCalledWith(el)

    callback?.(
      [{ isIntersecting: false } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    )
    expect(onChange).toHaveBeenCalledWith(false)

    callback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    )
    expect(onChange).toHaveBeenCalledWith(true)

    cleanup()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('observe falls back to visible when IntersectionObserver is missing', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const onChange = vi.fn()
    const el = document.createElement('div')
    const cleanup = IgniterCallerClientVisibilityManager.observe(el, onChange)
    expect(onChange).toHaveBeenCalledWith(true)
    cleanup()
  })
})
