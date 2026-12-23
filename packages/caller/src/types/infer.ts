/**
 * @fileoverview Type inference helpers for @igniter-js/caller.
 * @module @igniter-js/caller/types/infer
 */

import type { IgniterCallerIdentityAdapter } from "../adapters/identity.adapter";
import type {
  AdaptSuccess,
  IgniterCallerResponseAdapter,
} from "./adapter";
import type {
  EndpointInfo,
  IgniterCallerSchemaMap,
  IgniterCallerSchemaMethod,
  InferEndpointSuccessResponse,
} from "./schemas";
import type { IgniterCallerMethodRequestBuilder } from "./builder";
import type {
  IgniterCallerApiResponse,
  IgniterCallerTransportError,
} from "./response";
/**
 * Infer success response type from endpoint schema (200 | 201 | 202 | 204).
 */
export type InferSuccessResponse<T> = InferEndpointSuccessResponse<T>;

/**
 * Get the endpoint schema for a path and method from a schema map.
 */
export type GetEndpoint<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
> = TPath extends keyof TSchemas
  ? TMethod extends keyof TSchemas[TPath]
    ? TSchemas[TPath][TMethod]
    : undefined
  : undefined;

/**
 * Infer the response type for a given path and method.
 * Returns `unknown` if the path/method is not in the schema.
 */
export type InferResponse<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = AdaptSuccess<
  TAdapter,
  InferSuccessResponse<GetEndpoint<TSchemas, TPath, TMethod>>
>;

/**
 * Resolve execute() error union: adapted schema errors + transport errors.
 *
 * Note: do not union bare `IgniterError` here — its default `TCode = string`
 * would widen every domain/framework literal to `string`.
 */
export type InferExecuteError<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["error"] extends never
  ? IgniterCallerTransportError
  :
      | EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["error"]
      | IgniterCallerTransportError;

/**
 * Typed request builder with inferred body, query, params, headers, and execute errors.
 */
export type TypedRequestBuilder<
  TSchemas extends IgniterCallerSchemaMap,
  TPath extends string,
  TMethod extends IgniterCallerSchemaMethod,
  TAdapter extends IgniterCallerResponseAdapter = IgniterCallerIdentityAdapter,
> = Omit<
  IgniterCallerMethodRequestBuilder<
    EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["response"]
  >,
  "body" | "params" | "query" | "headers" | "execute"
> & {
  /**
   * Sets the request body with type inference from schema (`body ?? request`).
   */
  body: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["body"] extends never
    ? <TBody>(
        body: TBody,
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>
    : (
        body: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["body"]
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>;

  /**
   * Sets URL path parameters with type inference from URL pattern.
   * Extra keys are still accepted for backward-compatible mixed path+query usage.
   */
  params: keyof EndpointInfo<
    TSchemas,
    TPath,
    TMethod,
    TAdapter
  >["params"] extends never
    ? (
        params: Record<string, string | number | boolean>
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>
    : (
        params: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["params"] &
          Record<string, string | number | boolean>
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>;

  /**
   * Sets query string parameters with type inference from endpoint `query` schema.
   */
  query: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["query"] extends never
    ? (
        query: Record<
          string,
          | string
          | number
          | boolean
          | readonly (string | number | boolean)[]
          | null
          | undefined
        >
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>
    : (
        query: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["query"]
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>;

  /**
   * Merges headers with type inference from endpoint `headers` schema when present.
   */
  headers: EndpointInfo<
    TSchemas,
    TPath,
    TMethod,
    TAdapter
  >["headers"] extends never
    ? (
        headers: Record<string, string>
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>
    : (
        headers: EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["headers"] &
          Record<string, string>
      ) => TypedRequestBuilder<TSchemas, TPath, TMethod, TAdapter>;

  /**
   * Executes the request with typed success `data` and typed failure `error`.
   */
  execute: () => Promise<
    IgniterCallerApiResponse<
      EndpointInfo<TSchemas, TPath, TMethod, TAdapter>["response"],
      InferExecuteError<TSchemas, TPath, TMethod, TAdapter>
    >
  >;
};
