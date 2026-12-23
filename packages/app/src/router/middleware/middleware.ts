import { z } from 'zod';
import { IgniterResponse } from '../response/response';
import type { IgniterAppConfig } from '../../app/core/app.interfaces';

/**
 * Builder for creating middleware-like procedures that extend the application context.
 */
export class IgniterMiddleware<
  TClient = any,
  TContext = Record<string, any>,
  TStores = any,
  TOptions extends z.ZodTypeAny = z.ZodTypeAny,
  TContextOut = any
> {
  private _options?: TOptions;
  private _loader?: any;

  constructor(public config: IgniterAppConfig<TClient, TContext, TStores>) { }

  /**
   * Configures input options for the procedure using Zod.
   */
  withOptions<TSchema extends z.ZodTypeAny>(schema: TSchema) {
    const builder = new IgniterMiddleware<TClient, TContext, TStores, TSchema, TContextOut>(
      this.config
    );
    builder._loader = this._loader;
    builder._options = schema;
    return builder;
  }

  /**
   * Defines the logic to be executed during the route lifecycle.
   */
  withLoader<TOut>(
    loader: (args: {
      context: TContext;
      client: TClient;
      options: z.infer<TOptions>;
      response: IgniterResponse;
      request: { url: string; query: any; params: Record<string, string> };
      stores: TStores;
    }) => Promise<TOut> | TOut
  ) {
    const builder = new IgniterMiddleware<TClient, TContext, TStores, TOptions, TOut>(
      this.config
    );
    builder._options = this._options;
    builder._loader = loader;
    return builder;
  }

  /**
   * Finalizes the procedure configuration.
   */
  build() {
    return (options?: z.infer<TOptions>) => {
      return {
        options,
        loader: this._loader,
      };
    };
  }
}
