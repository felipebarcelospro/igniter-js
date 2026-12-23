import z from 'zod';
import type { AnyRoute, RouteComponent } from '@tanstack/react-router';
import type { IgniterLayout } from '../../router/layout/layout';
import type { IgniterMiddleware } from '../../router/middleware/middleware';
import type { IgniterPage } from '../../router/page/page';
import type { IgniterStatesCollection } from '../../shared/types';
import type { IIgniterTriggerBuilt, IgniterTriggerAPI } from '../../trigger/core/trigger.interfaces';

/**
 * Configuration schema for the Igniter application.
 */
export type IgniterAppConfig<
  TClient,
  TContext,
  TStores extends IgniterStatesCollection<any> = any,
  TTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores> = IIgniterTriggerBuilt<TClient, TContext, TStores>
> = {
  layout?: RouteComponent;
  notFound?: RouteComponent;
  notAuthorized?: RouteComponent;
  defaultPreload?: false | 'intent' | 'viewport' | 'render' | undefined;
  client?: TClient;
  contextFn?: (args: { client: TClient; stores: TStores; request: any }) => Promise<TContext>;
  storesInitHandler?: (args: { client: TClient; stores: TStores; request: any }) => Promise<void> | void;
  triggers?: TTrigger;
  stores?: TStores;
  beforePageLoad?: (args: {
    client: TClient;
    context: TContext;
    stores: TStores;
    request: any;
    response: any;
    page: any;
  }) => Promise<void> | void;
  onPageLoad?: (args: {
    client: TClient;
    context: TContext;
    stores: TStores;
    request: any;
    response: any;
    page: any;
  }) => Promise<void> | void;
};

/**
 * Infers the context type from an {@link IgniterAppConfig}.
 */
export type InferContextIn<TConfig extends IgniterAppConfig<any, any>> =
  TConfig['contextFn'] extends (...args: any[]) => Promise<infer TCtx> | infer TCtx ? TCtx : any;

/**
 * The built Igniter application structure.
 */
export type IgniterAppBuilt<
  TClient = any,
  TContext = Record<string, any>,
  TStores extends IgniterStatesCollection<any> = any,
  TRootRoute extends AnyRoute = AnyRoute,
  TTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores> = IIgniterTriggerBuilt<TClient, TContext, TStores>
> = {
  rootRoute: TRootRoute;
  config: IgniterAppConfig<TClient, TContext, TStores, TTrigger>;
  client: TClient;
  stores: TStores;
  layout: () => IgniterLayout<TRootRoute, TClient, TContext, TStores>;
  middleware: () => IgniterMiddleware<TClient, TContext, TStores, any>;
  page: <TNewPath extends string>(path: TNewPath) => IgniterPage<TNewPath, TRootRoute, TClient, TContext, TStores, any, any>;
  useContext: () => TContext;
  triggers: IgniterTriggerAPI<TClient, TContext, TStores>;
  useQueryClient: <TRouter = any>() => any;
  useForm: <TPath extends MutationPath<TClient>, TSchema extends z.ZodTypeAny>(
    options: import('../../form/core/form.interfaces').IgniterUseFormOptions<TClient, TPath, TSchema>
  ) => import('../../form/core/form.interfaces').IgniterFormReturn<TSchema>;
};

/**
 * Builder interface for configuring the Igniter application.
 */
export interface IIgniterAppBuilder<
  TClient = any,
  TContext = Record<string, any>,
  TStores extends IgniterStatesCollection<any> = any,
  TTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores> = IIgniterTriggerBuilt<TClient, TContext, TStores>
> {
  withLayout: (component: RouteComponent) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  withNotFoundComponent: (component: RouteComponent) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  withNotAuthorizedComponent: (component: RouteComponent) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  withDefaultPreload: (intent: IgniterAppConfig<TClient, TContext, TStores>['defaultPreload']) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  withClient: <TNewClient>(client: TNewClient) => IIgniterAppBuilder<TNewClient, TContext, TStores, IIgniterTriggerBuilt<TNewClient, TContext, TStores>>;
  withContext: <TCtx>(fn: (args: { client: TClient; stores: TStores; request: any }) => Promise<TCtx> | TCtx) => IIgniterAppBuilder<TClient, TCtx, TStores, IIgniterTriggerBuilt<TClient, TCtx, TStores>>;
  withStores: <TNewStores extends IgniterStatesCollection<any>>(stores: TNewStores, handler?: (args: { client: TClient; stores: TNewStores; request: any }) => Promise<void> | void) => IIgniterAppBuilder<TClient, TContext, TNewStores, IIgniterTriggerBuilt<TClient, TContext, TNewStores>>;
  withTriggers: <TNewTrigger extends IIgniterTriggerBuilt<TClient, TContext, TStores>>(triggers: TNewTrigger) => IIgniterAppBuilder<TClient, TContext, TStores, TNewTrigger>;
  withBeforePageLoader: (fn: IgniterAppConfig<TClient, TContext, TStores, TTrigger>['beforePageLoad']) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  withPageLoader: (fn: IgniterAppConfig<TClient, TContext, TStores, TTrigger>['onPageLoad']) => IIgniterAppBuilder<TClient, TContext, TStores, TTrigger>;
  build: () => IgniterAppBuilt<TClient, TContext, TStores>;
}

/**
 * Extrapolates mutation paths from a client router.
 */
export type MutationPath<TClient> = {
  [C in keyof TClient]: TClient[C] extends object ? {
    [A in keyof TClient[C]]: TClient[C][A] extends { mutate: any } ? `${C & string}.${A & string}` : never;
  }[keyof TClient[C]] : never;
}[keyof TClient];

/**
 * Infers the input type of a specific mutation action caller.
 */
export type InferMutationInputParams<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (input: infer I) => any }
          // @ts-expect-error - Expected
          ? I['params'] extends Record<string, unknown> ? I['params'] : never
          : never
        : never
      : never
    : never;

export type InferMutationInputQuery<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (input: infer I) => any }
          // @ts-expect-error - Expected
          ? I['query'] extends Record<string, unknown> ? I['query'] : never
          : never
        : never
      : never
    : never;

/**
 * Infers the output type of a specific mutation action caller.
 */
export type InferMutationOutput<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (...args: any[]) => Promise<infer O> }
          ? O
          : never
        : never
      : never
    : never;
