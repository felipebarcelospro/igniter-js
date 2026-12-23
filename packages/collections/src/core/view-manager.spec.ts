import { describe, it, expect, vi, beforeEach } from "vitest";
import { IgniterCollectionViewManager } from "./view-manager";
import type { IgniterCollectionViewDefinition } from "../types/view";
import { z } from "zod";
import { createMetricViewSpec } from "../tests/helpers/view-spec";

describe("IgniterCollectionViewManager", () => {
  let mockManager: any;
  let mockTelemetry: any;

  const views: IgniterCollectionViewDefinition[] = [
    {
      name: "dashboard",
      title: "Dashboard",
      spec: createMetricViewSpec('/totalCount'),
      getData: async () => ({
        posts: [{ id: "1", val: 10 }, { id: "2", val: 20 }],
        totalCount: 2,
      }),
      metadata: { icon: "chart", order: 1 },
    },
    {
      name: "custom-shape",
      title: "Custom Shape",
      spec: {
        root: 'root',
        elements: {
          root: {
            type: 'Text',
            props: { text: { $state: '/title' }, variant: 'body' },
            children: [],
          },
        },
      },
      getData: async () => ({
        title: "Hello",
        items: ["a", "b", "c"],
      }),
    },
    {
      name: "with-actions",
      title: "With Actions",
      spec: createMetricViewSpec('/count'),
      getData: async () => ({ count: 0, items: [] }),
      actions: {
        "test-action": {
          description: "A test action",
          params: z.object({ id: z.string() }) as any,
          handler: async ({ params }) => ({
            success: true,
            data: { receivedId: params.id },
          }),
        },
        "patch-action": {
          description: "Returns state updates",
          handler: async () => ({
            success: true,
            updates: { '/count': 5 },
          }),
        },
      },
    },
    {
      name: "with-default-state",
      title: "Default State",
      spec: {
        root: 'root',
        state: { totalCount: 1 },
        elements: {
          root: {
            type: 'Metric',
            props: {
              label: 'Total',
              value: { $state: '/totalCount' },
              format: 'number',
            },
            children: [],
          },
        },
      },
      getData: async () => ({ totalCount: 99 }),
    },
  ];

  beforeEach(() => {
    mockTelemetry = {
      emit: vi.fn().mockResolvedValue(undefined),
    };
    mockManager = {
      telemetry: mockTelemetry,
      posts: {
        findMany: vi.fn().mockResolvedValue([
          { id: "1", data: { val: 10 } },
          { id: "2", data: { val: 20 } },
        ]),
      },
    };
  });

  it("should list all views", () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    expect(manager.list()).toHaveLength(4);
    expect(manager.list()[0].name).toBe("dashboard");
  });

  it("should get a specific view instance", () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const view = manager.get("dashboard");
    expect(view).toBeDefined();
    expect(view?.definition.name).toBe("dashboard");
  });

  it("should include metadata in view definitions", () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const view = manager.get("dashboard");
    expect(view?.definition.metadata).toEqual({ icon: "chart", order: 1 });
  });

  it("should render a view with merged spec state", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.render("dashboard");

    expect(result.spec.state?.totalCount).toBe(2);
    expect(result.spec.state?.posts).toHaveLength(2);
    expect(result.spec.root).toBe("root");
    expect(result.spec.elements).toEqual(views[0].spec.elements);
    expect(result.renderedAt).toBeDefined();
    expect(mockTelemetry.emit).toHaveBeenCalledWith(
      "igniter.collections.view.render.started",
      expect.any(Object)
    );
    expect(mockTelemetry.emit).toHaveBeenCalledWith(
      "igniter.collections.view.render.success",
      expect.any(Object)
    );
  });

  it("should merge getData over default spec.state", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.render("with-default-state");

    expect(result.spec.state?.totalCount).toBe(99);
  });

  it("should pass manager to getData hook", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.render("dashboard");

    expect(result.spec.state?.posts).toHaveLength(2);
  });

  it("should return custom state shapes from getData", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.render("custom-shape");

    expect(result.spec.state?.title).toBe("Hello");
    expect(result.spec.state?.items).toEqual(["a", "b", "c"]);
  });

  it("should list available actions", () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const actions = manager.listActions("with-actions");
    expect(actions).toEqual(["test-action", "patch-action"]);
  });

  it("should execute an action with validation", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.executeAction("with-actions", "test-action", { id: "123" });

    expect(result.success).toBe(true);
    expect(result.data.receivedId).toBe("123");
    expect(mockTelemetry.emit).toHaveBeenCalledWith(
      "igniter.collections.view.action.started",
      expect.any(Object)
    );
    expect(mockTelemetry.emit).toHaveBeenCalledWith(
      "igniter.collections.view.action.success",
      expect.any(Object)
    );
  });

  it("should return updates from action handlers", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });
    const result = await manager.executeAction("with-actions", "patch-action", {});

    expect(result.success).toBe(true);
    expect(result.updates).toEqual({ '/count': 5 });
  });

  it("should throw error if action parameters are invalid", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });

    await expect(manager.executeAction("with-actions", "test-action", { id: 123 }))
      .rejects.toThrow("Invalid action parameters");

    expect(mockTelemetry.emit).toHaveBeenCalledWith(
      "igniter.collections.view.action.error",
      expect.any(Object)
    );
  });

  it("should throw error if view not found", async () => {
    const manager = new IgniterCollectionViewManager({ views, manager: mockManager });

    await expect(manager.render("unknown"))
      .rejects.toThrow("View not found");
  });

  it("should throw error if view has no getData", async () => {
    const badViews: IgniterCollectionViewDefinition[] = [
      {
        name: "bad",
        title: "Bad View",
        spec: createMetricViewSpec(),
      } as any,
    ];
    const manager = new IgniterCollectionViewManager({ views: badViews, manager: mockManager });

    await expect(manager.render("bad"))
      .rejects.toThrow("missing required getData hook");
  });
});
