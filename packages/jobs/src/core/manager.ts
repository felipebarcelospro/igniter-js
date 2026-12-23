/**
 * @fileoverview Core IgniterJobsManager class with all job operations
 * @module @igniter-js/jobs/core
 *
 * @description
 * The main IgniterJobsManager class provides a type-safe, scoped API for background job processing.
 * It supports job dispatching, scheduling, worker management, queue operations, and scoped instances
 * for multi-tenant applications.
 *
 * @example
 * ```typescript
 * import { IgniterJobs, IgniterQueue } from '@igniter-js/jobs'
 * import { IgniterJobsMemoryAdapter } from '@igniter-js/jobs/adapters/mock'
 * import { z } from 'zod'
 *
 * const emailQueue = IgniterQueue.create('email')
 *   .addJob('sendWelcome', {
 *     input: z.object({ to: z.string(), name: z.string() }),
 *     handler: async (ctx) => {
 *       await sendEmail(ctx.input.to, `Welcome ${ctx.input.name}!`)
 *     },
 *   })
 *   .build()
 *
 * const jobs = IgniterJobs.create()
 *   .withAdapter(IgniterJobsMemoryAdapter.create())
 *   .withService('my-api')
 *   .withEnvironment('production')
 *   .withContext(async () => ({ db }))
 *   .addQueue(emailQueue)
 *   .build()
 *
 * // Dispatch a job
 * await jobs.email.sendWelcome.dispatch({ input: { to: 'user@example.com', name: 'Alice' } })
 *
 * // Scoped operations
 * const orgJobs = jobs.scope('organization', 'org_123')
 * await orgJobs.email.sendWelcome.dispatch({ input: { to: 'user@example.com', name: 'Bob' } })
 * ```
 */

import type { IgniterJobsConfig } from "../types/config";
import type { IgniterJobsRuntime } from "../types/runtime";
import type {
  IgniterJobsAdapter,
  IgniterJobsAdapterJobStreamWriteParams,
} from "../types/adapter";
import type {
  IgniterCronDefinition,
  IgniterJobDefinition,
  IgniterJobSearchResult,
  IgniterJobsDispatchParams,
  IgniterJobsExecutionContext,
  IgniterJobsHookContext,
  IgniterJobsScheduleParams,
} from "../types/job";
import type {
  IgniterJobsEvent,
  IgniterJobsEventHandler,
  IgniterJobsTelemetry,
} from "../types/events";
import type {
  IgniterJobsScopeEntry,
  IgniterJobsScopeOptions,
} from "../types/scope";
import type {
  IgniterJobsQueue,
  IgniterJobsQueueCleanOptions,
  IgniterJobsSearchJobsFilter,
  IgniterJobsSearchQueuesFilter,
  IgniterJobsSearchWorkersFilter,
} from "../types/queue";
import type {
  IgniterJobsExecutionStreamEmitter,
  IgniterJobsInferJobStreamEvent,
  IgniterJobsJobStreamDefinition,
  IgniterJobsJobStreamEvent,
  IgniterJobsJobStreamReadResult,
  IgniterJobsJobStreamSchemaMap,
} from "../types/stream";

import { IgniterWorkerBuilder } from "../builders/worker.builder";
import { IgniterJobsError } from "../errors";
import { IgniterJobsPrefix } from "../utils/prefix";
import { IgniterJobsEventsUtils } from "../utils/events.utils";
import { IgniterJobsBackoffUtils } from "../utils/backoff";
import { IgniterJobsScopeUtils } from "../utils/scope";
import { IgniterJobsTelemetryUtils } from "../utils/telemetry";
import { IgniterJobsValidationUtils } from "../utils/validation";

/** Queue registered on an adapter, with the definitions handed to it. */
type QueueRegistration = {
  queue: IgniterJobsQueue<any, any, any>;
  definitions: Map<string, object>;
};

/**
 * Queues already registered on each adapter, so that scoped instances don't
 * register them again and several instances can share one adapter.
 * @internal
 */
const registeredQueues = new WeakMap<
  IgniterJobsAdapter,
  Map<string, QueueRegistration>
>();

/**
 * Context of each running attempt, shared by its handler and hooks.
 * @internal
 */
const executionContexts = new WeakMap<object, Promise<unknown>>();

/**
 * Validated input of each running attempt, shared by its handler and hooks.
 * @internal
 */
const validatedInputs = new WeakMap<object, Promise<unknown>>();

/**
 * Stops the startup of the workers of `withAutoStartWorker()`, by config.
 * @internal
 */
const autoStartCancellers = new WeakMap<object, () => Promise<void>>();

/** Longest wait between attempts to auto-start a worker. */
const MAX_AUTO_START_DELAY_MS = 30_000;

/** Page size used when filtering jobs by scope. */
const SCOPED_SEARCH_PAGE_SIZE = 100;

/**
 * Main IgniterJobsManager class providing background job processing operations.
 *
 * Features:
 * - **Job Dispatching**: Enqueue jobs for immediate or delayed processing
 * - **Job Scheduling**: Schedule jobs with cron expressions or specific times
 * - **Worker Management**: Create and manage workers with configurable concurrency
 * - **Queue Operations**: Pause, resume, drain, clean queues
 * - **Scopes**: Multi-tenant isolation with scoped job instances
 * - **Telemetry**: Built-in observability with typed telemetry events
 *
 * @typeParam TConfig - The jobs configuration type
 */
export class IgniterJobsManager<
  TConfig extends IgniterJobsConfig<any, any, any> = IgniterJobsConfig<
    any,
    any,
    any
  >,
