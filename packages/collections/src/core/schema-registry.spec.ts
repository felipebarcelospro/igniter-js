import { describe, it, expect, vi } from "vitest";
import { IgniterCollectionSchemaRegistry } from "./schema-registry";
import { IgniterCollectionMockAdapter } from "../adapters/mock.adapter";
import { IgniterCollectionPath } from "../utils/path";
import type {
  IgniterCollectionWatchCallback,
  IgniterCollectionWatchEvent,
} from "../types/adapter";

const BASE = "/base";
// Resolve seed paths exactly like the registry does, so these tests run with
// native separators on every platform (POSIX: /base/..., Windows: C:\base\...)
const p = (rel: string) => IgniterCollectionPath.resolve(BASE, rel);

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

describe("IgniterCollectionSchemaRegistry Multi-Source", () => {
  const adapter = IgniterCollectionMockAdapter.create({
    [p(".fractal/schemas/posts.schema.json")]: JSON.stringify({
      name: "posts",
      schema: { title: "string" },
    }),
    [p("plugins/blog/schemas/posts.schema.json")]: JSON.stringify({
      name: "posts",
      schema: { title: "string", tags: "array" },
    }),
    [p("plugins/news/schemas/articles.schema.json")]: JSON.stringify({
      name: "articles",
      schema: { headline: "string" },
    }),
  });

  it("should load schemas from multiple sources", async () => {
    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: [".fractal/schemas", "plugins/blog/schemas"],
      },
      adapter
    );

    const collections = await registry.loadSchemas();

    expect(collections.has("posts")).toBe(true);
    expect(collections.has("blog:posts")).toBe(true);
  });

  it("should expand glob patterns", async () => {
    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: ["plugins/*/schemas"],
      },
      adapter
    );

    const collections = await registry.loadSchemas();

    expect(collections.has("posts")).toBe(true);
    expect(collections.has("articles")).toBe(true);
  });

  it("should resolve conflicts with prefixes", async () => {
    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: [".fractal/schemas", "plugins/*/schemas"],
      },
      adapter
    );

    const collections = await registry.loadSchemas();

    expect(collections.has("posts")).toBe(true); // From .fractal/schemas
    expect(collections.has("blog:posts")).toBe(true); // From plugins/blog/schemas (conflict)
    expect(collections.has("articles")).toBe(true); // From plugins/news/schemas (no conflict)
  });

  it("should use the parent directory of 'schemas' as prefix", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      [p("main/schemas/user.schema.json")]: JSON.stringify({
        name: "user",
        schema: { name: "string" },
      }),
      [p("addons/shop/schemas/user.schema.json")]: JSON.stringify({
        name: "user",
        schema: { name: "string", role: "string" },
      }),
    });

    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: ["main/schemas", "addons/*/schemas"],
      },
      adapter
    );

    const collections = await registry.loadSchemas();

    expect(collections.has("user")).toBe(true); // From main/schemas
    expect(collections.has("shop:user")).toBe(true); // From addons/shop/schemas
  });
});

describe("IgniterCollectionSchemaRegistry - Windows-style paths", () => {
  it("should compute prefixes from Windows-style paths", async () => {
    const registry = new IgniterCollectionSchemaRegistry(
      { basePath: BASE, registryPath: [".fractal/schemas"] },
      new IgniterCollectionMockAdapter()
    );

    const calculatePrefix = (registry as any).calculatePrefix.bind(registry);

    expect(calculatePrefix("C:\\project\\addons\\shop\\schemas\\posts.schema.json")).toBe(
      "shop"
    );
    expect(calculatePrefix("C:\\project\\.fractal\\schemas\\posts.schema.json")).toBe(
      ".fractal"
    );
    expect(calculatePrefix("/base/addons/blog/schemas/posts.schema.json")).toBe(
      "blog"
    );
  });

  it("should detect schema changes when watcher emits Windows paths", async () => {
    const adapter = new WatchableMockAdapter({
      [p(".fractal/schemas/posts.schema.json")]: JSON.stringify({
        name: "posts",
        schema: { title: "string" },
      }),
    });

    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: [".fractal/schemas"],
        filePattern: "*.schema.json",
      },
      adapter
    );

    await registry.loadSchemas();
    expect(registry.hasCollection("posts")).toBe(true);

    const onSchemaChange = vi.fn();
    registry.startWatching(onSchemaChange);

    // Simulate a filesystem event carrying a Windows-style absolute path
    adapter.emit("change", "C:\\base\\.fractal\\schemas\\posts.schema.json");
    await new Promise((resolve) => setTimeout(resolve, 250)); // debounce

    expect(onSchemaChange).toHaveBeenCalledWith("updated", "posts");
    registry.stopWatching();
  });

  it("should ignore watcher events for non-schema files with Windows paths", async () => {
    const adapter = new WatchableMockAdapter({
      [p(".fractal/schemas/posts.schema.json")]: JSON.stringify({
        name: "posts",
        schema: { title: "string" },
      }),
    });

    const registry = new IgniterCollectionSchemaRegistry(
      {
        basePath: BASE,
        registryPath: [".fractal/schemas"],
        filePattern: "*.schema.json",
      },
      adapter
    );

    await registry.loadSchemas();

    const onSchemaChange = vi.fn();
    registry.startWatching(onSchemaChange);

    adapter.emit("change", "C:\\base\\.fractal\\schemas\\notes.txt");
    await new Promise((resolve) => setTimeout(resolve, 250)); // debounce

    expect(onSchemaChange).not.toHaveBeenCalled();
    registry.stopWatching();
  });

  // Full discovery pipeline with a Windows base path. Only runs on Windows,
  // because on POSIX `node:path` treats "C:\..." as a relative segment.
  it.skipIf(process.platform !== "win32")(
    "should discover and auto-prefix collections under a Windows base path",
    async () => {
      const adapter = IgniterCollectionMockAdapter.create({
        "C:\\project\\main\\schemas\\user.schema.json": JSON.stringify({
          name: "user",
          schema: { name: "string" },
        }),
        "C:\\project\\addons\\shop\\schemas\\user.schema.json": JSON.stringify({
          name: "user",
          schema: { name: "string", role: "string" },
        }),
      });

      const registry = new IgniterCollectionSchemaRegistry(
        {
          basePath: "C:\\project",
          registryPath: ["main/schemas", "addons/*/schemas"],
        },
        adapter
      );

      const collections = await registry.loadSchemas();

      expect(collections.has("user")).toBe(true); // From main/schemas
      expect(collections.has("shop:user")).toBe(true); // From addons/shop/schemas (Windows prefix)
    }
  );
});
