/**
 * @fileoverview Runtime surface types for @igniter-js/jobs
 * @module @igniter-js/jobs/types/runtime
 */

import type { IgniterJobsJobLog } from "./adapter";
import type { IgniterJobsConfig } from "./config";
import type {
  IgniterJobsEvent,
  IgniterJobsEventHandler,
  IgniterJobsLifecycleEvent,
} from "./events";
import type {
  IgniterCronDefinition,
  IgniterJobDefinition,
  IgniterJobSearchResult,
  IgniterJobStatus,
  IgniterJobsDispatchParams,
  IgniterJobsLimiter,
  IgniterJobsScheduleParams,
} from "./job";
import type { IgniterJobsInferSchemaInput } from "./schema";
import type {
  IgniterJobsQueueCleanOptions,
  IgniterJobsQueueInfo,
  IgniterJobsSearchJobsFilter,
  IgniterJobsSearchQueuesFilter,
  IgniterJobsSearchWorkersFilter,
} from "./queue";
import type { IgniterJobsJobStreamAccessor } from "./stream";
import type {
  IgniterJobsWorkerHandle,
  IgniterJobsWorkerHandlers,
} from "./worker";

/** Job definition with every generic open, used as a constraint. */
type AnyJob = IgniterJobDefinition<any, any, any, any>;

/** Cron definition with every generic open, used as a constraint. */
type AnyCron = IgniterCronDefinition<any, any>;

/** Input accepted by a schema. */
export type IgniterJobsInferInput<TInput> = IgniterJobsInferSchemaInput<TInput>;

/** Input accepted when dispatching a job. `unknown` without a schema. */
export type IgniterJobsInferJobInput<TDef> = TDef extends {
  input?: infer TInput;
}
  ? IgniterJobsInferInput<TInput>
  : unknown;

/** Value returned by the handler of a job. */
export type IgniterJobsInferJobResult<TDef> = TDef extends {
  handler: (...args: any[]) => infer TResult;
}
  ? Awaited<TResult>
  : unknown;

/** Value returned by the handler of a cron. */
export type IgniterJobsInferCronResult<TDef> = IgniterJobsInferJobResult<TDef>;

/** Falls back to the base event when no queue or job is known. */
type OrAnyEvent<TEvent> = [TEvent] extends [never] ? IgniterJobsEvent : TEvent;

/** Lifecycle events of all jobs and crons of a queue. */
export type IgniterJobsInferQueueEvent<
  TJobs,
  TCrons = {},
  TQueue extends string = string,
> =
  | {
      [K in keyof TJobs & string]: IgniterJobsLifecycleEvent<
        TQueue,
        K,
        IgniterJobsInferJobResult<TJobs[K]>
      >;
    }[keyof TJobs & string]
  | {
      [K in keyof TCrons & string]: IgniterJobsLifecycleEvent<
        TQueue,
        K,
        IgniterJobsInferCronResult<TCrons[K]>,
        "started" | "completed" | "failed"
      >;
    }[keyof TCrons & string];

/** Lifecycle events of all queues of a runtime. */
export type IgniterJobsInferEvent<TQueues> = {
  [Q in keyof TQueues & string]: TQueues[Q] extends {
    jobs: infer TJobs;
    crons: infer TCrons;
  }
    ? IgniterJobsInferQueueEvent<TJobs, TCrons, Q>
    : never;
}[keyof TQueues & string];

/** Operations on one job, as `jobs.queue.job.get(id)`. */
export interface IgniterJobsJobInstanceAccessor<TDef extends AnyJob = AnyJob> {
  /** Returns the job, or `null` when it does not exist. */
  retrieve(): Promise<IgniterJobSearchResult<
    IgniterJobsInferJobResult<TDef>,
    IgniterJobsInferJobInput<TDef>
  > | null>;
  /** Enqueues the job again after it failed. */
  retry(): Promise<void>;
  /** Removes the job. */
  remove(): Promise<void>;
  /** Runs a delayed job as soon as possible. */
  promote(): Promise<void>;
  /** Fails the job without retrying it. */
  move(state: "failed", reason: string): Promise<void>;
  /** Returns the job status, or `null` when it does not exist. */
  state(): Promise<IgniterJobStatus | null>;
  /** Returns the last reported progress. */
  progress(): Promise<number>;
  /** Returns the job logs, oldest first. */
  logs(): Promise<IgniterJobsJobLog[]>;
  /** Reads or listens to the events emitted with `job.stream.emit()`. */
  stream(): IgniterJobsJobStreamAccessor<TDef>;
}

