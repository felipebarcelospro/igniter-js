/**
 * @fileoverview In-memory adapter for @igniter-js/jobs (tests/dev only)
 * @module @igniter-js/jobs/adapters/memory
 */

import type {
  IgniterJobsAdapterJobStreamReadParams,
  IgniterJobsAdapterJobStreamSubscribeParams,
  IgniterJobsAdapterJobStreamWriteParams,
  IgniterCronDefinition,
  IgniterJobCounts,
  IgniterJobDefinition,
  IgniterJobSearchResult,
  IgniterJobStatus,
  IgniterJobsInvokeOptions,
  IgniterJobsAdapter,
  IgniterJobsAdapterDispatchParams,
  IgniterJobsAdapterScheduleParams,
  IgniterJobsEventHandler,
  IgniterJobsJobLog,
  IgniterJobsQueueCleanOptions,
  IgniterJobsQueueInfo,
  IgniterJobsQueueManager,
  IgniterJobsSearchJobsFilter,
  IgniterJobsSearchQueuesFilter,
  IgniterJobsSearchWorkersFilter,
  IgniterJobsWorkerBuilderConfig,
  IgniterJobsWorkerHandle,
  IgniterJobsWorkerMetrics,
} from "../types";
import type {
  IgniterJobsJobStreamEvent,
  IgniterJobsJobStreamReadResult,
} from "../types/stream";
import { IgniterJobsBackoffUtils } from "../utils/backoff";
import { IgniterJobsIdGenerator } from "../utils/id-generator";
import { IgniterJobsError } from "../errors";

type MemoryJob = {
  id: string;
  name: string;
  queue: string;
  input: unknown;
  status: IgniterJobStatus;
  progress: number;
  attemptsMade: number;
  maxAttempts: number;
  priority: number;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  result?: unknown;
  error?: string;
  metadata?: Record<string, unknown>;
  scope?: unknown;
  backoff?: IgniterJobsInvokeOptions["backoff"];
  removeOnComplete?: boolean | number;
  removeOnFail?: boolean | number;
  logs: IgniterJobsJobLog[];
};

type MemoryWorkerState = {
  id: string;
  queues: string[];
  concurrency: number;
  paused: boolean;
  closed: boolean;
  startedAt: Date;
  running: Set<Promise<void>>;
  metrics: {
    processed: number;
    failed: number;
    totalDuration: number;
  };
  handlers?: IgniterJobsWorkerBuilderConfig["handlers"];
};

type MemoryStreamRecord = {
  events: IgniterJobsJobStreamEvent<string, unknown>[];
  nextId: number;
};

/** `setTimeout` fires right away for longer delays (about 24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Lightweight in-memory adapter used for unit tests and local development.
 *
 * This adapter is not suitable for production use.
 */
export class IgniterJobsMemoryAdapter implements IgniterJobsAdapter {
  public readonly client = {
    type: "memory" as const,
  };

  private readonly jobsById = new Map<string, MemoryJob>();
  private readonly jobsByQueue = new Map<string, string[]>();
  private readonly registeredJobs = new Map<
    string,
    Map<string, IgniterJobDefinition<any, any, any>>
  >();
  private readonly registeredCrons = new Map<
    string,
    Map<string, IgniterCronDefinition<any, any>>
  >();

  private readonly workers = new Map<string, MemoryWorkerState>();
  private readonly streamRecords = new Map<string, MemoryStreamRecord>();
  private readonly streamSubscribers = new Map<
    string,
    Set<
      (
        event: IgniterJobsJobStreamEvent<string, unknown>,
      ) => void | Promise<void>
    >
  >();

  private readonly subscribers = new Map<
    string,
    Set<IgniterJobsEventHandler>
  >();

