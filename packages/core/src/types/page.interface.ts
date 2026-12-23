import type { IgniterResponseProcessor } from "../processors/response.processor";
import type { IgniterError } from "../error";
import type {
  IgniterCacheApi,
  IgniterRealtimeApi,
  IgniterTelemetrySession,
} from "./action.interface";
import type { IgniterProcedure, InferActionProcedureContext } from "./procedure.interface";
import type { StandardSchemaV1 } from "./schema.interface";
import type { InferParamPath } from "./utils.interface";
import type { InferIgniterPlugins } from "./plugin.interface";
import type { IgniterCookies, IgniterHeaders } from "./action.interface";
import type { IgniterRequestDevice, IgniterRequestGeo } from "./realtime.interface";

export type IgniterPageMetadata = {
  title?: string;
  description?: string;
};

export type IgniterPageMetadataInput<TContext> =
  | IgniterPageMetadata
  | ((ctx: { context: TContext }) => IgniterPageMetadata | Promise<IgniterPageMetadata>);

export type IgniterPageLayoutProps = {
  children: unknown;
  metadata: IgniterPageMetadata;
};

export type IgniterErrorPageProps = {
  status: number;
  message?: string;
  error?: IgniterError;
};

export type IgniterPageLayoutComponent = (props: IgniterPageLayoutProps) => unknown;

export type IgniterErrorPageComponent = (props: IgniterErrorPageProps) => unknown;

type InferPageContext<
  TPageContext extends object,
  TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[] | undefined,
> = TPageContext & (TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[]
  ? InferActionProcedureContext<TPageMiddlewares>
  : {});

export type IgniterPageContext<
  TPageContext extends object,
  TPagePath extends string,
  TPageQuery extends StandardSchemaV1 | undefined,
  TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[] | undefined,
  TPagePlugins extends Record<string, any>,
> = {
  request: {
    id: string;
    method: "GET";
    path: TPagePath;
    params: InferParamPath<TPagePath>;
    headers: IgniterHeaders;
    cookies: IgniterCookies;
    ip?: string;
    device?: IgniterRequestDevice;
    geo?: IgniterRequestGeo;
    query: TPageQuery extends StandardSchemaV1
      ? StandardSchemaV1.InferInput<TPageQuery>
      : undefined;
    raw: Request;
  };
  context: InferPageContext<TPageContext, TPageMiddlewares>;
  response: IgniterResponseProcessor<InferPageContext<TPageContext, TPageMiddlewares>>;
  realtime: IgniterRealtimeApi;
  cache: IgniterCacheApi;
  telemetry?: IgniterTelemetrySession;
  plugins: InferIgniterPlugins<TPagePlugins>;
};

export type IgniterPageHandler<
  TPageContext extends object,
  TPagePath extends string,
  TPageQuery extends StandardSchemaV1 | undefined,
  TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[] | undefined,
  TPagePlugins extends Record<string, any>,
> = (
  ctx: IgniterPageContext<
    TPageContext,
    TPagePath,
    TPageQuery,
    TPageMiddlewares,
    TPagePlugins
  >,
) => unknown | Promise<unknown>;

export type IgniterPageOptions<
  TPageContext extends object,
  TPagePath extends string,
  TPageQuery extends StandardSchemaV1 | undefined,
  TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[] | undefined,
  TPagePlugins extends Record<string, any>,
  TPageHandler extends IgniterPageHandler<
    TPageContext,
    TPagePath,
    TPageQuery,
    TPageMiddlewares,
    TPagePlugins
  >,
> = {
  path: TPagePath;
  description?: string;
  metadata?: IgniterPageMetadataInput<TPageContext>;
  query?: TPageQuery;
  use?: TPageMiddlewares;
  render: TPageHandler;
};

export type IgniterPageConfig<
  TPageContext extends object = object,
  TPagePath extends string = string,
  TPageQuery extends StandardSchemaV1 | undefined = undefined,
  TPageMiddlewares extends readonly IgniterProcedure<any, any, unknown>[] | undefined = undefined,
  TPagePlugins extends Record<string, any> = Record<string, any>,
> = {
  path: TPagePath;
  description?: string;
  metadata?: IgniterPageMetadataInput<TPageContext>;
  query?: TPageQuery;
  use?: TPageMiddlewares;
  render: IgniterPageHandler<
    TPageContext,
    TPagePath,
    TPageQuery,
    TPageMiddlewares,
    TPagePlugins
  >;
  $meta?: {
    controller: string;
    page: string;
    pathKey: string;
  };
};

export type IgniterControllerBasePage = {
  path: string;
  render: (...args: any[]) => unknown | Promise<unknown>;
  description?: string;
  metadata?: IgniterPageMetadataInput<any>;
  query?: any;
  use?: readonly any[];
};

type ValidatePages<T> = {
  [K in keyof T]: T[K] extends {
    path: string;
    render: (...args: any[]) => unknown | Promise<unknown>;
  }
    ? T[K]
    : never;
};

export type IgniterControllerPages<TPages extends Record<string, IgniterControllerBasePage>> =
  ValidatePages<TPages>;
