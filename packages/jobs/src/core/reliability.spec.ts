import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IgniterJobsMemoryAdapter } from "../adapters/memory.adapter";
import { IgniterJobs } from "../builders/main.builder";
import type { IgniterJobsAdapter, IgniterJobsTelemetry } from "../types";
import { IgniterQueue } from "./queue";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("IgniterJobs reliability", () => {
  let adapter: IgniterJobsAdapter;
  let contextFactory: ReturnType<typeof vi.fn>;
  const logger = { error: vi.fn() };
  const telemetry = { emit: vi.fn(), service: "svc", environment: "test" };

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = IgniterJobsMemoryAdapter.create();
    contextFactory = vi.fn(async () => ({ db: true }));
  });
  afterEach(() => adapter.shutdown());

  const base = (target = adapter) =>
    IgniterJobs.create()
      .withAdapter(target)
      .withService("svc")
      .withEnvironment("test")
      .withLogger(logger as never)
      .withTelemetry(telemetry as unknown as IgniterJobsTelemetry)
      .withContext(contextFactory as unknown as () => { db: boolean });
  const queueOf = (definition: object, name = "mail") =>
    IgniterQueue.create(name)
      .addJob("send", { handler: async () => "ok", ...definition } as never)
      .build() as any;
  const build = (definition: object): any =>
    base().addQueue(queueOf(definition)).build();
  const run = async (jobs: any, params: object = {}) => {
    await jobs.worker.create().addQueue("mail").start();
    const id = await jobs.mail.send.dispatch({ input: {}, ...params });
    await sleep(30);
    return id;
  };
  const emitted = () => telemetry.emit.mock.calls.map(([name]) => name);

  it("starts the worker configured with withAutoStartWorker()", async () => {
    const handler = vi.fn();
    const jobs: any = (base().addQueue(queueOf({ handler })) as any)
      .withAutoStartWorker({ queues: ["mail"], concurrency: 2 })
      .build();
    await jobs.mail.send.dispatch({ input: {} });
    await sleep(30);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(adapter.getWorkers().size).toBe(1);
    await jobs.shutdown();
    expect(adapter.getWorkers().size).toBe(0);
  });

  it("rejects an auto-start worker for an unknown queue, and logs failures", async () => {
    const builder = base().addQueue(queueOf({})) as any;
    expect(() =>
      builder.withAutoStartWorker({ queues: ["nope"] }).build(),
    ).toThrow(/not registered/);

    adapter.createWorker = async () => {
      throw new Error("redis down");
    };
    builder.withAutoStartWorker({ queues: ["mail"] }).build();
    await sleep(5);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("applies defaults from the queue and the definition", async () => {
    const spy = vi.spyOn(adapter, "dispatch");
    const jobs: any = base()
      .withQueueDefaults({ attempts: 7, removeOnComplete: 100 })
      .addQueue(queueOf({ priority: 4, backoff: 50 }))
      .build();
    await jobs.mail.send.dispatch({ input: {}, removeOnComplete: 1 });
    expect(spy.mock.calls[0]![0]).toMatchObject({
      attempts: 7,
      priority: 4,
      backoff: 50,
      removeOnComplete: 1,
    });
  });

  it("creates the context once per attempt", async () => {
    const onStart = vi.fn();
    const onSuccess = vi.fn();
    await run(build({ onStart, onSuccess }));
    expect(contextFactory).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0]![0].context).toBe(
      onStart.mock.calls[0]![0].context,
    );
  });

  it("reports the failure when the context cannot be created", async () => {
    contextFactory.mockRejectedValue(new Error("no db"));
    const jobs = build({});
    const events: string[] = [];
    await jobs.subscribe((event: any) => void events.push(event.type));
    await run(jobs);
    expect(events).toContain("mail:send:failed");
    expect(emitted()).toContain("igniter.jobs.job.failed");
  });

  it("does not fail jobs when events, hooks or subscribers fail", async () => {
    adapter.publishEvent = async () => {
      throw new Error("pubsub down");
    };
    const onSuccess = vi.fn(() => {
      throw new Error("hook");
    });
    const jobs = build({ onSuccess });
    const id = await run(jobs);
    expect(await jobs.mail.send.get(id).state()).toBe("completed");
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Hook of job "mail.send"'),
      expect.any(Error),
    );
  });

  it("reports progress without an onProgress hook", async () => {
    const jobs = build({ handler: ({ job }: any) => job.updateProgress(50) });
    const events: any[] = [];
    await jobs.mail.send.subscribe((event: any) => {
      events.push(event);
      throw new Error("subscriber");
    });
    await run(jobs);
    expect(events.map((event) => event.type)).toContain("mail:send:progress");
    expect(events[0].timestamp).toBeInstanceOf(Date);
  });

  it("retries with backoff and reports every attempt", async () => {
    const failures: any[] = [];
    const jobs = build({
      attempts: 2,
      backoff: { type: "exponential", delay: 40 },
      handler: async () => {
        throw new Error("x");
      },
      onFailure: (ctx: any) => void failures.push(ctx),
    });
    const id = await run(jobs);
    expect(await jobs.mail.send.get(id).state()).toBe("delayed");
    await sleep(60);
    expect(await jobs.mail.send.get(id).state()).toBe("failed");
    expect(
      failures.map((ctx) => [ctx.job.attemptsMade, ctx.isFinalAttempt]),
    ).toEqual([
      [0, false],
      [1, true],
    ]);
    expect(telemetry.emit).toHaveBeenCalledWith(
      "igniter.jobs.job.retrying",
      expect.objectContaining({
        attributes: expect.objectContaining({ "ctx.job.nextRetryDelay": 40 }),
      }),
    );
  });

  it("isolates jobs between scopes", async () => {
    const jobs: any = base()
      .addScope("org")
      .addQueue(queueOf({}))
      .build();
    const [a, b] = [jobs.scope("org", 1), jobs.scope("org", 2)];
    const ids: string[] = [];
    for (let i = 0; i < 120; i++) {
      await b.mail.send.dispatch({ input: {} });
      if (i % 40 === 0) ids.push(await a.mail.send.dispatch({ input: {} }));
    }

    const listed = await a.mail.list({ limit: 10 });
    expect(listed.map((job: any) => job.id).sort()).toEqual([...ids].sort());
    expect(await a.search("jobs", { status: "waiting" })).toHaveLength(3);
    expect(await jobs.search("jobs", { limit: 500 })).toHaveLength(123);

    expect(await a.mail.send.get(ids[0]!).retrieve()).not.toBeNull();
    const foreign = b.mail.send.get(ids[0]!);
    expect(await foreign.retrieve()).toBeNull();
    expect(await foreign.state()).toBeNull();
    expect(await foreign.logs()).toEqual([]);
    for (const action of [
      foreign.remove(),
      foreign.retry(),
      foreign.move("failed", "x"),
      b.mail.send.many(ids).remove(),
    ]) {
      await expect(action).rejects.toMatchObject({ code: "JOBS_NOT_FOUND" });
    }
    expect(await jobs.mail.send.get(ids[0]!).state()).toBe("waiting");
  });

  it("lets two instances share an adapter and rejects reserved names", async () => {
    base().addQueue(queueOf({})).build();
    const second: any = base().addQueue(queueOf({}, "other")).build();
    await second.worker.create().addQueue("other").start();
    const id = await second.other.send.dispatch({ input: {} });
    await sleep(20);
    expect(await second.other.send.get(id).state()).toBe("completed");
    expect(() => base().addQueue(queueOf({}, "worker"))).toThrow(/reserved/);
  });

  it("gives handlers and hooks the parsed input, and the raw one when invalid", async () => {
    const seen: any[] = [];
    const parse = vi.fn((value: any) => {
      if (value.bad) throw new Error("bad");
      return { ...value, copies: 1 };
    });
    const jobs = build({
      input: { parse },
      handler: ({ input }: any) => void seen.push(input),
      onSuccess: ({ input }: any) => void seen.push(input),
      onFailure: ({ input }: any) => void seen.push(input),
    });
    await run(jobs, { input: { to: "a" } });
    expect(seen).toEqual([
      { to: "a", copies: 1 },
      { to: "a", copies: 1 },
    ]);
    // Once on dispatch, once on the attempt
    expect(parse).toHaveBeenCalledTimes(2);

    // Stored before the schema changed, for example
    await adapter.dispatch({
      queue: "mail",
      jobName: "send",
      input: { bad: true },
    });
    await sleep(20);
    expect(seen[2]).toEqual({ bad: true });
  });

  it("uses the new handlers when a queue is defined again", async () => {
    const [before, after] = [vi.fn(), vi.fn()];
    const first = build({ handler: before });
    const second = build({ handler: after });
    await run(second);
    await first.mail.send.dispatch();
    await sleep(20);
    expect(before).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledTimes(2);
  });

  it("retries the auto-start while the backend is down, until shutdown", async () => {
    vi.useFakeTimers();
    try {
      const createWorker = adapter.createWorker.bind(adapter);
      const spy = vi
        .spyOn(adapter, "createWorker")
        .mockRejectedValueOnce(new Error("redis down"))
        .mockImplementation(createWorker);
      const builder = (base().addQueue(queueOf({})) as any).withAutoStartWorker(
        { queues: ["mail"] },
      );
      builder.build();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(adapter.getWorkers().size).toBe(1);

      spy.mockReset().mockRejectedValue(new Error("redis down"));
      const jobs = builder.build();
      await vi.advanceTimersByTimeAsync(10);
      await jobs.shutdown();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("accepts the numeric id of its own scope", async () => {
    const jobs: any = base().addScope("org").addQueue(queueOf({})).build();
    const scope = { type: "org", id: 1 };
    await jobs.scope("org", 1).mail.send.dispatch({ scope });
    await expect(
      jobs.scope("org", 2).mail.send.dispatch({ scope }),
    ).rejects.toThrow(/override scope/);
  });

  it("rejects withContext() after queues or jobs", () => {
    expect(() =>
      (base().addQueue(queueOf({})) as any).withContext(() => ({})),
    ).toThrow(/before addQueue/);
    const queue = IgniterQueue.create("x").addJob("a", { handler: () => 1 });
    expect(() => (queue as any).withContext()).toThrow(/before adding jobs/);
  });

  it("emits worker, queue and cron telemetry", async () => {
    const jobs = build({});
    const worker = await jobs.worker.create().addQueue("mail").start();
    await jobs.mail.send.dispatch({ input: {} });
    await sleep(20);
    await worker.pause();
    await worker.resume();
    await worker.close();
    await jobs.mail.get().pause();
    await jobs.mail.get().clean({ status: ["completed", "failed"] });
    await jobs.worker.create().addQueue("mail").start();
    await jobs.shutdown();
    expect(emitted()).toEqual(
      expect.arrayContaining(
        ["started", "idle", "paused", "resumed", "stopped"].map(
          (name) => `igniter.jobs.worker.${name}`,
        ),
      ),
    );
    expect(
      emitted().filter((name) => name === "igniter.jobs.worker.stopped"),
    ).toHaveLength(2);
    expect(telemetry.emit).toHaveBeenCalledWith("igniter.jobs.queue.cleaned", {
      attributes: {
        "ctx.queue.name": "mail",
        "ctx.queue.cleaned.count": 1,
        "ctx.queue.cleaned.status": "completed,failed",
      },
      level: "info",
    });
  });
});

describe("IgniterJobsMemoryAdapter processing", () => {
  let adapter: IgniterJobsAdapter;
  beforeEach(() => {
    adapter = IgniterJobsMemoryAdapter.create();
  });
  afterEach(() => adapter.shutdown());
  const register = (handler: (ctx: any) => unknown) =>
    adapter.registerJob("q", "j", { handler } as never);
  const dispatch = (params: object = {}) =>
    adapter.dispatch({ queue: "q", jobName: "j", input: {}, ...params } as any);

  it("fills the concurrency, idles once and waits for active jobs on close", async () => {
    let active = 0;
    let peak = 0;
    let done = 0;
    register(async () => {
      peak = Math.max(peak, ++active);
      await sleep(20);
      active--;
      done++;
    });
    for (let i = 0; i < 6; i++) await dispatch();
    const onIdle = vi.fn();
    const worker = await adapter.createWorker({
      queues: ["q"],
      concurrency: 3,
      handlers: { onIdle },
    });
    await sleep(60);
    expect([peak, done]).toEqual([3, 6]);
    expect(onIdle).toHaveBeenCalledTimes(1);

    await dispatch();
    await worker.close();
    expect(done).toBe(7);
  });

  it("runs delayed jobs once, even when promoted, paused or duplicated", async () => {
    const handler = vi.fn();
    register(handler);
    await adapter.createWorker({ queues: ["q"] });

    const promoted = await dispatch({ delay: 30 });
    await adapter.promoteJob(promoted);
    await sleep(60);
    expect(handler).toHaveBeenCalledTimes(1);

    const paused = await dispatch({ delay: 20, jobId: "same" });
    expect(await dispatch({ jobId: "same" })).toBe(paused);
    await adapter.pauseQueue("q");
    await sleep(40);
    expect(await adapter.getJobState(paused)).toBe("paused");
    await adapter.resumeQueue("q");
    await sleep(10);
    expect(handler).toHaveBeenCalledTimes(2);

    await dispatch({ delay: 3_000_000_000 });
    await sleep(20);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("keeps handlers registered after obliterate()", async () => {
    const handler = vi.fn();
    register(handler);
    await adapter.createWorker({ queues: [] });
    await adapter.obliterateQueue("q");
    await dispatch();
    await sleep(10);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("applies removeOnComplete and removeOnFail", async () => {
    register(({ input }: any) => {
      if (input.fail) throw new Error("x");
    });
    await adapter.createWorker({ queues: ["q"] });
    for (let i = 0; i < 4; i++) await dispatch({ removeOnComplete: 2 });
    await dispatch({ input: { fail: true }, removeOnFail: true });
    await dispatch({ input: { fail: true } });
    await sleep(20);
    expect(await adapter.getQueueJobCounts("q")).toMatchObject({
      completed: 2,
      failed: 1,
    });
  });
});
