import type { IgniterLogger } from "@igniter-js/common";
import type { IgniterJobsAdapter } from "./adapter";
import type { IgniterJobsQueue } from "./queue";
import type { IgniterJobsScopeDefinition } from "./scope";
import type { IgniterJobsWorkerBuilderConfig } from "./worker";
import type { IgniterJobsTelemetry } from "./events";
import type { IgniterJobDefinition } from "./job";

/**
 * Configuration used to build the jobs runtime.
 */
export interface IgniterJobsConfig<
  TContext = unknown,
  TQueues extends Record<string, IgniterJobsQueue<TContext, any, any>> = {},
  TScope extends string = never,
> {
  /** Queue backend. */
  adapter: IgniterJobsAdapter;
  /** Service name used in telemetry and event channels. */
  service: string;
  /** Environment name used in telemetry and event channels. */
  environment: string;
  /** Creates the context given to handlers, once per attempt. */
  contextFactory: () => TContext | Promise<TContext>;
  /** Queues by name. */
  queues: TQueues;
  /** Scope configured with `addScope()`. */
  scopeDefinition?: IgniterJobsScopeDefinition<TScope>;
  /** Defaults applied to the jobs of every queue. */
  queueDefaults?: Partial<IgniterJobDefinition<TContext, any, any, any>>;
  /** Defaults applied to every worker. */
  workerDefaults?: Partial<IgniterJobsWorkerBuilderConfig>;
  /** Worker started by `build()`. */
  autoStartWorker?: {
    queues: string[];
    concurrency?: number;
    limiter?: IgniterJobsWorkerBuilderConfig["limiter"];
  };
  /** Receives errors of hooks, subscribers and background work. */
  logger?: IgniterLogger;
  /** Receives the telemetry events of the package. */
  telemetry?: IgniterJobsTelemetry;
}

/**
 * State accumulated by the jobs builder.
 */
export interface IgniterJobsBuilderState<
  TContext,
  TQueues extends Record<string, IgniterJobsQueue<TContext, any, any>>,
  TScope extends string,
> {
  /** Queue backend. */
  adapter?: IgniterJobsAdapter;
  /** Service name used in telemetry and event channels. */
  service?: string;
  /** Environment name used in telemetry and event channels. */
  environment?: string;
  /** Creates the context given to handlers, once per attempt. */
  contextFactory?: () => TContext | Promise<TContext>;
  /** Queues by name. */
  queues: TQueues;
  /** Scope configured with `addScope()`. */
  scopeDefinition?: IgniterJobsScopeDefinition<TScope>;
  /** Defaults applied to the jobs of every queue. */
  queueDefaults?: Partial<IgniterJobDefinition<TContext, any, any, any>>;
  /** Defaults applied to every worker. */
  workerDefaults?: Partial<IgniterJobsWorkerBuilderConfig>;
  /** Worker started by `build()`. */
  autoStartWorker?: {
    queues: string[];
    concurrency?: number;
    limiter?: IgniterJobsWorkerBuilderConfig["limiter"];
  };
}
