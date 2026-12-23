import { IgniterCollectionView } from "../../../builders/view.builder";
import { createMetricViewSpec } from "../../helpers/view-spec";

export default IgniterCollectionView.create("dashboard")
  .withTitle("Analytics Dashboard")
  .withMetadata({ icon: "chart", order: 1 })
  .withData(async ({ manager }) => {
    const posts = await manager.collections.get('posts').findMany();
    return {
      posts,
      total: posts.length,
    };
  })
  .withSpec({
    root: 'stack',
    elements: {
      stack: {
        type: 'Stack',
        props: { direction: 'vertical', gap: 'md', align: null, justify: null },
        children: ['metric', 'table'],
      },
      metric: {
        type: 'Metric',
        props: {
          label: 'Total',
          value: { $state: '/total' },
          format: 'number',
        },
        children: [],
      },
      table: {
        type: 'Table',
        props: {
          columns: ['title'],
          rows: { $state: '/posts' },
        },
        children: [],
      },
    },
  })
  .build();
