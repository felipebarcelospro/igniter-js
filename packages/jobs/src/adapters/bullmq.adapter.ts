/**
 * @fileoverview BullMQ adapter for @igniter-js/jobs
 * @module @igniter-js/jobs/adapters/bullmq
 */

import { createHash } from "node:crypto";
import type {
  Job,
  JobsOptions,
  JobType,
  Queue,
  RepeatOptions,
  Worker,
} from "bullmq";
import type { Redis } from "ioredis";
import type {
  IgniterJobsAdapterJobStreamReadParams,
  IgniterJobsAdapterJobStreamSubscribeParams,
  IgniterJobsAdapterJobStreamWriteParams,
  IgniterCronDefinition,
  IgniterJobCounts,
  IgniterJobDefinition,
  IgniterJobSearchResult,
  IgniterJobStatus,
  IgniterJobsAdapter,
  IgniterJobsAdapterDispatchParams,
  IgniterJobsAdapterScheduleParams,
  IgniterJobsBullMQAdapterOptions,
  IgniterJobsEventHandler,
  IgniterJobsJobLog,
  IgniterJobsQueueCleanOptions,
  IgniterJobsQueueInfo,
  IgniterJobsQueueManager,
  IgniterJobsSearchJobsFilter,
  IgniterJobsSearchQueuesFilter,
  IgniterJobsSearchWorkersFilter,
  IgniterJobsScopeEntry,
  IgniterJobsWorkerBuilderConfig,
  IgniterJobsWorkerHandle,
  IgniterJobsWorkerMetrics,
} from "../types";
import type {
  IgniterJobsJobStreamEvent,
  IgniterJobsJobStreamReadResult,
} from "../types/stream";
import { IgniterJobsError } from "../errors";
import { IgniterJobsIdGenerator } from "../utils/id-generator";
import { IgniterJobsPrefix } from "../utils/prefix";
import {
  IgniterJobsScheduleRulesUtils,
  type IgniterJobsScheduleRules,
} from "../utils/schedule-rules";

type BullMQModule = typeof import("bullmq");

/** Payload stored in BullMQ. */
type JobsEnvelope = {
  input?: unknown;
  metadata?: Record<string, unknown>;
  scope?: IgniterJobsScopeEntry;
  rules?: IgniterJobsScheduleRules;
};

type BullMQJob = Job<JobsEnvelope>;
type BullMQQueue = Queue<JobsEnvelope>;
type BullMQWorker = Worker<JobsEnvelope>;

type WorkerState = {
  id: string;
  queues: string[];
  concurrency: number;
  paused: boolean;
  closed: boolean;
  startedAt: number;
  activeJobs: Set<string>;
  idlePending: boolean;
  processed: number;
  failed: number;
  totalDuration: number;
  workers: BullMQWorker[];
  handlers?: IgniterJobsWorkerBuilderConfig["handlers"];
};

type LogLevel = IgniterJobsJobLog["level"];

/** Redis key prefix handed to BullMQ, which forbids `:` in queue names only. */
const KEY_PREFIX = `${IgniterJobsPrefix.BASE_PREFIX}:queue`;

/** Scheduler id prefix of crons declared in code, as opposed to `schedule()`. */
const CRON_SCHEDULER_PREFIX = "cron.";

/** Lowest BullMQ priority, where smaller numbers run first. */
const LOWEST_PRIORITY = 2_097_151;

/** Live streams without persistence only keep their id counter this long. */
const STREAM_COUNTER_TTL_SECONDS = 86_400;

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_REMOVE_ON_COMPLETE = 10;
const DEFAULT_REMOVE_ON_FAIL = 50;

const WAITING_TYPES: JobType[] = ["wait", "prioritized"];
const ALL_STATUSES: IgniterJobStatus[] = [
  "waiting",
  "paused",
  "active",
  "completed",
  "failed",
  "delayed",
];

/**
 * BullMQ adapter for distributed, Redis-backed workloads.
 *
 * Requires the optional peer dependencies `bullmq` (v6) and `ioredis`.
 */
export class IgniterJobsBullMQAdapter implements IgniterJobsAdapter {
  public readonly client: { redis: Redis };

  public readonly queues: IgniterJobsQueueManager = {
    list: () => this.listQueues(),
    get: (name) => this.getQueueInfo(name),
    getJobCounts: (name) => this.getQueueJobCounts(name),
    getJobs: (name, filter) => this.searchJobs({ ...filter, queue: name }),
    pause: (name) => this.pauseQueue(name),
    resume: (name) => this.resumeQueue(name),
    isPaused: async (name) => (await this.getQueue(name)).isPaused(),
    drain: (name) => this.drainQueue(name),
    clean: (name, options) => this.cleanQueue(name, options),
    obliterate: (name, options) => this.obliterateQueue(name, options),
  };

  private readonly redis: Redis;
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private workerConnection: Redis | null = null;
  private modulePromise: Promise<BullMQModule> | null = null;

