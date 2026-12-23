import { describe, it, expect } from "vitest";
import { IgniterCollectionMockAdapter } from "./mock.adapter";

describe("IgniterCollectionMockAdapter - cross-platform paths", () => {
  it("should round-trip read/write with Windows-style paths", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    await adapter.write("C:\\Users\\dev\\file.md", "hello");

    expect(await adapter.read("C:\\Users\\dev\\file.md")).toBe("hello");
    // Keys are normalized internally so lookups never depend on separators
    expect(adapter.files.has("C:/Users/dev/file.md")).toBe(true);
  });

  it("should read with the opposite separator convention", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    await adapter.write("C:/Users/dev/file.md", "hello");

    expect(await adapter.read("C:\\Users\\dev\\file.md")).toBe("hello");
  });

  it("should seed initial files with Windows-style paths", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "C:\\Users\\dev\\.fractal\\agents\\atlas\\AGENT.md": "content",
    });

    expect(await adapter.exists("C:\\Users\\dev\\.fractal\\agents\\atlas\\AGENT.md")).toBe(true);
    expect(await adapter.read("C:/Users/dev/.fractal/agents/atlas/AGENT.md")).toBe("content");
  });

  it("should list files under a Windows-style directory", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "C:\\Users\\dev\\docs\\a.md": "a",
      "C:\\Users\\dev\\docs\\nested\\b.md": "b",
      "C:\\Users\\dev\\other\\c.md": "c",
    });

    const files = await adapter.list("C:\\Users\\dev\\docs");
    expect(files).toEqual(["C:/Users/dev/docs/a.md"]);

    const immediate = await adapter.list("C:\\Users\\dev\\docs", "*");
    expect(immediate).toEqual(["C:/Users/dev/docs/a.md"]);

    const recursive = await adapter.list("C:\\Users\\dev\\docs", "**/*");
    expect(recursive).toEqual(["C:/Users/dev/docs/nested/b.md"]);
  });

  it("should list files under a POSIX-style directory (existing behavior)", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "/base/docs/a.md": "a",
      "/base/docs/b.md": "b",
    });

    const files = await adapter.list("/base/docs");
    expect(files.sort()).toEqual(["/base/docs/a.md", "/base/docs/b.md"]);
  });

  it("should list directories under a Windows-style directory", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "C:\\Users\\dev\\addons\\shop\\a.md": "a",
      "C:\\Users\\dev\\addons\\blog\\b.md": "b",
    });

    const dirs = await adapter.list("C:\\Users\\dev", "*", { type: "directory" });
    expect(dirs.sort()).toEqual(["C:/Users/dev/addons"]);
  });

  it("should check directory existence with Windows-style paths", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "C:\\Users\\dev\\schemas\\posts.schema.json": "{}",
    });

    expect(await adapter.exists("C:\\Users\\dev\\schemas")).toBe(true);
    expect(await adapter.exists("C:\\Users\\dev\\missing")).toBe(false);
  });

  it("should delete and rmdir with Windows-style paths", async () => {
    const adapter = IgniterCollectionMockAdapter.create({
      "C:\\Users\\dev\\docs\\a.md": "a",
      "C:\\Users\\dev\\docs\\b.md": "b",
    });

    await adapter.delete("C:\\Users\\dev\\docs\\a.md");
    expect(await adapter.exists("C:\\Users\\dev\\docs\\a.md")).toBe(false);

    await adapter.rmdir("C:\\Users\\dev\\docs");
    expect(adapter.files.size).toBe(0);
  });

  it("should seed and read files under a Windows-style directory", async () => {
    const adapter = new IgniterCollectionMockAdapter();
    await adapter.seed("C:\\Users\\dev\\docs", [{ id: "post-1", title: "Hi" }]);

    const content = await adapter.read("C:\\Users\\dev\\docs\\post-1.json");
    expect(JSON.parse(content!)).toMatchObject({ id: "post-1", title: "Hi" });
  });
});
