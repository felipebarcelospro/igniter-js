/**
 * Default shape for the application context.
 */
export type DefaultContext = Record<string, any>;

/**
 * Map of named state instances.
 */
export type IgniterStatesMap = Record<string, any>;

/**
 * Collection of state instances with namespace manager.
 */
export type IgniterStatesCollection<TStates extends IgniterStatesMap = IgniterStatesMap> =
  TStates & { namespace: any };