  private readonly subscribers = new Map<
    string,
    Set<(payload: any) => void | Promise<void>>
  >();
  private readonly queueClients = new Map<string, BullMQQueue>();
  private readonly workers = new Map<string, WorkerState>();
  private readonly jobsByQueue = new Map<
    string,
    Map<string, IgniterJobDefinition<any, any, any>>
  >();
  private readonly cronsByQueue = new Map<
    string,
    Map<string, IgniterCronDefinition<any, any>>
  >();

  private constructor(options: IgniterJobsBullMQAdapterOptions) {
    this.redis = options.redis;
    this.publisher = this.redis;
    this.subscriber = this.redis.duplicate();
    this.client = { redis: this.redis };

    this.subscriber.on("message", (channel: string, message: string) => {
      const set = this.subscribers.get(channel);
      if (!set || set.size === 0) return;
      let payload: any = message;
      try {
        payload = JSON.parse(message);
      } catch {
        // ignore, treat as raw
      }
      for (const handler of set) void this.runSafely(() => handler(payload));
    });
  }

  /**
   * Creates the adapter.
   *
   * @example
   * ```typescript
   * import { Redis } from 'ioredis'
   *
   * const adapter = IgniterJobsBullMQAdapter.create({
   *   redis: new Redis(process.env.REDIS_URL!),
   * })
   * ```
   */
  public static create(
    options: IgniterJobsBullMQAdapterOptions,
  ): IgniterJobsAdapter {
    return new IgniterJobsBullMQAdapter(options);
  }

  public registerJob(
    queueName: string,
    jobName: string,
    definition: IgniterJobDefinition<any, any, any>,
  ): void {
    this.assertQueueName(queueName);
    const map = this.jobsByQueue.get(queueName) ?? new Map();
    if (map.has(jobName)) {
      throw new IgniterJobsError({
        code: "JOBS_DUPLICATE_JOB",
        message: `Job "${jobName}" is already registered in queue "${queueName}".`,
      });
    }
    map.set(jobName, definition);
    this.jobsByQueue.set(queueName, map);
  }

  public registerCron(
    queueName: string,
    cronName: string,
    definition: IgniterCronDefinition<any, any>,
  ): void {
    this.assertQueueName(queueName);
    const map = this.cronsByQueue.get(queueName) ?? new Map();
    if (map.has(cronName)) {
      throw new IgniterJobsError({
        code: "JOBS_INVALID_CRON",
        message: `Cron "${cronName}" is already registered in queue "${queueName}".`,
      });
    }
    map.set(cronName, definition);
    this.cronsByQueue.set(queueName, map);
  }

  public async dispatch(
    params: IgniterJobsAdapterDispatchParams,
  ): Promise<string> {
    const definition = this.requireDefinition(params.queue, params.jobName);
    const queue = await this.getQueue(params.queue);
    const job = await queue.add(
      params.jobName,
      this.createEnvelope(params),
      this.toJobOptions(params, definition),
    );
    return this.fromBullMQId(job.id!);
  }

  public async schedule(
    params: IgniterJobsAdapterScheduleParams,
  ): Promise<string> {
    const definition = this.requireDefinition(params.queue, params.jobName);
    const queue = await this.getQueue(params.queue);
    const envelope = this.createEnvelope(
      params,
      IgniterJobsScheduleRulesUtils.fromOptions(params),
    );
    const options = this.toJobOptions(params, definition);

    if (params.at) {
      const delay = params.at.getTime() - Date.now();
      if (delay <= 0) {
        throw new IgniterJobsError({
          code: "JOBS_INVALID_SCHEDULE",
          message: "Scheduled time must be in the future.",
        });
      }
      const job = await queue.add(params.jobName, envelope, {
        ...options,
        delay,
      });
      return this.fromBullMQId(job.id!);
    }

    if (!params.cron && !params.every) {
      const job = await queue.add(params.jobName, envelope, options);
      return this.fromBullMQId(job.id!);
    }

    if (params.cron && params.every) {
      throw new IgniterJobsError({
        code: "JOBS_INVALID_SCHEDULE",
        message: 'Use either "cron" or "every", not both.',
      });
    }

    const repeat: RepeatOptions = {
      ...(params.cron ? { pattern: params.cron } : { every: params.every }),
      limit: params.maxExecutions,
      tz: params.tz,
    };
    const { jobId: _jobId, delay: _delay, ...template } = options;
    const job = await queue.upsertJobScheduler(
      this.buildSchedulerId(params, envelope, repeat),
      repeat,
      { name: params.jobName, data: envelope, opts: template },
    );
    if (!job?.id) {
      throw new IgniterJobsError({
        code: "JOBS_INVALID_SCHEDULE",
        message: `Schedule for job "${params.jobName}" has no execution left to run.`,
      });
    }
    return job.id;
  }

