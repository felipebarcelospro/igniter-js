import { describe, expect, it } from 'vitest';
import { updateHead, restoreHead } from './head';

describe('head', () => {
  it('updateHead sets document title', () => {
    updateHead({ title: 'Test Page' });
    expect(document.title).toBe('Test Page');
  });

  it('restoreHead restores previous title', () => {
    const prev = updateHead({ title: 'New Title' });
    restoreHead(prev);
    expect(document.title).toBe('Test Page');
  });

  it('updateHead sets meta description', () => {
    updateHead({ description: 'A test page' });
    const meta = document.querySelector('meta[name="description"]');
    expect(meta?.getAttribute('content')).toBe('A test page');
  });
});
