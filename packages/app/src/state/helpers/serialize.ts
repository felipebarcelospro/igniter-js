import { isPlainObject, isRegistryObject } from './merge';

type IgniterPrimitive = bigint | boolean | null | number | string | symbol | undefined;

/**
 * Serialized representation of a value (strips functions, converts Dates).
 */
export type IgniterSerialized<TValue> = TValue extends (...args: any[]) => any
  ? never
  : TValue extends Date
    ? string
    : TValue extends IgniterPrimitive
      ? TValue
      : TValue extends Array<infer TItem>
        ? IgniterSerialized<TItem>[]
        : TValue extends object
          ? {
              [K in keyof TValue as IgniterSerialized<TValue[K]> extends never ? never : K]: IgniterSerialized<TValue[K]>;
            }
          : never;

/**
 * Serializes a plain value for safe transport (JSON-compatible).
 */
export function serializePlainValue<TValue>(value: TValue): IgniterSerialized<TValue> | undefined {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    typeof value === 'symbol'
  ) {
    return value as IgniterSerialized<TValue>;
  }

  if (typeof value === 'function') {
    return undefined;
  }

  if (value instanceof Date) {
    return value.toISOString() as IgniterSerialized<TValue>;
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => serializePlainValue(item))
      .filter((item) => item !== undefined) as IgniterSerialized<TValue>;
  }

  if (!isPlainObject(value)) {
    return undefined;
  }

  const serialized: Record<string, unknown> = {};

  for (const [key, entryValue] of Object.entries(value)) {
    const nextValue = serializePlainValue(entryValue);
    if (nextValue !== undefined) {
      serialized[key] = nextValue;
    }
  }

  return serialized as IgniterSerialized<TValue>;
}

/**
 * Deep clones a state value.
 */
export function cloneState<TValue>(value: TValue): TValue {
  if (value === null || value === undefined) return value;

  if (Array.isArray(value)) {
    return value.map((item) => cloneState(item)) as TValue;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as TValue;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const next: Record<string, unknown> = {};

  for (const [key, entryValue] of Object.entries(value)) {
    next[key] = cloneState(entryValue);
  }

  return next as TValue;
}