/** Operations on several jobs, as `jobs.queue.job.many(ids)`. */
export interface IgniterJobsJobManyAccessor {
  /** Enqueues the jobs again after they failed. */
  retry(): Promise<void>;
  /** Removes the jobs. */
  remove(): Promise<void>;
}

/** Operations of a job type, as `jobs.queue.job`. */
export interface IgniterJobsJobAccessor<
  TDef extends AnyJob = AnyJob,
  TQueue extends string = string,
  TJob extends string = string,
> {
  /**
   * Enqueues the job and returns its id. The parameters are optional when the
   * job has no input schema.
   *
   * @throws {IgniterJobsError} `JOBS_VALIDATION_FAILED` when the input is invalid.
   */
  dispatch(
    ...args: unknown extends IgniterJobsInferJobInput<TDef>
      ? [params?: IgniterJobsDispatchParams<IgniterJobsInferJobInput<TDef>>]
      : [params: IgniterJobsDispatchParams<IgniterJobsInferJobInput<TDef>>]
  ): Promise<string>;
  /**
   * Enqueues the job for later (`at`, `delay`) or repeatedly (`cron`, `every`)
   * and returns its id.
   */
  schedule(
    params: IgniterJobsScheduleParams<IgniterJobsInferJobInput<TDef>>,
  ): Promise<string>;
  /** Accesses one job by id. */
  get(id: string): IgniterJobsJobInstanceAccessor<TDef>;
  /** Accesses several jobs by id. */
  many(ids: string[]): IgniterJobsJobManyAccessor;
  /** Listens to lifecycle events. Returns the function that stops listening. */
  subscribe(
    handler: IgniterJobsEventHandler<
      IgniterJobsLifecycleEvent<TQueue, TJob, IgniterJobsInferJobResult<TDef>>
    >,
  ): Promise<() => Promise<void>>;
}

/** Management of a queue, as `jobs.queue.get()`. Affects every scope. */
export interface IgniterJobsQueueManagerAccessor {
  /** Returns the queue status and job counts. */
  retrieve(): Promise<IgniterJobsQueueInfo | null>;
  /** Stops every worker from taking jobs of the queue. */
  pause(): Promise<void>;
  /** Resumes a paused queue. */
  resume(): Promise<void>;
  /** Removes the jobs waiting to run. Returns how many. */
  drain(): Promise<number>;
  /** Removes jobs by status and age. Returns how many. */
  clean(options: IgniterJobsQueueCleanOptions): Promise<number>;
  /** Removes everything stored for the queue. */
  obliterate(options?: { force?: boolean }): Promise<void>;
  /** Enqueues every failed job again. Returns how many. */
  retryAll(): Promise<number>;
}

/** Operations of a queue, as `jobs.queue`, plus one accessor per job. */
export type IgniterJobsQueueAccessor<
  TJobs extends Record<string, AnyJob> = {},
  TQueue extends string = string,
  TCrons extends Record<string, AnyCron> = {},
> = {
  /** Accesses the management operations of the queue. */
  get(): IgniterJobsQueueManagerAccessor;
  /** Lists jobs of the queue. */
  list(
    filter?: Omit<IgniterJobsSearchJobsFilter, "queue">,
  ): Promise<IgniterJobSearchResult[]>;
  /**
   * Listens to lifecycle events of all jobs and crons of the queue. Returns the
   * function that stops listening.
   */
  subscribe(
    handler: IgniterJobsEventHandler<
      OrAnyEvent<IgniterJobsInferQueueEvent<TJobs, TCrons, TQueue>>
    >,
  ): Promise<() => Promise<void>>;
  /** Job accessors. Useful when a job is named like a method of the queue. */
  readonly jobs: {
    [K in keyof TJobs]: IgniterJobsJobAccessor<TJobs[K], TQueue, K & string>;
  };
} & {
  [K in keyof TJobs]: IgniterJobsJobAccessor<TJobs[K], TQueue, K & string>;
};

