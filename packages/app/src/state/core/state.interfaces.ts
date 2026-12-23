import type { IgniterRegistry } from '../registry/registry';
import type { SetStateAction } from '../helpers/merge';
import type { RegistryHelper } from '../registry/helpers';

/**
 * Namespace values map for multi-tenant state.
 */
export type IgniterStateNamespaceValues = Record<string, string | undefined>;

/**
 * Namespace strategy for state partitioning.
 */
export type IgniterStateNamespaceStrategy = 'memory-partition' | 'rehydrate';

/**
 * Manager for reading and writing namespace values.
 */
export interface IgniterNamespaceManager {
  get: () => IgniterStateNamespaceValues;
  set: (
    next:
      | IgniterStateNamespaceValues
      | ((current: IgniterStateNamespaceValues) => IgniterStateNamespaceValues)
  ) => Promise<IgniterStateNamespaceValues>;
}

/**
 * Context provided to action factories and preload handlers.
 */
export interface StateFactoryContext<TState, TActions> {
  actions: TActions;
  name: string;
  namespace: {
    bind: (namespaceKey?: string) => StateFactoryContext<TState, TActions>;
    current: () => string | undefined;
  };
  notify: () => void;
  registry: <K extends keyof TState & string>(
    key: TState[K] extends IgniterRegistry<any> | undefined ? K : never
  ) => RegistryHelper<
    import('../registry/registry').TRegistriesFromState<TState>[K]
  >;
  state: {
    get: (namespaceKey?: string) => TState;
    set: (action: SetStateAction<TState>, namespaceKey?: string) => void;
  };
}

/**
 * Context for resolving namespace values.
 */
export interface IgniterStateNamespaceContext {
  appPrefix: string;
  namespaces: IgniterStateNamespaceValues;
  storeName: string;
}

/**
 * Configuration for namespace resolution.
 */
export interface IgniterStateNamespaceConfig {
  resolver: (ctx: IgniterStateNamespaceContext) => string | undefined;
  strategy?: IgniterStateNamespaceStrategy;
}

/**
 * Configuration for a state store.
 */
export interface IgniterStateConfig<TState> {
  name: string;
  initialState: TState;
  namespace?: IgniterStateNamespaceConfig;
  preload?: (ctx: StateFactoryContext<TState, any>) => Promise<TState> | TState;
  persistence?: {
    enabled: boolean;
    storage?: 'localstorage' | 'sessionstorage';
    key?: string;
    pick?: (state: TState) => import('../helpers/merge').IgniterDeepPartial<TState>;
  };
  broadcast?: {
    enabled: boolean;
    key?: string;
    pick?: (state: TState) => import('../helpers/merge').IgniterDeepPartial<TState>;
  };
}
