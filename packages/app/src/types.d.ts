declare module 'lodash.isequal' {
  function isEqual(value: any, other: any): boolean;
  export = isEqual;
}

declare module 'use-sync-external-store/with-selector' {
  export function useSyncExternalStoreWithSelector<Snapshot, Selection>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => Snapshot,
    getServerSnapshot: undefined | null | (() => Snapshot),
    selector: (snapshot: Snapshot) => Selection,
    isEqual?: (a: Selection, b: Selection) => boolean
  ): Selection;
}
