import type { Redis } from "ioredis";
import type {
  IgniterJobCounts,
  IgniterJobDefinition,
  IgniterCronDefinition,
  IgniterJobSearchResult,
  IgniterJobStatus,
  IgniterJobsDispatchParams,
  IgniterJobsScheduleParams,
} from "./job";
import type {
  IgniterJobsQueueInfo,
  IgniterJobsQueueCleanOptions,
  IgniterJobsQueueManager,
  IgniterJobsSearchJobsFilter,
  IgniterJobsSearchQueuesFilter,
  IgniterJobsSearchWorkersFilter,
} from "./queue";
import type {
  IgniterJobsWorkerHandle,
  IgniterJobsWorkerBuilderConfig,
} from "./worker";
import type { IgniterJobsEventHandler } from "./events";
import type {
  IgniterJobsJobStreamEvent,
  IgniterJobsJobStreamPersistenceConfig,
  IgniterJobsJobStreamReadResult,
} from "./stream";
import type { IgniterJobsScopeEntry } from "./scope";

/**
 * Dispatch parameters forwarded to adapters.
 */
export type IgniterJobsAdapterDispatchParams = {
  queue: string;
  jobName: string;
} & IgniterJobsDispatchParams;

/**
 * Schedule parameters forwarded to adapters.
 */
export type IgniterJobsAdapterScheduleParams = {
  queue: string;
  jobName: string;
} & IgniterJobsScheduleParams;

/**
 * Job log entry returned by management APIs.
 */
export interface IgniterJobsJobLog {
  /** When the entry was written. */
  timestamp: Date;
  /** Log message. */
  message: string;
  /** Severity. */
  level: "info" | "warn" | "error";
}

/**
 * Parameters forwarded to adapters when a handler emits a stream event.
 */
export interface IgniterJobsAdapterJobStreamWriteParams {
  /** Queue name. */
  queue: string;
  /** Job name. */
  jobName: string;
  /** Job id. */
  jobId: string;
  /** Scope of the job, if any. */
  scope?: IgniterJobsScopeEntry;
  /** Persistence set on the job definition. Live-only when not enabled. */
  persistence?: IgniterJobsJobStreamPersistenceConfig;
  /** Event to store. The adapter assigns the id. */
  event: Omit<IgniterJobsJobStreamEvent<string, unknown>, "id">;
}

/**
 * Parameters forwarded to adapters when persisted stream events are read.
 */
export interface IgniterJobsAdapterJobStreamReadParams {
  /** Queue name. */
  queue: string;
  /** Job id. */
  jobId: string;
  /** Only events after this id. */
  after?: string;
  /** Maximum number of events. @default 100 */
  limit?: number;
}

/**
 * Parameters forwarded to adapters when a job stream is subscribed.
 */
export interface IgniterJobsAdapterJobStreamSubscribeParams {
  /** Queue name. */
  queue: string;
  /** Job id. */
  jobId: string;
  /** Called with every event emitted from now on. */
  handler: (
    event: IgniterJobsJobStreamEvent<string, unknown>,
  ) => void | Promise<void>;
}

/**
 * Adapter contract for jobs backends.
 */
export interface IgniterJobsAdapter {
  /** Underlying client, for direct access when needed. */
  readonly client: unknown;
  /** Queue management operations. */
  readonly queues: IgniterJobsQueueManager;

  /** Enqueues a job and returns its id. */
  dispatch(params: IgniterJobsAdapterDispatchParams): Promise<string>;
  /** Enqueues a job for later, or repeatedly, and returns its id. */
  schedule(params: IgniterJobsAdapterScheduleParams): Promise<string>;

  /** Returns a job, or `null` when it does not exist. */
  getJob(jobId: string, queue?: string): Promise<IgniterJobSearchResult | null>;
  /** Returns the job status, or `null` when it does not exist. */
  getJobState(jobId: string, queue?: string): Promise<IgniterJobStatus | null>;
  /** Returns the job logs, oldest first. */
  getJobLogs(jobId: string, queue?: string): Promise<IgniterJobsJobLog[]>;
  /** Returns the last reported progress. */
  getJobProgress(jobId: string, queue?: string): Promise<number>;
  /** Enqueues a failed job again. */
  retryJob(jobId: string, queue?: string): Promise<void>;
  /** Removes a job. */
  removeJob(jobId: string, queue?: string): Promise<void>;
  /** Runs a delayed job as soon as possible. */
  promoteJob(jobId: string, queue?: string): Promise<void>;
  /** Fails a job without retrying it. */
  moveJobToFailed(jobId: string, reason: string, queue?: string): Promise<void>;
  /** Enqueues several failed jobs again. */
  retryManyJobs(jobIds: string[], queue?: string): Promise<void>;
  /** Removes several jobs. */
  removeManyJobs(jobIds: string[], queue?: string): Promise<void>;

