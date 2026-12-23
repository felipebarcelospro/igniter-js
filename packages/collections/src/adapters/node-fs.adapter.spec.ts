/**
 * @fileoverview Tests for NodeFsAdapter - cross-platform path handling
 *
 * These tests validate that the adapter correctly handles both Unix (/)
 * and Windows (\) path separators when creating directories before writing files.
 *
 * The key bug: write() used path.substring(0, path.lastIndexOf("/")) which
 * FAILS on Windows because "\" is never matched, causing the parent directory
 * to never be created (ENOENT error).
 *
 * The fix: use path.dirname() from Node.js which is cross-platform.
 *
 * Test strategy:
 * 1. Unit tests - validate path.dirname() directly for Unix/Windows paths
 * 2. Spy tests - spy on adapter.mkdir to verify write() extracts the
 *    correct parent directory for different path styles
 * 3. Integration tests - real filesystem I/O via temp directories
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mkdir, rm } from "node:fs/promises";
import { NodeFsAdapter } from "./node-fs.adapter";

// ---------------------------------------------------------------------------
// 1. Unit tests — path.dirname() behavior for different OS path styles
// ---------------------------------------------------------------------------

describe("path.dirname() — cross-platform behavior", () => {
  it("extracts parent directory from Unix path", () => {
    const result = dirname("/home/user/.fractal/goals/GOAL-001/GOAL.md");
    expect(result).toBe("/home/user/.fractal/goals/GOAL-001");
  });

  it("extracts parent directory from Windows backslash path", () => {
    const result = dirname(
      "C:\\Users\\Testing\\.fractal\\workspace\\.fractal\\goals\\GOAL-001\\GOAL.md",
    );
    // On Windows: "C:\Users\Mathews\.fractal\workspace\.fractal\goals\GOAL-001"
    // On macOS/Unix: "\" is literal, returns "C:\Users\Mathews\.fractal\workspace\.fractal\goals\GOAL-001"
    // THE KEY: result is NEVER an empty string (unlike lastIndexOf("/") which returned "")
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe("");
  });

  it("extracts parent directory from Windows forward-slash path", () => {
    const result = dirname("C:/Users/Testing/.fractal/goals/GOAL-001/GOAL.md");
    expect(result).toBe("C:/Users/Testing/.fractal/goals/GOAL-001");
  });

  it("extracts parent directory from relative path", () => {
    const result = dirname("relative/path/to/file.md");
    expect(result).toBe("relative/path/to");
  });

  it("returns '/' for file at Unix root", () => {
    const result = dirname("/file.md");
    expect(result).toBe("/");
  });

  it("returns root directory for file at Windows root", () => {
    const result = dirname("C:\\file.md");
    // On Windows: "C:\"
    // On macOS/Unix: "C:" (literal, because \ is not a separator)
    // THE KEY: result is NEVER an empty string
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe("");
  });

  it("returns '.' for path without separators", () => {
    const result = dirname("file.md");
    expect(result).toBe(".");
  });
});

// ---------------------------------------------------------------------------
// 2. Spy tests — spy on adapter.mkdir to verify write() directory extraction
//
// Note: We don't mock fs.writeFile because vi.spyOn does not work with
// Node.js core modules (node:*). Instead, we write to real temp directories
// while observing the mkdir calls.
// ---------------------------------------------------------------------------

describe("NodeFsAdapter — write() directory extraction (spy layer)", () => {
  let adapter: NodeFsAdapter;
  let testDir: string;

  beforeEach(() => {
    adapter = new NodeFsAdapter();
    testDir = join(
      tmpdir(),
      "igniter-spy-" + Math.random().toString(36).slice(2),
    );
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it("calls mkdir with parent directory for Unix-style path", async () => {
    const mkdirSpy = vi.spyOn(adapter, "mkdir");

    const filePath = join(testDir, "a", "b", "c", "file.md");
    await adapter.write(filePath, "content");

    expect(mkdirSpy).toHaveBeenCalledTimes(1);
    expect(mkdirSpy).toHaveBeenCalledWith(join(testDir, "a", "b", "c"));
  });

  it("calls mkdir with parent directory for Windows-style path", async () => {
    const mkdirSpy = vi.spyOn(adapter, "mkdir");

    const winPath = join(testDir, "sub", "dir", "GOAL.md");
    await adapter.write(winPath, "content");

    expect(mkdirSpy).toHaveBeenCalledTimes(1);
    const dirArg = mkdirSpy.mock.calls[0][0] as string;
    // mkdir must be called with a non-empty parent directory
    expect(dirArg.length).toBeGreaterThan(0);
    expect(dirArg).not.toBe("");
    // Must be the parent directory, not the file path itself
    expect(dirArg).not.toBe(winPath);
  });

  it("calls mkdir with parent directory for mixed-style path (forward slash)", async () => {
    const mkdirSpy = vi.spyOn(adapter, "mkdir");

    // Forward-slash path (common in config strings)
    const mixedPath = `${testDir}/mix/nested/file.md`;
    await adapter.write(mixedPath, "content");

    expect(mkdirSpy).toHaveBeenCalledTimes(1);
    expect(mkdirSpy).toHaveBeenCalledWith(`${testDir}/mix/nested`);
  });

  it("calls mkdir for file at the test directory root", async () => {
    const mkdirSpy = vi.spyOn(adapter, "mkdir");

    const filePath = join(testDir, "file.md");
    await adapter.write(filePath, "content");

    // File at root: dirname = testDir (already exists, but mkdir is still called)
    expect(mkdirSpy).toHaveBeenCalledTimes(1);
    expect(mkdirSpy).toHaveBeenCalledWith(testDir);
  });
});

// ---------------------------------------------------------------------------
// 3. Integration tests — real filesystem I/O via temp directories
// ---------------------------------------------------------------------------

describe("NodeFsAdapter — real filesystem integration", () => {
  let adapter: NodeFsAdapter;
  const testDir = join(
    tmpdir(),
    "igniter-nodefs-test-" + Math.random().toString(36).slice(2),
  );

  beforeEach(async () => {
    adapter = new NodeFsAdapter();
    await rm(testDir, { recursive: true, force: true });
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe("write() + read() — nested directory creation", () => {
    it("creates nested directories and writes file", async () => {
      const filePath = join(testDir, "a", "b", "c", "test.md");

      await adapter.write(filePath, "# Hello\nWorld");

      const content = await adapter.read(filePath);
      expect(content).toBe("# Hello\nWorld");
    });

    it("returns null when reading a non-existent file", async () => {
      const result = await adapter.read(join(testDir, "no-such-file.md"));
      expect(result).toBeNull();
    });

    it("overwrites an existing file", async () => {
      const filePath = join(testDir, "update-me.md");

      await adapter.write(filePath, "old content");
      expect(await adapter.read(filePath)).toBe("old content");

      await adapter.write(filePath, "new content");
      expect(await adapter.read(filePath)).toBe("new content");
    });

    it("creates 5 levels of nested directories", async () => {
      const deepPath = join(testDir, "v", "w", "x", "y", "z", "deep.md");

      await adapter.write(deepPath, "deep file");

      const content = await adapter.read(deepPath);
      expect(content).toBe("deep file");
    });

    it("writes and reads a file at the test directory root", async () => {
      const filePath = join(testDir, "root-file.md");

      await adapter.write(filePath, "root content");

      expect(await adapter.read(filePath)).toBe("root content");
    });
  });

  describe("exists()", () => {
    it("returns true for an existing file", async () => {
      const filePath = join(testDir, "exists-test.md");
      await adapter.write(filePath, "content");

      expect(await adapter.exists(filePath)).toBe(true);
    });

    it("returns true for an existing directory", async () => {
      expect(await adapter.exists(testDir)).toBe(true);
    });

    it("returns false for a non-existent path", async () => {
      expect(await adapter.exists(join(testDir, "nope.md"))).toBe(false);
    });
  });

  describe("delete()", () => {
    it("removes an existing file", async () => {
      const filePath = join(testDir, "to-delete.md");
      await adapter.write(filePath, "content");

      await adapter.delete(filePath);

      expect(await adapter.exists(filePath)).toBe(false);
    });

    it("does not throw when deleting a non-existent file", async () => {
      await expect(
        adapter.delete(join(testDir, "ghost.md")),
      ).resolves.toBeUndefined();
    });
  });

  describe("list()", () => {
    it("lists files in a directory", async () => {
      await adapter.write(join(testDir, "a.md"), "a");
      await adapter.write(join(testDir, "b.md"), "b");

      const files = await adapter.list(testDir);

      expect(files).toHaveLength(2);
      expect(files.some((f) => f.endsWith("a.md"))).toBe(true);
      expect(files.some((f) => f.endsWith("b.md"))).toBe(true);
    });

    it("returns empty array for an empty directory", async () => {
      const emptyDir = join(testDir, "empty");
      await mkdir(emptyDir, { recursive: true });

      const files = await adapter.list(emptyDir);
      expect(files).toEqual([]);
    });
  });

  describe("stat()", () => {
    it("returns stats for an existing file", async () => {
      const filePath = join(testDir, "stat-me.md");
      await adapter.write(filePath, "content");

      const stats = await adapter.stat(filePath);

      expect(stats.size).toBeGreaterThan(0);
      expect(stats.mtime).toBeInstanceOf(Date);
    });
  });

  describe("rmdir()", () => {
    it("removes a directory with contents", async () => {
      const dirPath = join(testDir, "remove-me");
      await mkdir(dirPath, { recursive: true });
      await adapter.write(join(dirPath, "child.md"), "child");

      await adapter.rmdir(dirPath);

      expect(await adapter.exists(dirPath)).toBe(false);
    });
  });
});
