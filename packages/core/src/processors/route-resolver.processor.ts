import type { IgniterAction, IgniterLogger } from "../types";
import type { IgniterPageConfig } from "../types/page.interface";
import type { IgniterCoreTelemetryManager } from "../types/telemetry.interface";
import type { IgniterHttpEngine } from "../http/igniter-http.engine";

/**
 * Handles route resolution for HTTP requests.
 * Encapsulates the logic for finding and validating routes.
 */
export interface RouteResult {
  success: boolean;
  type?: "action" | "page";
  action?: IgniterAction<any, any, any, any, any, any, any, any, any, any>;
  page?: IgniterPageConfig<any, any, any, any, any>;
  params?: Record<string, string>;
  error?: {
    status: number;
    statusText: string;
  };
}

/**
 * Route resolver processor for the Igniter Framework.
 * Handles route finding and validation logic with telemetry integration.
 */
export class RouteResolverProcessor {
  /**
   * Resolves a route based on method and path.
   */
  static resolve(
    engine: IgniterHttpEngine,
    method: string,
    path: string,
    logger?: IgniterLogger,
    telemetry?: IgniterCoreTelemetryManager | null,
  ): RouteResult {
    const childLogger = logger?.child("RouteResolverProcessor");
    const startTime = Date.now();
    const pathDepth = path ? path.split("/").filter(Boolean).length : 0;

    telemetry?.emit("igniter.core.route.resolve.started", {
      level: "debug",
      attributes: {
        "ctx.route.method": method,
        "ctx.route.path_depth": pathDepth,
      },
    });

    childLogger?.debug("Route resolution started", { method, path });

    try {
      if (!path?.length) {
        childLogger?.warn("Route resolution failed", {
          component: "RouteResolver",
          method,
          reason: "invalid path",
        });

        const duration = Date.now() - startTime;

        telemetry?.emit("igniter.core.route.resolve.not_found", {
          level: "debug",
          attributes: {
            "ctx.route.method": method,
            "ctx.route.path_depth": pathDepth,
            "ctx.route.duration_ms": duration,
          },
        });

        return {
          success: false,
          error: {
            status: 404,
            statusText: "Not Found - Empty path",
          },
        };
      }

      const match = engine.match(method, path);

      if (!match) {
        childLogger?.warn("Route not found", {
          component: "RouteResolver",
          method,
          path,
        });

        const duration = Date.now() - startTime;

        telemetry?.emit("igniter.core.route.resolve.not_found", {
          level: "debug",
          attributes: {
            "ctx.route.method": method,
            "ctx.route.path_depth": pathDepth,
            "ctx.route.duration_ms": duration,
          },
        });

        return {
          success: false,
          error: {
            status: 404,
            statusText: "Not Found - Route not registered",
          },
        };
      }

      const { registration, params } = match;
      const finalParams = JSON.parse(JSON.stringify(params));
      const duration = Date.now() - startTime;
      const paramsCount = Object.keys(finalParams).length;

      if (registration.type === "page" && registration.page) {
        const pathKey = registration.page.$meta?.pathKey ?? path;

        telemetry?.emit("igniter.core.route.resolve.success", {
          level: "debug",
          attributes: {
            "ctx.route.method": method,
            "ctx.route.path_key": pathKey,
            "ctx.route.params_count": paramsCount,
            "ctx.route.duration_ms": duration,
            "ctx.route.type": "page",
          },
        });

        childLogger?.debug("Page route resolved", {
          method,
          path,
          params: finalParams,
          duration_ms: duration,
        });

        return {
          success: true,
          type: "page",
          page: registration.page,
          params: finalParams,
        };
      }

      if (registration.type === "action" && registration.action) {
        const pathKey = registration.action.$meta?.pathKey ?? path;

        telemetry?.emit("igniter.core.route.resolve.success", {
          level: "debug",
          attributes: {
            "ctx.route.method": method,
            "ctx.route.path_key": pathKey,
            "ctx.route.params_count": paramsCount,
            "ctx.route.duration_ms": duration,
            "ctx.route.type": "action",
          },
        });

        childLogger?.debug("Action route resolved", {
          method,
          path,
          params: finalParams,
          duration_ms: duration,
        });

        return {
          success: true,
          type: "action",
          action: registration.action,
          params: finalParams,
        };
      }

      return {
        success: false,
        error: {
          status: 404,
          statusText: "Not Found - Route not registered",
        },
      };
    } catch (error) {
      const duration = Date.now() - startTime;

      childLogger?.error("Route resolution failed", {
        component: "RouteResolver",
        method,
        path,
        error: error instanceof Error ? error.message : "Unknown error",
      });

      telemetry?.emit("igniter.core.route.resolve.error", {
        level: "error",
        attributes: {
          "ctx.route.method": method,
          "ctx.route.path_depth": pathDepth,
          "ctx.route.duration_ms": duration,
          "ctx.error.type": "runtime",
          "ctx.error.code":
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (error as { code?: string }).code
              ? String((error as { code?: string }).code)
              : "ROUTE_RESOLVE_ERROR",
          "ctx.error.message":
            error instanceof Error ? error.message : "Route resolve failed",
          "ctx.error.component": "RouteResolverProcessor",
        },
      });

      throw error;
    }
  }
}
