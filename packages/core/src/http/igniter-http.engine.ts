import { TrieRouter } from "hono/router/trie-router";
import type { IgniterAction } from "../types";
import type { IgniterPageConfig } from "../types/page.interface";

export type IgniterRouteType = "action" | "page";

export interface IgniterRouteRegistration {
  type: IgniterRouteType;
  action?: IgniterAction<any, any, any, any, any, any, any, any, any, any>;
  page?: IgniterPageConfig<any, any, any, any, any>;
}

export interface IgniterRouteMatch {
  registration: IgniterRouteRegistration;
  params: Record<string, string>;
}

/**
 * Internal HTTP routing engine backed by Hono's TrieRouter.
 * Registers actions and pages in a unified route table.
 */
export class IgniterHttpEngine {
  private readonly router = new TrieRouter<IgniterRouteRegistration>();

  registerAction(
    method: string,
    path: string,
    action: IgniterAction<any, any, any, any, any, any, any, any, any, any>,
  ): void {
    this.router.add(method.toUpperCase(), path, {
      type: "action",
      action,
    });
  }

  registerPage(path: string, page: IgniterPageConfig<any, any, any, any, any>): void {
    this.router.add("GET", path, {
      type: "page",
      page,
    });
  }

  match(method: string, path: string): IgniterRouteMatch | null {
    const matched = this.router.match(method.toUpperCase(), path);

    if (!matched?.[0]?.[0]) {
      return null;
    }

    const [registration, params] = matched[0][0];

    return {
      registration,
      params: (params ?? {}) as Record<string, string>,
    };
  }
}
