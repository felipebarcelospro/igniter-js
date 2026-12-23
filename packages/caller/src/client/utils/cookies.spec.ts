import { describe, expect, it } from 'vitest'

import { IgniterCallerClientCookiesManager } from './cookies'

describe('IgniterCallerClientCookiesManager', () => {
  describe('buildHeader', () => {
    it('returns undefined for empty or missing cookies', () => {
      expect(IgniterCallerClientCookiesManager.buildHeader()).toBeUndefined()
      expect(IgniterCallerClientCookiesManager.buildHeader({})).toBeUndefined()
    })

    it('serializes cookies into a Cookie header value', () => {
      expect(
        IgniterCallerClientCookiesManager.buildHeader({
          session: 'abc123',
          theme: 'dark',
        }),
      ).toBe('session=abc123; theme=dark')
    })
  })
})
