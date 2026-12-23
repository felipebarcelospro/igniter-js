export { IGNITER_REGISTRY_SYMBOL } from './registry';
export type { IgniterRegistry, TRegistriesFromState } from './registry';

import { IGNITER_REGISTRY_SYMBOL } from './registry';
import type { IgniterRegistry } from './registry';
import { serializePlainValue } from '../helpers/serialize';
import type { IgniterSerialized } from '../helpers/serialize';

/**
 * Helper for CRUD operations on registry collections in state.
 */
export interface RegistryHelper<TItem> {
  count: () => number;
  entries: () => Array<[string, TItem]>;
  first: () => TItem | undefined;
  get: (id: string) => TItem | undefined;
  has: (id: string) => boolean;
  keys: () => string[];
  list: {
    (): IgniterSerialized<TItem>[];
    <TOutput>(mapper: (value: TItem, id: string) => TOutput): TOutput[];
  };
  remove: (id: string) => IgniterRegistry<TItem>;
  set: (id: string, value: TItem) => IgniterRegistry<TItem>;
  update: (id: string, updater: (current: TItem | undefined) => TItem) => IgniterRegistry<TItem>;
  upsert: (
    id: string,
    create: () => TItem,
    update?: (current: TItem) => TItem
  ) => IgniterRegistry<TItem>;
  values: () => TItem[];
}

/**
 * Creates a registry helper bound to a state source getter.
 */
export function createRegistryHelper<TItem>(
  getSource: () => Record<string, TItem>,
  onUpdate?: (next: IgniterRegistry<TItem>) => void
): RegistryHelper<TItem> {
  const wrap = (next: Record<string, TItem>): IgniterRegistry<TItem> => {
    const registry: IgniterRegistry<TItem> = {
      [IGNITER_REGISTRY_SYMBOL]: true,
      data: next,
    };
    onUpdate?.(registry);
    return registry;
  };

  return {
    count: () => Object.keys(getSource()).length,
    entries: () => Object.entries(getSource()),
    first: () => Object.values(getSource())[0],
    get: (id: string) => getSource()[id],
    has: (id: string) => id in getSource(),
    keys: () => Object.keys(getSource()),
    list: ((mapper?: (value: TItem, id: string) => unknown) => {
      const entries = Object.entries(getSource());

      if (mapper) {
        return entries.map(([id, value]) => mapper(value, id));
      }

      return entries
        .map(([, value]) => serializePlainValue(value))
        .filter((value) => value !== undefined);
    }) as RegistryHelper<TItem>['list'],
    remove: (id: string) => {
      const source = getSource();
      if (!(id in source)) return wrap(source);

      const next = { ...source };
      delete next[id];
      return wrap(next);
    },
    set: (id: string, value: TItem) =>
      wrap({
        ...getSource(),
        [id]: value,
      }),
    update: (id: string, updater: (current: TItem | undefined) => TItem) => {
      const source = getSource();
      return wrap({
        ...source,
        [id]: updater(source[id]),
      });
    },
    upsert: (
      id: string,
      create: () => TItem,
      update?: (current: TItem) => TItem
    ) => {
      const source = getSource();
      return wrap({
        ...source,
        [id]: source[id] !== undefined
          ? (update ? update(source[id]) : source[id])
          : create(),
      });
    },
    values: () => Object.values(getSource()),
  };
}
