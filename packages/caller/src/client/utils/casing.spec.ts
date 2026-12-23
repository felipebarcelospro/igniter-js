import { describe, expect, it } from 'vitest'

import { IgniterCallerClientCasingManager } from './casing'

describe('IgniterCallerClientCasingManager', () => {
  describe('toCamelCase', () => {
    it('converts kebab-case to camelCase', () => {
      expect(IgniterCallerClientCasingManager.toCamelCase('user-profile')).toBe(
        'userProfile',
      )
    })

    it('converts snake_case to camelCase', () => {
      expect(IgniterCallerClientCasingManager.toCamelCase('user_profile')).toBe(
        'userProfile',
      )
    })

    it('converts PascalCase to camelCase', () => {
      expect(IgniterCallerClientCasingManager.toCamelCase('UserProfile')).toBe(
        'userProfile',
      )
    })

    it('returns an empty string for blank input', () => {
      expect(IgniterCallerClientCasingManager.toCamelCase('   ')).toBe('')
    })
  })

  describe('resourceFromTag', () => {
    it('camel-cases tag values', () => {
      expect(IgniterCallerClientCasingManager.resourceFromTag('User Accounts')).toBe(
        'userAccounts',
      )
    })
  })

  describe('resourceFromPath', () => {
    it('uses the first static path segment', () => {
      expect(IgniterCallerClientCasingManager.resourceFromPath('/users/:id')).toBe(
        'users',
      )
    })

    it('skips leading parameter segments', () => {
      expect(
        IgniterCallerClientCasingManager.resourceFromPath('/:orgId/users/:id'),
      ).toBe('users')
    })

    it('camel-cases multi-word segments', () => {
      expect(
        IgniterCallerClientCasingManager.resourceFromPath('/user-accounts/:id'),
      ).toBe('userAccounts')
    })

    it('returns an empty string when no static segment exists', () => {
      expect(IgniterCallerClientCasingManager.resourceFromPath('/:id')).toBe('')
    })
  })
})
