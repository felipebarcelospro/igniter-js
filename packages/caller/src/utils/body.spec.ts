import { describe, expect, it } from 'vitest'

import { IgniterCallerBodyUtils } from './body'

describe('IgniterCallerBodyUtils', () => {
  describe('isRawBody', () => {
    it('returns false for plain objects and nullish values', () => {
      expect(IgniterCallerBodyUtils.isRawBody({})).toBe(false)
      expect(IgniterCallerBodyUtils.isRawBody(null)).toBe(false)
      expect(IgniterCallerBodyUtils.isRawBody(undefined)).toBe(false)
    })

    it('detects URLSearchParams', () => {
      if (typeof URLSearchParams !== 'undefined') {
        expect(
          IgniterCallerBodyUtils.isRawBody(new URLSearchParams('a=1')),
        ).toBe(true)
      }
    })

    it('detects Blob', () => {
      if (typeof Blob !== 'undefined') {
        expect(IgniterCallerBodyUtils.isRawBody(new Blob(['test']))).toBe(true)
      }
    })

    it('detects FormData', () => {
      if (typeof FormData !== 'undefined') {
        expect(IgniterCallerBodyUtils.isRawBody(new FormData())).toBe(true)
      }
    })

    it('detects ArrayBuffer and typed arrays', () => {
      if (typeof ArrayBuffer !== 'undefined') {
        expect(IgniterCallerBodyUtils.isRawBody(new ArrayBuffer(8))).toBe(true)
        expect(IgniterCallerBodyUtils.isRawBody(new Uint8Array([1, 2]))).toBe(
          true,
        )
      }
    })

    it('detects Buffer', () => {
      if (typeof Buffer !== 'undefined') {
        expect(IgniterCallerBodyUtils.isRawBody(Buffer.from('test'))).toBe(true)
      }
    })
  })

  describe('hasFileFields', () => {
    it('returns false for plain objects without files', () => {
      expect(IgniterCallerBodyUtils.hasFileFields({ name: 'x' })).toBe(false)
    })

    it('returns false for raw body types', () => {
      expect(IgniterCallerBodyUtils.hasFileFields(new FormData())).toBe(false)
    })

    it('detects Blob fields', () => {
      if (typeof Blob !== 'undefined') {
        expect(
          IgniterCallerBodyUtils.hasFileFields({ file: new Blob(['x']) }),
        ).toBe(true)
      }
    })

    it('detects File fields', () => {
      if (typeof File !== 'undefined') {
        expect(
          IgniterCallerBodyUtils.hasFileFields({
            file: new File(['x'], 'a.txt'),
          }),
        ).toBe(true)
      }
    })
  })

  describe('toFormData', () => {
    it('converts plain objects with files, arrays, and nested objects', () => {
      if (typeof FormData === 'undefined' || typeof Blob === 'undefined') {
        return
      }

      const blob = new Blob(['hello'], { type: 'text/plain' })
      const form = IgniterCallerBodyUtils.toFormData({
        file: blob,
        tags: ['a', 'b'],
        meta: { nested: true },
        count: 2,
        skip: null,
        empty: undefined,
      })

      expect(form).toBeInstanceOf(FormData)
      expect(form.get('file')).toBeInstanceOf(Blob)
      expect(form.getAll('tags')).toEqual(['a', 'b'])
      expect(form.get('meta')).toBe(JSON.stringify({ nested: true }))
      expect(form.get('count')).toBe('2')
      expect(form.get('skip')).toBeNull()
    })

    it('appends File instances directly', () => {
      if (typeof FormData === 'undefined' || typeof File === 'undefined') {
        return
      }

      const file = new File(['data'], 'doc.txt', { type: 'text/plain' })
      const form = IgniterCallerBodyUtils.toFormData({ attachment: file })

      expect(form.get('attachment')).toBe(file)
    })
  })

  describe('normalizeBodyForFetch', () => {
    it('auto-converts file-bearing objects to FormData', () => {
      if (typeof FormData === 'undefined' || typeof Blob === 'undefined') {
        return
      }

      const input = { file: new Blob(['x']), name: 'doc' }
      const normalized = IgniterCallerBodyUtils.normalizeBodyForFetch(input)
      expect(normalized).toBeInstanceOf(FormData)

      const plain = { name: 'doc' }
      expect(IgniterCallerBodyUtils.normalizeBodyForFetch(plain)).toBe(plain)
    })

    it('leaves raw bodies untouched', () => {
      if (typeof FormData === 'undefined') return

      const form = new FormData()
      expect(IgniterCallerBodyUtils.normalizeBodyForFetch(form)).toBe(form)
    })
  })

  describe('normalizeHeadersForBody', () => {
    it('removes Content-Type for FormData bodies (case-insensitive)', () => {
      if (typeof FormData === 'undefined') {
        return
      }

      const form = new FormData()
      const headers = {
        'content-type': 'multipart/form-data; boundary=abc',
        'X-Test': 'true',
      }

      expect(
        IgniterCallerBodyUtils.normalizeHeadersForBody(headers, form),
      ).toEqual({ 'X-Test': 'true' })
    })

    it('preserves headers for non-FormData bodies', () => {
      const headers = {
        'Content-Type': 'application/json',
        'X-Test': 'true',
      }

      expect(
        IgniterCallerBodyUtils.normalizeHeadersForBody(headers, { a: 1 }),
      ).toEqual(headers)
    })

    it('returns undefined when headers are undefined', () => {
      if (typeof FormData === 'undefined') return

      expect(
        IgniterCallerBodyUtils.normalizeHeadersForBody(undefined, new FormData()),
      ).toBeUndefined()
    })
  })
})