  public async getJob(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobSearchResult | null> {
    const found = await this.findJob(jobId, queue);
    if (!found) return null;
    const status = await this.resolveStatus(found.job, found.queue);
    return this.mapJob(found.job, found.queue, status);
  }

  public async getJobState(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobStatus | null> {
    const found = await this.findJob(jobId, queue);
    return found ? this.resolveStatus(found.job, found.queue) : null;
  }

  public async getJobLogs(
    jobId: string,
    queue?: string,
  ): Promise<IgniterJobsJobLog[]> {
    const found = await this.findJob(jobId, queue);
    if (!found) return [];
    const client = await this.getQueue(found.queue);
    const { logs } = await client.getJobLogs(found.job.id!);
    return logs.map((entry) => this.parseLogEntry(entry));
  }

  public async getJobProgress(jobId: string, queue?: string): Promise<number> {
    const found = await this.findJob(jobId, queue);
    return found ? this.toProgress(found.job) : 0;
  }

  public async retryJob(jobId: string, queue?: string): Promise<void> {
    const { job } = await this.requireJob(jobId, queue);
    await job.retry();
  }

  /**
   * Removes a job. Removing the pending run of a repeating schedule cancels the
   * schedule itself, since BullMQ always keeps the next run enqueued.
   */
  public async removeJob(jobId: string, queue?: string): Promise<void> {
    const { job, queue: queueName } = await this.requireJob(jobId, queue);
    if (job.repeatJobKey && !job.processedOn) {
      const client = await this.getQueue(queueName);
      await client.removeJobScheduler(job.repeatJobKey);
      if (!(await client.getJob(job.id!))) return;
    }
    await job.remove();
    await this.redis.del(
      this.getJobStreamListKey(queueName, jobId),
      this.getJobStreamSequenceKey(queueName, jobId),
    );
  }

  public async promoteJob(jobId: string, queue?: string): Promise<void> {
    const { job } = await this.requireJob(jobId, queue);
    await job.promote();
  }

  public async moveJobToFailed(
    jobId: string,
    reason: string,
    queue?: string,
  ): Promise<void> {
    const { job, queue: queueName } = await this.requireJob(jobId, queue);
    const { UnrecoverableError } = await this.loadBullMQ();

    // Only the lock owner may finish a job, so act on behalf of its worker.
    const client = await this.getQueue(queueName);
    const token = await this.redis.get(`${client.toKey(job.id!)}:lock`);
    if (!token) {
      throw new IgniterJobsError({
        code: "JOBS_QUEUE_OPERATION_FAILED",
        message: `Job "${jobId}" is not active. Only active jobs can be moved to failed.`,
      });
    }
    await job.moveToFailed(new UnrecoverableError(reason), token, false);
  }

  public async retryManyJobs(jobIds: string[], queue?: string): Promise<void> {
    await Promise.all(jobIds.map((jobId) => this.retryJob(jobId, queue)));
  }

  public async removeManyJobs(jobIds: string[], queue?: string): Promise<void> {
    await Promise.all(jobIds.map((jobId) => this.removeJob(jobId, queue)));
  }

  public async getQueueInfo(
    queue: string,
  ): Promise<IgniterJobsQueueInfo | null> {
    if (!this.getQueueNames().includes(queue)) return null;
    const client = await this.getQueue(queue);
    const [isPaused, jobCounts] = await Promise.all([
      client.isPaused(),
      this.getQueueJobCounts(queue),
    ]);
    return { name: queue, isPaused, jobCounts };
  }

  public async getQueueJobCounts(queue: string): Promise<IgniterJobCounts> {
    const client = await this.getQueue(queue);
    const [isPaused, counts] = await Promise.all([
      client.isPaused(),
      client.getJobCounts(
        ...WAITING_TYPES,
        "active",
        "completed",
        "failed",
        "delayed",
      ),
    ]);
    const pending = WAITING_TYPES.reduce(
      (total, type) => total + (counts[type] ?? 0),
      0,
    );
    return {
      waiting: isPaused ? 0 : pending,
      paused: isPaused ? pending : 0,
      active: counts.active ?? 0,
      completed: counts.completed ?? 0,
      failed: counts.failed ?? 0,
      delayed: counts.delayed ?? 0,
    };
  }

  public async listQueues(): Promise<IgniterJobsQueueInfo[]> {
    const queues = await Promise.all(
      this.getQueueNames().map((name) => this.getQueueInfo(name)),
    );
    return queues.filter((queue): queue is IgniterJobsQueueInfo =>
      Boolean(queue),
    );
  }

  public async pauseQueue(queue: string): Promise<void> {
    await (await this.getQueue(queue)).pause();
  }

  public async resumeQueue(queue: string): Promise<void> {
    await (await this.getQueue(queue)).resume();
  }

  public async drainQueue(queue: string): Promise<number> {
    const before = await this.getQueueJobCounts(queue);
    await (await this.getQueue(queue)).drain();
    const after = await this.getQueueJobCounts(queue);
    return Math.max(
      0,
      before.waiting + before.paused - after.waiting - after.paused,
    );
  }

  public async cleanQueue(
    queue: string,
    options: IgniterJobsQueueCleanOptions,
  ): Promise<number> {
    const client = await this.getQueue(queue);
    const isPaused = await client.isPaused();
    const statuses = Array.isArray(options.status)
      ? options.status
      : [options.status];

    let cleaned = 0;
    for (const status of statuses) {
      for (const type of this.toBullMQTypes(status, isPaused)) {
        const removed = await client.clean(
          options.olderThan ?? 0,
          options.limit ?? 1_000,
          type as Parameters<BullMQQueue["clean"]>[2],
        );
        cleaned += removed.length;
      }
    }
    return cleaned;
  }

  public async obliterateQueue(
    queue: string,
    options?: { force?: boolean },
  ): Promise<void> {
    await (await this.getQueue(queue)).obliterate({ force: options?.force });
  }

  public async retryAllInQueue(queue: string): Promise<number> {
    const client = await this.getQueue(queue);
    const failed = await client.getFailedCount();
    if (failed > 0) await client.retryJobs({ state: "failed" });
    return failed;
  }

  public async searchJobs(
    filter: IgniterJobsSearchJobsFilter,
  ): Promise<IgniterJobSearchResult[]> {
    const queueName = filter.queue;
    const status = filter.status;
    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;
    const statuses = status ? [status].flat() : ALL_STATUSES;
    const end = offset + limit;

    const results: IgniterJobSearchResult[] = [];
    for (const name of queueName ? [queueName] : this.getQueueNames()) {
      const client = await this.getQueue(name);
      const isPaused = await client.isPaused();
      for (const current of statuses) {
        const types = this.toBullMQTypes(current, isPaused);
        if (types.length === 0) continue;
        const jobs = (await client.getJobs(types, 0, end - 1)) as BullMQJob[];
        results.push(...jobs.map((job) => this.mapJob(job, name, current)));
        if (results.length >= end) return results.slice(offset, end);
      }
    }
    return results.slice(offset, end);
  }

  public async searchQueues(
    filter: IgniterJobsSearchQueuesFilter,
  ): Promise<IgniterJobsQueueInfo[]> {
    const name = filter.name;
    const isPaused = filter.isPaused;
    return (await this.listQueues())
      .filter((queue) => (name ? queue.name.includes(name) : true))
      .filter((queue) =>
        typeof isPaused === "boolean" ? queue.isPaused === isPaused : true,
      );
  }

  public async searchWorkers(
    filter: IgniterJobsSearchWorkersFilter,
  ): Promise<IgniterJobsWorkerHandle[]> {
    const queue = filter.queue;
    const isRunning = filter.isRunning;
    return Array.from(this.getWorkers().values())
      .filter((worker) => (queue ? worker.queues.includes(queue) : true))
      .filter((worker) =>
        typeof isRunning === "boolean"
          ? worker.isRunning() === isRunning
          : true,
      );
  }

  public async createWorker(
    config: IgniterJobsWorkerBuilderConfig,
  ): Promise<IgniterJobsWorkerHandle> {
    const bullmq = await this.loadBullMQ();
    const queues = config.queues?.length
      ? [...config.queues]
      : this.getQueueNames();
    const state: WorkerState = {
      id: IgniterJobsIdGenerator.generate("worker"),
      queues,
      concurrency: config.concurrency ?? 1,
      paused: false,
      closed: false,
      startedAt: Date.now(),
      activeJobs: new Set(),
      idlePending: false,
      processed: 0,
      failed: 0,
      totalDuration: 0,
      workers: [],
      handlers: config.handlers,
    };

    for (const queueName of queues) await this.syncCrons(queueName);

    // Workers block on Redis, which requires `maxRetriesPerRequest: null`.
    this.workerConnection ??= this.redis.duplicate({
      maxRetriesPerRequest: null,
    });

    for (const queueName of queues) {
      const worker: BullMQWorker = new bullmq.Worker<JobsEnvelope>(
        queueName,
        (job) => this.processJob(state, queueName, job),
        {
          connection: this.workerConnection,
          prefix: KEY_PREFIX,
          concurrency: state.concurrency,
          limiter: config.limiter && {
            max: config.limiter.max,
            duration: config.limiter.duration,
          },
        },
      );
      this.attachWorkerEvents(state, queueName, worker);
      state.workers.push(worker);
    }

    this.workers.set(state.id, state);
    return this.toWorkerHandle(state);
  }

  public getWorkers(): Map<string, IgniterJobsWorkerHandle> {
    return new Map(
      Array.from(this.workers, ([id, state]) => [
        id,
        this.toWorkerHandle(state),
      ]),
    );
  }

  public async publishEvent(channel: string, payload: unknown): Promise<void> {
    await this.publisher.publish(channel, JSON.stringify(payload));
  }

  public async subscribeEvent(
    channel: string,
    handler: IgniterJobsEventHandler,
  ): Promise<() => Promise<void>> {
    const set =
      this.subscribers.get(channel) ?? new Set<(payload: any) => void | Promise<void>>();
    const wrapped = (payload: any) => handler(payload as any);
    set.add(wrapped);
    this.subscribers.set(channel, set);

    if (set.size === 1) {
      await this.subscriber.subscribe(channel);
    }

    return async () => {
      const current = this.subscribers.get(channel);
      if (!current) return;
      current.delete(wrapped);
      if (current.size === 0) {
        this.subscribers.delete(channel);
        await this.subscriber.unsubscribe(channel);
      }
    };
  }

  public async writeJobStreamEvent(
    params: IgniterJobsAdapterJobStreamWriteParams,
  ): Promise<string> {
    const counterKey = this.getJobStreamSequenceKey(params.queue, params.jobId);
    const id = String(await this.publisher.incr(counterKey));
    const event: IgniterJobsJobStreamEvent<string, unknown> = {
      ...params.event,
      id,
    };

    if (params.persistence?.enabled) {
      const listKey = this.getJobStreamListKey(params.queue, params.jobId);
      await this.publisher.rpush(listKey, JSON.stringify(event));
      const maxEvents = params.persistence.maxEvents;
      if (typeof maxEvents === "number" && maxEvents > 0) {
        await this.publisher.ltrim(listKey, -maxEvents, -1);
      }
    } else {
      await this.publisher.expire(counterKey, STREAM_COUNTER_TTL_SECONDS);
    }

    await this.publisher.publish(
      this.getJobStreamChannel(params.queue, params.jobId),
      JSON.stringify(event),
    );

    return id;
  }

  public async readJobStream(
    params: IgniterJobsAdapterJobStreamReadParams,
  ): Promise<
    IgniterJobsJobStreamReadResult<IgniterJobsJobStreamEvent<string, unknown>>
  > {
    const rows = await this.publisher.lrange(
      this.getJobStreamListKey(params.queue, params.jobId),
      0,
      -1,
    );

    const after = params.after ? Number(params.after) : undefined;
    const limit = params.limit ?? 100;
    const parsed = rows
      .map((row) => this.parseJobStreamRow(row))
      .filter((event): event is IgniterJobsJobStreamEvent<string, unknown> =>
        Boolean(event),
      )
      .filter((event) =>
        typeof after === "number" ? Number(event.id) > after : true,
      );

    const items = parsed.slice(0, limit);
    return {
      items,
      nextCursor: items.at(-1)?.id,
      hasMore: parsed.length > items.length,
    };
  }

  public async subscribeJobStream(
    params: IgniterJobsAdapterJobStreamSubscribeParams,
  ): Promise<() => Promise<void>> {
    const channel = this.getJobStreamChannel(params.queue, params.jobId);
    return this.subscribeEvent(channel, async (payload) => {
      const event = payload as unknown as IgniterJobsJobStreamEvent<
        string,
        unknown
      >;
      await params.handler({ ...event, timestamp: new Date(event.timestamp) });
    });
  }

  /**
   * Closes workers (waiting for active jobs), queues and the connections owned
   * by the adapter. The Redis client received in `create()` is left open.
   */
  public async shutdown(): Promise<void> {
    await Promise.all(
      Array.from(this.workers.values(), (state) => this.closeWorker(state)),
    );
    await Promise.all(
      Array.from(this.queueClients.values(), (queue) => queue.close()),
    );
    this.queueClients.clear();
    this.subscribers.clear();

    await this.workerConnection?.quit();
    this.workerConnection = null;
    await this.subscriber.quit();
  }

  // ---------------------------------------------------------------------------
  // BullMQ clients
  // ---------------------------------------------------------------------------

  private loadBullMQ(): Promise<BullMQModule> {
    this.modulePromise ??= this.importBullMQ().catch((error: unknown) => {
      this.modulePromise = null;
      throw error;
    });
    return this.modulePromise;
  }

  private async importBullMQ(): Promise<BullMQModule> {
    let bullmq: BullMQModule;
    try {
      bullmq = await import("bullmq");
    } catch (error) {
      throw new IgniterJobsError({
        code: "JOBS_ADAPTER_ERROR",
        message:
          'The BullMQ adapter could not load "bullmq". Install it with: npm install bullmq@6 ioredis',
        cause: error instanceof Error ? error : undefined,
      });
    }
    // Older majors would only fail later, when the first cron is scheduled.
    if (typeof bullmq.Queue.prototype.upsertJobScheduler !== "function") {
      throw new IgniterJobsError({
        code: "JOBS_ADAPTER_ERROR",
        message:
          'The installed "bullmq" version is not supported. Update it with: npm install bullmq@6 ioredis',
      });
    }
    return bullmq;
  }

  private async getQueue(queueName: string): Promise<BullMQQueue> {
    const { Queue } = await this.loadBullMQ();
    const existing = this.queueClients.get(queueName);
    if (existing) return existing;

    this.assertQueueName(queueName);
    const queue: BullMQQueue = new Queue<JobsEnvelope>(queueName, {
      connection: this.redis,
      prefix: KEY_PREFIX,
    });
    this.queueClients.set(queueName, queue);
    return queue;
  }

  private getQueueNames(): string[] {
    return Array.from(
      new Set([
        ...this.jobsByQueue.keys(),
        ...this.cronsByQueue.keys(),
        ...this.queueClients.keys(),
      ]),
    );
  }

  private assertQueueName(queueName: string): void {
    if (queueName.includes(":")) {
      throw new IgniterJobsError({
        code: "JOBS_CONFIGURATION_INVALID",
        message: `Queue name "${queueName}" cannot contain ":" when using the BullMQ adapter.`,
      });
    }
  }

  /**
   * Aligns the schedulers stored in Redis with the crons declared in code.
   */
  private async syncCrons(queueName: string): Promise<void> {
    const queue = await this.getQueue(queueName);
    const crons = this.cronsByQueue.get(queueName) ?? new Map();
    const stored = new Map(
      (await queue.getJobSchedulers(0, -1)).map((item) => [item.key, item]),
    );

    for (const [cronName, cron] of crons as Map<
      string,
      IgniterCronDefinition<any, any>
    >) {
      const id = `${CRON_SCHEDULER_PREFIX}${this.toBullMQId(cronName)}`;
      const current = stored.get(id);
      stored.delete(id);

      const data: JobsEnvelope = {
        rules: IgniterJobsScheduleRulesUtils.fromOptions(cron),
      };
      const repeat: RepeatOptions = {
        pattern: cron.cron,
        tz: cron.tz,
        limit: cron.maxExecutions,
        startDate: cron.startDate?.getTime(),
        endDate: cron.endDate?.getTime(),
      };
      // Upserting resets the execution counter, so skip unchanged crons.
      const isUnchanged =
        current &&
        current.pattern === repeat.pattern &&
        current.tz === repeat.tz &&
        current.limit === repeat.limit &&
        current.startDate === repeat.startDate &&
        current.endDate === repeat.endDate &&
        JSON.stringify(current.template?.data ?? {}) === JSON.stringify(data);
      if (isUnchanged) continue;

      await queue.upsertJobScheduler(id, repeat, {
        name: cronName,
        data,
        opts: {
          attempts: DEFAULT_ATTEMPTS,
          removeOnComplete: DEFAULT_REMOVE_ON_COMPLETE,
          removeOnFail: DEFAULT_REMOVE_ON_FAIL,
        },
      });
    }

    for (const id of stored.keys()) {
      if (id.startsWith(CRON_SCHEDULER_PREFIX)) {
        await queue.removeJobScheduler(id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Job options and identifiers
  // ---------------------------------------------------------------------------

  private requireDefinition(
    queueName: string,
    jobName: string,
  ): IgniterJobDefinition<any, any, any> {
    const jobs = this.jobsByQueue.get(queueName);
    if (!jobs && !this.cronsByQueue.has(queueName)) {
      throw new IgniterJobsError({
        code: "JOBS_QUEUE_NOT_FOUND",
        message: `Queue "${queueName}" is not registered in the adapter.`,
      });
    }
    const definition = jobs?.get(jobName);
    if (!definition) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_REGISTERED",
        message: `Job "${jobName}" is not registered for queue "${queueName}".`,
      });
    }
    return definition;
  }

  private createEnvelope(
    params: IgniterJobsAdapterDispatchParams,
    rules?: IgniterJobsScheduleRules,
  ): JobsEnvelope {
    return {
      input: params.input,
      metadata: params.metadata,
      scope: params.scope,
      rules,
    };
  }

  private toJobOptions(
    params: IgniterJobsAdapterDispatchParams,
    definition: IgniterJobDefinition<any, any, any>,
  ): JobsOptions {
    return {
      jobId: params.jobId ? this.toBullMQId(params.jobId) : undefined,
      attempts: params.attempts ?? definition.attempts ?? DEFAULT_ATTEMPTS,
      backoff: params.backoff ?? definition.backoff,
      priority: this.toBullMQPriority(params.priority ?? definition.priority),
      delay: params.delay ?? definition.delay,
      removeOnComplete:
        params.removeOnComplete ??
        definition.removeOnComplete ??
        DEFAULT_REMOVE_ON_COMPLETE,
      removeOnFail:
        params.removeOnFail ??
        definition.removeOnFail ??
        DEFAULT_REMOVE_ON_FAIL,
    };
  }

  /**
   * In jobs a higher priority runs first and no priority runs last. BullMQ does
   * the opposite, so every job gets an inverted priority.
   */
  private toBullMQPriority(priority = 0): number {
    const value = Math.min(Math.max(Math.trunc(priority), 0), LOWEST_PRIORITY - 1);
    return LOWEST_PRIORITY - value;
  }

  /**
   * Identical `schedule()` calls share an id, so scheduling on every boot does
   * not pile up schedulers, while different inputs or scopes stay independent.
   */
  private buildSchedulerId(
    params: IgniterJobsAdapterScheduleParams,
    envelope: JobsEnvelope,
    repeat: RepeatOptions,
  ): string {
    if (params.jobId) return `schedule.${this.toBullMQId(params.jobId)}`;
    const hash = createHash("sha256")
      .update(JSON.stringify([params.jobName, repeat, envelope]))
      .digest("hex")
      .slice(0, 32);
    return `schedule.${hash}`;
  }

  /**
   * BullMQ rejects `:` in custom ids, except in the `repeat:<key>:<time>` ids it
   * generates, so the character is escaped and restored transparently.
   */
  private toBullMQId(id: string): string {
    if (this.isSchedulerJobId(id)) return id;
    return id.replace(/%/g, "%25").replace(/:/g, "%3A");
  }

  private fromBullMQId(id: string): string {
    if (this.isSchedulerJobId(id)) return id;
    return id.replace(/%3A/g, ":").replace(/%25/g, "%");
  }

  private isSchedulerJobId(id: string): boolean {
    return /^repeat:[^:]+:\d+$/.test(id);
  }

  // ---------------------------------------------------------------------------
  // Job lookup and mapping
  // ---------------------------------------------------------------------------

  private async findJob(
    jobId: string,
    queue?: string,
  ): Promise<{ job: BullMQJob; queue: string } | null> {
    for (const name of queue ? [queue] : this.getQueueNames()) {
      const client = await this.getQueue(name);
      const job = await client.getJob(this.toBullMQId(jobId));
      if (job) return { job: job as BullMQJob, queue: name };
    }
    return null;
  }

  private async requireJob(
    jobId: string,
    queue?: string,
  ): Promise<{ job: BullMQJob; queue: string }> {
    const found = await this.findJob(jobId, queue);
    if (!found) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_FOUND",
        message: `Job "${jobId}" not found${queue ? ` in queue "${queue}"` : ""}.`,
      });
    }
    return found;
  }

