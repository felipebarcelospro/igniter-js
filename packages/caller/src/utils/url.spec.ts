import { describe, expect, it } from 'vitest'

import { IgniterCallerUrlUtils } from './url'

describe('IgniterCallerUrlUtils', () => {
  it('builds URLs with baseURL and query params', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users',
      baseURL: 'https://api.test',
      query: { q: 'ada', page: 2, active: true },
    })

    expect(result).toContain('https://api.test/users')
    expect(result).toContain('q=ada')
    expect(result).toContain('page=2')
    expect(result).toContain('active=true')
  })

  it('keeps absolute URLs intact', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: 'https://example.com/health',
      baseURL: 'https://api.test',
    })

    expect(result).toBe('https://example.com/health')
  })

  it('replaces path parameters from query bag for compatibility', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id/posts/:postId',
      baseURL: 'https://api.test',
      query: { id: '123', postId: '456', sort: 'desc' },
    })

    expect(result).toBe('https://api.test/users/123/posts/456?sort=desc')
  })

  it('supports explicit pathParams and array query values', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id',
      baseURL: 'https://api.test',
      pathParams: { id: '1' },
      query: { tags: ['a', 'b'], empty: undefined, nil: null },
    })

    expect(result).toBe('https://api.test/users/1?tags=a&tags=b')
  })

  it('splits legacy params into path and query', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id',
      baseURL: 'https://api.test',
      params: { id: '9', page: 1 },
    })

    expect(result).toBe('https://api.test/users/9?page=1')
  })

  it('throws when path params are missing under strict mode', () => {
    expect(() =>
      IgniterCallerUrlUtils.buildUrl({
        url: '/users/:id',
        baseURL: 'https://api.test',
      }),
    ).toThrow(/Missing path parameter/)
  })

  it('allows unresolved path params when strictPathParams is false', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id',
      baseURL: 'https://api.test',
      strictPathParams: false,
    })

    expect(result).toBe('https://api.test/users/:id')
  })

  it('encodes special characters in path values', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id',
      pathParams: { id: 'a/b c' },
    })

    expect(result).toContain('/users/a%2Fb%20c')
  })

  it('appends query params to URLs that already contain a query string', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/search?existing=1',
      baseURL: 'https://api.test',
      query: { q: 'hello', page: 2 },
    })

    expect(result).toBe('https://api.test/search?existing=1&q=hello&page=2')
  })

  it('omits null and undefined query values', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/items',
      query: { keep: 'yes', dropNull: null, dropUndef: undefined },
    })

    expect(result).toBe('/items?keep=yes')
  })

  it('lets legacy params override pathParams for the same key', () => {
    const result = IgniterCallerUrlUtils.buildUrl({
      url: '/users/:id',
      pathParams: { id: 'from-path' },
      params: { id: 'from-legacy', page: 1 },
    })

    expect(result).toBe('/users/from-legacy?page=1')
  })
})
