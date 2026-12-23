import z from 'zod';
import type { IgniterStatesCollection } from '../../shared/types';
import type { IgniterAppConfig } from '../../app/core/app.interfaces';
import type { IgniterResponse } from '../../router/response/response';

/**
 * Represents a registered trigger definition.
 */
export type IgniterTriggerDef<
  TId extends string,
  TSchema extends z.ZodTypeAny = z.ZodTypeAny,
  TResult = any,
  TClient = any,
  TContext = any,
  TStores extends IgniterStatesCollection<any> = any,
  TMetadata = any
> = {
  id: TId;
  label: string;
  group?: string;
  icon?: string;
  keybind?: string;
  schema?: TSchema;
  hidden?: true;
  metadata?: TMetadata;
  handler?: (args: {
    input: z.infer<TSchema>;
    client: TClient;
    context: TContext;
    response: import('../../router/response/response').IgniterResponse;
    stores: TStores;
  }) => Promise<TResult> | TResult;
};

/**
 * Hook return structure for a trigger.
 */
export type IgniterTriggerHookResult<TSchema extends z.ZodTypeAny, TResult> = {
  mutate: (input: z.infer<TSchema>) => Promise<TResult>;
  data: TResult | undefined;
  error: Error | null;
  isLoading: boolean;
};

export type IgniterAppTriggerSearchParams<
  TClient,
  TContext,
  TStores extends IgniterStatesCollection<any> = any,
  TTriggers extends Record<string, IgniterTriggerDef<any, any, any, TClient, TContext, TStores>> = Record<string, IgniterTriggerDef<any, any, any, TClient, TContext, TStores>>
> = {
  query?: string;
  client: TClient;
  context: TContext;
  stores: TStores;
};

export type IgniterAppTriggerOnSearchCallback<
  TClient,
  TContext,
  TStores extends IgniterStatesCollection<any> = any
> =
  (params: IgniterAppTriggerSearchParams<TClient, TContext, TStores>) => Promise<IgniterTriggerDef<any, any, any, TClient, TContext, TStores>[]> | IgniterTriggerDef<any, any, any, TClient, TContext, TStores>[];

export interface IIgniterTriggerGroupBuilt<TClient = any, TContext = any, TStores extends IgniterStatesCollection<any> = any> {
  id: string;
  order: number;
  metadataSchema?: z.ZodTypeAny;
  triggers: Record<string, IgniterTriggerDef<any, any, any, TClient, TContext, TStores>>;
  loader?: IgniterAppTriggerOnSearchCallback<TClient, TContext, TStores>;
}

export interface IIgniterTriggerBuilt<
  TClient = any,
  TContext = Record<string, any>,
  TStores extends IgniterStatesCollection<any> = any
> {
  groups: Record<string, IIgniterTriggerGroupBuilt<TClient, TContext, TStores>>;
  initialize: (config: IgniterAppConfig<any, any, any, any>) => IgniterTriggerAPI<TClient, TContext, TStores>;
}

export interface IgniterTriggerAPI<TClient = any, TContext = any, TStores extends IgniterStatesCollection<any> = any> {
  list: (params: { query?: string }) => Promise<IgniterTriggerDef<any, any, any, TClient, TContext, TStores>[]>;
  dispatch: (triggerId: string, input?: any) => Promise<any>;
  use: <TId extends string>(props: {
    trigger: TId;
    enabled?: boolean;
    onPressKey?: (e: KeyboardEvent) => void;
    onSuccess?: (args: { data: any; input: any }) => void;
    onError?: (args: { error: Error; input: any }) => void;
  }) => IgniterTriggerHookResult<any, any>;
}
