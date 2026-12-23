import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IgniterJobsAdapter, IgniterJobsWorkerHandle } from "../types";
import { IgniterJobsBullMQAdapter } from "./bullmq.adapter";

/**
 * Integration tests against a real Redis. They create uniquely named queues and
 * remove them afterwards. Skipped unless `JOBS_TEST_REDIS_URL` is set.
 */
const redisUrl = process.env.JOBS_TEST_REDIS_URL;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeout = 8_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor: timed out");
    await sleep(25);
  }
}

describe.skipIf(!redisUrl)("IgniterJobsBullMQAdapter (Redis)", () => {
  let redis: Redis;
  let adapter: IgniterJobsAdapter;
  let queue: string;
  let runs: any[];

  beforeEach(() => {
    // Default options on purpose: users should not need extra Redis settings.
    redis = new Redis(redisUrl!);
    adapter = IgniterJobsBullMQAdapter.create({ redis });
    queue = `test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    runs = [];
    adapter.registerJob(queue, "send", {
      handler: async (ctx: any) => {
        runs.push(ctx);
        return { ok: true };
      },
    } as never);
  });

  afterEach(async () => {
    await Promise.all(
      Array.from(adapter.getWorkers().values(), (worker) => worker.close()),
    );
    await adapter.obliterateQueue(queue, { force: true });
    await adapter.shutdown();
    // BullMQ leaves the rate limiter counter to expire by itself
    const leftovers = await redis.keys(`*${queue}*`);
    expect(leftovers.filter((key) => !key.endsWith(":limiter"))).toEqual([]);
    await redis.quit();
  });

  const start = (config: object = {}): Promise<IgniterJobsWorkerHandle> =>
    adapter.createWorker({ queues: [queue], ...config } as never);
  const dispatch = (params: object = {}) =>
    adapter.dispatch({ queue, jobName: "send", input: {}, ...params } as never);
  const schedule = (params: object) =>
    adapter.schedule({ queue, jobName: "send", input: {}, ...params } as never);
  const waitForState = (id: string, state: string) =>
    waitFor(async () => (await adapter.getJobState(id, queue)) === state);

  describe("dispatch", () => {
    it("runs a job and exposes input, metadata, scope, result and logs", async () => {
      const scope = { type: "org", id: "1" };
      const onSuccess = vi.fn();
      await start({ handlers: { onSuccess } });
      const id = await dispatch({
        input: { to: "a" },
        metadata: { trace: "x" },
        scope,
      });
      await waitForState(id, "completed");

      expect(runs[0]).toMatchObject({
        input: { to: "a" },
        scope,
        job: { id, name: "send", queue, metadata: { trace: "x" } },
      });
      expect(await adapter.getJob(id, queue)).toMatchObject({
        id,
        name: "send",
        queue,
        status: "completed",
        input: { to: "a" },
        metadata: { trace: "x" },
        scope,
        result: { ok: true },
      });
      const logs = await adapter.getJobLogs(id, queue);
      expect(logs.map((log) => log.level)).toEqual(["info", "info"]);
      expect(logs[0]?.message).toBe("Job started.");
      await waitFor(() => onSuccess.mock.calls.length === 1);
      expect(onSuccess.mock.calls[0]![0].job).toMatchObject({ id, queue });
    });

    it("accepts custom ids containing special characters", async () => {
      for (const jobId of ["user:123", "a:b:c", "50%3A:x"]) {
        expect(await dispatch({ jobId })).toBe(jobId);
        expect((await adapter.getJob(jobId, queue))?.id).toBe(jobId);
        // Same id: BullMQ ignores the duplicate
        await dispatch({ jobId });
      }
      expect((await adapter.getQueueJobCounts(queue)).waiting).toBe(3);
    });

    it("retries failures and flags only the last attempt as final", async () => {
      const failures: boolean[] = [];
      adapter.registerJob(queue, "boom", {
        attempts: 2,
        handler: async () => {
          throw new Error("kaboom");
        },
        onFailure: (ctx: any) => failures.push(ctx.isFinalAttempt),
      } as never);
      await start();
      const id = await dispatch({ jobName: "boom" });
      await waitForState(id, "failed");

      expect(failures).toEqual([false, true]);
      expect((await adapter.getJob(id, queue))?.error).toBe("kaboom");
      const logs = await adapter.getJobLogs(id, queue);
      expect(logs.filter((log) => log.level === "error")).toHaveLength(2);

      expect(await adapter.retryAllInQueue(queue)).toBe(1);
      await waitFor(() => failures.length === 3);
      await waitForState(id, "failed");
      await adapter.retryJob(id, queue);
      await waitFor(() => failures.length === 4);
      await waitForState(id, "failed");
    });

    it("runs higher priorities first and jobs without priority last", async () => {
      await dispatch({ input: "none" });
      await dispatch({ input: 1, priority: 1 });
      const id = await dispatch({ input: 10, priority: 10 });
      expect((await adapter.getJob(id, queue))?.priority).toBe(10);
      await start();
      await waitFor(() => runs.length === 3);
      expect(runs.map((ctx) => ctx.input)).toEqual([10, 1, "none"]);
    });

    it("waits for the backoff between attempts", async () => {
      const attempts: number[] = [];
      adapter.registerJob(queue, "flaky", {
        attempts: 2,
        backoff: 500,
        handler: async () => {
          attempts.push(Date.now());
          throw new Error("x");
        },
      } as never);
      await start();
      await waitForState(await dispatch({ jobName: "flaky" }), "failed");
      expect(attempts[1]! - attempts[0]!).toBeGreaterThanOrEqual(480);
    });

    it("does not repeat a job whose log could not be written", async () => {
      await start();
      const { Job } = await import("bullmq");
      const log = vi
        .spyOn(Job.prototype, "log")
        .mockRejectedValue(new Error("redis"));
      try {
        const id = await dispatch();
        await waitForState(id, "completed");
        expect(runs).toHaveLength(1);
      } finally {
        log.mockRestore();
      }
    });

    it("survives subscribers that fail", async () => {
      const seen: unknown[] = [];
      const off = await adapter.subscribeEvent("test", async (event) => {
        seen.push(event);
        throw new Error("subscriber");
      });
      await adapter.publishEvent("test", { a: 1 });
      await adapter.publishEvent("test", { a: 2 });
      await waitFor(() => seen.length === 2);
      await off();
    });

    it("reports progress", async () => {
      const onProgress = vi.fn();
      adapter.registerJob(queue, "progress", {
        handler: async ({ job }: any) => job.updateProgress(40, "almost"),
        onProgress,
      } as never);
      await start();
      const id = await dispatch({ jobName: "progress" });
      await waitForState(id, "completed");

      expect(await adapter.getJobProgress(id, queue)).toBe(40);
      expect(onProgress.mock.calls[0]![0]).toMatchObject({
        progress: 40,
        message: "almost",
      });
    });

    it("rejects unknown jobs and queues", async () => {
      await expect(dispatch({ jobName: "nope" })).rejects.toMatchObject({
        code: "JOBS_NOT_REGISTERED",
      });
      await expect(dispatch({ queue: "nope" })).rejects.toMatchObject({
        code: "JOBS_QUEUE_NOT_FOUND",
      });
      expect(() => adapter.registerJob("a:b", "x", {} as never)).toThrow(
        /cannot contain ":"/,
      );
    });
  });

  describe("schedule", () => {
    it("runs a cron exactly maxExecutions times", async () => {
      await start();
      await schedule({
        cron: "* * * * * *",
        tz: "America/Sao_Paulo",
        maxExecutions: 2,
      });
      await waitFor(() => runs.length >= 2);
      await sleep(1_500);
      expect(runs).toHaveLength(2);
    }, 15_000);

    it.each([1, 3])(
      "runs an interval exactly maxExecutions=%i times",
      async (maxExecutions) => {
        await start();
        await schedule({ every: 200, maxExecutions });
        await waitFor(() => runs.length >= maxExecutions);
        await sleep(800);
        expect(runs).toHaveLength(maxExecutions);
      },
      15_000,
    );

    it("does not duplicate identical schedules, only different ones", async () => {
      const cron = "0 0 1 1 *";
      await schedule({ cron });
      await schedule({ cron });
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(1);
      await schedule({ cron, input: { tenant: 2 } });
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(2);
    });

    it("cancels a schedule when its pending run is removed", async () => {
      const id = await schedule({ cron: "* * * * * *" });
      await adapter.removeJob(id, queue);
      await start();
      await sleep(2_200);
      expect(runs).toHaveLength(0);
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(0);
    }, 10_000);

    it("runs once at a given date and rejects past dates", async () => {
      await start();
      const id = await schedule({ at: new Date(Date.now() + 300) });
      expect(await adapter.getJobState(id, queue)).toBe("delayed");
      await waitForState(id, "completed");
      expect(runs).toHaveLength(1);
      await expect(schedule({ at: new Date(0) })).rejects.toMatchObject({
        code: "JOBS_INVALID_SCHEDULE",
      });
    });

    it("skips runs outside the schedule rules", async () => {
      await start();
      const tomorrow = (new Date().getUTCDay() + 1) % 7;
      const id = await schedule({ onlyWeekdays: [tomorrow], tz: "UTC" });
      await waitForState(id, "completed");
      expect(runs).toHaveLength(0);
      expect((await adapter.getJob(id, queue))?.result).toEqual({
        skipped: true,
      });
    });
  });

  describe("crons", () => {
    const registerTick = (target: IgniterJobsAdapter, options: object) => {
      let ticks = 0;
      target.registerCron(queue, "tick", {
        cron: "* * * * * *",
        handler: async () => ++ticks,
        ...options,
      } as never);
      return () => ticks;
    };

    it("runs exactly maxExecutions times, even if another worker boots", async () => {
      const ticks = registerTick(adapter, { maxExecutions: 3 });
      await start();
      await waitFor(() => ticks() >= 1);
      await start();
      await waitFor(() => ticks() >= 3);
      await sleep(1_500);
      expect(ticks()).toBe(3);
      await start();
      await sleep(1_500);
      expect(ticks()).toBe(3);
    }, 15_000);

    it("keeps the pending run of an unchanged cron and updates a changed one", async () => {
      const boot = async (cron: string) => {
        const target = IgniterJobsBullMQAdapter.create({ redis });
        target.registerCron(queue, "yearly", {
          cron,
          tz: "UTC",
          startDate: new Date("2020-01-01"),
          endDate: new Date("2099-01-01"),
          skipWeekends: true,
          handler: async () => {},
        } as never);
        await target.createWorker({ queues: [queue] } as never);
        await target.shutdown();
        const [job] = await adapter.queues.getJobs(queue, {
          status: ["delayed"],
        });
        return { id: job!.id, createdAt: job!.createdAt.getTime() };
      };
      const first = await boot("0 0 1 1 *");
      await sleep(20);
      expect(await boot("0 0 1 1 *")).toEqual(first);
      expect((await boot("0 0 2 1 *")).id).not.toBe(first.id);
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(1);
    });

    it("removes crons deleted from the code, keeping dynamic schedules", async () => {
      registerTick(adapter, { cron: "0 0 1 1 *" });
      await start();
      await schedule({ cron: "0 0 1 1 *" });
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(2);

      const next = IgniterJobsBullMQAdapter.create({ redis });
      next.registerJob(queue, "send", { handler: async () => {} } as never);
      await next.createWorker({ queues: [queue] } as never);
      expect((await adapter.getQueueJobCounts(queue)).delayed).toBe(1);
      await next.shutdown();
    });
  });

  describe("management", () => {
    it("pauses, lists, drains and resumes a queue", async () => {
      await start();
      await adapter.pauseQueue(queue);
      const id = await dispatch();
      await dispatch({ priority: 5 });
      await sleep(200);

      expect(runs).toHaveLength(0);
      expect(await adapter.queues.isPaused(queue)).toBe(true);
      expect(await adapter.getJobState(id, queue)).toBe("paused");
      expect(await adapter.getQueueInfo(queue)).toMatchObject({
        isPaused: true,
        jobCounts: { paused: 2, waiting: 0 },
      });
      const paused = await adapter.queues.getJobs(queue, {
        status: ["paused"],
      });
      expect(paused).toHaveLength(2);
      expect(await adapter.drainQueue(queue)).toBe(2);

      await adapter.resumeQueue(queue);
      const next = await dispatch();
      await waitForState(next, "completed");
    });

    it("promotes, removes, searches, paginates and cleans jobs", async () => {
      const delayed = await dispatch({ delay: 60_000 });
      const removed = await dispatch({ delay: 60_000 });
      await adapter.removeJob(removed, queue);
      expect(await adapter.getJob(removed, queue)).toBeNull();
      await start();
      await adapter.promoteJob(delayed);
      await waitForState(delayed, "completed");
      const other = await dispatch();
      await waitForState(other, "completed");

      const all = await adapter.searchJobs({ status: ["completed"] });
      expect(all.map((job) => job.id).sort()).toEqual([delayed, other].sort());
      expect(
        await adapter.searchJobs({ queue, limit: 1, offset: 1 }),
      ).toHaveLength(1);
      expect(await adapter.cleanQueue(queue, { status: "completed" })).toBe(2);
      await expect(adapter.removeJob("missing")).rejects.toMatchObject({
        code: "JOBS_NOT_FOUND",
      });
    });

    it("moves only active jobs to failed", async () => {
      let release = () => {};
      adapter.registerJob(queue, "slow", {
        handler: () => new Promise<void>((resolve) => (release = resolve)),
      } as never);
      const waiting = await dispatch({ jobName: "slow" });
      await expect(
        adapter.moveJobToFailed(waiting, "stop", queue),
      ).rejects.toMatchObject({ code: "JOBS_QUEUE_OPERATION_FAILED" });

      await start();
      await waitForState(waiting, "active");
      await adapter.moveJobToFailed(waiting, "stop", queue);
      expect(await adapter.getJob(waiting, queue)).toMatchObject({
        status: "failed",
        error: "stop",
      });
      release();
    });
  });

  describe("workers", () => {
    it("exposes status and metrics, and finishes active jobs on shutdown", async () => {
      let finished = false;
      adapter.registerJob(queue, "slow", {
        handler: async () => {
          await sleep(400);
          finished = true;
        },
      } as never);
      const onIdle = vi.fn();
      const worker = await start({ concurrency: 2, handlers: { onIdle } });
      await waitForState(await dispatch(), "completed");
      await waitFor(() => onIdle.mock.calls.length > 0);
      expect(await worker.getMetrics()).toMatchObject({
        processed: 1,
        failed: 0,
        concurrency: 2,
      });

      await worker.pause();
      expect([worker.isPaused(), worker.isRunning()]).toEqual([true, false]);
      const held = await dispatch();
      await sleep(200);
      expect(await adapter.getJobState(held, queue)).toBe("waiting");
      await worker.resume();
      await waitForState(held, "completed");
      expect(await adapter.searchWorkers({ queue, isRunning: true })).toHaveLength(1);

      await waitForState(await dispatch({ jobName: "slow" }), "active");
      await worker.close();
      expect(finished).toBe(true);
      expect(worker.isClosed()).toBe(true);
    }, 15_000);

    it("limits the processing rate", async () => {
      await start({ concurrency: 5, limiter: { max: 1, duration: 500 } });
      const startedAt = Date.now();
      await Promise.all([dispatch(), dispatch(), dispatch()]);
      await waitFor(() => runs.length === 3);
      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(900);
    });
  });

  it("persists and publishes stream events", async () => {
    const received: any[] = [];
    const target = { queue, jobId: "s" };
    const unsubscribe = await adapter.subscribeJobStream({
      ...target,
      handler: (event) => void received.push(event),
    });
    await adapter.writeJobStreamEvent({
      ...target,
      jobName: "send",
      event: { type: "x", data: 1, timestamp: new Date() },
      persistence: { enabled: true },
    } as never);
    await waitFor(() => received.length === 1);
    expect(received[0].timestamp).toBeInstanceOf(Date);
    await unsubscribe();
    expect((await adapter.readJobStream(target)).items).toHaveLength(1);
    const keys = await redis.keys(`*:stream:${queue}:*`);
    await redis.del(...keys);
  });
});
