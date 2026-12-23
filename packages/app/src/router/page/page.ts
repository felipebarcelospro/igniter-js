import { createRoute, type AnyRoute } from '@tanstack/react-router';
import { z } from 'zod';
import React from 'react';
import { IgniterResponse } from '../response/response';
import type { IgniterAppConfig } from '../../app/core/app.interfaces';
import type { RouteContextAPI } from './page.interfaces';
import { updateHead, restoreHead } from '../../shared/head/head';

/**
 * Builder for creating type-safe pages and routes within the Igniter ecosystem.
 */
export class IgniterPage<
  TPath extends string,
  TParentRoute extends AnyRoute,
  TClient = any,
  TContext = Record<string, any>,
  TStores = any,
  TQuerySchema extends z.ZodTypeAny = z.ZodTypeAny,
  TLoaderData = any
> {
  private _metadata?: import('../../shared/head/head').IgniterMetadata;
  private _path: TPath;
  private _layoutRoute: TParentRoute;
  private _use: any[] = [];
  private _query?: TQuerySchema;
  private _loader?: any;
  private _component?: any;

  constructor(
    path: TPath,
    public parentRoute: TParentRoute,
    public config: IgniterAppConfig<TClient, TContext, TStores>
  ) {
    this._path = path;
    this._layoutRoute = parentRoute;
  }

  /**
   * Sets the page metadata for SEO (title, description, OG tags, etc).
   */
  withMetadata(config: import('../../shared/head/head').IgniterMetadata) {
    this._metadata = config;
    return this;
  }

  /**
   * Retrieves the page metadata.
   */
  getMetadata() {
    return this._metadata;
  }

  /**
   * Overrides the parent route with a layout route.
   */
  withLayout<TParent extends AnyRoute>(layoutRoute: TParent) {
    const builder = new IgniterPage<TPath, TParent, TClient, TContext, TStores, TQuerySchema, TLoaderData>(
      this._path,
      layoutRoute,
      this.config
    );
    builder._metadata = this._metadata;
    builder._path = this._path;
    builder._use = this._use;
    builder._query = this._query;
    builder._loader = this._loader;
    return builder;
  }

  /**
   * Configures search parameter validation using Zod.
   */
  withQuery<TSchema extends z.ZodTypeAny>(schema: TSchema) {
    const builder = new IgniterPage<TPath, TParentRoute, TClient, TContext, TStores, TSchema, TLoaderData>(
      this._path,
      this.parentRoute,
      this.config
    );
    builder._metadata = this._metadata;
    builder._path = this._path;
    builder._layoutRoute = this._layoutRoute;
    builder._use = this._use;
    builder._query = schema;
    builder._loader = this._loader;
    return builder;
  }

  /**
   * Injects a procedure into the route lifecycle.
   */
  use<TNewContext>(procedure: any) {
    const builder = new IgniterPage<TPath, TParentRoute, TClient, TContext & TNewContext, TStores, TQuerySchema, TLoaderData>(
      this._path,
      this.parentRoute,
      this.config as any
    );
    builder._metadata = this._metadata;
    builder._layoutRoute = this._layoutRoute;
    builder._use = [...this._use, procedure];
    builder._query = this._query;
    builder._loader = this._loader;
    return builder;
  }

  /**
   * Defines a data loader for the page.
   */
  withLoader<TData>(
    loader: (args: {
      context: TContext;
      client: TClient;
      request: { url: string; query: z.infer<TQuerySchema>; params: Record<string, string> };
      response: IgniterResponse;
      stores: TStores;
    }) => Promise<TData> | TData
  ) {
    const builder = new IgniterPage<TPath, TParentRoute, TClient, TContext, TStores, TQuerySchema, TData>(
      this._path,
      this.parentRoute,
      this.config
    );
    builder._metadata = this._metadata;
    builder._path = this._path;
    builder._layoutRoute = this._layoutRoute;
    builder._use = this._use;
    builder._loader = loader;
    return builder;
  }

  /**
   * Sets the React component for the page.
   */
  withComponent(
    component: (args: {
      route: RouteContextAPI<TLoaderData, any, z.infer<TQuerySchema>>;
      client: TClient;
    }) => React.ReactNode
  ) {
    this._component = component;
    return this;
  }

  /**
   * Finalizes the page configuration and returns a TanStack Route.
   */
  build() {
    const InternalComponent = () => {
      // Handle head metadata on mount/unmount
      React.useEffect(() => {
        if (this._metadata) {
          const previous = updateHead(this._metadata);
          return () => { restoreHead(previous); };
        }
      }, []);

      return this._component({
        route: route as any,
        client: this.config.client,
      });
    };

    const route = createRoute({
      path: this._path,
      getParentRoute: () => this._layoutRoute,
      beforeLoad: async (ctx: any) => {
        let currentContext = { ...ctx.context.context };

        const req = {
          url: ctx.location.href,
          query: ctx.location.search,
          params: ctx.params,
        };

        const res = new IgniterResponse();

        if (this.config.beforePageLoad) {
          await this.config.beforePageLoad({
            client: this.config.client as TClient,
            context: currentContext,
            stores: this.config.stores as TStores,
            request: req,
            response: res,
            page: this,
          });
        }

        for (const proc of this._use) {
          if (proc.loader) {
            const result = await proc.loader({
              context: currentContext,
              client: this.config.client,
              options: proc.options,
              request: req,
              response: res,
              stores: this.config.stores,
            });
            if (result) {
              currentContext = { ...currentContext, ...result };
            }
          }
        }
        return { context: currentContext };
      },
      loader: async (ctx: any) => {
        const req = {
          url: ctx.location.href,
          query: ctx.location.search,
          params: ctx.params,
        };

        const res = new IgniterResponse();

        if (this.config.onPageLoad) {
          await this.config.onPageLoad({
            client: this.config.client!,
            context: ctx.context.context,
            stores: this.config.stores!,
            request: req,
            response: res,
            page: this,
          });
        }

        if (!this._loader) return {};

        return this._loader({
          context: ctx.context.context,
          client: this.config.client,
          request: req,
          response: res,
          stores: this.config.stores,
        });
      },
      component: InternalComponent,
    });

    return route;
  }
}