  private async resolveStatus(
    job: BullMQJob,
    queueName: string,
  ): Promise<IgniterJobStatus> {
    const state: string = await job.getState();
    switch (state) {
      case "active":
      case "completed":
      case "failed":
      case "delayed":
        return state;
      default: {
        const queue = await this.getQueue(queueName);
        return (await queue.isPaused()) ? "paused" : "waiting";
      }
    }
  }

  private toBullMQTypes(status: IgniterJobStatus, isPaused: boolean): JobType[] {
    if (status === "waiting") return isPaused ? [] : WAITING_TYPES;
    if (status === "paused") return isPaused ? WAITING_TYPES : [];
    return [status];
  }

  private mapJob(
    job: BullMQJob,
    queue: string,
    status: IgniterJobStatus,
  ): IgniterJobSearchResult {
    const { input, metadata, scope } = job.data ?? {};
    return {
      id: this.fromBullMQId(job.id!),
      name: job.name,
      queue,
      status,
      input,
      result: job.returnvalue ?? undefined,
      error: job.failedReason || undefined,
      progress: this.toProgress(job),
      attemptsMade: job.attemptsMade,
      priority: job.opts.priority ? LOWEST_PRIORITY - job.opts.priority : 0,
      createdAt: new Date(job.timestamp),
      startedAt: job.processedOn ? new Date(job.processedOn) : undefined,
      completedAt: job.finishedOn ? new Date(job.finishedOn) : undefined,
      metadata,
      scope,
    };
  }

