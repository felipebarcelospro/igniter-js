import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { IgniterCollectionModelManager } from "../core/model";
import { NodeFsAdapter } from "../adapters/node-fs.adapter";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdir, rm } from "node:fs/promises";

/**
 * Real filesystem pipeline tests using native separators.
 *
 * Mirrors the exact production scenario that was broken on Windows:
 * documents stored under a hidden directory (`.fractal/...`) matched with a
 * nested pattern. Runs on every platform with that platform's native path
 * separators (POSIX: `/tmp/...,` Windows: `C:\Users\...\AppData\Local\Temp\...`),
 * so the same test exercises the full adapter -> list -> extract -> read
 * pipeline on macOS, Linux and Windows.
 */
describe("IgniterCollectionModelManager - real filesystem pipeline (hidden dirs)", () => {
  const basePath = join(
    tmpdir(),
    "igniter-fs-pipeline-" + Math.random().toString(36).slice(2)
  );
  const adapter = new NodeFsAdapter();

  beforeAll(async () => {
    await rm(basePath, { recursive: true, force: true });
    await mkdir(basePath, { recursive: true });
  });

  afterAll(async () => {
    await rm(basePath, { recursive: true, force: true });
  });

  const createModel = () => {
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

  it("should create a document under a hidden directory", async () => {
    const model = createModel();
    const doc = await model.create({
      data: { id: "atlas", role: "orchestrator" } as any,
    });

    expect((doc as any).id).toBe("atlas");
  });

  it("should list documents from hidden directories with findMany", async () => {
    const model = createModel();
    const docs = await model.findMany();

    expect(docs.map((d) => (d as any).id).sort()).toEqual(["atlas"]);
    expect(docs.find((d) => (d as any).id === "atlas")).toMatchObject({
      role: "orchestrator",
    });
  });

  it("should find a unique document from a hidden directory", async () => {
    const model = createModel();
    const doc = await model.findUnique({ where: { id: "atlas" } as any });

    expect((doc as any)?.role).toBe("orchestrator");
  });

  it("should update and delete documents from hidden directories", async () => {
    const model = createModel();

    const updated = await model.update({
      where: { id: "atlas" } as any,
      data: { role: "planner" } as any,
    });
    expect((updated as any)?.role).toBe("planner");

    await model.delete({ where: { id: "atlas" } as any });
    expect(await model.findMany()).toHaveLength(0);
  });
});
