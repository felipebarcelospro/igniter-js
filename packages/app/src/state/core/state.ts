import { useEffect, useRef } from 'react';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/with-selector';
import { cloneState } from '../helpers/serialize';
import { mergeState, type SetStateAction } from '../helpers/merge';
import { isRegistryObject } from '../helpers/merge';
import { createRegistryHelper } from '../registry/helpers';
import type { IgniterStateConfig, StateFactoryContext, IgniterStateNamespaceValues } from './state.interfaces';

/**
 * Reactive state container with support for namespaces, persistence, and broadcast.
 *
 * @template TState - The shape of the state object.
 * @template TActions - The shape of the action methods.
 */
export class IgniterStateInstance<TState, TActions> {
  private _activeNamespace?: string;
  private _appPrefix = 'igniter';
  private _state: TState;
  private _initialState: TState;
  private _listeners = new Set<() => void>();
  private _actions: TActions = {} as TActions;
  private _channel?: BroadcastChannel;
  private _getNamespaces: () => IgniterStateNamespaceValues = () => ({});
  private _storageKey?: string;
  private _isInitialized = false;
  private _namespaceBuckets = new Map<string, TState>();
  private _setState: (action: SetStateAction<TState>) => void;

  constructor(
    public readonly name: string,
    initialState: TState,
    actionsFactory: Record<string, (ctx: StateFactoryContext<TState, TActions>) => any>,
    private config: IgniterStateConfig<TState>
  ) {
    this._state = cloneState(initialState);
    this._initialState = cloneState(initialState);

    const createContext = (boundNamespaceKey?: string): StateFactoryContext<TState, TActions> => ({
      actions: this._actions,
      name: this.name,
      namespace: {
        bind: (namespaceKey?: string) => createContext(namespaceKey ?? boundNamespaceKey ?? this._activeNamespace),
        current: () => boundNamespaceKey ?? this._activeNamespace,
      },
      notify: this._notify.bind(this),
      registry: (key: any) => {
        return createRegistryHelper(() => {
          const currentState = this._getStateForNamespace(boundNamespaceKey) as Record<string, any>;
          const currentValue = currentState[key];
          if (currentValue === undefined) return {};
          if (!isRegistryObject(currentValue)) {
            throw new Error(`[IgniterState: ${this.name}] State key "${key}" is not an Igniter registry.`);
          }
          return currentValue.data;
        }, (next) => this._setStateForNamespace({ [key]: next } as any, boundNamespaceKey));
      },
      state: {
        get: (namespaceKey?: string) => this._getStateForNamespace(namespaceKey ?? boundNamespaceKey),
        set: (action: SetStateAction<TState>, namespaceKey?: string) =>
          this._setStateForNamespace(action, namespaceKey ?? boundNamespaceKey),
      },
    });

    const set = (action: SetStateAction<TState>) => {
      this._setStateForNamespace(action);
    };
    this._setState = set;

    for (const [key, factory] of Object.entries(actionsFactory)) {
      (this._actions as any)[key] = factory(createContext());
    }
  }

  private _computeScopedKey(baseKey: string, namespaceKey?: string) {
    return namespaceKey
      ? `${this._appPrefix}:${namespaceKey}:${baseKey}`
      : `${this._appPrefix}:${baseKey}`;
  }

  private _getPartitionKey(namespaceKey?: string) {
    return namespaceKey ?? '__default__';
  }

  private _resolveNamespace() {
    if (!this.config.namespace) {
      return undefined;
    }

    return this.config.namespace.resolver({
      appPrefix: this._appPrefix,
      namespaces: this._getNamespaces(),
      storeName: this.name,
    });
  }

  private _getStateForNamespace(namespaceKey?: string) {
    if (namespaceKey === undefined || namespaceKey === this._activeNamespace) {
      return this._state;
    }

    return this._namespaceBuckets.get(this._getPartitionKey(namespaceKey)) ?? cloneState(this._initialState);
  }

