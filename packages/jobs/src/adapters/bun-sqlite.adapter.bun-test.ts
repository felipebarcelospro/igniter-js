/**
 * Integration tests for the Bun SQLite adapter against the real `bunqueue`.
 *
 * They need the Bun runtime, so Vitest does not pick this file up.
 * Run with: `npm run test:bun`
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IgniterJobsAdapter } from "../types";
import { IgniterJobsBunSQLiteAdapter } from "./bun-sqlite.adapter";

const QUEUE = "mail";

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeout = 8_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor: timed out");
    await Bun.sleep(25);
  }
}

describe("IgniterJobsBunSQLiteAdapter (bunqueue)", () => {
  let directory: string;
  let adapter: IgniterJobsAdapter;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "igniter-jobs-"));
    adapter = IgniterJobsBunSQLiteAdapter.create({
      path: join(directory, "jobs.db"),
    });
  });

  afterEach(async () => {
    await adapter.shutdown();
    await rm(directory, { recursive: true, force: true });
  });

  test("runs a job and exposes its result and structured logs", async () => {
    adapter.registerJob(QUEUE, "send", {
      handler: async ({ input }: { input: unknown }) => ({ echoed: input }),
    } as never);
    await adapter.createWorker({ queues: [QUEUE] } as never);

    const id = await adapter.dispatch({
      queue: QUEUE,
      jobName: "send",
      input: { to: "a" },
    } as never);
    await waitFor(
      async () => (await adapter.getJobState(id, QUEUE)) === "completed",
    );

    const job = await adapter.getJob(id, QUEUE);
    expect(job?.result).toEqual({ echoed: { to: "a" } });

    const logs = await adapter.getJobLogs(id, QUEUE);
    expect(logs[0]?.message).toBe("Job started.");
    expect(logs[0]?.level).toBe("info");
    expect(logs[0]?.timestamp).toBeInstanceOf(Date);
  });

  test("flags only the last attempt as final and keeps the error level", async () => {
    const attempts: boolean[] = [];
    adapter.registerJob(QUEUE, "boom", {
      // Attempts set on dispatch take precedence over the definition.
      attempts: 5,
      handler: async () => {
        throw new Error("kaboom");
      },
      onFailure: ({ isFinalAttempt }: { isFinalAttempt: boolean }) => {
        attempts.push(isFinalAttempt);
      },
    } as never);
    await adapter.createWorker({ queues: [QUEUE] } as never);

    const id = await adapter.dispatch({
      queue: QUEUE,
      jobName: "boom",
      input: {},
      attempts: 2,
    } as never);
    await waitFor(
      async () => (await adapter.getJobState(id, QUEUE)) === "failed",
    );

    expect(attempts).toEqual([false, true]);
    const failed = await adapter.searchJobs({
      queue: QUEUE,
      status: ["failed"],
    });
    expect(failed.map((job) => job.id)).toEqual([id]);
    const logs = await adapter.getJobLogs(id, QUEUE);
    expect(
      logs.some((log) => log.level === "error" && log.message === "kaboom"),
    ).toBe(true);
  });

  test.each([1, 3])(
    "schedule() runs exactly maxExecutions=%i times",
    async (maxExecutions) => {
      let runs = 0;
      adapter.registerJob(QUEUE, "send", {
        handler: async () => {
          runs++;
        },
      } as never);
      await adapter.createWorker({ queues: [QUEUE] } as never);

      await adapter.schedule({
        queue: QUEUE,
        jobName: "send",
        input: {},
        every: 100,
        maxExecutions,
      } as never);
      await waitFor(() => runs >= maxExecutions);
      await Bun.sleep(600);

      expect(runs).toBe(maxExecutions);
    },
  );

  test("registered crons run exactly maxExecutions times", async () => {
    let runs = 0;
    adapter.registerCron(QUEUE, "tick", {
      cron: "* * * * * *",
      maxExecutions: 2,
      handler: async () => {
        runs++;
      },
    } as never);
    await adapter.createWorker({ queues: [QUEUE] } as never);

    await waitFor(() => runs >= 2);
    await Bun.sleep(1_500);
    expect(runs).toBe(2);
  }, 15_000);

  const setup = async (
    definition: object,
    worker: object = {},
  ): Promise<(params?: object) => Promise<string>> => {
    adapter.registerJob(QUEUE, "job", definition as never);
    await adapter.createWorker({ queues: [QUEUE], ...worker } as never);
    return (params = {}) =>
      adapter.dispatch({
        queue: QUEUE,
        jobName: "job",
        input: {},
        ...params,
      } as never);
  };

  test("honours attempts and backoff set on the definition", async () => {
    const runs: number[] = [];
    const finals: boolean[] = [];
    const dispatch = await setup({
      attempts: 2,
      backoff: 300,
      handler: async () => {
        runs.push(Date.now());
        throw new Error("x");
      },
      onFailure: (ctx: { isFinalAttempt: boolean }) => {
        finals.push(ctx.isFinalAttempt);
      },
    });
    const id = await dispatch();
    await waitFor(
      async () => (await adapter.getJobState(id, QUEUE)) === "failed",
    );
    expect(finals).toEqual([false, true]);
    expect(runs[1]! - runs[0]!).toBeGreaterThanOrEqual(280);

    // A single status is accepted too
    const found = await adapter.searchJobs({ queue: QUEUE, status: "failed" });
    expect(found.map((job) => job.id)).toEqual([id]);
  }, 15_000);

  test("keeps processing a queue after obliterate()", async () => {
    const dispatch = await setup({ handler: async () => "ok" });
    await adapter.obliterateQueue(QUEUE);
    const id = await dispatch();
    await waitFor(
      async () => (await adapter.getJobState(id, QUEUE)) === "completed",
    );
  });

  test("pauses only the queue, not the worker", async () => {
    let runs = 0;
    const dispatch = await setup({ handler: async () => void runs++ });
    await adapter.pauseQueue(QUEUE);
    await dispatch();
    await Bun.sleep(400);
    expect(runs).toBe(0);
    expect((await adapter.getQueueInfo(QUEUE))?.isPaused).toBe(true);
    const [worker] = adapter.getWorkers().values();
    expect(worker?.isPaused()).toBe(false);
    await adapter.resumeQueue(QUEUE);
    await waitFor(() => runs === 1);
  });

  test("delivers every live stream event, even within one millisecond", async () => {
    const received: unknown[] = [];
    const target = { queue: QUEUE, jobId: "s" };
    const write = (data: number, enabled: boolean) =>
      adapter.writeJobStreamEvent({
        ...target,
        jobName: "job",
        persistence: { enabled },
        event: { type: "x", data, timestamp: new Date() },
      } as never);

    await write(0, true);
    await adapter.subscribeJobStream({
      ...target,
      handler: (event) => void received.push(event.data),
    });
    for (let i = 1; i <= 5; i++) await write(i, true);
    await Bun.sleep(500);
    expect(received).toEqual([1, 2, 3, 4, 5]);

    received.length = 0;
    await adapter.subscribeJobStream({
      queue: QUEUE,
      jobId: "live",
      handler: (event) => void received.push(event.data),
    });
    for (let i = 1; i <= 5; i++) {
      await adapter.writeJobStreamEvent({
        queue: QUEUE,
        jobId: "live",
        jobName: "job",
        event: { type: "x", data: i, timestamp: new Date() },
      } as never);
    }
    expect(received).toEqual([1, 2, 3, 4, 5]);
  });

  test("does not run a cron before its startDate", async () => {
    let runs = 0;
    adapter.registerCron(QUEUE, "later", {
      cron: "* * * * * *",
      startDate: new Date(Date.now() + 86_400_000),
      handler: async () => void runs++,
    } as never);
    await adapter.createWorker({ queues: [QUEUE] } as never);
    await Bun.sleep(2_200);
    expect(runs).toBe(0);
  }, 10_000);

  test("removes stream events with the job and survives concurrent first calls", async () => {
    const dispatch = await setup({ handler: async () => "ok" });
    const ids = await Promise.all([1, 2, 3].map(() => dispatch()));
    expect(new Set(ids).size).toBe(3);
    const target = { queue: QUEUE, jobId: ids[0]! };
    await adapter.writeJobStreamEvent({
      ...target,
      jobName: "job",
      persistence: { enabled: true },
      event: { type: "x", data: 1, timestamp: new Date() },
    } as never);
    expect((await adapter.readJobStream(target)).items).toHaveLength(1);
    await waitFor(
      async () => (await adapter.getJobState(ids[0]!, QUEUE)) === "completed",
    );
    await adapter.removeJob(ids[0]!, QUEUE);
    expect((await adapter.readJobStream(target)).items).toHaveLength(0);
  });
});