/** Entry point for workers, as `jobs.worker`. */
export interface IgniterJobsWorkerBuilderAccessor<TQueueNames extends string> {
  /** Creates a worker builder. */
  create(): IgniterJobsWorkerFluentBuilder<TQueueNames>;
}

/** Fluent worker configuration. Every method returns a new builder. */
export interface IgniterJobsWorkerFluentBuilder<TQueueNames extends string> {
  /** Adds a queue. All queues are processed when none is added. */
  addQueue(queue: TQueueNames): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Sets how many jobs run at the same time. */
  withConcurrency(
    concurrency: number,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Limits how many jobs start in a time window. */
  withLimiter(
    limiter: IgniterJobsLimiter,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Called when a job starts. */
  onActive(
    handler: NonNullable<IgniterJobsWorkerHandlers["onActive"]>,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Called when a job completes. */
  onSuccess(
    handler: NonNullable<IgniterJobsWorkerHandlers["onSuccess"]>,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Called after every failed attempt. */
  onFailure(
    handler: NonNullable<IgniterJobsWorkerHandlers["onFailure"]>,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Called when there is nothing left to process. */
  onIdle(
    handler: NonNullable<IgniterJobsWorkerHandlers["onIdle"]>,
  ): IgniterJobsWorkerFluentBuilder<TQueueNames>;
  /** Starts the worker. */
  start(): Promise<IgniterJobsWorkerHandle>;
}

/** Operations available on every runtime, besides its queues. */
export interface IgniterJobsBaseRuntime<
  TConfig extends IgniterJobsConfig<any, any, any> = IgniterJobsConfig<
    any,
    any,
    any
  >,
> {
  /** Configuration the runtime was built with. */
  readonly config: TConfig;
  /**
   * Listens to lifecycle events of every queue. Scoped instances only receive
   * events of their scope. Returns the function that stops listening.
   */
  subscribe(
    handler: IgniterJobsEventHandler<
      OrAnyEvent<IgniterJobsInferEvent<TConfig["queues"]>>
    >,
  ): Promise<() => Promise<void>>;
  /** Finds jobs. Scoped instances only find jobs of their scope. */
  search(
    target: "jobs",
    filter?: IgniterJobsSearchJobsFilter,
  ): Promise<IgniterJobSearchResult[]>;
  /** Finds queues. */
  search(
    target: "queues",
    filter?: IgniterJobsSearchQueuesFilter,
  ): Promise<IgniterJobsQueueInfo[]>;
  /** Finds workers created by this process. */
  search(
    target: "workers",
    filter?: IgniterJobsSearchWorkersFilter,
  ): Promise<IgniterJobsWorkerHandle[]>;
  /** Waits for active jobs, then closes workers and connections. */
  shutdown(): Promise<void>;
  /** Creates workers. */
  readonly worker: IgniterJobsWorkerBuilderAccessor<
    keyof TConfig["queues"] & string
  >;
  /**
   * Returns an instance restricted to one scope, such as a tenant. Only
   * available after `addScope()`.
   */
  scope: TConfig extends IgniterJobsConfig<any, any, infer TScope>
    ? TScope extends string
      ? (
          type: TScope,
          id: string | number,
          tags?: Record<string, unknown>,
        ) => IgniterJobsRuntime<TConfig>
      : never
    : never;
}

/**
 * Jobs runtime returned by `build()`, with one accessor per queue. Without
 * arguments it accepts any runtime. Use `typeof jobs` to keep the queues.
 */
export type IgniterJobsRuntime<
  TConfig extends IgniterJobsConfig<any, any, any> = IgniterJobsConfig<
    any,
    {},
    any
  >,
> = IgniterJobsBaseRuntime<TConfig> & {
  [Q in keyof TConfig["queues"]]: TConfig["queues"][Q] extends {
    jobs: infer TJobs extends Record<string, AnyJob>;
    crons: infer TCrons extends Record<string, AnyCron>;
  }
    ? IgniterJobsQueueAccessor<TJobs, Q & string, TCrons>
    : IgniterJobsQueueAccessor;
};
