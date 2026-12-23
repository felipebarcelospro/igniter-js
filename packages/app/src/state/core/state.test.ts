import { describe, expect, it } from 'vitest';
import { IgniterState } from '../builder/builder';

describe('IgniterState namespaces', () => {
  it('writes actions into the active namespace', async () => {
    const viewportStore = IgniterState.create('viewport')
      .withState({
        tasks: { dialog: { visible: false } },
      })
      .withNamespace({
        resolver: ({ namespaces }) => namespaces.workspaceId,
        strategy: 'memory-partition',
      })
      .addAction('toggleTaskDialog', (ctx) => (visible?: boolean) => {
        ctx.state.set((state) => ({
          tasks: {
            dialog: {
              visible: visible ?? !state.tasks.dialog.visible,
            },
          },
        }));
      })
      .build();

    const stores = IgniterState.router({
      prefix: 'igniter-test',
      stores: {
        viewport: viewportStore,
      },
    });

    await stores.viewport.init();

    expect(stores.viewport.state.tasks.dialog.visible).toBe(false);

    await stores.namespace.set({ workspaceId: 'workspace-a' });
    expect(stores.viewport.state.tasks.dialog.visible).toBe(false);

    stores.viewport.actions.toggleTaskDialog(true);
    expect(stores.viewport.state.tasks.dialog.visible).toBe(true);

    await stores.namespace.set({ workspaceId: 'workspace-b' });
    expect(stores.viewport.state.tasks.dialog.visible).toBe(false);

    stores.viewport.actions.toggleTaskDialog(true);
    expect(stores.viewport.state.tasks.dialog.visible).toBe(true);

    await stores.namespace.set({ workspaceId: 'workspace-a' });
    expect(stores.viewport.state.tasks.dialog.visible).toBe(true);
  });
});