> {
  /** @internal */
  private readonly config: TConfig;

  /** @internal */
  private readonly adapter: IgniterJobsAdapter;

  /** @internal */
  private readonly telemetry?: IgniterJobsTelemetry;

  /** @internal */
  private readonly scopeEntry?: IgniterJobsScopeEntry;

  /**
   * @internal
   * Constructor is internal. Use `IgniterJobs.create()` instead.
   */
  constructor(config: TConfig, scopeEntry?: IgniterJobsScopeEntry) {
    this.config = config;
    this.adapter = config.adapter;
    this.telemetry = config.telemetry;
    this.scopeEntry = scopeEntry;
  }

  // ---------------------------------------------------------------------------
  // Public Methods
  // ---------------------------------------------------------------------------

  /**
   * Creates a scoped jobs instance.
   *
   * Scopes provide multi-tenant isolation by adding scope metadata to all jobs.
   * Jobs dispatched from a scoped instance will include scope information in their metadata.
   *
   * @param type - The scope type (e.g., 'organization', 'workspace')
   * @param id - The scope identifier (e.g., 'org_123')
   * @param tags - Optional additional tags for the scope
   * @returns A new scoped IgniterJobsManager instance
   *
   * @example
   * ```typescript
   * const orgJobs = jobs.scope('organization', 'org_123')
   * await orgJobs.email.sendWelcome.dispatch({ input: { to: 'user@example.com' } })
   * ```
   */
  public scope(
    type: string,
    id: string | number,
    tags?: Record<string, unknown>,
  ): IgniterJobsManager<TConfig> {
    const entry: IgniterJobsScopeEntry = { type, id: String(id), tags };
    return new IgniterJobsManager(this.config, entry);
  }

  /**
   * Subscribes to all job events from this jobs instance.
   *
   * @param handler - The event handler function
   * @returns A function to unsubscribe
   *
   * @example
   * ```typescript
   * const unsubscribe = await jobs.subscribe((event) => {
   *   console.log('Job event:', event.type, event.data)
   * })
   * // Later: await unsubscribe()
   * ```
   */
  public async subscribe(
    handler: IgniterJobsEventHandler,
  ): Promise<() => Promise<void>> {
    const channel = this.buildEventsChannel();
    return this.adapter.subscribeEvent(
      channel,
      this.createEventListener(handler),
    );
  }

  /**
   * Searches for jobs, queues, or workers based on filters.
   *
   * @param target - The target to search ('jobs', 'queues', or 'workers')
   * @param filter - The filter criteria
   * @returns The search results
   *
   * @example
   * ```typescript
   * const failedJobs = await jobs.search('jobs', { status: 'failed', queue: 'email' })
   * const queues = await jobs.search('queues', {})
   * ```
   */
  public async search(
    target: "jobs" | "queues" | "workers",
    filter: IgniterJobsSearchJobsFilter &
      IgniterJobsSearchQueuesFilter &
      IgniterJobsSearchWorkersFilter = {},
  ): Promise<unknown[]> {
    switch (target) {
      case "jobs":
        return this.searchJobs(filter);
      case "queues":
        return this.adapter.searchQueues(filter);
      case "workers":
        return this.adapter.searchWorkers(filter);
      default:
        return [];
    }
  }

  /**
   * Gracefully shuts down the jobs instance.
   *
   * This will close all connections and stop all workers.
   *
   * @example
   * ```typescript
   * await jobs.shutdown()
   * ```
   */
  public async shutdown(): Promise<void> {
    await autoStartCancellers.get(this.config)?.();
    const workers = this.telemetry
      ? Array.from(this.adapter.getWorkers().values()).filter(
          (worker) => !worker.isClosed(),
        )
      : [];
    await this.adapter.shutdown();
    for (const worker of workers) {
      await IgniterJobsTelemetryUtils.emitWorkerStopped(this.telemetry, worker);
    }
  }

  /**
   * Starts the worker configured with `withAutoStartWorker()`, in background.
   * Throws right away when the configuration names an unknown queue, and keeps
   * trying while the backend is unavailable.
   *
   * @internal
   */
  public startConfiguredWorker(): void {
    const config = this.config.autoStartWorker;
    if (!config) return;

    let builder = this.worker.create();
    for (const queue of config.queues) builder = builder.addQueue(queue as any);
    if (config.concurrency !== undefined) {
      builder = builder.withConcurrency(config.concurrency);
    }
    if (config.limiter) builder = builder.withLimiter(config.limiter);

    let isCancelled = false;
    let wake = () => {};

    const start = async () => {
      for (let delay = 1_000; !isCancelled; delay *= 2) {
        try {
          await builder.start();
          return;
        } catch (error) {
          // Nobody awaits this worker, so a silent failure would go unnoticed.
          const message = "[igniter.jobs] Could not auto-start the worker";
          if (this.config.logger) this.config.logger.error(message, error);
          else console.error(message, error);
          // Trying again only helps when the backend is unavailable
          if (error instanceof IgniterJobsError) return;
        }
        if (isCancelled) return;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(
            resolve,
            Math.min(delay, MAX_AUTO_START_DELAY_MS),
          );
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    };

    const started = start();
    autoStartCancellers.set(this.config, () => {
      isCancelled = true;
      wake();
      return started;
    });
  }

  /**
   * Creates a new worker builder for processing jobs.
   *
   * @returns A new IgniterWorkerBuilder instance
   *
   * @example
   * ```typescript
   * const worker = await jobs.worker
   *   .create()
   *   .addQueue('email')
   *   .withConcurrency(5)
   *   .start()
   * ```
   */
  public get worker() {
    return {
      create: () =>
        new IgniterWorkerBuilder({
          adapter: this.adapter,
          allowedQueues: Object.keys(this.config.queues) as any,
          state: this.config.workerDefaults,
          telemetry: this.telemetry,
        }),
    };
  }

  /**
   * Converts the manager to a runtime proxy with typed queue accessors.
   *
   * @internal
   * @returns The runtime proxy
   */
  public toRuntime(): IgniterJobsRuntime<TConfig> {
    this.ensureRegistered();

    const self = this;
    const queueNames = Object.keys(this.config.queues);

    // Create proxy to handle dynamic queue access
    const handler: ProxyHandler<IgniterJobsManager<TConfig>> = {
      get(target, prop: string) {
        // Handle known properties
        if (prop === "config") return target.config;
        if (prop === "subscribe") return target.subscribe.bind(target);
        if (prop === "search") return target.search.bind(target);
        if (prop === "shutdown") return target.shutdown.bind(target);
        if (prop === "worker") return target.worker;
        if (prop === "scope" && target.config.scopeDefinition) {
          return (
            type: string,
            id: string | number,
            tags?: Record<string, unknown>,
          ) => target.scope(type, id, tags).toRuntime();
        }

        // Handle queue access
        if (queueNames.includes(prop)) {
          return self.createQueueAccessor(prop);
        }

        return undefined;
      },
    };

    return new Proxy(this, handler) as unknown as IgniterJobsRuntime<TConfig>;
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Registration
  // ---------------------------------------------------------------------------

  /**
   * Ensures all jobs and crons are registered with the adapter.
   * Queues already registered on the same adapter are skipped or updated.
   * @internal
   */
  private ensureRegistered(): void {
    const registered =
      registeredQueues.get(this.adapter) ??
      new Map<string, QueueRegistration>();
    registeredQueues.set(this.adapter, registered);

    for (const [queueName, queue] of Object.entries(
      this.config.queues as Record<string, IgniterJobsQueue<any, any, any>>,
    )) {
      const existing = registered.get(queueName);
      if (existing?.queue === queue) continue;
      const definitions = existing?.definitions ?? new Map<string, object>();
      registered.set(queueName, { queue, definitions });

      // Adapters accept each name once. When a queue is defined again, as hot
      // reload does with an adapter kept in `globalThis`, the definition they
      // hold is updated in place so that new handlers take effect.
      const register = <TDefinition extends object>(
        name: string,
        definition: TDefinition,
        add: (definition: TDefinition) => void,
      ) => {
        const current = definitions.get(name);
        if (!current) {
          definitions.set(name, definition);
          add(definition);
          return;
        }
        for (const key of Object.keys(current)) {
          delete (current as Record<string, unknown>)[key];
        }
        Object.assign(current, definition);
      };

      for (const [jobName, def] of Object.entries(
        queue.jobs as Record<string, IgniterJobDefinition<any, any, any, any>>,
      )) {
        register(
          `job:${jobName}`,
          this.wrapJobDefinition(
            queueName,
            jobName,
            this.getEffectiveJobDefinition(queueName, jobName, def),
          ),
          (definition) =>
            this.adapter.registerJob(queueName, jobName, definition),
        );
      }

      for (const [cronName, cron] of Object.entries(
        queue.crons as Record<string, IgniterCronDefinition<any, any>>,
      )) {
        register(
          `cron:${cronName}`,
          this.wrapCronDefinition(queueName, cronName, cron),
          (definition) =>
            this.adapter.registerCron(queueName, cronName, definition),
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Accessors
  // ---------------------------------------------------------------------------

  /**
   * Creates a queue accessor with job accessors and management methods.
   * @internal
   */
  private createQueueAccessor(queueName: string): unknown {
    const queueConfig = this.config.queues[queueName] as IgniterJobsQueue<
      any,
      any,
      any
    >;
    const self = this;

    const queueAccessor: Record<string, unknown> = {
      async list(filter?: Omit<IgniterJobsSearchJobsFilter, "queue">) {
        return self.searchJobs({ ...filter, queue: queueName });
      },

      get() {
        return {
          retrieve: () => self.adapter.getQueueInfo(queueName),
          pause: async () => {
            await self.adapter.pauseQueue(queueName);
            self.emitQueueTelemetry("paused", queueName);
          },
          resume: async () => {
            await self.adapter.resumeQueue(queueName);
            self.emitQueueTelemetry("resumed", queueName);
          },
          drain: async () => {
            const count = await self.adapter.drainQueue(queueName);
            self.emitQueueTelemetry("drained", queueName, {
              "ctx.queue.drained.count": count,
            });
            return count;
          },
          clean: async (options: IgniterJobsQueueCleanOptions) => {
            const count = await self.adapter.cleanQueue(queueName, options);
            self.emitQueueTelemetry("cleaned", queueName, {
              "ctx.queue.cleaned.count": count,
              "ctx.queue.cleaned.status": [options.status].flat().join(","),
            });
            return count;
          },
          obliterate: async (options?: { force?: boolean }) => {
            await self.adapter.obliterateQueue(queueName, options);
            self.emitQueueTelemetry("obliterated", queueName, {
              "ctx.queue.obliterated.force": options?.force ?? false,
            });
          },
          retryAll: () => self.adapter.retryAllInQueue(queueName),
        };
      },

      async subscribe(handler: IgniterJobsEventHandler) {
        const channel = self.buildEventsChannel();
        return self.adapter.subscribeEvent(
          channel,
          self.createEventListener(handler, `${queueName}:`),
        );
      },

      jobs: {},
    };

    // Create job accessors
    for (const jobName of Object.keys(queueConfig.jobs)) {
      const jobAccessor = this.createJobAccessor(queueName, jobName);
      (queueAccessor.jobs as Record<string, unknown>)[jobName] = jobAccessor;
      queueAccessor[jobName] = jobAccessor;
    }

    return queueAccessor;
  }

  /**
   * Creates a job accessor with dispatch, schedule, and management methods.
   * @internal
   */
  private createJobAccessor(queueName: string, jobName: string): unknown {
    const self = this;

    return {
      async dispatch(params: IgniterJobsDispatchParams<any> = {}) {
        return self.dispatchJob(queueName, jobName, params);
      },

      async schedule(params: IgniterJobsScheduleParams<any>) {
        return self.scheduleJob(queueName, jobName, params);
      },

      get(id: string) {
        return {
          retrieve: () => self.findJob(id, queueName),
          retry: async () => {
            await self.assertJobAccess(id, queueName);
            await self.adapter.retryJob(id, queueName);
          },
          remove: async () => {
            await self.assertJobAccess(id, queueName);
            await self.adapter.removeJob(id, queueName);
          },
          promote: async () => {
            await self.assertJobAccess(id, queueName);
            await self.adapter.promoteJob(id, queueName);
          },
          move: async (state: "failed", reason: string) => {
            if (state !== "failed") return;
            await self.assertJobAccess(id, queueName);
            await self.adapter.moveJobToFailed(id, reason, queueName);
          },
          state: async () =>
            (await self.hasJobAccess(id, queueName))
              ? self.adapter.getJobState(id, queueName)
              : null,
          progress: async () =>
            (await self.hasJobAccess(id, queueName))
              ? self.adapter.getJobProgress(id, queueName)
              : 0,
          logs: async () =>
            (await self.hasJobAccess(id, queueName))
              ? self.adapter.getJobLogs(id, queueName)
              : [],
          stream: () => self.createJobStreamAccessor(queueName, jobName, id),
        };
      },

      many(ids: string[]) {
        return {
          retry: async () => {
            await Promise.all(
              ids.map((id) => self.assertJobAccess(id, queueName)),
            );
            await self.adapter.retryManyJobs(ids, queueName);
          },
          remove: async () => {
            await Promise.all(
              ids.map((id) => self.assertJobAccess(id, queueName)),
            );
            await self.adapter.removeManyJobs(ids, queueName);
          },
        };
      },

      async subscribe(handler: IgniterJobsEventHandler) {
        const channel = self.buildEventsChannel();
        return self.adapter.subscribeEvent(
          channel,
          self.createEventListener(handler, `${queueName}:${jobName}:`),
        );
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Job Operations
  // ---------------------------------------------------------------------------

  /**
   * Dispatches a job for immediate or delayed processing.
   * @internal
   */
  private async dispatchJob(
    queueName: string,
    jobName: string,
    params: IgniterJobsDispatchParams<any>,
  ): Promise<string> {
    const definition = this.getJobDefinition(queueName, jobName);

    // Validate input if schema exists
    if (definition?.input) {
      await IgniterJobsValidationUtils.validateInput(
        definition.input as any,
        params.input,
      );
    }

    // Resolve scope
    const scope = this.resolveScope(params.scope);
    const metadata = IgniterJobsScopeUtils.mergeMetadataWithScope(
      params.metadata as any,
      scope,
    );

    // Dispatch to adapter
    const invocation = this.withInvokeDefaults(definition, params);
    const jobId = await this.adapter.dispatch({
      queue: queueName,
      jobName,
      ...invocation,
      scope,
      metadata,
    });

    // Publish event
    await this.publishJobEvent(
      queueName,
      jobName,
      "enqueued",
      { jobId, queue: queueName, jobName },
      scope,
    );

    // Emit telemetry
    this.emitTelemetry("igniter.jobs.job.enqueued", {
      "ctx.job.id": jobId,
      "ctx.job.name": jobName,
      "ctx.job.queue": queueName,
      "ctx.job.priority": invocation.priority ?? null,
      "ctx.job.delay": invocation.delay ?? null,
    });

    return jobId;
  }

  /**
   * Schedules a job for future processing.
   * @internal
   */
  private async scheduleJob(
    queueName: string,
    jobName: string,
    params: IgniterJobsScheduleParams<any>,
  ): Promise<string> {
    const definition = this.getJobDefinition(queueName, jobName);

    // Validate input if schema exists
    if (definition?.input) {
      await IgniterJobsValidationUtils.validateInput(
        definition.input as any,
        params.input,
      );
    }

    // Resolve scope
    const scope = this.resolveScope(params.scope);
    const metadata = IgniterJobsScopeUtils.mergeMetadataWithScope(
      params.metadata as any,
      scope,
    );

    // A delay set on the definition makes no sense for an explicit schedule
    const { delay: _delay, ...scheduleDefaults } = definition ?? {};
    const isExplicit = params.at || params.cron || params.every;
    const defaults = isExplicit ? scheduleDefaults : definition;

    // Schedule via adapter
    const jobId = await this.adapter.schedule({
      queue: queueName,
      jobName,
      ...this.withInvokeDefaults(defaults, params),
      scope,
      metadata,
    } as any);

    // Publish event
    await this.publishJobEvent(
      queueName,
      jobName,
      "scheduled",
      { jobId, queue: queueName, jobName },
      scope,
    );

    // Emit telemetry
    this.emitTelemetry("igniter.jobs.job.scheduled", {
      "ctx.job.id": jobId,
      "ctx.job.name": jobName,
      "ctx.job.queue": queueName,
      "ctx.job.scheduledAt": params.at?.toISOString() ?? null,
      "ctx.job.cron": params.cron ?? null,
    });

    return jobId;
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Handler Wrapping
  // ---------------------------------------------------------------------------

  /**
   * Wraps a job definition with context building, validation, and telemetry.
   * @internal
   */
  private wrapJobDefinition(
    queueName: string,
    jobName: string,
    definition: IgniterJobDefinition<any, any, any, any>,
  ): IgniterJobDefinition<any, any, any, any> {
    const self = this;

    return {
      ...definition,

      handler: async (ctx: IgniterJobsExecutionContext<any, any>) => {
        const enhanced = await self.buildExecutionContext(
          ctx,
          queueName,
          jobName,
        );

        const input = await self.getValidatedInput(ctx, definition);
        return definition.handler({ ...enhanced, input });
      },

      // Events and telemetry come first and never depend on the user context, so
      // they are reported even when the context factory or a hook fails.
      onStart: async (ctx: IgniterJobsHookContext<any, any>) => {
        await self.reportStarted(queueName, jobName, ctx, definition.attempts);
        await self.runHook(queueName, jobName, ctx, definition, "onStart");
      },

      onSuccess: async (ctx: any) => {
        await self.reportCompleted(queueName, jobName, ctx);
        await self.runHook(queueName, jobName, ctx, definition, "onSuccess");
      },

      onFailure: async (ctx: any) => {
        await self.reportFailed(queueName, jobName, ctx, definition);
        await self.runHook(queueName, jobName, ctx, definition, "onFailure");
      },

      onProgress: async (ctx: any) => {
        const progress = ctx.progress ?? 0;
        const message = ctx.message;

        await self.publishJobEvent(
          queueName,
          jobName,
          "progress",
          {
            jobId: ctx.job.id,
            jobName,
            queue: queueName,
            progress,
            message,
            timestamp: new Date().toISOString(),
          },
          self.resolveExecutionScope(ctx),
        );
        self.emitTelemetry("igniter.jobs.job.progress", {
          "ctx.job.id": ctx.job.id,
          "ctx.job.name": jobName,
          "ctx.job.queue": queueName,
          "ctx.job.progress": typeof progress === "number" ? progress : 0,
          "ctx.job.progress.message": message ?? null,
        });
        await self.runHook(queueName, jobName, ctx, definition, "onProgress");
      },
    };
  }

  /**
   * Wraps a cron definition with context building and lifecycle events.
   * @internal
   */
  private wrapCronDefinition(
    queueName: string,
    cronName: string,
    definition: IgniterCronDefinition<any, any>,
  ): IgniterCronDefinition<any, any> {
    const self = this;

    return {
      ...definition,

      handler: async (ctx: any) => {
        const startedAt = Date.now();
        await self.reportStarted(queueName, cronName, ctx);

        try {
          const result = await definition.handler(
            (await self.buildCronExecutionContext(
              ctx,
              queueName,
              cronName,
            )) as any,
          );
          await self.reportCompleted(queueName, cronName, {
            ...ctx,
            result,
            duration: Date.now() - startedAt,
          });
          return result;
        } catch (error) {
          await self.reportFailed(queueName, cronName, {
            ...ctx,
            error,
            duration: Date.now() - startedAt,
            isFinalAttempt:
              ctx.job.attemptsMade + 1 >= (ctx.job.maxAttempts ?? 1),
          });
          throw error;
        }
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Lifecycle Reporting
  // ---------------------------------------------------------------------------

  /** @internal */
  private async reportStarted(
    queueName: string,
    jobName: string,
    ctx: any,
    attempts?: number,
  ): Promise<void> {
    await this.publishJobEvent(
      queueName,
      jobName,
      "started",
      {
        jobId: ctx.job.id,
        jobName,
        queue: queueName,
        attemptsMade: ctx.job.attemptsMade,
        startedAt: new Date().toISOString(),
      },
      this.resolveExecutionScope(ctx),
    );
    this.emitTelemetry("igniter.jobs.job.started", {
      "ctx.job.id": ctx.job.id,
      "ctx.job.name": jobName,
      "ctx.job.queue": queueName,
      "ctx.job.attempt": ctx.job.attemptsMade,
      "ctx.job.maxAttempts": ctx.job.maxAttempts ?? attempts ?? 3,
    });
  }

  /** @internal */
  private async reportCompleted(
    queueName: string,
    jobName: string,
    ctx: any,
  ): Promise<void> {
    const duration = ctx.duration ?? 0;
    await this.publishJobEvent(
      queueName,
      jobName,
      "completed",
      {
        jobId: ctx.job.id,
        jobName,
        queue: queueName,
        result: ctx.result,
        duration,
        completedAt: new Date().toISOString(),
      },
      this.resolveExecutionScope(ctx),
    );
    this.emitTelemetry("igniter.jobs.job.completed", {
      "ctx.job.id": ctx.job.id,
      "ctx.job.name": jobName,
      "ctx.job.queue": queueName,
      "ctx.job.duration": duration,
    });
  }

  /** @internal */
  private async reportFailed(
    queueName: string,
    jobName: string,
    ctx: any,
    definition?: IgniterJobDefinition<any, any, any, any>,
  ): Promise<void> {
    const isFinalAttempt = Boolean(ctx.isFinalAttempt);
    const errorMessage = ctx.error?.message ?? String(ctx.error);
    const maxAttempts = ctx.job.maxAttempts ?? definition?.attempts ?? 3;

    await this.publishJobEvent(
      queueName,
      jobName,
      "failed",
      {
        jobId: ctx.job.id,
        jobName,
        queue: queueName,
        error: { message: errorMessage },
        attemptsMade: ctx.job.attemptsMade,
        isFinalAttempt,
        duration: ctx.duration ?? 0,
        failedAt: new Date().toISOString(),
      },
      this.resolveExecutionScope(ctx),
    );
    this.emitTelemetry(
      "igniter.jobs.job.failed",
      {
        "ctx.job.id": ctx.job.id,
        "ctx.job.name": jobName,
        "ctx.job.queue": queueName,
        "ctx.job.error.message": errorMessage,
        "ctx.job.error.code": ctx.error?.code ?? null,
        "ctx.job.attempt": ctx.job.attemptsMade,
        "ctx.job.maxAttempts": maxAttempts,
        "ctx.job.isFinalAttempt": isFinalAttempt,
      },
      "error",
    );
    if (isFinalAttempt) return;

    const backoff = definition?.backoff;
    this.emitTelemetry("igniter.jobs.job.retrying", {
      "ctx.job.id": ctx.job.id,
      "ctx.job.name": jobName,
      "ctx.job.queue": queueName,
      "ctx.job.attempt": ctx.job.attemptsMade,
      "ctx.job.maxAttempts": maxAttempts,
      ...(backoff !== undefined && {
        "ctx.job.nextRetryDelay": IgniterJobsBackoffUtils.getDelay(
          backoff,
          ctx.job.attemptsMade + 1,
        ),
      }),
    });
  }

  /**
   * Runs a user hook. Failures are logged and never change the job outcome.
   * @internal
   */
  private async runHook(
    queueName: string,
    jobName: string,
    ctx: any,
    definition: IgniterJobDefinition<any, any, any, any>,
    name: "onStart" | "onSuccess" | "onFailure" | "onProgress",
  ): Promise<void> {
    const hook = definition[name];
    if (!hook) return;
    try {
      const context = await this.buildExecutionContext(ctx, queueName, jobName);
      // An invalid input fails the job, and `onFailure` gets it as dispatched
      const input = await this.getValidatedInput(ctx, definition).catch(
        () => ctx.input,
      );
      await hook({ ...context, input } as never);
    } catch (error) {
      this.logError(`Hook of job "${queueName}.${jobName}" failed`, error);
    }
  }

  // ---------------------------------------------------------------------------
  // Private Methods - Helpers
  // ---------------------------------------------------------------------------

  /**
   * Creates the user context once per attempt. Adapters pass the same `job`
   * object to the handler and hooks of an attempt.
   * @internal
   */
  private getExecutionContext(job: object): Promise<unknown> {
    const existing = executionContexts.get(job);
    if (existing) return existing;

    const created = (async () => this.config.contextFactory())();
    executionContexts.set(job, created);
    return created;
  }

  /**
   * Validates the input once per attempt, so that the handler and hooks get the
   * same value, with the defaults and transforms of the schema applied.
   * @internal
   */
  private getValidatedInput(
    ctx: { input: unknown; job: object },
    definition: IgniterJobDefinition<any, any, any, any>,
  ): Promise<unknown> {
    const existing = validatedInputs.get(ctx.job);
    if (existing) return existing;

    const validated = (async () =>
      definition.input
        ? IgniterJobsValidationUtils.validateInput(definition.input, ctx.input)
        : ctx.input)();
    validatedInputs.set(ctx.job, validated);
    return validated;
  }

  /** @internal */
  private resolveExecutionScope(ctx: {
    scope?: IgniterJobsScopeEntry;
    job: { metadata?: Record<string, unknown> };
  }): IgniterJobsScopeEntry | undefined {
    return (
      ctx.scope ??
      IgniterJobsScopeUtils.extractScopeFromMetadata(ctx.job.metadata)
    );
  }

  /**
   * Fills dispatch options left undefined with the ones from the definition.
   * @internal
   */
  private withInvokeDefaults<TParams extends IgniterJobsDispatchParams<any>>(
    definition: Partial<IgniterJobDefinition<any, any, any, any>> | undefined,
    params: TParams,
  ): TParams {
    return {
      ...params,
      attempts: params.attempts ?? definition?.attempts,
      backoff: params.backoff ?? definition?.backoff,
      priority: params.priority ?? definition?.priority,
      delay: params.delay ?? definition?.delay,
      removeOnComplete: params.removeOnComplete ?? definition?.removeOnComplete,
      removeOnFail: params.removeOnFail ?? definition?.removeOnFail,
    };
  }

  /**
   * Whether data with the given scope is visible to this instance. Unscoped
   * instances see everything.
   * @internal
   */
  private isScopeVisible(scope: IgniterJobsScopeEntry | undefined): boolean {
    if (!this.scopeEntry) return true;
    return (
      scope?.type === this.scopeEntry.type &&
      String(scope.id) === String(this.scopeEntry.id)
    );
  }

  /** @internal */
  private async findJob(
    jobId: string,
    queueName: string,
  ): Promise<IgniterJobSearchResult | null> {
    const job = await this.adapter.getJob(jobId, queueName);
    return job && this.isJobVisible(job) ? job : null;
  }

  /** @internal */
  private isJobVisible(job: IgniterJobSearchResult): boolean {
    return this.isScopeVisible(
      job.scope ?? IgniterJobsScopeUtils.extractScopeFromMetadata(job.metadata),
    );
  }

  /** @internal */
  private async hasJobAccess(
    jobId: string,
    queueName: string,
  ): Promise<boolean> {
    if (!this.scopeEntry) return true;
    return Boolean(await this.findJob(jobId, queueName));
  }

  /**
   * Jobs from other scopes are reported as missing, so ids don't leak.
   * @internal
   */
  private async assertJobAccess(
    jobId: string,
    queueName: string,
  ): Promise<void> {
    if (await this.hasJobAccess(jobId, queueName)) return;
    throw new IgniterJobsError({
      code: "JOBS_NOT_FOUND",
      message: `Job "${jobId}" not found in queue "${queueName}".`,
    });
  }

  /**
   * Searches jobs, restricted to the current scope when there is one.
   * @internal
   */
  private async searchJobs(
    filter: IgniterJobsSearchJobsFilter,
  ): Promise<IgniterJobSearchResult[]> {
    const normalized = {
      ...filter,
      status: filter.status ? [filter.status].flat() : undefined,
    };
    if (!this.scopeEntry) return this.adapter.searchJobs(normalized);

    const offset = filter.offset ?? 0;
    const end = offset + (filter.limit ?? 100);
    const visible: IgniterJobSearchResult[] = [];

    for (let page = 0; visible.length < end; page++) {
      const jobs = await this.adapter.searchJobs({
        ...normalized,
        limit: SCOPED_SEARCH_PAGE_SIZE,
        offset: page * SCOPED_SEARCH_PAGE_SIZE,
      });
      visible.push(...jobs.filter((job) => this.isJobVisible(job)));
      if (jobs.length < SCOPED_SEARCH_PAGE_SIZE) break;
    }
    return visible.slice(offset, end);
  }

  /**
   * Wraps an event handler: restores dates lost in serialization, filters by
   * type and keeps handler failures away from the publisher.
   * @internal
   */
  private createEventListener(
    handler: IgniterJobsEventHandler,
    typePrefix = "",
  ): IgniterJobsEventHandler {
    return async (event) => {
      if (typeof event?.type !== "string") return;
      if (!event.type.startsWith(typePrefix)) return;
      try {
        await handler({ ...event, timestamp: new Date(event.timestamp) });
      } catch (error) {
        this.logError(`Subscriber of "${event.type}" failed`, error);
      }
    };
  }

  /** @internal */
  private logError(message: string, error: unknown): void {
    this.config.logger?.error(`[igniter.jobs] ${message}`, error);
  }

  /**
   * Builds the execution context for a job.
   * @internal
   */
  private async buildExecutionContext(
    ctx: IgniterJobsExecutionContext<any, any>,
    queueName: string,
    jobName: string,
  ): Promise<IgniterJobsExecutionContext<any, any>> {
    const realContext = await this.getExecutionContext(ctx.job);
    const scope = this.resolveExecutionScope(ctx);
    const definition = this.getJobDefinition(queueName, jobName);
    const stream = this.createExecutionStreamEmitter(
      queueName,
      jobName,
      ctx.job.id,
      scope,
      definition,
    );

    return {
      ...ctx,
      context: realContext,
      job: { ...ctx.job, name: jobName, queue: queueName, stream },
      scope,
    };
  }

  /**
   * Builds the execution context for a cron job.
   * @internal
   */
  private async buildCronExecutionContext(
    ctx: Omit<IgniterJobsExecutionContext<any, unknown>, "input">,
    queueName: string,
    cronName: string,
  ): Promise<Omit<IgniterJobsExecutionContext<any, unknown>, "input">> {
    const realContext = await this.getExecutionContext(ctx.job);
    const scope = this.resolveExecutionScope(ctx);

    return {
      ...ctx,
      context: realContext,
      job: { ...(ctx as any).job, name: cronName, queue: queueName },
      scope,
    } as any;
  }

  /**
   * Gets a job definition by queue and job name.
   * @internal
   */
  private getJobDefinition(
    queueName: string,
    jobName: string,
  ): IgniterJobDefinition<any, any, any, any> | undefined {
    const queue = this.config.queues[queueName] as
      | IgniterJobsQueue<any, any, any>
      | undefined;
    const definition = queue?.jobs?.[jobName];
    return definition
      ? this.getEffectiveJobDefinition(queueName, jobName, definition)
      : undefined;
  }

  private getEffectiveJobDefinition(
    queueName: string,
    jobName: string,
    definition: IgniterJobDefinition<any, any, any, any>,
  ): IgniterJobDefinition<any, any, any, any> {
    const queue = this.config.queues[queueName] as
      | IgniterJobsQueue<any, any, any>
      | undefined;

    return {
      ...this.config.queueDefaults,
      ...queue?.defaultJobOptions,
      ...definition,
      name: jobName,
    } as IgniterJobDefinition<any, any, any, any>;
  }

  private createExecutionStreamEmitter(
    queueName: string,
    jobName: string,
    jobId: string,
    scope: IgniterJobsScopeEntry | undefined,
    definition?: IgniterJobDefinition<any, any, any, any>,
  ): IgniterJobsExecutionStreamEmitter<any> {
    return {
      emit: async (type: string, data: unknown) => {
        const payload = await this.normalizeStreamEmitPayload(
          queueName,
          jobName,
          type,
          data,
          definition,
        );

        return this.adapter.writeJobStreamEvent({
          queue: queueName,
          jobName,
          jobId,
          scope,
          persistence: definition?.stream?.persistence,
          event: {
            type,
            data: payload,
            timestamp: new Date(),
            jobId,
            jobName,
            queue: queueName,
            scope,
          },
        });
      },
    };
  }

  private createJobStreamAccessor(
    queueName: string,
    jobName: string,
    jobId: string,
  ) {
    const definition = this.getJobDefinition(queueName, jobName);

    return {
      subscribe: async (
        handler: (
          event: IgniterJobsInferJobStreamEvent<any>,
        ) => void | Promise<void>,
      ) => {
        return this.adapter.subscribeJobStream({
          queue: queueName,
          jobId,
          handler: async (event) => {
            if (!this.isScopeVisible(event.scope)) return;
            try {
              const normalized = await this.normalizeStreamReadEvent(
                queueName,
                jobName,
                event,
                definition,
              );
              await handler(normalized as any);
            } catch (error) {
              this.logError(
                `Stream subscriber of "${queueName}.${jobName}" failed`,
                error,
              );
            }
          },
        });
      },
      read: async ({
        after,
        limit,
      }: { after?: string; limit?: number } = {}) => {
        if (!definition?.stream?.persistence?.enabled) {
          return {
            items: [],
            nextCursor: undefined,
            hasMore: false,
          } as IgniterJobsJobStreamReadResult<
            IgniterJobsInferJobStreamEvent<any>
          >;
        }

        const result = await this.adapter.readJobStream({
          queue: queueName,
          jobId,
          after,
          limit,
        });

        return {
          ...result,
          items: await Promise.all(
            result.items
              .filter((event) => this.isScopeVisible(event.scope))
              .map((event) =>
                this.normalizeStreamReadEvent(
                  queueName,
                  jobName,
                  event,
                  definition,
                ),
              ),
          ),
        } as IgniterJobsJobStreamReadResult<
          IgniterJobsInferJobStreamEvent<any>
        >;
      },
    };
  }

  private async normalizeStreamEmitPayload(
    queueName: string,
    jobName: string,
    type: string,
    data: unknown,
    definition?: IgniterJobDefinition<any, any, any, any>,
  ): Promise<unknown> {
    const schema = this.getJobStreamSchema(definition, type);
    if (!schema) return data;

    return IgniterJobsValidationUtils.validateInput(schema as any, data);
  }

  private async normalizeStreamReadEvent(
    queueName: string,
    jobName: string,
    event: IgniterJobsJobStreamEvent<string, unknown>,
    definition?: IgniterJobDefinition<any, any, any, any>,
  ): Promise<IgniterJobsJobStreamEvent<string, unknown>> {
    const schema = this.getJobStreamSchema(definition, event.type);
    if (!schema) return event;

    const normalized = await IgniterJobsValidationUtils.validateInput(
      schema as any,
      event.data,
    );

    return {
      ...event,
      data: normalized,
    };
  }

  private getJobStreamSchema(
    definition: IgniterJobDefinition<any, any, any, any> | undefined,
    type: string,
  ) {
    const events = definition?.stream?.events as
      | IgniterJobsJobStreamSchemaMap
      | undefined;

    if (!events) return undefined;

    const schema = events[type];
    if (!schema) {
      throw new IgniterJobsError({
        code: "JOBS_VALIDATION_FAILED",
        message: `Stream event "${type}" is not registered for this job definition.`,
      });
    }

    return schema;
  }

  /**
   * Resolves the effective scope for a job operation.
   * @internal
   */
  private resolveScope(
    paramsScope?: IgniterJobsScopeEntry,
  ): IgniterJobsScopeEntry | undefined {
    if (!this.config.scopeDefinition) return undefined;

    const required =
      Object.values(
        this.config.scopeDefinition as Record<string, IgniterJobsScopeOptions>,
      )[0]?.required ?? false;

    const effective = this.scopeEntry ?? paramsScope;

    if (required && !effective) {
      throw new IgniterJobsError({
        code: "JOBS_CONFIGURATION_INVALID",
        message: "Scope is required for this jobs instance.",
      });
    }

    if (this.scopeEntry && paramsScope) {
      if (
        this.scopeEntry.type !== paramsScope.type ||
        String(this.scopeEntry.id) !== String(paramsScope.id)
      ) {
        throw new IgniterJobsError({
          code: "JOBS_CONFIGURATION_INVALID",
          message: "Cannot override scope on a scoped jobs instance.",
        });
      }
    }

    return effective;
  }

  /**
   * Builds the events channel string for subscriptions.
   * @internal
   */
  private buildEventsChannel(): string {
    return this.scopeEntry
      ? IgniterJobsPrefix.buildEventsChannel({
          service: this.config.service,
          environment: this.config.environment,
          scope: { type: this.scopeEntry.type, id: this.scopeEntry.id },
        })
      : IgniterJobsPrefix.buildEventsChannel({
          service: this.config.service,
          environment: this.config.environment,
        });
  }

  /**
   * Publishes a job lifecycle event. Best effort: a job that was already
   * enqueued or processed must not fail because of its notification.
   * @internal
   */
  private async publishJobEvent(
    queueName: string,
    jobName: string,
    eventType: string,
    data: Record<string, unknown>,
    scope?: IgniterJobsScopeEntry,
  ): Promise<void> {
    try {
      await IgniterJobsEventsUtils.publishJobsEvent({
        adapter: this.adapter,
        service: this.config.service,
        environment: this.config.environment,
        scope,
        event: {
          type: IgniterJobsEventsUtils.buildJobEventType(
            queueName,
            jobName,
            eventType,
          ),
          data,
          timestamp: new Date(),
          scope,
        },
      });
    } catch (error) {
      this.logError(
        `Could not publish "${queueName}:${jobName}:${eventType}"`,
        error,
      );
    }
  }

  /**
   * Emits a telemetry event if telemetry is configured.
   * @internal
   */
  private emitTelemetry(
    eventName: string,
    attributes: Record<string, string | number | boolean | null>,
    level: "debug" | "info" | "error" = "info",
  ): void {
    IgniterJobsTelemetryUtils.emitTelemetry(
      this.telemetry,
      eventName,
      attributes,
      level,
    );
  }

  /** @internal */
  private emitQueueTelemetry(
    event: string,
    queueName: string,
    attributes: Record<string, string | number | boolean> = {},
  ): void {
    this.emitTelemetry(`igniter.jobs.queue.${event}`, {
      "ctx.queue.name": queueName,
      ...attributes,
    });
  }
}