  /** Returns a queue, or `null` when it is unknown. */
  getQueueInfo(queue: string): Promise<IgniterJobsQueueInfo | null>;
  /** Counts the jobs of a queue by status. */
  getQueueJobCounts(queue: string): Promise<IgniterJobCounts>;
  /** Lists the known queues. */
  listQueues(): Promise<IgniterJobsQueueInfo[]>;
  /** Stops every worker from taking jobs of the queue. */
  pauseQueue(queue: string): Promise<void>;
  /** Resumes a paused queue. */
  resumeQueue(queue: string): Promise<void>;
  /** Removes the jobs waiting to run. Returns how many. */
  drainQueue(queue: string): Promise<number>;
  /** Removes jobs by status and age. Returns how many. */
  cleanQueue(
    queue: string,
    options: IgniterJobsQueueCleanOptions,
  ): Promise<number>;
  /** Removes everything stored for the queue. Registered definitions are kept. */
  obliterateQueue(queue: string, options?: { force?: boolean }): Promise<void>;
  /** Enqueues every failed job again. Returns how many. */
  retryAllInQueue(queue: string): Promise<number>;

  /** Finds jobs. */
  searchJobs(
    filter: IgniterJobsSearchJobsFilter,
  ): Promise<IgniterJobSearchResult[]>;
  /** Finds queues. */
  searchQueues(
    filter: IgniterJobsSearchQueuesFilter,
  ): Promise<IgniterJobsQueueInfo[]>;
  /** Finds workers created by this adapter instance. */
  searchWorkers(
    filter: IgniterJobsSearchWorkersFilter,
  ): Promise<IgniterJobsWorkerHandle[]>;

  /** Starts a worker. Processes every registered queue when none is given. */
  createWorker(
    config: IgniterJobsWorkerBuilderConfig,
  ): Promise<IgniterJobsWorkerHandle>;
  /** Open workers of this adapter instance, by id. */
  getWorkers(): Map<string, IgniterJobsWorkerHandle>;

  /** Publishes a payload on a channel. */
  publishEvent(channel: string, payload: unknown): Promise<void>;
  /** Listens to a channel. Returns the function that stops listening. */
  subscribeEvent(
    channel: string,
    handler: IgniterJobsEventHandler,
  ): Promise<() => Promise<void>>;

  /** Emits a job stream event and returns its id. Ids of a job always grow. */
  writeJobStreamEvent(
    params: IgniterJobsAdapterJobStreamWriteParams,
  ): Promise<string>;
  /** Reads persisted stream events, oldest first. */
  readJobStream(
    params: IgniterJobsAdapterJobStreamReadParams,
  ): Promise<
    IgniterJobsJobStreamReadResult<IgniterJobsJobStreamEvent<string, unknown>>
  >;
  /** Listens to new stream events of a job. Returns the function that stops listening. */
  subscribeJobStream(
    params: IgniterJobsAdapterJobStreamSubscribeParams,
  ): Promise<() => Promise<void>>;

  /** Registers a job definition. Throws when it already exists. */
  registerJob(
    queueName: string,
    jobName: string,
    definition: IgniterJobDefinition<any, any, any>,
  ): void;
  /** Registers a cron definition. Throws when it already exists. */
  registerCron(
    queueName: string,
    cronName: string,
    definition: IgniterCronDefinition<any, any>,
  ): void;

  /** Waits for active jobs, then closes workers and connections. */
  shutdown(): Promise<void>;
}

/**
 * BullMQ adapter options - primarily Redis connection.
 */
export interface IgniterJobsBullMQAdapterOptions {
  /**
   * Connection used for queues and events. The adapter opens its own copies for
   * workers and subscriptions, and never closes this one.
   */
  redis: Redis;
}

/**
 * Configuration for the Bun SQLite adapter.
 */
export interface IgniterJobsBunSQLiteAdapterOptions {
  /** SQLite file path used by the embedded runtime. */
  path: string;
  /** Forces immediate persistence for dispatched jobs. @default false */
  durable?: boolean;
  /** Worker heartbeat interval in milliseconds. @default 10000 */
  heartbeatInterval?: number;
  /** Long-poll timeout while the queue is empty. @default 0 */
  pollTimeout?: number;
  /** Number of jobs pulled per worker batch. @default 10 */
  batchSize?: number;
  /** Lock duration for active jobs in milliseconds. @default 30000 */
  lockDuration?: number;
  /** Maximum stalled detections before a job fails. @default 1 */
  maxStalledCount?: number;
}