  public readonly queues: IgniterJobsQueueManager = {
    list: async () => this.listQueues(),
    get: async (name) => this.getQueueInfo(name),
    getJobCounts: async (name) => this.getQueueJobCounts(name),
    getJobs: async (name, filter) => {
      const statuses = filter?.status;
      const limit = filter?.limit ?? 100;
      const offset = filter?.offset ?? 0;
      const results = await this.searchJobs({
        queue: name,
        status: statuses,
        limit,
        offset,
      } as any);
      return results;
    },
    pause: async (name) => this.pauseQueue(name),
    resume: async (name) => this.resumeQueue(name),
    isPaused: async (name) => {
      // Queue-level pause is stored as a special marker job list state.
      // For memory adapter, we model it by a metadata flag in queue info.
      const info = await this.getQueueInfo(name);
      return info?.isPaused ?? false;
    },
    drain: async (name) => this.drainQueue(name),
    clean: async (name, options) => this.cleanQueue(name, options),
    obliterate: async (name, options) => this.obliterateQueue(name, options),
  };

  private readonly pausedQueues = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Creates the adapter. Jobs live in this process and are lost when it ends.
   *
   * @example
   * ```typescript
   * const adapter = IgniterJobsMemoryAdapter.create()
   * ```
   */
  public static create(): IgniterJobsAdapter {
    return new IgniterJobsMemoryAdapter();
  }

  public registerJob(
    queueName: string,
    jobName: string,
    definition: IgniterJobDefinition<any, any, any>,
  ): void {
    const queueJobs =
      this.registeredJobs.get(queueName) ??
      new Map<string, IgniterJobDefinition<any, any, any>>();
    if (queueJobs.has(jobName)) {
      throw new IgniterJobsError({
        code: "JOBS_DUPLICATE_JOB",
        message: `Job "${jobName}" already registered for queue "${queueName}".`,
      });
    }
    queueJobs.set(jobName, definition);
    this.registeredJobs.set(queueName, queueJobs);
  }

  public registerCron(
    queueName: string,
    cronName: string,
    definition: IgniterCronDefinition<any, any>,
  ): void {
    const queueCrons =
      this.registeredCrons.get(queueName) ??
      new Map<string, IgniterCronDefinition<any, any>>();
    if (queueCrons.has(cronName)) {
      throw new IgniterJobsError({
        code: "JOBS_INVALID_CRON",
        message: `Cron "${cronName}" already registered for queue "${queueName}".`,
      });
    }
    queueCrons.set(cronName, definition);
    this.registeredCrons.set(queueName, queueCrons);
  }

  public async dispatch(
    params: IgniterJobsAdapterDispatchParams,
  ): Promise<string> {
    const jobId = params.jobId ?? IgniterJobsIdGenerator.generate("job");
    // Same as the other adapters: an id that already exists is not enqueued again.
    if (this.jobsById.has(jobId)) return jobId;

    const delay = params.delay ?? 0;
    const maxAttempts = params.attempts ?? 1;

    const metadata = params.metadata ?? {};

    const job: MemoryJob = {
      id: jobId,
      name: params.jobName,
      queue: params.queue,
      input: params.input,
      status: this.getReadyStatus(params.queue),
      progress: 0,
      attemptsMade: 0,
      maxAttempts,
      backoff: params.backoff,
      removeOnComplete: params.removeOnComplete,
      removeOnFail: params.removeOnFail,
      priority: params.priority ?? 0,
      createdAt: new Date(),
      metadata: metadata as Record<string, unknown>,
      scope: params.scope,
      logs: [],
    };

    this.jobsById.set(jobId, job);
    const queueList = this.jobsByQueue.get(params.queue) ?? [];
    queueList.push(jobId);
    this.jobsByQueue.set(params.queue, queueList);

    if (delay > 0) this.delayJob(job, delay);
    else this.kickWorkers(params.queue);
    return jobId;
  }

  public async schedule(
    params: IgniterJobsAdapterScheduleParams,
  ): Promise<string> {
    if (params.at) {
      const delay = params.at.getTime() - Date.now();
      if (delay <= 0) {
        throw new IgniterJobsError({
          code: "JOBS_INVALID_SCHEDULE",
          message: "Scheduled time must be in the future.",
        });
      }
      return this.dispatch({ ...params, delay });
    }
    if (params.cron || params.every) {
      // Memory adapter does not implement a cron engine. It stores the job as delayed and relies on tests
      // to invoke dispatch manually if needed.
      return this.dispatch({ ...params, delay: params.delay ?? 0 });
    }
    return this.dispatch(params);
  }

