import { IGNITER_REGISTRY_SYMBOL } from '../registry/registry';
import type { IgniterRegistry } from '../registry/registry';

/**
 * Checks if a value is a plain object (not Map, Set, Array, or Registry).
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  if (value instanceof Map || value instanceof Set) {
    return false;
  }

  if (isRegistryObject(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Checks if a value is an IgniterRegistry branded object.
 */
export function isRegistryObject(value: unknown): value is IgniterRegistry<any> {
  return (
    typeof value === 'object' &&
    value !== null &&
    IGNITER_REGISTRY_SYMBOL in value &&
    'data' in value
  );
}

/**
 * Deep partial type for state updates.
 */
export type IgniterDeepPartial<T> = T extends IgniterRegistry<any>
  ? T
  : T extends (infer U)[]
    ? IgniterDeepPartial<U>[]
    : T extends object
      ? { [K in keyof T]?: IgniterDeepPartial<T[K]> }
      : T;

/**
 * SetState action — either a partial state or an updater function.
 */
export type SetStateAction<TState> = IgniterDeepPartial<TState> | ((state: TState) => IgniterDeepPartial<TState>);

/**
 * Deep merges a partial state update into the current state.
 */
export function mergeState<TState>(currentState: TState, partialState: IgniterDeepPartial<TState>): TState {
  if (Array.isArray(partialState)) {
    return partialState as TState;
  }

  if (!isPlainObject(currentState) || !isPlainObject(partialState)) {
    return (partialState ?? currentState) as TState;
  }

  const nextState: Record<string, unknown> = { ...currentState };

  for (const [key, nextValue] of Object.entries(partialState)) {
    const currentValue = (currentState as Record<string, unknown>)[key];

    if (Array.isArray(nextValue)) {
      nextState[key] = nextValue;
      continue;
    }

    if (isPlainObject(currentValue) && isPlainObject(nextValue)) {
      nextState[key] = mergeState(currentValue, nextValue);
      continue;
    }

    nextState[key] = nextValue;
  }

  return nextState as TState;
}
