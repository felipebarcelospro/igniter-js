import type {
  IgniterCallerClientEvent,
  IgniterCallerClientEventShortcuts,
  IgniterCallerClientMutationEvent,
  IgniterCallerClientOnEvent,
  IgniterCallerClientQueryEvent,
  IgniterCallerClientSessionEvent,
} from '../interfaces/events'

/**
 * Dispatches discriminated client lifecycle events to `onEvent` and shortcuts.
 *
 * @typeParam TSession - Session data type.
 */
export class IgniterCallerClientEventsManager<TSession = unknown> {
  private onEvent?: IgniterCallerClientOnEvent<TSession>
  private shortcuts: IgniterCallerClientEventShortcuts<TSession> = {}

  /**
   * Configures listeners from Provider props.
   */
  configure(options: {
    onEvent?: IgniterCallerClientOnEvent<TSession>
    shortcuts?: IgniterCallerClientEventShortcuts<TSession>
  }): void {
    this.onEvent = options.onEvent
    this.shortcuts = options.shortcuts || {}
  }

  /**
   * Emits a lifecycle event to `onEvent` and the matching shortcut.
   *
   * @param event - Discriminated client event.
   */
  emit(event: IgniterCallerClientEvent<TSession>): void {
    this.onEvent?.(event)
    this.dispatchShortcut(event)
  }

  private dispatchShortcut(event: IgniterCallerClientEvent<TSession>): void {
    if (event.type === 'query') {
      this.dispatchQuery(event)
      return
    }
    if (event.type === 'mutation') {
      this.dispatchMutation(event)
      return
    }
    this.dispatchSession(event)
  }

  private dispatchQuery(event: IgniterCallerClientQueryEvent<TSession>): void {
    switch (event.event) {
      case 'loading':
        this.shortcuts.onQueryLoading?.(event)
        break
      case 'success':
        this.shortcuts.onQuerySuccess?.(event)
        break
      case 'error':
        this.shortcuts.onQueryError?.(event)
        break
      case 'settled':
        this.shortcuts.onQuerySettled?.(event)
        break
    }
  }

  private dispatchMutation(
    event: IgniterCallerClientMutationEvent<TSession>,
  ): void {
    switch (event.event) {
      case 'loading':
        this.shortcuts.onMutationLoading?.(event)
        break
      case 'success':
        this.shortcuts.onMutationSuccess?.(event)
        break
      case 'error':
        this.shortcuts.onMutationError?.(event)
        break
      case 'settled':
        this.shortcuts.onMutationSettled?.(event)
        break
    }
  }

  private dispatchSession(
    event: IgniterCallerClientSessionEvent<TSession>,
  ): void {
    switch (event.event) {
      case 'resolving':
        this.shortcuts.onSessionResolving?.(event)
        break
      case 'resolved':
        this.shortcuts.onSessionResolved?.(event)
        break
      case 'error':
        this.shortcuts.onSessionError?.(event)
        break
      case 'cleared':
        this.shortcuts.onSessionCleared?.(event)
        break
      case 'updated':
        this.shortcuts.onSessionUpdated?.(event)
        break
    }
  }
}