  public async getJob(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobSearchResult | null> {
    const job = this.jobsById.get(jobId);
    if (!job) return null;
    if (queue && job.queue !== queue) return null;
    return this.toSearchResult(job);
  }

  public async getJobState(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobStatus | null> {
    const job = this.jobsById.get(jobId);
    if (!job) return null;
    if (queue && job.queue !== queue) return null;
    return job.status;
  }

  public async getJobLogs(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobsJobLog[]> {
    const job = this.jobsById.get(jobId);
    if (!job) return [];
    if (queue && job.queue !== queue) return [];
    return job.logs;
  }

  public async getJobProgress(jobId: string, queue?: string): Promise<number> {
    const job = this.jobsById.get(jobId);
    if (!job) return 0;
    if (queue && job.queue !== queue) return 0;
    return job.progress;
  }

  public async retryJob(jobId: string, queue?: string): Promise<void> {
    const job = this.jobsById.get(jobId);
    if (!job) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found.`,
      });
    }
    if (queue && job.queue !== queue) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found in queue "${queue}".`,
      });
    }
    job.status = this.getReadyStatus(job.queue);
    job.error = undefined;
    job.completedAt = undefined;
    job.progress = 0;
    this.kickWorkers(job.queue);
  }

  public async removeJob(jobId: string, queue?: string): Promise<void> {
    const job = this.jobsById.get(jobId);
    if (!job) return;
    if (queue && job.queue !== queue) return;
    this.deleteJob(jobId);
    const list = this.jobsByQueue.get(job.queue);
    if (list)
      this.jobsByQueue.set(
        job.queue,
        list.filter((id) => id !== jobId),
      );
  }

