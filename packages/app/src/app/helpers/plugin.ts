/**
 * Plugin interface for extending IgniterApp (future feature).
 *
 * @template TClient - The API client type.
 * @template TContext - The application context type.
 * @template TStores - The state collection type.
 */
export interface IgniterAppPlugin<TClient = any, TContext = any, TStores = any> {
  /** Unique plugin identifier. */
  name: string;
  /** Called after the app is built, receives the built app instance. */
  install(app: import('../core/app.interfaces').IgniterAppBuilt<TClient, TContext, TStores>): void | Promise<void>;
}
