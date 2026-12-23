import { IgniterStateInstance } from '../core/state';
import type { IgniterStateConfig, StateFactoryContext, IgniterStateNamespaceConfig, IgniterStateNamespaceValues, IgniterNamespaceManager } from '../core/state.interfaces';
import type { IgniterDeepPartial } from '../helpers/merge';
import type { IgniterRegistry } from '../registry/registry';
import { IGNITER_REGISTRY_SYMBOL } from '../registry/registry';

/**
 * Builder for creating typed IgniterState instances.
 *
 * @example
 * ```typescript
 * const viewportState = IgniterState.create('viewport')
 *   .withState({ sidebar: { open: false } })
 *   .addAction('toggleSidebar', (ctx) => () => {
 *     ctx.state.set((s) => ({ sidebar: { open: !s.sidebar.open } }));
 *   })
 *   .build();
 * ```
 */
export class IgniterStateBuilder<TState = any, TActions = {}> {
  private _config: IgniterStateConfig<TState>;
  private _actionsFactory: Record<string, (ctx: any) => any> = {};

  constructor(name: string) {
    this._config = {
      name,
      initialState: {} as TState,
    };
  }

  /**
   * Sets the initial state shape.
   */
  withState<TNewState>(initialState: TNewState) {
    const builder = new IgniterStateBuilder<TNewState, TActions>(this._config.name);
    builder._config = { ...this._config, initialState } as unknown as IgniterStateConfig<TNewState>;
    builder._actionsFactory = this._actionsFactory;
    return builder;
  }

  /**
   * Adds an action factory to the state.
   */
  addAction<TKey extends string, TActionFn extends (...args: any[]) => any>(
    name: TKey,
    factory: (ctx: StateFactoryContext<TState, TActions>) => TActionFn
  ): IgniterStateBuilder<TState, TActions & Record<TKey, TActionFn>> {
    this._actionsFactory[name] = factory;
    return this as any;
  }

  /**
   * Configures a preload function for hydrating state.
   */
  withPreload(preload: (ctx: StateFactoryContext<TState, TActions>) => Promise<TState> | TState) {
    this._config.preload = preload;
    return this;
  }

  /**
   * Configures namespace-based state partitioning.
   */
  withNamespace(namespace: IgniterStateNamespaceConfig) {
    this._config.namespace = namespace;
    return this;
  }

  /**
   * Enables state persistence (localStorage or sessionStorage).
   */
  withPersistence(options: { enabled?: boolean; storage?: 'localstorage' | 'sessionstorage'; key?: string; pick?: (state: TState) => IgniterDeepPartial<TState> }) {
    this._config.persistence = { enabled: options.enabled ?? true, storage: options.storage || 'localstorage', key: options.key, pick: options.pick };
    return this;
  }

  /**
   * Enables cross-tab state broadcast via BroadcastChannel.
   */
  withBroadcast(options: { enabled?: boolean; key?: string; pick?: (state: TState) => IgniterDeepPartial<TState> }) {
    this._config.broadcast = { enabled: options.enabled ?? true, key: options.key, pick: options.pick };
    return this;
  }

  /**
   * Builds the state instance.
   */
  build(): IgniterStateInstance<TState, TActions> {
    const store = new IgniterStateInstance<TState, TActions>(
      this._config.name,
      this._config.initialState,
      this._actionsFactory,
      this._config
    );
    return store;
  }
}

/**
 * IgniterState — factories and utilities for creating reactive state stores.
 *
 * @example
 * ```typescript
 * import { IgniterState } from '@igniter-js/app';
 *
 * const uiStore = IgniterState.create('ui')
 *   .withState({ theme: 'light' as const })
 *   .withPersistence({ enabled: true })
 *   .build();
 * ```
 */
export const IgniterState = {
  /** Creates a new state builder. */
  create: (name: string) => new IgniterStateBuilder(name),

  /** Creates a registry collection for use in state. */
  registry: <TItem>(data?: Record<string, TItem>): IgniterRegistry<TItem> => ({
    [IGNITER_REGISTRY_SYMBOL]: true,
    data: data ?? {},
  }),

  /** Wires stores together with a shared namespace manager. */
  router: <TStores extends Record<string, IgniterStateInstance<any, any>>>(options: { prefix?: string; stores: TStores }) => {
    if ('namespace' in options.stores) {
      throw new Error(`[IgniterState] "namespace" is a reserved store key used by the runtime namespace manager.`);
    }

    const stores = options.stores;
    const prefix = options.prefix || 'igniter';
    let namespaces: IgniterStateNamespaceValues = {};
    let queue = Promise.resolve<IgniterStateNamespaceValues>(namespaces);

    const namespaceManager: IgniterNamespaceManager = {
      get: () => ({ ...namespaces }),
      set: (next) => {
        queue = queue.then(async () => {
          const resolved = typeof next === 'function' ? next({ ...namespaces }) : next;
          const previous = namespaces;
          const hasChanged =
            Object.keys({ ...previous, ...resolved }).some((key) => previous[key] !== resolved[key]);

          if (!hasChanged) {
            return { ...namespaces };
          }

          namespaces = { ...resolved };

          await Promise.all(
            Object.values(stores).map((store) => store.sync())
          );

          return { ...namespaces };
        });

        return queue;
      },
    };

    Object.keys(stores).forEach((key) => {
      const store = stores[key];
      store._attachRuntime({
        getNamespaces: namespaceManager.get,
        prefix,
      });
    });

    const storesWithNamespace = stores as TStores & { namespace: IgniterNamespaceManager };
    Object.defineProperty(storesWithNamespace, 'namespace', {
      configurable: false,
      enumerable: false,
      value: namespaceManager,
      writable: false,
    });

    return storesWithNamespace;
  }
};
