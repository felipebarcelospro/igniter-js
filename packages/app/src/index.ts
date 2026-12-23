// Core app
export { IgniterApp } from './app/core/app';
export type {
  IgniterAppConfig,
  IgniterAppBuilt,
  IIgniterAppBuilder,
  InferContextIn,
} from './app/core/app.interfaces';
export type { IgniterAppPlugin } from './app/helpers/plugin';
export { IgniterErrorBoundary } from './app/error-boundary/error-boundary';
export type { IgniterErrorBoundaryProps } from './app/error-boundary/error-boundary.interfaces';

// Router
export { IgniterRouter } from './router/core/router';
export type { IgniterRouterBuildOptions } from './router/core/router.interfaces';
export { IgniterLayout } from './router/layout/layout';
export { IgniterPage } from './router/page/page';
export type { RouteContextAPI } from './router/page/page.interfaces';
export { IgniterMiddleware } from './router/middleware/middleware';
export { IgniterResponse } from './router/response/response';
export { IgniterLink } from './router/link/link';
export type { IgniterLinkProps } from './router/link/link.interfaces';
export { useIgniterNavigate } from './router/navigate/use-navigate';
export { IgniterRouterProvider } from './router/components/router-provider';
export type { IgniterRouterProviderProps } from './router/components/router-provider';

// State
export { IgniterStateInstance } from './state';
export { IgniterState, IgniterStateBuilder } from './state';
export type {
  IgniterStateConfig,
  IgniterNamespaceManager,
  IgniterStateNamespaceValues,
  IgniterStateNamespaceStrategy,
  IgniterStateNamespaceContext,
  IgniterStateNamespaceConfig,
  StateFactoryContext,
} from './state/core/state.interfaces';
export { createRegistryHelper } from './state/registry/helpers';
export type { RegistryHelper } from './state/registry/helpers';
export type { IgniterRegistry, TRegistriesFromState } from './state/registry/registry';
export type { IgniterSerialized } from './state/helpers/serialize';
export type { IgniterDeepPartial, SetStateAction } from './state/helpers/merge';

// Trigger
export { IgniterTrigger, IgniterTriggerGroup } from './trigger/core/trigger';
export type {
  IgniterTriggerDef,
  IgniterTriggerHookResult,
  IgniterAppTriggerSearchParams,
  IgniterAppTriggerOnSearchCallback,
  IIgniterTriggerGroupBuilt,
  IIgniterTriggerBuilt,
  IgniterTriggerAPI,
} from './trigger/core/trigger.interfaces';

// Form
export { useForm } from './form/core/use-form';
export type {
  MutationPath,
  InferMutationInputParams,
  InferMutationInputQuery,
  InferMutationOutput,
  IgniterUseFormOptions,
  IgniterFormReturn,
} from './form/core/form.interfaces';

// Shared
export type { DefaultContext, IgniterStatesMap, IgniterStatesCollection } from './shared/types';
export { updateHead, restoreHead } from './shared/head/head';
export type { IgniterMetadata, MetadataState } from './shared/head/head';