  private _persistState(state: TState, namespaceKey?: string) {
    const persistence = this.config.persistence;
    if (!persistence?.enabled || typeof window === 'undefined') {
      return;
    }

    const storage = persistence.storage === 'sessionstorage' ? sessionStorage : localStorage;
    const storageKey = this._computeScopedKey(persistence.key || this.name, namespaceKey);
    const stateToPersist = persistence.pick ? persistence.pick(state) : state;
    storage.setItem(storageKey, JSON.stringify(stateToPersist));
  }

  private _broadcastState(state: TState) {
    if (!this._channel) {
      return;
    }

    const stateToBroadcast = this.config.broadcast?.pick ? this.config.broadcast.pick(state) : state;

    try {
      this._channel.postMessage(stateToBroadcast);
    } catch (e) {
      console.warn(`[IgniterState: ${this.name}] Failed to broadcast state.`, e);
    }
  }

  private _setStateForNamespace(action: SetStateAction<TState>, namespaceKey?: string) {
    const targetNamespace = namespaceKey ?? this._activeNamespace;
    const currentState = this._getStateForNamespace(targetNamespace);
    const nextState = typeof action === 'function' ? (action as any)(currentState) : action;
    const mergedState = mergeState(currentState, nextState);
    const isActiveNamespace = targetNamespace === this._activeNamespace || targetNamespace === undefined;

    if (this.config.namespace?.strategy === 'memory-partition') {
      this._namespaceBuckets.set(this._getPartitionKey(targetNamespace), mergedState);
    }

    if (isActiveNamespace) {
      this._state = mergedState;
      if (this._storageKey) {
        this._persistState(this._state, this._activeNamespace);
      }
      this._broadcastState(this._state);
      this._notify();
      return;
    }

    this._persistState(mergedState, targetNamespace);
  }

  private _disposeBroadcastChannel() {
    if (!this._channel) {
      return;
    }

    this._channel.close();
    this._channel = undefined as any;
  }

