import { type AnyRoute, createRouter, type ErrorRouteComponent } from '@tanstack/react-router';
import type { IgniterAppBuilt } from '../../app/core/app.interfaces';
import type { IgniterRouterBuildOptions } from './router.interfaces';

/**
 * High-level router builder that orchestrates the route tree and TanStack Router instantiation.
 */
export class IgniterRouter<
  TRootRoute extends AnyRoute,
  TRoutes extends AnyRoute[] = []
> {
  private _routes: TRoutes;
  private _basepath?: string;
  private _defaultStaleTime?: number;

  constructor(private _app: IgniterAppBuilt<any, any, any, TRootRoute>, routes?: TRoutes) {
    this._routes = routes || ([] as unknown as TRoutes);
  }

  /**
   * Static factory for creating an IgniterRouter.
   */
  static create<TClient, TContext, TStores, TRootRoute extends AnyRoute>(
    app: IgniterAppBuilt<TClient, TContext, TStores, TRootRoute>
  ) {
    return new IgniterRouter<TRootRoute, []>(app, []);
  }

  /**
   * Sets the base path for the router (e.g. "/app" when hosted at example.com/app).
   */
  withBasePath(basepath: string): this {
    this._basepath = basepath;
    return this;
  }

  /**
   * Sets the default stale time in milliseconds for route loaders.
   */
  withDefaultStaleTime(ms: number): this {
    this._defaultStaleTime = ms;
    return this;
  }

  /**
   * Adds a built route to the route tree.
   */
  addRoute<TNewRoute extends AnyRoute>(route: TNewRoute): IgniterRouter<TRootRoute, [...TRoutes, TNewRoute]> {
    this._routes.push(route as any);
    return this as unknown as IgniterRouter<TRootRoute, [...TRoutes, TNewRoute]>;
  }

  /**
   * Finalizes the route tree and returns a TanStack Router instance.
   */
  build(options: IgniterRouterBuildOptions = {}) {
    const routeTree = this._app.rootRoute.addChildren(this._routes);

    const router = createRouter({
      routeTree,
      defaultPreload: this._app.config.defaultPreload || 'intent',
      context: {
        client: this._app.config.client,
        context: {} as any,
      },
      ...(this._basepath ? { basepath: this._basepath } : {}),
      ...(this._defaultStaleTime ? { defaultStaleTime: this._defaultStaleTime } : {}),
      ...(options.caseSensitive !== undefined ? { caseSensitive: options.caseSensitive } : {}),
      ...(options.trailingSlash ? { trailingSlash: options.trailingSlash } : {}),
      ...(options.defaultErrorComponent
        ? { defaultErrorComponent: options.defaultErrorComponent }
        : {}),
    });

    return router;
  }
}
