import { describe, expect, it } from 'vitest'

import { IgniterCallerClientStructuralShareManager } from './structural-share'

describe('IgniterCallerClientStructuralShareManager', () => {
  describe('replaceEqualDeep', () => {
    it('returns the previous reference when values are strictly equal', () => {
      const value = { id: 1, name: 'Ada' }
      expect(
        IgniterCallerClientStructuralShareManager.replaceEqualDeep(value, value),
      ).toBe(value)
    })

    it('reuses previous references for deeply equal plain objects', () => {
      const previous = { id: 1, nested: { active: true } }
      const next = { id: 1, nested: { active: true } }

      const result = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
        previous,
        next,
      )

      expect(result).toBe(previous)
      expect(result.nested).toBe(previous.nested)
    })

    it('returns a new value when structures differ', () => {
      const previous = { id: 1, nested: { active: true } }
      const next = { id: 1, nested: { active: false } }

      const result = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
        previous,
        next,
      )

      expect(result).toEqual(next)
      expect(result).not.toBe(previous)
      expect(result.nested).not.toBe(previous.nested)
    })

    it('reuses previous array references when items are deeply equal', () => {
      const previous = [{ id: 1 }, { id: 2 }]
      const next = [{ id: 1 }, { id: 2 }]

      const result = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
        previous,
        next,
      )

      expect(result).toBe(previous)
      expect(result[0]).toBe(previous[0])
      expect(result[1]).toBe(previous[1])
    })

    it('returns primitive next values when they differ', () => {
      expect(
        IgniterCallerClientStructuralShareManager.replaceEqualDeep(1, 2),
      ).toBe(2)
    })
  })
})
