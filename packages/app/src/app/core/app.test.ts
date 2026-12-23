import { describe, expect, it } from 'vitest';
import { IgniterApp } from './app';

describe('IgniterApp', () => {
  it('creates a builder instance', () => {
    const builder = IgniterApp.create();
    expect(builder).toBeDefined();
    expect(typeof builder.build).toBe('function');
  });

  it('builds with client and context', () => {
    const app = IgniterApp.create()
      .withClient({ api: { users: { list: { mutate: async () => [] } } } })
      .withContext(async () => ({ user: null }))
      .build();

    expect(app.rootRoute).toBeDefined();
    expect(app.client).toBeDefined();
    expect(typeof app.page).toBe('function');
    expect(typeof app.layout).toBe('function');
    expect(typeof app.middleware).toBe('function');
  });
});
