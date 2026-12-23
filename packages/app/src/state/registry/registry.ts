const IGNITER_REGISTRY_SYMBOL = '__igniter_registry__';

/**
 * Branded registry object for managing collections in state.
 */
export type IgniterRegistry<TItem> = {
  [IGNITER_REGISTRY_SYMBOL]: true;
  data: Record<string, TItem>;
};

/**
 * Type helper that maps registry keys to their item types.
 */
export type TRegistriesFromState<TState> = {
  [K in keyof TState]: TState[K] extends IgniterRegistry<infer TItem> | undefined ? TItem : never;
};

export { IGNITER_REGISTRY_SYMBOL };
