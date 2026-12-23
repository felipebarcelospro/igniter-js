import type { IgniterJobsScopeEntry } from "./scope";

/**
 * Base shape for any jobs event emitted by the package.
 */
export interface IgniterJobsEvent<
  TType extends string = string,
  TPayload = unknown,
> {
  /** Event type, formatted as `<queue>:<job>:<event>`. */
  type: TType;
  /** Event payload. */
  data: TPayload;
  /** When the event was published. */
  timestamp: Date;
  /** Scope the job belongs to, if any. */
  scope?: IgniterJobsScopeEntry;
}

/** Fields present in the payload of every lifecycle event. */
export interface IgniterJobsLifecycleEventBase {
  /** Job id. */
  jobId: string;
  /** Job (or cron) name. */
  jobName: string;
  /** Queue name. */
  queue: string;
}

/**
 * Payload of each lifecycle event, by event name.
 *
 * @typeParam TResult - Value returned by the job handler.
 */
export interface IgniterJobsLifecycleEvents<TResult = unknown> {
  /** The job was added to the queue by `dispatch()`. */
  enqueued: IgniterJobsLifecycleEventBase;
  /** The job was added to the queue by `schedule()`. */
  scheduled: IgniterJobsLifecycleEventBase;
  /** An attempt started. */
  started: IgniterJobsLifecycleEventBase & {
    /** Attempts finished before this one. */
    attemptsMade: number;
    /** ISO date. */
    startedAt: string;
  };
  /** The handler called `job.updateProgress()`. */
  progress: IgniterJobsLifecycleEventBase & {
    /** Reported progress, usually from 0 to 100. */
    progress: number;
    /** Optional message sent along with the progress. */
    message?: string;
    /** ISO date. */
    timestamp: string;
  };
  /** The handler finished. */
  completed: IgniterJobsLifecycleEventBase & {
    /** Value returned by the handler, serialized as JSON by some adapters. */
    result: TResult;
    /** Duration of the attempt in milliseconds. */
    duration: number;
    /** ISO date. */
    completedAt: string;
  };
  /** An attempt failed. The job is retried unless `isFinalAttempt` is true. */
  failed: IgniterJobsLifecycleEventBase & {
    /** Error thrown by the handler. */
    error: { message: string };
    /** Attempts finished before this one. */
    attemptsMade: number;
    /** Whether no attempt is left. */
    isFinalAttempt: boolean;
    /** Duration of the attempt in milliseconds. */
    duration: number;
    /** ISO date. */
    failedAt: string;
  };
}

/**
 * Union of the lifecycle events of one job, discriminated by `type`.
 *
 * @example
 * ```typescript
 * await jobs.email.sendWelcome.subscribe((event) => {
 *   if (event.type === 'email:sendWelcome:completed') {
 *     console.log(event.data.result, event.data.duration)
 *   }
 * })
 * ```
 */
export type IgniterJobsLifecycleEvent<
  TQueue extends string = string,
  TJob extends string = string,
  TResult = unknown,
  TName extends keyof IgniterJobsLifecycleEvents =
    keyof IgniterJobsLifecycleEvents,
> = {
  [K in TName]: IgniterJobsEvent<
    `${TQueue}:${TJob}:${K}`,
    IgniterJobsLifecycleEvents<TResult>[K]
  >;
}[TName];

/**
 * Handler signature for subscribe/listen APIs.
 */
export type IgniterJobsEventHandler<
  TEvent extends IgniterJobsEvent = IgniterJobsEvent,
> = (event: TEvent) => void | Promise<void>;

/**
 * Telemetry instance expected by the jobs package.
 *
 * This interface mirrors the public API of `IgniterTelemetry` from `@igniter-js/telemetry`.
 * It is intentionally defined here to avoid a hard dependency on the telemetry package,
 * which is an optional peer dependency.
 *
 * The jobs runtime calls `telemetry.emit(eventName, { attributes })` during job lifecycle
 * events (enqueued, started, completed, failed, etc.).
 *
 * @example
 * ```typescript
 * import { IgniterTelemetry } from '@igniter-js/telemetry'
 * import { IgniterJobsTelemetryEvents } from '@igniter-js/jobs/telemetry'
 *
 * const telemetry = IgniterTelemetry.create()
 *   .withService('my-api')
 *   .withEnvironment('production')
 *   .addEvents(IgniterJobsTelemetryEvents)
 *   .build()
 *
 * const jobs = IgniterJobs.create()
 *   .withTelemetry(telemetry)
 *   // ...
 *   .build()
 * ```
 */
export interface IgniterJobsTelemetry {
  /**
   * Emits a telemetry event with optional attributes.
   *
   * @param name - The event name (e.g., 'igniter.jobs.job.completed')
   * @param input - Optional emit configuration containing attributes, level, etc.
   */
  emit(
    name: string,
    input?: {
      attributes?: Record<string, string | number | boolean | null>;
      level?: string;
    },
  ): void;

  /**
   * The service name configured on the telemetry instance.
   */
  readonly service: string;

  /**
   * The environment name configured on the telemetry instance.
   */
  readonly environment: string;
}
