import type { IgniterStoreCacheProcessor } from "../services/cache.processor";
import type { IgniterCoreTelemetryManager } from "../types/telemetry.interface";

export type IgniterCachedResponseV1 = {
  version: 1;
  status: number;
  headers: Record<string, string>;
  responseMode: "json" | "page";
  body: string;
};

type LegacyPageCachePayload = {
  contentType: "text/html";
  body: string;
};

type LegacyJsonCachePayload = {
  data: unknown;
  error: unknown;
};

export type CacheLookupInput = {
  cache: IgniterStoreCacheProcessor;
  pathKey: string;
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  scopes?: string[];
  telemetry?: IgniterCoreTelemetryManager | null;
};

const CACHE_HIT_HEADER = "x-igniter-cache";

export class CacheResponseProcessor {
  static resolveKey(input: CacheLookupInput): string | null {
    if (!input.pathKey) return null;

    return input.cache.resolveKey({
      path: input.pathKey,
      params: input.params,
      query: input.query,
      scopes: input.scopes && input.scopes.length > 0 ? input.scopes : undefined,
    });
  }

  static async tryGet(input: CacheLookupInput): Promise<Response | null> {
    const cacheKey = this.resolveKey(input);

    input.telemetry?.emit("igniter.core.cache.get.started", {
      level: "debug",
      attributes: {
        "ctx.cache.key_resolved": Boolean(cacheKey),
      },
    });

    if (!cacheKey) {
      input.telemetry?.emit("igniter.core.cache.get.miss", {
        level: "debug",
        attributes: {
          "ctx.cache.key_resolved": false,
        },
      });
      return null;
    }

    try {
      const payload = await input.cache.get<unknown>(cacheKey);

      if (!payload) {
        input.telemetry?.emit("igniter.core.cache.get.miss", {
          level: "debug",
          attributes: {
            "ctx.cache.key_resolved": true,
          },
        });
        return null;
      }

      const response = this.fromPayload(payload);
      if (!response) {
        input.telemetry?.emit("igniter.core.cache.get.miss", {
          level: "debug",
          attributes: {
            "ctx.cache.key_resolved": true,
          },
        });
        return null;
      }

      input.telemetry?.emit("igniter.core.cache.get.hit", {
        level: "debug",
        attributes: {
          "ctx.cache.key_resolved": true,
          "ctx.response.type": response.headers.get("content-type")?.includes("text/html")
            ? "page"
            : "json",
          "ctx.response.status_code": response.status,
        },
      });

      return response;
    } catch (error) {
      input.telemetry?.emit("igniter.core.cache.get.error", {
        level: "error",
        attributes: {
          "ctx.cache.key_resolved": true,
          "ctx.error.type": "runtime",
          "ctx.error.code": "CACHE_GET_FAILED",
          "ctx.error.message":
            error instanceof Error ? error.message : "Cache lookup failed",
          "ctx.error.component": "CacheResponseProcessor",
        },
      });

      return null;
    }
  }

  static fromPayload(payload: unknown): Response | null {
    if (!payload || typeof payload !== "object") return null;

    if ("version" in payload && (payload as IgniterCachedResponseV1).version === 1) {
      return this.fromV1Payload(payload as IgniterCachedResponseV1);
    }

    if (
      "contentType" in payload &&
      (payload as LegacyPageCachePayload).contentType === "text/html" &&
      "body" in payload &&
      typeof (payload as LegacyPageCachePayload).body === "string"
    ) {
      const pagePayload = payload as LegacyPageCachePayload;
      return this.buildResponse({
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
        },
        body: pagePayload.body,
      });
    }

    if ("data" in payload || "error" in payload) {
      const jsonPayload = payload as LegacyJsonCachePayload;
      return this.buildResponse({
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: jsonPayload.data ?? null,
          error: jsonPayload.error ?? null,
        }),
      });
    }

    return null;
  }

  private static fromV1Payload(payload: IgniterCachedResponseV1): Response {
    const headers = { ...payload.headers };

    if (payload.responseMode === "page" && !headers["Content-Type"]) {
      headers["Content-Type"] = "text/html; charset=UTF-8";
    }

    if (payload.responseMode === "json" && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    return this.buildResponse({
      status: payload.status,
      headers,
      body: payload.body,
    });
  }

  private static buildResponse(input: {
    status: number;
    headers: Record<string, string>;
    body: string;
  }): Response {
    const headers = new Headers(input.headers);
    headers.set(CACHE_HIT_HEADER, "HIT");

    return new Response(input.body, {
      status: input.status,
      headers,
    });
  }
}