  private toProgress(job: BullMQJob): number {
    return typeof job.progress === "number" ? job.progress : 0;
  }

  // ---------------------------------------------------------------------------
  // Processing
  // ---------------------------------------------------------------------------

  private async processJob(
    state: WorkerState,
    queueName: string,
    job: BullMQJob,
  ): Promise<unknown> {
    if (!IgniterJobsScheduleRulesUtils.shouldRun(job.data.rules)) {
      await this.writeLog(job, "info", "Run skipped by schedule rules.");
      return { skipped: true };
    }

    const cron = this.cronsByQueue.get(queueName)?.get(job.name);
    const definition = this.jobsByQueue.get(queueName)?.get(job.name);
    const isCron = job.repeatJobKey?.startsWith(CRON_SCHEDULER_PREFIX);
    const target = isCron ? cron : definition;
    if (!target) {
      throw new IgniterJobsError({
        code: "JOBS_NOT_REGISTERED",
        message: `Job "${job.name}" is not registered for queue "${queueName}".`,
      });
    }

    const hooks = isCron ? undefined : definition;
    const context = this.createExecutionContext(queueName, job, hooks);
    const startedAt = new Date();
    await this.writeLog(job, "info", "Job started.");
    await this.runSafely(() =>
      hooks?.onStart?.({ ...context, startedAt } as never),
    );

    try {
      const result = await target.handler(context as never);
      const duration = Date.now() - startedAt.getTime();
      state.processed += 1;
      state.totalDuration += duration;
      await this.writeLog(job, "info", `Job completed in ${duration}ms.`);
      await this.runSafely(() =>
        hooks?.onSuccess?.({
          ...context,
          startedAt,
          duration,
          result,
        } as never),
      );
      return result;
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      state.failed += 1;
      await this.writeLog(job, "error", error.message);
      await this.runSafely(() =>
        hooks?.onFailure?.({
          ...context,
          startedAt,
          duration: Date.now() - startedAt.getTime(),
          error,
          // `attemptsMade` only counts attempts finished before this one.
          isFinalAttempt:
            error.name === "UnrecoverableError" ||
            job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
        } as never),
      );
      throw error;
    }
  }

