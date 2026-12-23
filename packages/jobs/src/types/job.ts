import type { StandardSchemaV1 } from "@igniter-js/common";
import type { IgniterJobsScopeEntry } from "./scope";
import type { IgniterJobsScheduleOptions } from "./schedule";
import type { IgniterJobsInferSchemaOutput, IgniterJobsSchema } from "./schema";
import type {
  IgniterJobsExecutionStreamEmitter,
  IgniterJobsJobStreamDefinition,
  IgniterJobsJobStreamSchemaMap,
} from "./stream";

/**
 * Rate limiter configuration applied to job dispatch or worker level.
 */
export interface IgniterJobsLimiter {
  /** Maximum number of jobs allowed within the duration window. */
  max: number;
  /** Duration of the window in milliseconds. */
  duration: number;
}

/**
 * Delay between attempts of a failing job.
 */
export interface IgniterJobsBackoff {
  /** `exponential` doubles the delay on every attempt. */
  type: "fixed" | "exponential";
  /** Base delay in milliseconds. */
  delay: number;
}

/**
 * Options controlling job dispatch behavior.
 */
export interface IgniterJobsInvokeOptions {
  /**
   * Custom job id. Dispatching an id that is still stored in the queue does not
   * create another job, which makes the dispatch idempotent.
   */
  jobId?: string;
  /** Higher numbers run first. Jobs without a priority run last. */
  priority?: number;
  /** Milliseconds to wait before the job can run. */
  delay?: number;
  /** Total attempts, including the first one. */
  attempts?: number;
  /** Delay between attempts: a fixed number of milliseconds or a strategy. */
  backoff?: number | IgniterJobsBackoff;
  /** Removes completed jobs: all of them, or all but the latest N. */
  removeOnComplete?: boolean | number;
  /** Removes failed jobs: all of them, or all but the latest N. */
  removeOnFail?: boolean | number;
  /** Extra data stored with the job. Not validated. */
  metadata?: Record<string, unknown>;
  /**
   * @deprecated Never had any effect. Limit the worker instead, with
   * `jobs.worker.create().withLimiter()`.
   */
  limiter?: IgniterJobsLimiter;
}

/**
 * Runtime execution context passed to handlers.
 */
export interface IgniterJobsExecutionContext<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> {
  /** Validated input, with the defaults and transforms of the schema applied. */
  input: IgniterJobsInferSchemaOutput<TInput>;
  /** Value returned by the `withContext()` factory, created once per attempt. */
  context: TContext;
  /** Job being processed. */
  job: {
    /** Job id. */
    id: string;
    /** Job name. */
    name: string;
    /** Queue name. */
    queue: string;
    /** Attempts finished before the current one (`0` on the first attempt). */
    attemptsMade: number;
    /** Total attempts allowed for this job, when reported by the adapter. */
    maxAttempts?: number;
    /**
     * Timestamp when the job was created (when available).
     *
     * Some adapters may not provide this information for synthetic executions.
     */
    createdAt?: Date;
    /** Metadata sent on dispatch. */
    metadata?: Record<string, unknown>;
    /**
     * Reports job progress and triggers the public progress hook when supported by the adapter.
     */
    updateProgress: (progress: number, message?: string) => Promise<void>;
    /**
     * Emits typed stream events for the current job execution.
     */
    stream: IgniterJobsExecutionStreamEmitter<
      IgniterJobDefinition<TContext, TInput, unknown, TStreamEvents>
    >;
  };
  /** Scope the job was dispatched with. */
  scope?: IgniterJobsScopeEntry;
}

/**
 * Hook context shared by lifecycle handlers.
 */
export interface IgniterJobsHookContext<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> extends IgniterJobsExecutionContext<TContext, TInput, TStreamEvents> {
  /** When the attempt started. */
  startedAt?: Date;
  /** Duration of the attempt in milliseconds. Not set in `onStart`. */
  duration?: number;
}

/** Hook called before the handler, on every attempt. */
export type IgniterJobsStartHook<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> = (
  context: IgniterJobsHookContext<TContext, TInput, TStreamEvents>,
) => void | Promise<void>;

/** Hook called after the handler finishes. */
export type IgniterJobsSuccessHook<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TResult = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> = (
  context: IgniterJobsHookContext<TContext, TInput, TStreamEvents> & {
    /** Value returned by the handler. */
    result: TResult;
  },
) => void | Promise<void>;

/** Hook called after every failed attempt. */
export type IgniterJobsFailureHook<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> = (
  context: IgniterJobsHookContext<TContext, TInput, TStreamEvents> & {
    /** Error thrown by the handler. */
    error: Error;
    /** Whether no attempt is left. */
    isFinalAttempt: boolean;
  },
) => void | Promise<void>;

/** Hook called when the handler reports progress. */
export type IgniterJobsProgressHook<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> = (
  context: IgniterJobsHookContext<TContext, TInput, TStreamEvents> & {
    /** Reported progress, usually from 0 to 100. */
    progress: number;
    /** Optional message sent along with the progress. */
    message?: string;
  },
) => void | Promise<void>;

/**
 * Definition of a job registered on a queue.
 */
