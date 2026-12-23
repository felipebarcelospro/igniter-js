import { describe, it, expect, vi, beforeEach } from "vitest";
import { IgniterCollectionViewRegistry } from "./view-registry";
import { IgniterCollectionMockAdapter } from "../adapters/mock.adapter";
import { IgniterCollectionPath } from "../utils/path";
import type { IgniterCollectionViewDefinition } from "../types/view";
import type {
  IgniterCollectionWatchCallback,
  IgniterCollectionWatchEvent,
} from "../types/adapter";
import { createMetricViewSpec } from "../tests/helpers/view-spec";

const BASE = "/test";
// Resolve seed paths exactly like the registry does, so these tests run with
// native separators on every platform (POSIX: /test/..., Windows: C:\test\...)
const p = (rel: string) => IgniterCollectionPath.resolve(BASE, rel);

function minimalViewJson(overrides: Partial<IgniterCollectionViewDefinition> = {}): IgniterCollectionViewDefinition {
  return {
    name: "dashboard",
    title: "Dashboard",
    spec: createMetricViewSpec(),
    getData: "./hooks/dashboard.ts",
    ...overrides,
  };
}

/**
 * Mock adapter that supports watch(), so registry watcher pipelines can be
 * tested with simulated filesystem events on any OS.
 */
class WatchableMockAdapter extends IgniterCollectionMockAdapter {
  private callback?: IgniterCollectionWatchCallback;

  watch(_path: string, callback: IgniterCollectionWatchCallback): () => void {
    this.callback = callback;
    return () => {
      this.callback = undefined;
    };
  }

  emit(event: IgniterCollectionWatchEvent, path: string): void {
    this.callback?.(event, path);
  }
}

describe("IgniterCollectionViewRegistry", () => {
  let mockAdapter: IgniterCollectionMockAdapter;
  let registry: IgniterCollectionViewRegistry;

  beforeEach(() => {
    mockAdapter = new IgniterCollectionMockAdapter();
    registry = new IgniterCollectionViewRegistry(
      { registryPath: p("views"), basePath: BASE },
      mockAdapter
    );
  });

  it("should load views from JSON files", async () => {
    const viewData = minimalViewJson();

    mockAdapter.files.set(p("views/dashboard.view.json"), JSON.stringify(viewData));
    mockAdapter.files.set(p("views"), "");

    const views = await registry.loadViews();

    expect(views.has("dashboard")).toBe(true);
    expect(views.get("dashboard")?.title).toBe("Dashboard");
    expect(views.get("dashboard")?.spec.root).toBe("root");
  });

  it("should resolve getData paths relative to basePath", async () => {
    const viewData = minimalViewJson();

    mockAdapter.files.set(p("views/dashboard.view.json"), JSON.stringify(viewData));

    await registry.loadViews();
    const view = registry.getView("dashboard");

    expect(view?.getData).toBe(p("hooks/dashboard.ts"));
  });

  it("should reject legacy tree field in JSON files", async () => {
    const legacy = {
      name: "legacy",
      title: "Legacy",
      tree: [],
      getData: "./hooks/d.ts",
    };

    mockAdapter.files.set(p("views/legacy.view.json"), JSON.stringify(legacy));

    const views = await registry.loadViews();
    expect(views.has("legacy")).toBe(false);
  });

  it("should reject views without spec", async () => {
    const invalid = {
      name: "invalid",
      title: "Invalid",
      getData: "./hooks/d.ts",
    };

    mockAdapter.files.set(p("views/invalid.view.json"), JSON.stringify(invalid));

    const views = await registry.loadViews();
    expect(views.has("invalid")).toBe(false);
  });

  it("should detect naming conflicts and auto-prefix", async () => {
    const viewData1 = minimalViewJson({ title: "Dashboard 1", getData: "./hooks/d1.ts" });
    const viewData2 = minimalViewJson({ title: "Dashboard 2", getData: "./hooks/d2.ts" });

    mockAdapter.files.set(p("views/admin/dashboard.view.json"), JSON.stringify(viewData1));
    mockAdapter.files.set(p("views/public/dashboard.view.json"), JSON.stringify(viewData2));

    const nestedRegistry = new IgniterCollectionViewRegistry(
      { registryPath: p("views"), basePath: BASE, filePattern: "**/*.view.{json,ts}" },
      mockAdapter
    );
    const views = await nestedRegistry.loadViews();

    expect(views.has("admin:dashboard")).toBe(true);
    expect(views.has("public:dashboard")).toBe(true);
    expect(views.has("dashboard")).toBe(false);
  });

  it("should refresh and reload views", async () => {
    const viewData = minimalViewJson({ getData: "./hooks/d.ts" });
    mockAdapter.files.set(p("views/dashboard.view.json"), JSON.stringify(viewData));

    await registry.loadViews();
    expect(registry.hasView("dashboard")).toBe(true);

    const newViewData = minimalViewJson({
      name: "analytics",
      title: "Analytics",
      getData: "./hooks/a.ts",
    });
    mockAdapter.files.set(p("views/analytics.view.json"), JSON.stringify(newViewData));

    await registry.refresh();
    expect(registry.hasView("analytics")).toBe(true);
  });

  it("should return empty map when no views found", async () => {
    const views = await registry.loadViews();
    expect(views.size).toBe(0);
  });
});

