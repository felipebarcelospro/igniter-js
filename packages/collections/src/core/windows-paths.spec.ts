import { describe, it, expect, vi } from "vitest";
import { win32 } from "node:path";
import { IgniterCollectionModelManager } from "../core/model";
import { IgniterCollectionMockAdapter } from "../adapters/mock.adapter";

/**
 * Cross-platform regression tests.
 *
 * On Windows, filesystem adapters return absolute paths with backslash
 * separators (e.g. `C:\Users\dev\...`). These tests simulate that by seeding
 * the mock adapter with pure win32 paths (built with `node:path.win32`) while
 * running on any OS.
 *
 * They guard the pipeline `list -> extract -> read -> parse` used by
 * findMany/findUnique, which previously returned no documents for
 * Windows-style paths (the path regex in IgniterCollectionPath.extract was
 * built with `/` literals only).
 */
describe("IgniterCollectionModelManager - Windows-style paths", () => {
  const WINDOWS_BASE = win32.join("C:\\", "Users", "dev", "project");

  const createModel = (
    adapter: IgniterCollectionMockAdapter,
    basePath: string
  ) => {
    return new IgniterCollectionModelManager<{ role: string }>({
      basePath,
      adapter,
      manager: {
        emit: vi.fn().mockResolvedValue(undefined),
        telemetry: {
          emit: vi.fn().mockResolvedValue(undefined),
        },
      } as any,
      definition: {
        name: "agents",
        patterns: [".fractal/agents/{id}/AGENT.md"],
        defaultIdGenerator: () => "id-123",
        hooks: {},
        subCollections: new Map(),
      } as any,
    });
  };

  it("should list documents seeded with pure win32 paths", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    adapter.files.set(
      win32.join(WINDOWS_BASE, ".fractal", "agents", "atlas", "AGENT.md"),
      "---\nrole: orchestrator\n---"
    );
    adapter.files.set(
      win32.join(WINDOWS_BASE, ".fractal", "agents", "nova", "AGENT.md"),
      "---\nrole: explorer\n---"
    );

    const model = createModel(adapter, WINDOWS_BASE);
    const docs = await model.findMany();

    expect(docs.map((d) => (d as any).id).sort()).toEqual(["atlas", "nova"]);
    expect(docs.find((d) => (d as any).id === "atlas")).toMatchObject({
      role: "orchestrator",
    });
  });

  it("should find a unique document seeded with a pure win32 path", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    adapter.files.set(
      win32.join(WINDOWS_BASE, ".fractal", "agents", "atlas", "AGENT.md"),
      "---\nrole: orchestrator\n---"
    );

    const model = createModel(adapter, WINDOWS_BASE);
    const doc = await model.findUnique({ where: { id: "atlas" } as any });

    expect(doc).not.toBeNull();
    expect((doc as any)?.id).toBe("atlas");
    expect((doc as any)?.role).toBe("orchestrator");
  });

  it("should return null for findUnique when the Windows-style file is missing", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    const model = createModel(adapter, WINDOWS_BASE);

    const doc = await model.findUnique({ where: { id: "ghost" } as any });
    expect(doc).toBeNull();
  });

  // Full create/update/delete round-trip. The base path is a plain relative
  // path: on POSIX it resolves to `/base/...`, and on Windows CI it resolves
  // to `C:\base\...` (native separators), so this same test exercises the
  // native path handling of each platform where it runs.
  it("should create then find a document (native separators)", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    const model = createModel(adapter, "/base");

    await model.create({ data: { id: "atlas", role: "orchestrator" } as any });

    const all = await model.findMany();
    expect(all.map((d) => (d as any).id)).toContain("atlas");

    const one = await model.findUnique({ where: { id: "atlas" } as any });
    expect((one as any)?.role).toBe("orchestrator");
  });

  it("should update and delete documents (native separators)", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    const model = createModel(adapter, "/base");

    await model.create({ data: { id: "atlas", role: "orchestrator" } as any });

    const updated = await model.update({
      where: { id: "atlas" } as any,
      data: { role: "planner" } as any,
    });
    expect((updated as any)?.role).toBe("planner");

    await model.delete({ where: { id: "atlas" } as any });
    const after = await model.findMany();
    expect(after.length).toBe(0);
  });
});
