/**
 * @fileoverview Manager contracts for @igniter-js/caller.
 * @module @igniter-js/caller/types/manager
 */

import type { IgniterCallerIdentityAdapter } from "../adapters/identity.adapter";
import type { IgniterCallerResponseAdapter } from "./adapter";
import type { IgniterCallerApiResponse } from "./response";
import type { IgniterCallerDirectRequestOptions } from "./request";
import type { IgniterCallerSchemaMap } from "./schemas";
import type {
  DeletePaths,
  GetPaths,
  HeadPaths,
  OptionsPaths,
  PatchPaths,
  PostPaths,
  PutPaths,
} from "./schemas";
import type { IgniterCallerTypedRequestBuilder } from "./builder";
import type { InferResponse, TypedRequestBuilder } from "./infer";

/**
 * Public contract for the IgniterCaller manager runtime.
 */
export interface IIgniterCallerManager<
  TSchemas extends IgniterCallerSchemaMap = IgniterCallerSchemaMap,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> {
  get<TPath extends GetPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "GET", TAdapter>;
  get<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "GET", TAdapter>
  >;

  post<TPath extends PostPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "POST", TAdapter>;
  post<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "POST", TAdapter>
  >;

  put<TPath extends PutPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "PUT", TAdapter>;
  put<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "PUT", TAdapter>
  >;

  patch<TPath extends PatchPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "PATCH", TAdapter>;
  patch<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "PATCH", TAdapter>
  >;

  delete<TPath extends DeletePaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "DELETE", TAdapter>;
  delete<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "DELETE", TAdapter>
  >;

  head<TPath extends HeadPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "HEAD", TAdapter>;
  head<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "HEAD", TAdapter>
  >;

  options<TPath extends OptionsPaths<TSchemas>>(
    url: TPath,
  ): TypedRequestBuilder<TSchemas, TPath, "OPTIONS", TAdapter>;
  options<TPath extends string>(
    url?: TPath,
  ): IgniterCallerTypedRequestBuilder<
    InferResponse<TSchemas, TPath, "OPTIONS", TAdapter>
  >;

  request<T = unknown>(
    options: IgniterCallerDirectRequestOptions,
  ): Promise<IgniterCallerApiResponse<T>>;
}
