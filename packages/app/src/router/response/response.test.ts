import { describe, expect, it } from 'vitest';
import { IgniterResponse } from './response';

describe('IgniterResponse', () => {
  it('throws redirect', () => {
    const res = new IgniterResponse();
    expect(() => res.redirect('/login')).toThrow();
  });

  it('throws notFound', () => {
    const res = new IgniterResponse();
    expect(() => res.notFound()).toThrow();
  });
});