  public async promoteJob(jobId: string, queue?: string): Promise<void> {
    const job = this.jobsById.get(jobId);
    if (!job) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found.`,
      });
    }
    if (queue && job.queue !== queue) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found in queue "${queue}".`,
      });
    }
    if (job.status === "delayed" || job.status === "paused") {
      this.clearTimer(job.id);
      job.status = this.getReadyStatus(job.queue);
      this.kickWorkers(job.queue);
    }
  }

  public async moveJobToFailed(
    jobId: string,
    reason: string,
    queue?: string,
  ): Promise<void> {
    const job = this.jobsById.get(jobId);
    if (!job) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found.`,
      });
    }
    if (queue && job.queue !== queue) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found in queue "${queue}".`,
      });
    }
    this.clearTimer(job.id);
    job.status = "failed";
    job.error = reason;
    job.completedAt = new Date();
  }

  public async retryManyJobs(jobIds: string[], queue?: string): Promise<void> {
    await Promise.all(jobIds.map((id) => this.retryJob(id, queue)));
  }

  public async removeManyJobs(jobIds: string[], queue?: string): Promise<void> {
    await Promise.all(jobIds.map((id) => this.removeJob(id, queue)));
  }

  public async getQueueInfo(
    queue: string,
  ): Promise<IgniterJobsQueueInfo | null> {
    const counts = await this.getQueueJobCounts(queue);
    return {
      name: queue,
      isPaused: this.pausedQueues.has(queue),
      jobCounts: counts,
    };
  }

  public async getQueueJobCounts(queue: string): Promise<IgniterJobCounts> {
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    const counts: IgniterJobCounts = {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: 0,
    };
    for (const id of jobIds) {
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (job.status in counts) {
        (counts as any)[job.status]++;
      }
    }
    return counts;
  }

  public async listQueues(): Promise<IgniterJobsQueueInfo[]> {
    const queues = Array.from(
      new Set([
        ...this.jobsByQueue.keys(),
        ...this.registeredJobs.keys(),
        ...this.registeredCrons.keys(),
      ]),
    );
    const result: IgniterJobsQueueInfo[] = [];
    for (const q of queues) {
      result.push((await this.getQueueInfo(q))!);
    }
    return result;
  }

  public async pauseQueue(queue: string): Promise<void> {
    this.pausedQueues.add(queue);
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    for (const id of jobIds) {
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (job.status === "waiting") job.status = "paused";
    }
  }

  public async resumeQueue(queue: string): Promise<void> {
    this.pausedQueues.delete(queue);
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    for (const id of jobIds) {
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (job.status === "paused") job.status = "waiting";
    }
    this.kickWorkers(queue);
  }

  public async drainQueue(queue: string): Promise<number> {
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    let removed = 0;
    for (const id of jobIds) {
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (job.status === "waiting" || job.status === "paused") {
        this.deleteJob(id);
        removed++;
      }
    }
    this.jobsByQueue.set(
      queue,
      jobIds.filter((id) => this.jobsById.has(id)),
    );
    return removed;
  }

  public async cleanQueue(
    queue: string,
    options: IgniterJobsQueueCleanOptions,
  ): Promise<number> {
    const statuses = Array.isArray(options.status)
      ? options.status
      : [options.status];
    const olderThan = options.olderThan ?? 0;
    const limit = options.limit ?? Number.POSITIVE_INFINITY;

    const jobIds = this.jobsByQueue.get(queue) ?? [];
    const now = Date.now();
    let cleaned = 0;

    for (const id of [...jobIds]) {
      if (cleaned >= limit) break;
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (!statuses.includes(job.status)) continue;
      const ageMs = now - job.createdAt.getTime();
      if (ageMs < olderThan) continue;
      this.deleteJob(id);
      cleaned++;
    }

    this.jobsByQueue.set(
      queue,
      jobIds.filter((id) => this.jobsById.has(id)),
    );
    return cleaned;
  }

  public async obliterateQueue(
    queue: string,
    options?: { force?: boolean },
  ): Promise<void> {
    void options;
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    for (const id of jobIds) this.deleteJob(id);
    this.jobsByQueue.delete(queue);
    this.pausedQueues.delete(queue);
  }

  public async retryAllInQueue(queue: string): Promise<number> {
    const jobIds = this.jobsByQueue.get(queue) ?? [];
    let retried = 0;
    for (const id of jobIds) {
      const job = this.jobsById.get(id);
      if (!job) continue;
      if (job.status === "failed") {
        await this.retryJob(id, queue);
        retried++;
      }
    }
    return retried;
  }

  public async searchJobs(
    filter: IgniterJobsSearchJobsFilter,
  ): Promise<IgniterJobSearchResult[]> {
    const queue = filter?.queue as string | undefined;
    const statuses: IgniterJobStatus[] | undefined = filter?.status
      ? [filter.status].flat()
      : undefined;
    const limit = filter?.limit ?? 100;
    const offset = filter?.offset ?? 0;

    const all = Array.from(this.jobsById.values())
      .filter((j) => (queue ? j.queue === queue : true))
      .filter((j) => (statuses ? statuses.includes(j.status) : true))
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );

    return all.slice(offset, offset + limit).map((j) => this.toSearchResult(j));
  }

  public async searchQueues(
    filter: IgniterJobsSearchQueuesFilter,
  ): Promise<IgniterJobsQueueInfo[]> {
    const name = filter?.name as string | undefined;
    const isPaused = filter?.isPaused as boolean | undefined;
    const all = await this.listQueues();
    return all
      .filter((q) => (name ? q.name.includes(name) : true))
      .filter((q) =>
        typeof isPaused === "boolean" ? q.isPaused === isPaused : true,
      );
  }

  public async searchWorkers(
    filter: IgniterJobsSearchWorkersFilter,
  ): Promise<IgniterJobsWorkerHandle[]> {
    const queue = filter?.queue as string | undefined;
    const isRunning = filter?.isRunning as boolean | undefined;
    return Array.from(this.workers.values())
      .filter((w) => (queue ? w.queues.includes(queue) : true))
      .filter((w) =>
        typeof isRunning === "boolean"
          ? isRunning === (!w.closed && !w.paused)
          : true,
      )
      .map((w) => this.toWorkerHandle(w));
  }

  public async createWorker(
    config: IgniterJobsWorkerBuilderConfig,
  ): Promise<IgniterJobsWorkerHandle> {
    const workerId = IgniterJobsIdGenerator.generate("worker");
    const state: MemoryWorkerState = {
      id: workerId,
      queues: config.queues?.length
        ? [...config.queues]
        : [...this.registeredJobs.keys()],
      concurrency: config.concurrency ?? 1,
      paused: false,
      closed: false,
      startedAt: new Date(),
      running: new Set(),
      metrics: { processed: 0, failed: 0, totalDuration: 0 },
      handlers: config.handlers,
    };
    this.workers.set(workerId, state);

    // Kick initial processing.
    for (const q of state.queues) this.kickWorkers(q);

    return this.toWorkerHandle(state);
  }

  public getWorkers(): Map<string, IgniterJobsWorkerHandle> {
    const out = new Map<string, IgniterJobsWorkerHandle>();
    for (const [id, state] of this.workers)
      out.set(id, this.toWorkerHandle(state));
    return out;
  }

  public async publishEvent(channel: string, payload: unknown): Promise<void> {
    const handlers = this.subscribers.get(channel);
    if (!handlers) return;
    await Promise.all(Array.from(handlers).map(async (h) => h(payload as any)));
  }

  public async subscribeEvent(
    channel: string,
    handler: IgniterJobsEventHandler,
  ): Promise<() => Promise<void>> {
    const set =
      this.subscribers.get(channel) ?? new Set<IgniterJobsEventHandler>();
    set.add(handler);
    this.subscribers.set(channel, set);

    return async () => {
      const current = this.subscribers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) this.subscribers.delete(channel);
    };
  }

  public async writeJobStreamEvent(
    params: IgniterJobsAdapterJobStreamWriteParams,
  ): Promise<string> {
    const key = this.getStreamKey(params.queue, params.jobId);
    const record = this.streamRecords.get(key) ?? { events: [], nextId: 1 };
    const id = String(record.nextId++);
    const event: IgniterJobsJobStreamEvent<string, unknown> = {
      ...params.event,
      id,
    };

    if (params.persistence?.enabled) {
      record.events.push(event);
      const maxEvents = params.persistence.maxEvents;
      if (
        typeof maxEvents === "number" &&
        maxEvents > 0 &&
        record.events.length > maxEvents
      ) {
        record.events.splice(0, record.events.length - maxEvents);
      }
      this.streamRecords.set(key, record);
    } else if (!this.streamRecords.has(key)) {
      this.streamRecords.set(key, record);
    }

    const handlers = this.streamSubscribers.get(key);
    if (handlers?.size) {
      await Promise.all(
        Array.from(handlers).map(async (handler) => handler(event)),
      );
    }

    return id;
  }

  public async readJobStream(
    params: IgniterJobsAdapterJobStreamReadParams,
  ): Promise<
    IgniterJobsJobStreamReadResult<IgniterJobsJobStreamEvent<string, unknown>>
  > {
    const key = this.getStreamKey(params.queue, params.jobId);
    const record = this.streamRecords.get(key);
    if (!record) {
      return { items: [], nextCursor: undefined, hasMore: false };
    }

    const after = params.after ? Number(params.after) : undefined;
    const limit = params.limit ?? 100;
    const filtered = record.events.filter((event) =>
      typeof after === "number" ? Number(event.id) > after : true,
    );
    const items = filtered.slice(0, limit);
    const hasMore = filtered.length > items.length;

    return {
      items,
      nextCursor: items.at(-1)?.id,
      hasMore,
    };
  }

  public async subscribeJobStream(
    params: IgniterJobsAdapterJobStreamSubscribeParams,
  ): Promise<() => Promise<void>> {
    const key = this.getStreamKey(params.queue, params.jobId);
    const set = this.streamSubscribers.get(key) ?? new Set();
    set.add(params.handler);
    this.streamSubscribers.set(key, set);

    return async () => {
      const current = this.streamSubscribers.get(key);
      if (!current) return;
      current.delete(params.handler);
      if (current.size === 0) this.streamSubscribers.delete(key);
    };
  }

  public async shutdown(): Promise<void> {
    for (const jobId of [...this.timers.keys()]) this.clearTimer(jobId);
    await Promise.all(
      Array.from(this.workers.values(), (worker) => this.closeWorker(worker)),
    );
    this.workers.clear();
    this.subscribers.clear();
    this.streamSubscribers.clear();
    this.streamRecords.clear();
  }

  private toSearchResult(job: MemoryJob): IgniterJobSearchResult {
    return {
      id: job.id,
      name: job.name,
      queue: job.queue,
      status: job.status,
      input: job.input,
      result: job.result,
      error: job.error,
      progress: job.progress,
      attemptsMade: job.attemptsMade,
      priority: job.priority,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      metadata: job.metadata,
      scope: job.scope as any,
    };
  }

  private getStreamKey(queue: string, jobId: string): string {
    return `${queue}:${jobId}`;
  }

  private toWorkerHandle(worker: MemoryWorkerState): IgniterJobsWorkerHandle {
    return {
      id: worker.id,
      queues: worker.queues,
      pause: async () => {
        worker.paused = true;
      },
      resume: async () => {
        worker.paused = false;
        for (const q of worker.queues) this.kickWorkers(q);
      },
      close: () => this.closeWorker(worker),
      isRunning: () => !worker.closed && !worker.paused,
      isPaused: () => worker.paused,
      isClosed: () => worker.closed,
      getMetrics: async () => this.toWorkerMetrics(worker),
    };
  }

  private toWorkerMetrics(worker: MemoryWorkerState): IgniterJobsWorkerMetrics {
    const uptime = Date.now() - worker.startedAt.getTime();
    const processed = worker.metrics.processed;
    return {
      processed,
      failed: worker.metrics.failed,
      avgDuration: processed > 0 ? worker.metrics.totalDuration / processed : 0,
      concurrency: worker.concurrency,
      uptime,
    };
  }

  private getReadyStatus(queue: string): "paused" | "waiting" {
    return this.pausedQueues.has(queue) ? "paused" : "waiting";
  }

  /** Holds a job until the delay ends, even if its queue is paused meanwhile. */
  private delayJob(job: MemoryJob, delay: number): void {
    job.status = "delayed";
    const wait = Math.min(delay, MAX_TIMEOUT_MS);
    const timer = setTimeout(() => {
      this.timers.delete(job.id);
      if (delay > wait) {
        this.delayJob(job, delay - wait);
        return;
      }
      job.status = this.getReadyStatus(job.queue);
      this.kickWorkers(job.queue);
    }, wait);
    this.timers.set(job.id, timer);
  }

  private clearTimer(jobId: string): void {
    clearTimeout(this.timers.get(jobId));
    this.timers.delete(jobId);
  }

  private deleteJob(jobId: string): void {
    this.clearTimer(jobId);
    const job = this.jobsById.get(jobId);
    if (job) this.streamRecords.delete(this.getStreamKey(job.queue, jobId));
    this.jobsById.delete(jobId);
  }

  /** Applies `removeOnComplete` or `removeOnFail`. Keeps everything by default. */
  private async applyRetention(
    job: MemoryJob,
    policy: boolean | number | undefined,
  ): Promise<void> {
    if (policy === undefined || policy === false) return;
    const keep = policy === true ? 0 : policy;
    const finished = (this.jobsByQueue.get(job.queue) ?? [])
      .map((id) => this.jobsById.get(id))
      .filter((item): item is MemoryJob => item?.status === job.status)
      .sort(
        (a, b) =>
          (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0),
      );
    for (const item of finished.slice(keep)) await this.removeJob(item.id);
  }

  /** Stops taking jobs and waits for the active ones. */
  private async closeWorker(worker: MemoryWorkerState): Promise<void> {
    worker.closed = true;
    await Promise.all(worker.running);
    this.workers.delete(worker.id);
  }

  /** Hooks and observers must never affect job processing. */
  private async runSafely(
    fn: () => void | Promise<void> | undefined,
  ): Promise<void> {
    try {
      await fn();
    } catch {
      // Intentionally ignored.
    }
  }

  private kickWorkers(queue: string): void {
    for (const worker of this.workers.values()) {
      if (worker.queues.includes(queue)) this.fillWorker(worker, queue);
    }
  }

  /** Starts as many jobs of a queue as the worker concurrency allows. */
  private fillWorker(worker: MemoryWorkerState, queue: string): void {
    while (
      !worker.closed &&
      !worker.paused &&
      !this.pausedQueues.has(queue) &&
      worker.running.size < Math.max(1, worker.concurrency)
    ) {
      const job = this.nextJob(queue);
      if (!job) return;

      job.status = "active";
      const run = this.processJob(worker, job).finally(() => {
        worker.running.delete(run);
        for (const name of worker.queues) this.fillWorker(worker, name);
        if (worker.running.size === 0 && !worker.closed) {
          void this.runSafely(() => worker.handlers?.onIdle?.());
        }
      });
      worker.running.add(run);
    }
  }

  private nextJob(queue: string): MemoryJob | null {
    // Ids are in enqueue order, so the first of the highest priority runs first
    let next: MemoryJob | null = null;
    for (const id of this.jobsByQueue.get(queue) ?? []) {
      const job = this.jobsById.get(id);
      if (job?.status !== "waiting") continue;
      if (!next || job.priority > next.priority) next = job;
    }
    return next;
  }

  private async processJob(
    worker: MemoryWorkerState,
    job: MemoryJob,
  ): Promise<void> {
    // Keeps the handler out of the call stack of dispatch(), as in a real queue
    await Promise.resolve();

    const startedAt = new Date();
    job.startedAt = startedAt;
    this.log(job, "info", "Job started");
    await this.runSafely(() =>
      worker.handlers?.onActive?.({ job: this.toSearchResult(job) }),
    );

    const definition = this.registeredJobs.get(job.queue)?.get(job.name);
    const context = this.createExecutionContext(job, definition);

    try {
      if (!definition) {
        throw new IgniterJobsError({
          code: "JOBS_NOT_REGISTERED",
          message: `Job "${job.name}" is not registered for queue "${job.queue}".`,
        });
      }

      await this.runSafely(() =>
        definition.onStart?.({ ...context, startedAt } as never),
      );
      const result = await definition.handler(context as never);
      const duration = Date.now() - startedAt.getTime();
      job.attemptsMade += 1;
      // Moved to failed or removed while running
      if (job.status !== "active") return;

      job.status = "completed";
      job.completedAt = new Date();
      job.result = result;
      job.error = undefined;
      job.progress = 100;
      this.log(job, "info", `Job completed in ${duration}ms`);
      worker.metrics.processed += 1;
      worker.metrics.totalDuration += duration;

      await this.runSafely(() =>
        definition.onSuccess?.({
          ...context,
          startedAt,
          duration,
          result,
        } as never),
      );
      await this.runSafely(() =>
        worker.handlers?.onSuccess?.({ job: this.toSearchResult(job), result }),
      );
      await this.applyRetention(job, job.removeOnComplete);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      job.attemptsMade += 1;
      if (job.status !== "active") return;

      const isFinalAttempt =
        error.name === "UnrecoverableError" ||
        job.attemptsMade >= job.maxAttempts;
      job.error = error.message;
      this.log(job, "error", error.message);
      worker.metrics.failed += 1;
      if (isFinalAttempt) {
        job.status = "failed";
        job.completedAt = new Date();
      }

      await this.runSafely(() =>
        definition?.onFailure?.({
          ...context,
          startedAt,
          duration: Date.now() - startedAt.getTime(),
          error,
          isFinalAttempt,
        } as never),
      );
      await this.runSafely(() =>
        worker.handlers?.onFailure?.({ job: this.toSearchResult(job), error }),
      );
      if (isFinalAttempt) {
        await this.applyRetention(job, job.removeOnFail);
        return;
      }
      if (job.status !== "active") return;

      const delay = IgniterJobsBackoffUtils.getDelay(
        job.backoff,
        job.attemptsMade,
      );
      if (delay > 0) this.delayJob(job, delay);
      else job.status = this.getReadyStatus(job.queue);
    }
  }

  private createExecutionContext(
    job: MemoryJob,
    definition: IgniterJobDefinition<any, any, any> | undefined,
  ) {
    const context = {
      input: job.input,
      context: {},
      job: {
        id: job.id,
        name: job.name,
        queue: job.queue,
        attemptsMade: job.attemptsMade,
        maxAttempts: job.maxAttempts,
        createdAt: job.createdAt,
        metadata: job.metadata,
        updateProgress: async (progress: number, message?: string) => {
          job.progress = progress;
          if (message) this.log(job, "info", message);
          await this.runSafely(() =>
            definition?.onProgress?.({
              ...context,
              progress,
              message,
            } as never),
          );
        },
      },
      scope: job.scope,
    };
    return context;
  }

  private log(
    job: MemoryJob,
    level: IgniterJobsJobLog["level"],
    message: string,
  ): void {
    job.logs.push({ timestamp: new Date(), level, message });
  }
}