describe("IgniterCollectionViewRegistry - Windows-style paths", () => {
  it("should compute prefixes from Windows-style paths", async () => {
    const registry = new IgniterCollectionViewRegistry(
      { registryPath: p("views"), basePath: BASE },
      new IgniterCollectionMockAdapter()
    );

    const calculatePrefix = (registry as any).calculatePrefix.bind(registry);

    expect(calculatePrefix("C:\\project\\views\\admin\\dashboard.view.json")).toBe(
      "admin"
    );
    expect(calculatePrefix("C:\\project\\views\\public\\dashboard.view.json")).toBe(
      "public"
    );
    expect(calculatePrefix("/test/views/admin/dashboard.view.json")).toBe("admin");
  });

  it("should detect view changes when watcher emits Windows paths", async () => {
    const adapter = new WatchableMockAdapter({
      [p("views/dashboard.view.json")]: JSON.stringify(minimalViewJson()),
    });

    const registry = new IgniterCollectionViewRegistry(
      { registryPath: p("views"), basePath: BASE, filePattern: "*.view.json" },
      adapter
    );

    await registry.loadViews();
    expect(registry.hasView("dashboard")).toBe(true);

    const onViewChange = vi.fn();
    registry.startWatching(onViewChange);

    // Simulate a filesystem event carrying a Windows-style absolute path
    adapter.emit("change", "C:\\test\\views\\dashboard.view.json");
    await new Promise((resolve) => setTimeout(resolve, 250)); // debounce

    expect(onViewChange).toHaveBeenCalledWith("updated", "dashboard");
    registry.stopWatching();
  });

  it("should ignore watcher events for non-view files with Windows paths", async () => {
    const adapter = new WatchableMockAdapter({
      [p("views/dashboard.view.json")]: JSON.stringify(minimalViewJson()),
    });

    const registry = new IgniterCollectionViewRegistry(
      { registryPath: p("views"), basePath: BASE, filePattern: "*.view.json" },
      adapter
    );

    await registry.loadViews();

    const onViewChange = vi.fn();
    registry.startWatching(onViewChange);

    adapter.emit("change", "C:\\test\\views\\notes.txt");
    await new Promise((resolve) => setTimeout(resolve, 250)); // debounce

    expect(onViewChange).not.toHaveBeenCalled();
    registry.stopWatching();
  });

  // Full discovery pipeline with a Windows base path. Only runs on Windows,
  // because on POSIX `node:path` treats "C:\..." as a relative segment.
  it.skipIf(process.platform !== "win32")(
    "should discover and auto-prefix views under a Windows base path",
    async () => {
      const viewData1 = minimalViewJson({ title: "Dashboard 1", getData: "./hooks/d1.ts" });
      const viewData2 = minimalViewJson({ title: "Dashboard 2", getData: "./hooks/d2.ts" });

      const adapter = IgniterCollectionMockAdapter.create({
        "C:\\project\\views\\admin\\dashboard.view.json": JSON.stringify(viewData1),
        "C:\\project\\views\\public\\dashboard.view.json": JSON.stringify(viewData2),
      });

      const nestedRegistry = new IgniterCollectionViewRegistry(
        { registryPath: "views", basePath: "C:\\project", filePattern: "**/*.view.{json,ts}" },
        adapter
      );
      const views = await nestedRegistry.loadViews();

      expect(views.has("admin:dashboard")).toBe(true);
      expect(views.has("public:dashboard")).toBe(true);
      expect(views.has("dashboard")).toBe(false);
    }
  );
});
