import type {
  IgniterPageConfig,
  IgniterPageHandler,
  IgniterPageOptions,
  IgniterProcedure,
  StandardSchemaV1,
} from "../types";

/**
 * Creates a page configuration for the Igniter Framework.
 * Pages render HTML via hono/jsx and are registered on controller.pages.
 */
export const createIgniterPage = <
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
>(
  options: IgniterPageOptions<
    TPageContext,
    TPagePath,
    TPageQuery,
    TPageMiddlewares,
    TPagePlugins,
    TPageHandler
  >,
): IgniterPageConfig<
  TPageContext,
  TPagePath,
  TPageQuery,
  TPageMiddlewares,
  TPagePlugins
> => {
  return {
    ...options,
    path: options.path,
    render: options.render,
  };
};