  private createExecutionContext(
    queueName: string,
    job: BullMQJob,
    hooks?: IgniterJobDefinition<any, any, any>,
  ) {
    const context = {
      input: job.data.input,
      context: {},
      job: {
        id: this.fromBullMQId(job.id!),
        name: job.name,
        queue: queueName,
        attemptsMade: job.attemptsMade,
        maxAttempts: job.opts.attempts ?? 1,
        createdAt: new Date(job.timestamp),
        metadata: job.data.metadata,
        updateProgress: async (progress: number, message?: string) => {
          await job.updateProgress(progress);
          await this.runSafely(() =>
            hooks?.onProgress?.({ ...context, progress, message } as never),
          );
        },
      },
      scope: job.data.scope,
    };
    return context;
  }

  private attachWorkerEvents(
    state: WorkerState,
    queueName: string,
    worker: BullMQWorker,
  ): void {
    const { handlers } = state;

    // BullMQ emits "drained" before the "completed"/"failed" of the last job, so
    // `onIdle` waits until no job is active.
    const notifyIdle = () => {
      if (!state.idlePending || state.activeJobs.size > 0) return;
      state.idlePending = false;
      void this.runSafely(() => handlers?.onIdle?.());
    };

    worker.on("active", (job) => {
      state.idlePending = false;
      state.activeJobs.add(`${queueName}:${job.id}`);
      void this.runSafely(() =>
        handlers?.onActive?.({ job: this.mapJob(job, queueName, "active") }),
      );
    });
    worker.on("completed", (job, result) => {
      state.activeJobs.delete(`${queueName}:${job.id}`);
      void this.runSafely(() =>
        handlers?.onSuccess?.({
          job: this.mapJob(job, queueName, "completed"),
          result,
        }),
      );
      notifyIdle();
    });
    worker.on("failed", (job, error) => {
      if (!job) return;
      state.activeJobs.delete(`${queueName}:${job.id}`);
      void this.runSafely(() =>
        handlers?.onFailure?.({
          job: this.mapJob(job, queueName, "failed"),
          error,
        }),
      );
      notifyIdle();
    });
    worker.on("drained", () => {
      state.idlePending = true;
      notifyIdle();
    });
  }

