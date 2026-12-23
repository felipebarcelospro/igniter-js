import type { IgniterJobsLimiter, IgniterJobSearchResult } from './job'

/**
 * Metrics reported by a worker.
 */
export interface IgniterJobsWorkerMetrics {
  /** Jobs completed. */
  processed: number
  /** Failed attempts. */
  failed: number
  /** Average duration of completed jobs, in milliseconds. */
  avgDuration: number
  /** Jobs processed at the same time. */
  concurrency: number
  /** Milliseconds since the worker started. */
  uptime: number
}

/**
 * Handlers invoked during worker lifecycle.
 */
export interface IgniterJobsWorkerHandlers {
  /** Called when a job starts. */
  onActive?: (ctx: { job: IgniterJobSearchResult }) => void | Promise<void>
  /** Called when a job completes. */
  onSuccess?: (ctx: { job: IgniterJobSearchResult; result: unknown }) => void | Promise<void>
  /** Called after every failed attempt. */
  onFailure?: (ctx: { job: IgniterJobSearchResult; error: Error }) => void | Promise<void>
  /** Called when there is nothing left to process. */
  onIdle?: () => void | Promise<void>
}

/**
 * Worker configuration passed to adapters.
 */
export interface IgniterJobsWorkerBuilderConfig {
  /** Queues to process. All of them when empty. */
  queues: string[]
  /** Jobs processed at the same time. @default 1 */
  concurrency?: number
  /** Limits how many jobs start in a time window. */
  limiter?: IgniterJobsLimiter
  /** Lifecycle handlers. */
  handlers?: IgniterJobsWorkerHandlers
}

/**
 * Handle returned by adapter worker creation.
 */
export interface IgniterJobsWorkerHandle {
  /** Worker id. */
  readonly id: string
  /** Queues being processed. */
  readonly queues: string[]

  /** Stops taking jobs, after the active ones finish. */
  pause(): Promise<void>
  /** Starts taking jobs again. */
  resume(): Promise<void>
  /** Waits for active jobs and stops the worker for good. */
  close(): Promise<void>

  /** Whether the worker is taking jobs. */
  isRunning(): boolean
  /** Whether the worker is paused. */
  isPaused(): boolean
  /** Whether the worker was closed. */
  isClosed(): boolean

  /** Metrics since the worker started. */
  getMetrics(): Promise<IgniterJobsWorkerMetrics>
}
