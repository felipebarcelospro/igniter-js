/**
 * @fileoverview React client entrypoint for @igniter-js/caller
 * @module @igniter-js/caller/client
 */

// =============================================================================
// PROVIDER & HOOKS
// =============================================================================

export * from './builders/provider.builder'
export type * from './builders/provider.builder'

// =============================================================================
// CLIENT FACTORY
// =============================================================================

export * from './builders/client.builder'
export type * from './builders/client.builder'
export * from './builders/operations.builder'
export type * from './builders/operations.builder'

// =============================================================================
// INTERFACE EXPORTS
// =============================================================================

export * from './interfaces/client'
export type * from './interfaces/client'
export * from './interfaces/config'
export type * from './interfaces/config'
export * from './interfaces/context'
export type * from './interfaces/context'
export * from './interfaces/events'
export type * from './interfaces/events'
export * from './interfaces/hooks'
export type * from './interfaces/hooks'
export * from './interfaces/operations'
export type * from './interfaces/operations'
export * from './interfaces/persistence'
export type * from './interfaces/persistence'
export * from './interfaces/provider'
export type * from './interfaces/provider'
export * from './interfaces/request'
export type * from './interfaces/request'
export * from './interfaces/session'
export type * from './interfaces/session'

// =============================================================================
// MANAGER EXPORTS
// =============================================================================

export * from './managers/cache.manager'
export type * from './managers/cache.manager'
export * from './managers/events.manager'
export type * from './managers/events.manager'
export * from './managers/mutation.manager'
export type * from './managers/mutation.manager'
export * from './managers/persistence.manager'
export type * from './managers/persistence.manager'
export * from './managers/query.manager'
export type * from './managers/query.manager'
export * from './managers/request.manager'
export type * from './managers/request.manager'
export * from './managers/session.manager'
export type * from './managers/session.manager'
export * from './managers/visibility.manager'
export type * from './managers/visibility.manager'

// =============================================================================
// UTILS EXPORTS
// =============================================================================

export * from './utils/casing'
export type * from './utils/casing'
export * from './utils/cookies'
export type * from './utils/cookies'
export * from './utils/operations-index'
export type * from './utils/operations-index'
export * from './utils/query-key'
export type * from './utils/query-key'
export * from './utils/structural-share'
export type * from './utils/structural-share'
