import type { Spec } from '@json-render/core';

/**
 * Minimal json-render spec for tests (Metric bound to a state path).
 */
export function createMetricViewSpec(statePath = '/totalCount'): Spec {
  return {
    root: 'root',
    elements: {
      root: {
        type: 'Metric',
        props: {
          label: 'Total',
          value: { $state: statePath },
          format: 'number',
        },
        children: [],
      },
    },
  };
}

export function createHeaderListViewSpec(): Spec {
  return {
    root: 'stack',
    elements: {
      stack: {
        type: 'Stack',
        props: {
          direction: 'vertical',
          gap: 'md',
          align: null,
          justify: null,
        },
        children: ['header', 'list'],
      },
      header: {
        type: 'Heading',
        props: { text: { $state: '/title' }, level: 'h2' },
        children: [],
      },
      list: {
        type: 'Text',
        props: { text: { $state: '/items' }, variant: 'body' },
        children: [],
      },
    },
  };
}
