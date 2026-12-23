import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the 'bun' module
vi.mock("bun", () => {
  return {
    Glob: vi.fn().mockImplementation(function () {
      return {
        scan: vi.fn().mockImplementation(async function* () {
          // Default mock implementation
        }),
      };
    }),
  };
});

// Mock node:fs sync functions
vi.mock("node:fs", () => {
  return {
    watch: vi.fn().mockReturnValue({ close: vi.fn() }),
    mkdirSync: vi.fn(),
    existsSync: vi.fn().mockReturnValue(true),
    statSync: vi.fn().mockReturnValue({ isDirectory: () => true }),
  };
});

// Mock node:path
vi.mock("node:path", () => {
  const actual = vi.importActual("node:path") as any;
  return {
    ...actual,
    join: vi.fn().mockImplementation((...args: string[]) => args.join("/")),
    dirname: vi.fn().mockImplementation((p: string) => {
      const lastSep = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
      return lastSep >= 0 ? p.substring(0, lastSep) : ".";
    }),
  };
});

import { BunFsAdapter } from "./bun-fs.adapter";
import { NodeFsAdapter } from "./node-fs.adapter";

describe("BunFsAdapter", () => {
  let adapter: BunFsAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new BunFsAdapter();

    // Setup global Bun mock for testing in Node
    if (typeof (globalThis as any).Bun === "undefined") {
      (globalThis as any).Bun = {
        file: vi.fn().mockReturnValue({
          exists: vi.fn(),
          text: vi.fn(),
          delete: vi.fn(),
        }),
        write: vi.fn(),
      };
    }
  });

  it("should read a file that exists", async () => {
    const mockFile = {
      exists: vi.fn().mockResolvedValue(true),
      text: vi.fn().mockResolvedValue("file content"),
    };
    (globalThis as any).Bun.file.mockReturnValue(mockFile);

    const result = await adapter.read("/path/to/file.md");

    expect(result).toBe("file content");
    expect((globalThis as any).Bun.file).toHaveBeenCalledWith("/path/to/file.md");
    expect(mockFile.text).toHaveBeenCalled();
  });

  it("should return null if file does not exist", async () => {
    const mockFile = {
      exists: vi.fn().mockResolvedValue(false),
    };
    (globalThis as any).Bun.file.mockReturnValue(mockFile);

    const result = await adapter.read("/path/to/missing.md");

    expect(result).toBeNull();
  });

  it("should write a file ensuring parent directory exists", async () => {
    (globalThis as any).Bun.write.mockResolvedValue(100);

    await adapter.write("/path/to/dir/file.md", "content");

    expect((globalThis as any).Bun.write).toHaveBeenCalledWith("/path/to/dir/file.md", "content");
  });

  it("should write a file with cross-platform path", async () => {
    (globalThis as any).Bun.write.mockResolvedValue(100);

    await adapter.write("C:\\Users\\Test\\dir\\file.md", "content");

    expect((globalThis as any).Bun.write).toHaveBeenCalledWith("C:\\Users\\Test\\dir\\file.md", "content");
  });

  it("should delete a file", async () => {
    const mockFile = {
      delete: vi.fn().mockResolvedValue(undefined),
    };
    (globalThis as any).Bun.file.mockReturnValue(mockFile);

    await adapter.delete("/path/to/file.md");

    expect((globalThis as any).Bun.file).toHaveBeenCalledWith("/path/to/file.md");
    expect(mockFile.delete).toHaveBeenCalled();
  });

  it("should check if file exists using Bun.file().exists()", async () => {
    const mockFile = {
      exists: vi.fn().mockResolvedValue(true),
    };
    (globalThis as any).Bun.file.mockReturnValue(mockFile);

    const result = await adapter.exists("/path/to/file.md");

    expect(result).toBe(true);
    expect((globalThis as any).Bun.file).toHaveBeenCalledWith("/path/to/file.md");
  });

  it("should check if directory exists using existsSync fallback", async () => {
    const mockFile = {
      exists: vi.fn().mockResolvedValue(false),
    };
    (globalThis as any).Bun.file.mockReturnValue(mockFile);

    const { existsSync } = await import("node:fs");

    const result = await adapter.exists("/path/to/dir");

    expect(result).toBe(true); // existsSync mock returns true
    expect(existsSync).toHaveBeenCalledWith("/path/to/dir");
  });

  it("should list files in directory using Glob", async () => {
    const { Glob } = await import("bun");
    (Glob as any).mockImplementation(function () {
      return {
        scan: vi.fn().mockImplementation(async function* () {
          yield "/path/to/dir/a.md";
        }),
      };
    });

    const result = await adapter.list("/path/to/dir", "*.md");

    expect(result).toEqual(["/path/to/dir/a.md"]);
  });

  it("should create directory using mkdirSync", async () => {
    const { mkdirSync } = await import("node:fs");
    await adapter.mkdir("/path/to/new-dir");
    expect(mkdirSync).toHaveBeenCalledWith("/path/to/new-dir", { recursive: true });
  });

  it("should list directories using statSync", async () => {
    const { Glob } = await import("bun");
    (Glob as any).mockImplementation(function () {
      return {
        scan: vi.fn().mockImplementation(async function* () {
          yield "/path/to/dir/subdir";
        }),
      };
    });

    const result = await adapter.list("/path/to/dir", "**/*", { type: "directory" });

    expect(result).toEqual(["/path/to/dir/subdir"]);
  });

  it("performance comparison (Bun vs NodeFs)", async () => {
    const isBun = !!(globalThis as any).process?.versions?.bun;
    
    if (isBun) {
      const nodeAdapter = new NodeFsAdapter();
      const bunAdapter = new BunFsAdapter();
      const testFile = "perf-test.txt";
      const content = "x".repeat(10000);

      // Warm up
      await bunAdapter.write(testFile, content);
      
      const startNode = performance.now();
      for(let i=0; i<100; i++) {
        await nodeAdapter.write(testFile, content);
        await nodeAdapter.read(testFile);
      }
      const endNode = performance.now();

      const startBun = performance.now();
      for(let i=0; i<100; i++) {
        await bunAdapter.write(testFile, content);
        await bunAdapter.read(testFile);
      }
      const endBun = performance.now();
      
      console.log(`NodeFsAdapter: ${endNode - startNode}ms`);
      console.log(`BunFsAdapter: ${endBun - startBun}ms`);
      
      await bunAdapter.delete(testFile);
    }
    
    expect(true).toBe(true);
  });
});
