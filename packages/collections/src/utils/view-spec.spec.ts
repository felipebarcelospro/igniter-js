import { describe, it, expect } from 'vitest';
import { mergeViewSpecState, validateViewSpec } from './view-spec';
import { createMetricViewSpec } from '../tests/helpers/view-spec';

describe('view-spec utilities', () => {
  it('should merge hook state into spec without changing elements', () => {
    const base = createMetricViewSpec('/totalCount');
    const merged = mergeViewSpecState(
      { ...base, state: { totalCount: 1 } },
      { totalCount: 42, extra: 'x' }
    );

    expect(merged.state?.totalCount).toBe(42);
    expect(merged.state?.extra).toBe('x');
    expect(merged.root).toBe(base.root);
    expect(merged.elements).toEqual(base.elements);
  });

  it('should validate a structurally valid spec', () => {
    const spec = mergeViewSpecState(createMetricViewSpec(), { totalCount: 1 });
    const result = validateViewSpec(spec);
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});
