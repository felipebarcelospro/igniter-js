/**
 * Structural sharing helpers for preserving referential equality in client state updates.
 */
export class IgniterCallerClientStructuralShareManager {
  /**
   * Prevents instantiation; all helpers are static.
   */
  private constructor() {}

  /**
   * Returns `b` while reusing references from `a` wherever values are deeply equal.
   *
   * This preserves referential stability for unchanged branches, which helps React
   * consumers avoid unnecessary re-renders when data is structurally equal.
   *
   * @typeParam T - Shared value type for both inputs.
   * @param a - Previous value.
   * @param b - Next value.
   * @returns `a` when deeply equal to `b`, otherwise `b` with reused child references.
   */
  static replaceEqualDeep<T>(a: T, b: T): T {
    if (a === b) {
      return a
    }

    const isArray = IgniterCallerClientStructuralShareManager.isPlainArray(a)
      && IgniterCallerClientStructuralShareManager.isPlainArray(b)

    if (isArray) {
      if (a.length !== b.length) {
        return b
      }

      let unchanged = true
      const next = b.map((item, index) => {
        const replaced = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
          a[index],
          item,
        )

        if (replaced !== a[index]) {
          unchanged = false
        }

        return replaced
      })

      return unchanged ? a : (next as T)
    }

    if (
      IgniterCallerClientStructuralShareManager.isPlainObject(a)
      && IgniterCallerClientStructuralShareManager.isPlainObject(b)
    ) {
      const aRecord = a as Record<string, unknown>
      const bRecord = b as Record<string, unknown>
      const aKeys = Object.keys(aRecord)
      const bKeys = Object.keys(bRecord)

      if (aKeys.length !== bKeys.length) {
        return b
      }

      if (!bKeys.every((key) => Object.prototype.hasOwnProperty.call(aRecord, key))) {
        return b
      }

      let unchanged = true
      const next: Record<string, unknown> = {}

      for (const key of bKeys) {
        const replaced = IgniterCallerClientStructuralShareManager.replaceEqualDeep(
          aRecord[key],
          bRecord[key],
        )

        if (replaced !== aRecord[key]) {
          unchanged = false
        }

        next[key] = replaced
      }

      return unchanged ? a : (next as T)
    }

    return b
  }

  /**
   * Checks whether a value is a plain object created via `{}` or `Object.create(null)`.
   *
   * @param value - Value to inspect.
   * @returns `true` when the value is a plain object.
   */
  private static isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
      return false
    }

    const prototype = Object.getPrototypeOf(value)
    return prototype === null || prototype === Object.prototype
  }

  /**
   * Checks whether a value is a plain array.
   *
   * @param value - Value to inspect.
   * @returns `true` when the value is an array.
   */
  private static isPlainArray(value: unknown): value is unknown[] {
    return Array.isArray(value)
  }
}
