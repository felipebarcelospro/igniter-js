import type {
  IgniterJobDefinition,
  IgniterCronDefinition,
  IgniterJobCounts,
  IgniterJobSearchResult,
  IgniterJobStatus,
} from "./job";

/**
 * Queue configuration produced by `IgniterQueueBuilder`.
 */
export interface IgniterJobsQueue<
  TContext,
  TJobs extends Record<string, IgniterJobDefinition<TContext, any, any, any>>,
  TCron extends Record<string, IgniterCronDefinition<TContext, any>>,
> {
  /** Queue name. */
  name: string;
  /** Jobs by name. */
  jobs: TJobs;
  /** Cron tasks by name. */
  crons: TCron;
  /** Defaults applied to every job of the queue. */
  defaultJobOptions?: Partial<IgniterJobDefinition<TContext, any, any, any>>;
}

/**
 * Information about a queue used by management APIs.
 */
export interface IgniterJobsQueueInfo {
  /** Queue name. */
  name: string;
  /** Whether the queue is paused for every worker. */
  isPaused: boolean;
  /** Number of jobs by status. */
  jobCounts: IgniterJobCounts;
}

/**
 * Filter for cleaning queues.
 */
export interface IgniterJobsQueueCleanOptions {
  /** Statuses to remove. */
  status: IgniterJobStatus | IgniterJobStatus[];
  /** Only removes jobs older than this, in milliseconds. */
  olderThan?: number;
  /** Maximum number of jobs removed. */
  limit?: number;
}

/**
 * Queue-level management operations exposed by adapters.
 */
export interface IgniterJobsQueueManager {
  /** Lists the known queues. */
  list(): Promise<IgniterJobsQueueInfo[]>;
  /** Returns a queue, or `null` when it is unknown. */
  get(name: string): Promise<IgniterJobsQueueInfo | null>;
  /** Counts the jobs of a queue by status. */
  getJobCounts(name: string): Promise<IgniterJobCounts>;
  /** Lists the jobs of a queue. */
  getJobs(
    name: string,
    filter?: Omit<IgniterJobsSearchJobsFilter, "queue">,
  ): Promise<IgniterJobSearchResult[]>;
  /** Stops every worker from taking jobs of the queue. */
  pause(name: string): Promise<void>;
  /** Resumes a paused queue. */
  resume(name: string): Promise<void>;
  /** Whether the queue is paused. */
  isPaused(name: string): Promise<boolean>;
  /** Removes the jobs waiting to run. Returns how many. */
  drain(name: string): Promise<number>;
  /** Removes jobs by status and age. Returns how many. */
  clean(name: string, options: IgniterJobsQueueCleanOptions): Promise<number>;
  /** Removes everything stored for the queue. */
  obliterate(name: string, options?: { force?: boolean }): Promise<void>;
}

/**
 * Filter accepted by `jobs.search("jobs", filter)`.
 */
export type IgniterJobsSearchJobsFilter = {
  /** Only jobs of this queue. */
  queue?: string;
  /** Only jobs with one of these statuses. */
  status?: IgniterJobStatus | IgniterJobStatus[];
  /** Maximum number of jobs. @default 100 */
  limit?: number;
  /** Number of jobs to skip. @default 0 */
  offset?: number;
};

/**
 * Filter accepted by `jobs.search("queues", filter)`.
 */
export type IgniterJobsSearchQueuesFilter = {
  /** Only queues whose name contains this text. */
  name?: string;
  /** Only paused (`true`) or running (`false`) queues. */
  isPaused?: boolean;
};

/**
 * Filter accepted by `jobs.search("workers", filter)`. Only workers created by
 * this process are found.
 */
export type IgniterJobsSearchWorkersFilter = {
  /** Only workers that process this queue. */
  queue?: string;
  /** Only running (`true`), or paused and closed (`false`) workers. */
  isRunning?: boolean;
};
