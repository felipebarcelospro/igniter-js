/**
 * @fileoverview Worker builder for @igniter-js/jobs
 * @module @igniter-js/jobs/builders/igniter-worker
 */

import type { IgniterJobsAdapter } from '../types/adapter'
import type { IgniterJobsLimiter } from '../types/job'
import type { IgniterJobsWorkerHandle, IgniterJobsWorkerHandlers } from '../types/worker'
import type { IgniterJobsTelemetry } from '../types/events'
import { IgniterJobsError } from '../errors'
import { IgniterJobsTelemetryUtils } from '../utils/telemetry'

type IgniterJobsWorkerBuilderState<TAllowedQueues extends string> = {
  queues: TAllowedQueues[]
  concurrency?: number
  limiter?: IgniterJobsLimiter
  handlers: IgniterJobsWorkerHandlers
}

/**
 * Fluent builder for creating workers tied to registered queues.
 *
 * Instances of this builder are created by `jobs.worker.create()` so it can be
 * automatically scoped to registered queue names.
 */
export class IgniterWorkerBuilder<TAllowedQueues extends string> {
  private readonly adapter: IgniterJobsAdapter
  private readonly allowedQueues: readonly TAllowedQueues[]
  private readonly state: IgniterJobsWorkerBuilderState<TAllowedQueues>
  private readonly telemetry?: IgniterJobsTelemetry

  constructor(params: {
    adapter: IgniterJobsAdapter
    allowedQueues: readonly TAllowedQueues[]
    state?: Partial<IgniterJobsWorkerBuilderState<TAllowedQueues>>
    telemetry?: IgniterJobsTelemetry
  }) {
    this.telemetry = params.telemetry
    this.adapter = params.adapter
    this.allowedQueues = params.allowedQueues
    this.state = {
      queues: params.state?.queues ?? [],
      concurrency: params.state?.concurrency,
      limiter: params.state?.limiter,
      handlers: params.state?.handlers ?? {},
    }
  }

  private clone(patch: Partial<IgniterJobsWorkerBuilderState<TAllowedQueues>>): IgniterWorkerBuilder<TAllowedQueues> {
    return new IgniterWorkerBuilder<TAllowedQueues>({
      adapter: this.adapter,
      allowedQueues: this.allowedQueues,
      state: { ...this.state, ...patch },
      telemetry: this.telemetry,
    })
  }

  /**
   * Adds a queue to the worker.
   *
   * @param queue - Queue name registered on the jobs instance.
   */
  public addQueue(queue: TAllowedQueues): IgniterWorkerBuilder<TAllowedQueues> {
    if (!this.allowedQueues.includes(queue)) {
      throw new IgniterJobsError({
        code: 'JOBS_QUEUE_NOT_FOUND',
        message: `Queue "${queue}" is not registered on this jobs instance.`,
      })
    }

    if (this.state.queues.includes(queue)) return this
    return this.clone({ queues: [...this.state.queues, queue] })
  }

  /**
   * Sets the worker concurrency.
   */
  public withConcurrency(concurrency: number): IgniterWorkerBuilder<TAllowedQueues> {
    if (!Number.isFinite(concurrency) || concurrency <= 0) {
      throw new IgniterJobsError({
        code: 'JOBS_CONFIGURATION_INVALID',
        message: 'Worker concurrency must be a positive number.',
      })
    }
    return this.clone({ concurrency })
  }

  /**
   * Sets a worker-level rate limiter.
   */
  public withLimiter(limiter: IgniterJobsLimiter): IgniterWorkerBuilder<TAllowedQueues> {
    if (!limiter || !Number.isFinite(limiter.max) || !Number.isFinite(limiter.duration) || limiter.max <= 0 || limiter.duration <= 0) {
      throw new IgniterJobsError({
        code: 'JOBS_CONFIGURATION_INVALID',
        message: 'Limiter must include positive max and duration.',
      })
    }
    return this.clone({ limiter })
  }

  /** Called when a job starts. */
  public onActive(handler: NonNullable<IgniterJobsWorkerHandlers['onActive']>): IgniterWorkerBuilder<TAllowedQueues> {
    return this.clone({ handlers: { ...this.state.handlers, onActive: handler } })
  }

  /** Called when a job completes. */
  public onSuccess(handler: NonNullable<IgniterJobsWorkerHandlers['onSuccess']>): IgniterWorkerBuilder<TAllowedQueues> {
    return this.clone({ handlers: { ...this.state.handlers, onSuccess: handler } })
  }

  /** Called after every failed attempt. */
  public onFailure(handler: NonNullable<IgniterJobsWorkerHandlers['onFailure']>): IgniterWorkerBuilder<TAllowedQueues> {
    return this.clone({ handlers: { ...this.state.handlers, onFailure: handler } })
  }

  /** Called when there is nothing left to process. */
  public onIdle(handler: NonNullable<IgniterJobsWorkerHandlers['onIdle']>): IgniterWorkerBuilder<TAllowedQueues> {
    return this.clone({ handlers: { ...this.state.handlers, onIdle: handler } })
  }

  /**
   * Builds and starts the worker.
   *
   * If no queues are added explicitly, the adapter should interpret it as "all queues".
   */
  public async start(): Promise<IgniterJobsWorkerHandle> {
    const config = {
      queues: this.state.queues,
      concurrency: this.state.concurrency ?? 1,
      limiter: this.state.limiter,
      handlers: this.state.handlers,
    }
    if (!this.telemetry) return this.adapter.createWorker(config)

    let worker: IgniterJobsWorkerHandle | undefined
    let queues = ''
    const emit = (event: string, attributes: Record<string, string | number> = {}) => {
      if (!worker) return
      IgniterJobsTelemetryUtils.emitTelemetry(this.telemetry, `igniter.jobs.worker.${event}`, {
        'ctx.worker.id': worker.id,
        ...attributes,
      })
    }

    const handle = await this.adapter.createWorker({
      ...config,
      handlers: {
        ...config.handlers,
        onIdle: async () => {
          emit('idle', { 'ctx.worker.queues': queues })
          await config.handlers.onIdle?.()
        },
      },
    })
    queues = handle.queues.join(',')
    worker = handle
    emit('started', { 'ctx.worker.queues': queues, 'ctx.worker.concurrency': config.concurrency })

    return {
      id: handle.id,
      queues: handle.queues,
      pause: async () => {
        await handle.pause()
        emit('paused', { 'ctx.worker.queues': queues })
      },
      resume: async () => {
        await handle.resume()
        emit('resumed', { 'ctx.worker.queues': queues })
      },
      close: async () => {
        if (handle.isClosed()) return
        await handle.close()
        await IgniterJobsTelemetryUtils.emitWorkerStopped(this.telemetry, handle)
      },
      isRunning: () => handle.isRunning(),
      isPaused: () => handle.isPaused(),
      isClosed: () => handle.isClosed(),
      getMetrics: () => handle.getMetrics(),
    }
  }
}
