/**
 * @fileoverview Mock adapter for @igniter-js/collections testing
 * @module @igniter-js/collections/adapters/mock
 */

import type { IgniterCollectionAdapter } from "../types/adapter";

/**
 * In-memory mock adapter for testing.
 *
 * Stores all files in a Map and tracks method calls for assertions.
 *
 * @example Testing with mock adapter
 * ```typescript
 * import { IgniterCollections, IgniterCollectionMockAdapter } from '@igniter-js/collections';
 *
 * const mock = new IgniterCollectionMockAdapter();
 * const docs = IgniterCollections.create()
 *   .withAdapter(mock)
 *   .addCollection(Posts)
 *   .build();
 *
 * // After operations, inspect mock state
 * console.log(mock.files); // Map of path -> content
 * console.log(mock.calls); // Array of method calls
 * ```
 */
export class IgniterCollectionMockAdapter implements IgniterCollectionAdapter {
  /** In-memory file storage */
  public readonly files: Map<string, string> = new Map();

  /** Tracked method calls for testing */
  public readonly calls: Array<{
    method: string;
    args: unknown[];
    timestamp: number;
  }> = [];

  /**
   * Normalize path separators to forward slashes so the mock behaves
   * consistently regardless of the platform that produced the paths.
   * This lets tests simulate Windows-style paths on any OS.
   */
  private normalize(p: string): string {
    return p.replace(/\\/g, "/");
  }

  /**
   * Resolve a path to its stored key, regardless of the separator style
   * used when the file was inserted (files can be seeded directly via the
   * public `files` map with raw platform separators).
   */
  private findPath(path: string): string | undefined {
    const normalized = this.normalize(path);
    for (const key of this.files.keys()) {
      if (this.normalize(key) === normalized) {
        return key;
      }
    }
    return undefined;
  }

  /**
   * Create a new mock adapter.
   *
   * @param initialFiles - Optional initial files to populate
   */
  constructor(initialFiles?: Record<string, string>) {
    if (initialFiles) {
      for (const [path, content] of Object.entries(initialFiles)) {
        this.files.set(this.normalize(path), content);
      }
    }
  }

  /**
   * Create a new mock adapter instance.
   */
  static create(initialFiles?: Record<string, string>): IgniterCollectionMockAdapter {
    return new IgniterCollectionMockAdapter(initialFiles);
  }

  private trackCall(method: string, args: unknown[]): void {
    this.calls.push({ method, args, timestamp: Date.now() });
  }

  /**
   * Read file contents.
   */
  async read(path: string): Promise<string | null> {
    this.trackCall("read", [path]);
    const key = this.findPath(path);
    return key !== undefined ? this.files.get(key) ?? null : null;
  }

  /**
   * Write content to file.
   */
  async write(
    path: string,
    content: string,
    options?: { ttl?: number }
  ): Promise<void> {
    this.trackCall("write", [path, content, options]);
    this.files.set(this.normalize(path), content);
  }

  /**
   * Delete a file.
   */
  async delete(path: string): Promise<void> {
    this.trackCall("delete", [path]);
    const key = this.findPath(path);
    if (key !== undefined) {
      this.files.delete(key);
    }
  }

  /**
   * Seed multiple files into the mock storage.
   */
  async seed(path: string, files: Array<Record<string, any>>): Promise<void> {
    this.trackCall("seed", [files]);
    for (const file of files) {
      const filePath = `${path}/${file.id}.json`;
      this.files.set(this.normalize(filePath), JSON.stringify(file, null, 2));
    }
  }

  /**
   * List files or directories in directory.
   */
  async list(
    directory: string,
    pattern?: string,
    options?: { type?: "file" | "directory" | "both" }
  ): Promise<string[]> {
    this.trackCall("list", [directory, pattern, options]);

    const type = options?.type ?? "file";
    const normalizedDir = this.normalize(directory);
    const dirPrefix = normalizedDir.endsWith("/") ? normalizedDir : `${normalizedDir}/`;
    const results = new Set<string>();
    const regex = pattern ? this.patternToRegex(pattern) : null;

    for (const rawPath of this.files.keys()) {
      const filePath = this.normalize(rawPath);
      if (filePath.startsWith(dirPrefix)) {
        const relativePath = filePath.slice(dirPrefix.length);
        const parts = relativePath.split("/");

        // File handling
        if (type === "file" || type === "both") {
          // If the pattern has no slashes or wildcards that imply recursion, we only look at immediate files
          const isRecursive = pattern?.includes("/") || pattern?.includes("**") || pattern?.includes("{");

          if (isRecursive || parts.length === 1) {
            const matchTarget = isRecursive ? relativePath : parts[0];
            if (!regex || regex.test(matchTarget)) {
              results.add(filePath);
            }
          }
        }

        // Directory handling
        if (type === "directory" || type === "both") {
          if (parts.length > 1) {
            const dirName = parts[0];
            const dirPath = `${dirPrefix}${dirName}`;
            if (!regex || regex.test(dirName)) {
              results.add(dirPath);
            }
          }
        }
      }
    }

    return Array.from(results).sort();
  }

  /**
   * Check if path exists.
   */
  async exists(path: string): Promise<boolean> {
    this.trackCall("exists", [path]);

    const normalizedPath = this.normalize(path);

    // Check if it's a file
    if (this.findPath(path) !== undefined) return true;

    // Check if it's a directory (is a prefix of any file path)
    const normalizedDir = normalizedPath.endsWith("/") ? normalizedPath : `${normalizedPath}/`;
    for (const rawPath of this.files.keys()) {
      if (this.normalize(rawPath).startsWith(normalizedDir)) return true;
    }

    return false;
  }

  /**
   * Create directory (no-op for mock).
   */
  async mkdir(path: string): Promise<void> {
    this.trackCall("mkdir", [path]);
    // No-op in mock - directories are implicit
  }

  /**
   * Remove directory.
   */
  async rmdir(path: string): Promise<void> {
    this.trackCall("rmdir", [path]);
    const normalizedPath = this.normalize(path);
    const normalizedDir = normalizedPath.endsWith("/") ? normalizedPath : `${normalizedPath}/`;
    for (const rawPath of this.files.keys()) {
      if (this.normalize(rawPath).startsWith(normalizedDir)) {
        this.files.delete(rawPath);
      }
    }
  }

  // ==========================================================================
  // TEST HELPERS
  // ==========================================================================

  /**
   * Clear all files and call history.
   */
  reset(): void {
    this.files.clear();
    this.calls.length = 0;
  }

  /**
   * Get calls for a specific method.
   */
  getCallsFor(method: string): Array<{ args: unknown[]; timestamp: number }> {
    return this.calls
      .filter((c) => c.method === method)
      .map(({ args, timestamp }) => ({ args, timestamp }));
  }

  /**
   * Check if a method was called with specific args.
   */
  wasCalledWith(method: string, ...args: unknown[]): boolean {
    return this.calls.some(
      (c) => c.method === method && JSON.stringify(c.args) === JSON.stringify(args)
    );
  }

  /**
   * Convert glob pattern to regex.
   */
  private patternToRegex(pattern: string): RegExp {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "(.+)") // Recursive wildcard
      .replace(/\*/g, "([^/]+)") // Single level wildcard
      .replace(/\?/g, ".")
      .replace(/\\\{[^}]+\\\}/g, "([^/]+)"); // Handle {id} etc as wildcards
    return new RegExp(`^${escaped}$`);
  }
}