  private toWorkerHandle(state: WorkerState): IgniterJobsWorkerHandle {
    return {
      id: state.id,
      queues: [...state.queues],
      pause: async () => {
        state.paused = true;
        await Promise.all(state.workers.map((worker) => worker.pause()));
      },
      resume: async () => {
        for (const worker of state.workers) worker.resume();
        state.paused = false;
      },
      close: () => this.closeWorker(state),
      isRunning: () => !state.closed && !state.paused,
      isPaused: () => state.paused,
      isClosed: () => state.closed,
      getMetrics: async (): Promise<IgniterJobsWorkerMetrics> => ({
        processed: state.processed,
        failed: state.failed,
        avgDuration:
          state.processed > 0 ? state.totalDuration / state.processed : 0,
        concurrency: state.concurrency,
        uptime: Date.now() - state.startedAt,
      }),
    };
  }

  private async closeWorker(state: WorkerState): Promise<void> {
    state.closed = true;
    await Promise.all(state.workers.map((worker) => worker.close()));
    this.workers.delete(state.id);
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

  // ---------------------------------------------------------------------------
  // Logs
  // ---------------------------------------------------------------------------

  private async writeLog(
    job: BullMQJob,
    level: LogLevel,
    message: string,
  ): Promise<void> {
    // Best effort: a lost log line must not fail or repeat the job.
    await this.runSafely(async () => {
      await job.log(
        JSON.stringify({ timestamp: new Date().toISOString(), level, message }),
      );
    });
  }

  private parseLogEntry(entry: string): IgniterJobsJobLog {
    try {
      const parsed = JSON.parse(entry);
      if (typeof parsed?.message === "string" && parsed.timestamp) {
        return {
          timestamp: new Date(parsed.timestamp),
          level: parsed.level,
          message: parsed.message,
        };
      }
    } catch {
      // fall back to plain string
    }
    return { timestamp: new Date(), level: "info", message: entry };
  }

  // ---------------------------------------------------------------------------
  // Streams
  // ---------------------------------------------------------------------------

  private getJobStreamChannel(queue: string, jobId: string): string {
    return `${IgniterJobsPrefix.BASE_PREFIX}:stream:${queue}:${jobId}:live`;
  }

  private getJobStreamListKey(queue: string, jobId: string): string {
    return `${IgniterJobsPrefix.BASE_PREFIX}:stream:${queue}:${jobId}:events`;
  }

  private getJobStreamSequenceKey(queue: string, jobId: string): string {
    return `${IgniterJobsPrefix.BASE_PREFIX}:stream:${queue}:${jobId}:seq`;
  }

  private parseJobStreamRow(
    row: string,
  ): IgniterJobsJobStreamEvent<string, unknown> | null {
    try {
      const parsed = JSON.parse(row) as IgniterJobsJobStreamEvent<
        string,
        unknown
      >;
      return {
        ...parsed,
        timestamp: new Date(parsed.timestamp),
      };
    } catch {
      return null;
    }
  }
}
