import { createRootRouteWithContext, type RouteComponent, type AnyRoute } from '@tanstack/react-router';
import type { IgniterAppBuilt, IgniterAppConfig, IIgniterAppBuilder } from './app.interfaces';
import type { IgniterStatesCollection } from '../../shared/types';
import { IgniterLayout } from '../../router/layout/layout';
import { IgniterMiddleware } from '../../router/middleware/middleware';
import { IgniterPage } from '../../router/page/page';
import { IgniterStateInstance } from '../../state/core/state';
import type { IIgniterTriggerBuilt, IgniterTriggerAPI } from '../../trigger/core/trigger.interfaces';
import { useForm } from '../../form/core/use-form';
import type { MutationPath, IgniterUseFormOptions, IgniterFormReturn } from '../../form/core/form.interfaces';
import z from 'zod';

/**
 * Orchestrator for building the Igniter Application structure.
 *
 * @example
 * ```typescript
 * const app = IgniterApp.create()
 *   .withClient(client)
 *   .withContext(async () => ({ user: null }))
 *   .build();
 * ```
 */
export class IgniterApp<
  TClient = any,
  TContext = Record<string, any>,
  TStores extends IgniterStatesCollection<any> = IgniterStatesCollection<any>,
  TTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores> = IIgniterTriggerBuilt<TClient, TContext, TStores>
> implements IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
  private _config: IgniterAppConfig<TClient, TContext, TStores, TTrigger> = {};

  /**
   * Creates a new instance of the IgniterApp builder.
   */
  static create<TNewClient = any, TNewContext = Record<string, any>, TNewStores extends IgniterStatesCollection<any> = IgniterStatesCollection<any>, TNewTrigger extends IIgniterTriggerBuilt<TNewClient, TNewContext, TNewStores> = IIgniterTriggerBuilt<TNewClient, TNewContext, TNewStores>>(): IIgniterAppBuilder<TNewClient, TNewContext, TNewStores, TNewTrigger> {
    return new IgniterApp<TNewClient, TNewContext, TNewStores>();
  }

  withLayout(component: RouteComponent): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.layout = component;
    return this;
  }

  withNotFoundComponent(component: RouteComponent): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.notFound = component;
    return this;
  }

  withNotAuthorizedComponent(component: RouteComponent): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.notAuthorized = component;
    return this;
  }

  withDefaultPreload(intent: IgniterAppConfig<TClient, TContext, TStores>['defaultPreload']): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.defaultPreload = intent;
    return this;
  }

  withClient<TNewClient>(client: TNewClient): IIgniterAppBuilder<TNewClient, TContext, TStores, IIgniterTriggerBuilt<TNewClient, TContext, TStores>> {
    this._config = { ...this._config };
    this._config.client = client as any;
    return this as unknown as IIgniterAppBuilder<TNewClient, TContext, TStores>;
  }

  withContext<TNewContext>(fn: (args: { client: TClient; stores: TStores; request: any }) => Promise<TNewContext> | TNewContext): IIgniterAppBuilder<TClient, TNewContext, TStores, IIgniterTriggerBuilt<TClient, TNewContext, TStores>> {
    this._config = { ...this._config };
    this._config.contextFn = fn as any;
    return this as unknown as IIgniterAppBuilder<TClient, TNewContext, TStores>;
  }

  withStores<TNewStores extends IgniterStatesCollection<any> = IgniterStatesCollection<any>>(
    stores: TNewStores,
    handler?: (args: { client: TClient; stores: TNewStores; request: any }) => Promise<void> | void
  ): IIgniterAppBuilder<TClient, TContext, TNewStores, IIgniterTriggerBuilt<TClient, TContext, TNewStores>> {
    this._config = { ...this._config };
    this._config.stores = stores as any;
    this._config.storesInitHandler = handler as any;
    return this as unknown as IIgniterAppBuilder<TClient, TContext, TNewStores>;
  }

  withTriggers<TNewTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores>>(trigger: TNewTrigger): IIgniterAppBuilder<TClient, TContext, TStores, TNewTrigger> {
    this._config = { ...this._config };
    this._config.triggers = trigger as any;
    return this as unknown as IIgniterAppBuilder<TClient, TContext, TStores, TNewTrigger>;
  }

  withBeforePageLoader(fn: IgniterAppConfig<TClient, TContext, TStores, TTrigger>['beforePageLoad']): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.beforePageLoad = fn;
    return this;
  }

  withPageLoader(fn: IgniterAppConfig<TClient, TContext, TStores, TTrigger>['onPageLoad']): IIgniterAppBuilder<TClient, TContext, TStores, TTrigger> {
    this._config.onPageLoad = fn;
    return this;
  }

  build(): IgniterAppBuilt<TClient, TContext, TStores, any> {
    const config = this._config;

    const rootRoute = createRootRouteWithContext<{
      client: TClient;
      context: TContext;
    }>()({
      component: this._config.layout,
      notFoundComponent: this._config.notFound,
      staleTime: 60000,
      beforeLoad: async (ctx) => {
        if (config.stores) {
          const storesCollection = config.stores as IgniterStatesCollection<any>;
          const request = {
            url: ctx.location.href,
            query: ctx.search,
          };

          if (config.storesInitHandler) {
            await config.storesInitHandler({
              client: config.client!,
              stores: storesCollection,
              request,
            });
          }

          for (const [key, store] of Object.entries(storesCollection as Record<string, IgniterStateInstance<any, any>>)) {
            if (key === 'namespace') {
              continue;
            }

            if (store.isInitialized) {
              continue;
            }

            if (!(store instanceof IgniterStateInstance)) {
              continue;
            }

            await store.init();
          }
        }

        if (config.contextFn) {
          const context = await config.contextFn({
            client: config.client!,
            stores: config.stores as TStores,
            request: {
              url: ctx.location.href,
              query: ctx.search,
            },
          });
          return { context };
        }
        return { context: {} as TContext };
      },
    });

    return {
      rootRoute,
      config: this._config as IgniterAppConfig<TClient, TContext, TStores>,
      client: this._config.client as TClient,
      stores: this._config.stores as TStores,

      layout: () => {
        return new IgniterLayout<typeof rootRoute, TClient, TContext, TStores>(
          rootRoute,
          this._config
        );
      },

      middleware: () => {
        return new IgniterMiddleware<TClient, TContext, TStores, any>(this._config);
      },

      page: <TNewPath extends string>(path: TNewPath): IgniterPage<TNewPath, typeof rootRoute, TClient, TContext, TStores, z.ZodTypeAny, any> => {
        return new IgniterPage<TNewPath, typeof rootRoute, TClient, TContext, TStores, z.ZodTypeAny, any>(
          path,
          rootRoute,
          this._config
        );
      },

      useContext: () => {
        const { context } = rootRoute.useRouteContext();
        return context;
      },

      triggers: this._config.triggers?.initialize(this._config as any) || {
        list: async () => [],
        dispatch: async () => { },
        use: () => ({ mutate: async () => { }, data: undefined, error: null, isLoading: false })
      },

      useQueryClient: <TRouter = any>() => {
        return { invalidate: () => {}, refetch: () => {}, client: null } as any;
      },

      useForm: <TPath extends MutationPath<TClient>, TSchema extends z.ZodTypeAny>(
        options: IgniterUseFormOptions<TClient, TPath, TSchema>
      ): IgniterFormReturn<TSchema> => {
        return useForm<TClient, TPath, TSchema>(this._config.client as TClient, options);
      }

    } as unknown as IgniterAppBuilt<TClient, TContext, TStores, any>;
  }
}
