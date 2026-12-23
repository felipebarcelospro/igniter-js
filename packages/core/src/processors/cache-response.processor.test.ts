import { describe, expect, it, vi } from "vitest";
import { CacheResponseProcessor } from "./cache-response.processor";

describe("CacheResponseProcessor", () => {
  const cache = {
    resolveKey: vi.fn().mockReturnValue("tasks.list"),
    get: vi.fn(),
    set: vi.fn(),
    invalidate: vi.fn(),
    tag: vi.fn(),
  };

  it("reconstructs v1 json cache payloads", () => {
    const response = CacheResponseProcessor.fromPayload({
      version: 1,
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60",
      },
      responseMode: "json",
      body: JSON.stringify({ data: { ok: true }, error: null }),
    });

    expect(response?.status).toBe(200);
    expect(response?.headers.get("x-igniter-cache")).toBe("HIT");
    expect(response?.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("reconstructs legacy page cache payloads", () => {
    const response = CacheResponseProcessor.fromPayload({
      contentType: "text/html",
      body: "<html><body>Tasks</body></html>",
    });

    expect(response?.headers.get("content-type")).toContain("text/html");
    expect(response?.headers.get("x-igniter-cache")).toBe("HIT");
  });

  it("returns cached responses on hit", async () => {
    cache.get.mockResolvedValueOnce({
      version: 1,
      status: 200,
      headers: { "Content-Type": "application/json" },
      responseMode: "json",
      body: JSON.stringify({ data: { ok: true }, error: null }),
    });

    const response = await CacheResponseProcessor.tryGet({
      cache: cache as any,
      pathKey: "tasks.list",
      params: {},
      query: {},
    });

    expect(cache.get).toHaveBeenCalledWith("tasks.list");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("x-igniter-cache")).toBe("HIT");
  });

  it("returns null on cache miss", async () => {
    cache.get.mockResolvedValueOnce(null);

    const response = await CacheResponseProcessor.tryGet({
      cache: cache as any,
      pathKey: "tasks.list",
    });

    expect(response).toBeNull();
  });
});