export interface IgniterJobDefinition<
  TContext,
  TInput extends IgniterJobsSchema | unknown = unknown,
  TResult = unknown,
  TStreamEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> extends IgniterJobsInvokeOptions {
  /** Optional input schema for validation. */
  input?: TInput;
  /** Optional schema that documents the result. Not validated at runtime. */
  output?: IgniterJobsSchema;
  /** Optional queue override (creates child queue in adapters). */
  queue?: string;
  /** Optional stream configuration for live and persisted per-job events. */
  stream?: IgniterJobsJobStreamDefinition<TStreamEvents>;
  /** Job handler implementation. */
  handler: (
    context: IgniterJobsExecutionContext<TContext, TInput, TStreamEvents>,
  ) => Promise<TResult> | TResult;
  /**
   * Called before the handler, on every attempt. Errors thrown by hooks are
   * logged and never change the job outcome.
   */
  onStart?: IgniterJobsStartHook<TContext, TInput, TStreamEvents>;
  /** Called when the handler reports progress. */
  onProgress?: IgniterJobsProgressHook<TContext, TInput, TStreamEvents>;
  /** Called after the handler finishes. */
  onSuccess?: IgniterJobsSuccessHook<TContext, TInput, TResult, TStreamEvents>;
  /** Called after every failed attempt. Check `isFinalAttempt`. */
  onFailure?: IgniterJobsFailureHook<TContext, TInput, TStreamEvents>;
}

/**
 * Definition for cron-style recurring tasks.
 */
export interface IgniterCronDefinition<TContext, TResult = unknown> {
  /** Cron expression (5 or 6 fields depending on engine). */
  cron: string;
  /** Timezone used when evaluating cron expressions. */
  tz?: string;
  /** Maximum number of executions for this schedule (adapter-dependent). */
  maxExecutions?: number;
  /** Skip executions on weekends when true (adapter-dependent). */
  skipWeekends?: boolean;
  /** Restrict executions to business hours when true (adapter-dependent). */
  onlyBusinessHours?: boolean;
  /** Business hours config used when `onlyBusinessHours` is enabled. */
  businessHours?: {
    start: number;
    end: number;
    timezone?: string;
  };
  /** Only execute on these weekdays (0=Sunday..6=Saturday). */
  onlyWeekdays?: number[];
  /** Dates to skip execution (ISO strings or Date objects). */
  skipDates?: Array<string | Date>;
  /** Optional start date for the schedule (adapter-dependent). */
  startDate?: Date;
  /** Optional end date for the schedule (adapter-dependent). */
  endDate?: Date;
  /** Cron handler implementation. */
  handler: (
    context: Omit<IgniterJobsExecutionContext<TContext, unknown>, "input">,
  ) => Promise<TResult> | TResult;
}

/**
 * Supported job states for management queries.
 */
export type IgniterJobStatus =
  | "waiting"
  | "active"
  | "completed"
  | "failed"
  | "delayed"
  | "paused";

/**
 * Result shape for job inspection calls.
 *
 * `input` and `result` are stored as JSON by the BullMQ and SQLite adapters, so
 * a `Date`, for example, is read back as a string.
 */
export interface IgniterJobSearchResult<TResult = unknown, TInput = unknown> {
  /** Job id. */
  id: string;
  /** Job name. */
  name: string;
  /** Queue name. */
  queue: string;
  /** Current status. */
  status: IgniterJobStatus;
  /** Input as it was dispatched. */
  input: TInput;
  /** Value returned by the handler, once completed. */
  result?: TResult;
  /** Message of the last error, if an attempt failed. */
  error?: string;
  /** Last reported progress. */
  progress: number;
  /** Attempts already finished. */
  attemptsMade: number;
  /** Priority. Higher numbers run first. */
  priority: number;
  /** When the job was enqueued. */
  createdAt: Date;
  /** When the last attempt started. */
  startedAt?: Date;
  /** When the job completed or failed for good. */
  completedAt?: Date;
  /** Metadata sent on dispatch. */
  metadata?: Record<string, unknown>;
  /** Scope the job was dispatched with. */
  scope?: IgniterJobsScopeEntry;
}

/**
 * Management counts for a queue.
 */
export interface IgniterJobCounts {
  /** Ready to run. */
  waiting: number;
  /** Running now. */
  active: number;
  /** Finished and still stored. */
  completed: number;
  /** Failed for good and still stored. */
  failed: number;
  /** Waiting for a delay, schedule or retry. */
  delayed: number;
  /** Ready to run, but in a paused queue. */
  paused: number;
}

/**
 * Parameters accepted by `.dispatch()`.
 *
 * @example
 * ```typescript
 * await jobs.email.sendWelcome.dispatch({
 *   input: { email: 'user@example.com' },
 *   delay: 5000,
 *   priority: 10,
 *   scope: { type: 'organization', id: 'org_1' },
 * })
 * ```
 */
export type IgniterJobsDispatchParams<TInput = unknown> = {
  /** Scope for this job. Not needed on instances created with `scope()`. */
  scope?: IgniterJobsScopeEntry;
} & (unknown extends TInput
  ? {
      /** Job input. Optional because the job has no input schema. */
      input?: TInput;
    }
  : {
      /** Job input, validated against the schema of the job. */
      input: TInput;
    }) &
  IgniterJobsInvokeOptions;

/**
 * Parameters accepted by `.schedule()`.
 *
 * Scheduling options are applied in addition to base dispatch options.
 */
export type IgniterJobsScheduleParams<TInput = unknown> =
  IgniterJobsDispatchParams<TInput> & IgniterJobsScheduleOptions;
