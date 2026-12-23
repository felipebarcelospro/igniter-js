import { describe, expect, it } from 'vitest'

import { IgniterCallerHttpMock } from './testing'
import { IgniterCallerError } from '../errors/caller.error'

describe('IgniterCallerHttpMock', () => {
  describe('mockResponse', () => {
    it('creates success envelope with ok true', () => {
      const result = IgniterCallerHttpMock.mockResponse({ ok: true })
      expect(result.ok).toBe(true)
      expect(result.data).toEqual({ ok: true })
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(200)
    })

    it('preserves complex nested data', () => {
      const data = { users: [{ id: '1' }], meta: { total: 1 } }
      const result = IgniterCallerHttpMock.mockResponse(data)
      expect(result.data).toEqual(data)
    })
  })

  describe('mockError', () => {
    it('creates failure envelope with default message', () => {
      const result = IgniterCallerHttpMock.mockError('IGNITER_CALLER_UNKNOWN_ERROR')
      expect(result.ok).toBe(false)
      expect(result.data).toBeUndefined()
      expect(result.error).toBeInstanceOf(IgniterCallerError)
      expect(result.error?.code).toBe('IGNITER_CALLER_UNKNOWN_ERROR')
      expect(result.error?.message).toBe('Mock error')
    })

    it('accepts custom error message', () => {
      const result = IgniterCallerHttpMock.mockError(
        'IGNITER_CALLER_TIMEOUT',
        'timed out',
      )
      expect(result.error?.message).toBe('timed out')
      expect(result.error?.code).toBe('IGNITER_CALLER_TIMEOUT')
    })
  })

  describe('mockFile', () => {
    it('creates file from string content', () => {
      const result = IgniterCallerHttpMock.mockFile('file.txt', 'content')
      expect(result.error).toBeNull()
      expect(result.file?.name).toBe('file.txt')
      expect(result.file).toBeInstanceOf(File)
    })

    it('creates file from Blob content', () => {
      const blob = new Blob(['binary'], { type: 'application/octet-stream' })
      const result = IgniterCallerHttpMock.mockFile('data.bin', blob)
      expect(result.file?.name).toBe('data.bin')
      expect(result.file?.size).toBe(blob.size)
    })
  })

  describe('mockFileError', () => {
    it('creates failed file download with default message', () => {
      const result = IgniterCallerHttpMock.mockFileError()
      expect(result.file).toBeNull()
      expect(result.error).toBeInstanceOf(IgniterCallerError)
      expect((result.error as IgniterCallerError).message).toBe('Mock file error')
      expect((result.error as IgniterCallerError).code).toBe(
        'IGNITER_CALLER_UNKNOWN_ERROR',
      )
    })

    it('accepts custom error message', () => {
      const result = IgniterCallerHttpMock.mockFileError('download failed')
      expect((result.error as IgniterCallerError).message).toBe('download failed')
    })
  })
})