  private async _hydrateActiveNamespace() {
    const namespaceKey = this._activeNamespace;
    const partitionKey = this._getPartitionKey(namespaceKey);
    const strategy = this.config.namespace?.strategy ?? 'memory-partition';

    if (strategy === 'memory-partition' && this._namespaceBuckets.has(partitionKey)) {
      this._state = this._namespaceBuckets.get(partitionKey)!;
      return;
    }

    this._state = cloneState(this._initialState);

    if (this.config.persistence?.enabled) {
      this._storageKey = this._computeScopedKey(this.config.persistence.key || this.name, namespaceKey);
      if (typeof window !== 'undefined') {
        const storage = this.config.persistence.storage === 'sessionstorage' ? sessionStorage : localStorage;
        const stored = storage.getItem(this._storageKey);
        if (stored) {
          try {
            this._state = mergeState(this._state, JSON.parse(stored));
          } catch (e) {
            console.error(`Failed to parse stored state for ${this.name}`, e);
          }
        }
      }
    } else {
      this._storageKey = undefined;
    }

    if (this.config.preload) {
      try {
        this._state = await this.config.preload({
          actions: this._actions,
          name: this.name,
          namespace: {
            bind: (boundNamespaceKey?: string) => ({
              ...this._createNamespaceBoundContext(boundNamespaceKey ?? namespaceKey),
            }),
            current: () => namespaceKey,
          },
          notify: this._notify.bind(this),
          registry: this._createNamespaceBoundContext(namespaceKey).registry,
          state: this._createNamespaceBoundContext(namespaceKey).state,
        });
      } catch (e) {
        console.error(`Failed to preload state`, e);
      }
    }

    if (strategy === 'memory-partition') {
      this._namespaceBuckets.set(partitionKey, this._state);
    }

    if (this.config.broadcast?.enabled) {
      const channelName = this._computeScopedKey(this.config.broadcast.key || this.name, namespaceKey);
      if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
        this._channel = new BroadcastChannel(channelName);

        this._channel.onmessage = (event) => {
          this._state = { ...this._state, ...event.data };
          if (strategy === 'memory-partition') {
            this._namespaceBuckets.set(partitionKey, this._state);
          }
          this._notify();
        };
      }
    }
  }

  private _createNamespaceBoundContext(namespaceKey?: string): StateFactoryContext<TState, TActions> {
    return {
      actions: this._actions,
      name: this.name,
      namespace: {
        bind: (nextNamespaceKey?: string) => this._createNamespaceBoundContext(nextNamespaceKey ?? namespaceKey),
        current: () => namespaceKey ?? this._activeNamespace,
      },
      notify: this._notify.bind(this),
      registry: (key: any) => {
        return createRegistryHelper(() => {
          const currentState = this._getStateForNamespace(namespaceKey) as Record<string, any>;
          const currentValue = currentState[key];
          if (currentValue === undefined) return {};
          if (!isRegistryObject(currentValue)) {
            throw new Error(`[IgniterState: ${this.name}] State key "${key}" is not an Igniter registry.`);
          }
          return currentValue.data;
        }, (next) => this._setStateForNamespace({ [key]: next } as any, namespaceKey));
      },
      state: {
        get: (nextNamespaceKey?: string) => this._getStateForNamespace(nextNamespaceKey ?? namespaceKey),
        set: (action: SetStateAction<TState>, nextNamespaceKey?: string) =>
          this._setStateForNamespace(action, nextNamespaceKey ?? namespaceKey),
      },
    };
  }

  public _attachRuntime(options: { getNamespaces?: () => IgniterStateNamespaceValues; prefix?: string }) {
    this._appPrefix = options.prefix || 'igniter';
    this._getNamespaces = options.getNamespaces ?? (() => ({}));
  }

  public async init(prefix?: string) {
    if (this._isInitialized) return;
    this._isInitialized = true;
    this._appPrefix = prefix || this._appPrefix;
    this._activeNamespace = this._resolveNamespace();
    await this._hydrateActiveNamespace();
  }

  public async sync() {
    if (!this._isInitialized || !this.config.namespace) {
      return;
    }

    const nextNamespace = this._resolveNamespace();
    if (nextNamespace === this._activeNamespace) {
      return;
    }

    if (this.config.namespace.strategy === 'memory-partition') {
      this._namespaceBuckets.set(this._getPartitionKey(this._activeNamespace), this._state);
    }

    this._disposeBroadcastChannel();
    this._activeNamespace = nextNamespace;
    await this._hydrateActiveNamespace();
    this._notify();
  }

  private _notify() {
    this._listeners.forEach((l) => l());
  }

  private _subscribe = (listener: () => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  get state() {
    return this._state;
  }

  get actions() {
    return this._actions;
  }

  get isInitialized() {
    return this._isInitialized;
  }

  useState(): TState;
  useState<TSelected>(selector: (state: TState) => TSelected, equalityFn?: (a: TSelected, b: TSelected) => boolean): TSelected;
  useState<TSelected>(selector?: (state: TState) => TSelected, equalityFn?: (a: TSelected, b: TSelected) => boolean): TState | TSelected {
    const getSnapshot = () => this._state;

    return useSyncExternalStoreWithSelector(
      this._subscribe,
      getSnapshot,
      getSnapshot,
      selector || ((state: TState) => state as unknown as TSelected),
      equalityFn
    );
  }

  useActions() {
    return this._actions;
  }

  useSubscribe(options: { condition?: (state: TState) => boolean; on: (state: TState) => void }) {
    const optionsRef = useRef(options);
    optionsRef.current = options;

    useEffect(() => {
      const listener = () => {
        const currentState = this._state;
        if (!optionsRef.current.condition || optionsRef.current.condition(currentState)) {
          optionsRef.current.on(currentState);
        }
      };
      this._listeners.add(listener);
      return () => {
        this._listeners.delete(listener);
      };
    }, []);
  }
}
