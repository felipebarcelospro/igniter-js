/**
 * Compile-time contract of the public API, checked by `npm run typecheck`.
 */
import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { IgniterJobsMemoryAdapter } from "../adapters/memory.adapter";
import { IgniterJobs } from "../builders/main.builder";
import { IgniterQueue } from "../core/queue";
import type { IgniterJobsRuntime } from "./runtime";
import type { IgniterJobStatus } from "./job";

type AppContext = { mailer: { send: (to: string) => Promise<void> } };

const mail = IgniterQueue.create("mail")
  .withContext<AppContext>()
  .addJob("send", {
    input: z.object({
      to: z.string(),
      copies: z.number().default(1),
      at: z.string().transform((value) => new Date(value)),
    }),
    stream: {
      events: { chunk: z.object({ text: z.string() }), done: z.null() },
    },
    handler: async ({ input, context, job }) => {
      expectTypeOf(input).toEqualTypeOf<{
        to: string;
        copies: number;
        at: Date;
      }>();
      expectTypeOf(context).toEqualTypeOf<AppContext>();
      await job.stream.emit("chunk", { text: "a" });
      // @ts-expect-error unknown stream event
      await job.stream.emit("nope", {});
      return { messageId: "1" };
    },
    onSuccess: ({ input, result, context }) => {
      expectTypeOf(input.copies).toEqualTypeOf<number>();
      expectTypeOf(result).toEqualTypeOf<{ messageId: string }>();
      expectTypeOf(context).toEqualTypeOf<AppContext>();
    },
  })
  .addJob("ping", { handler: () => 1 })
  .addCron("cleanup", {
    cron: "* * * * *",
    handler: async ({ context }) => {
      expectTypeOf(context).toEqualTypeOf<AppContext>();
      return "ok";
    },
  })
  .build();

const base = IgniterJobs.create()
  .withAdapter(IgniterJobsMemoryAdapter.create())
  .withService("s")
  .withEnvironment("test");
const jobs = base
  .withContext(async () => ({
    mailer: { send: async (_to: string) => {} },
    extra: 1,
  }))
  .addScope("org")
  .addQueue(mail)
  .build();

/** Never called: only its types matter. */
async function contract() {
  // Input
  const input = { to: "a", at: "2026-01-01" };
  await jobs.mail.send.dispatch({ input });
  await jobs.mail.send.dispatch({ input: { ...input, copies: 2 } });
  await jobs.mail.send.schedule({ input, cron: "* * * * *" });
  // @ts-expect-error input is required
  await jobs.mail.send.dispatch({});
  // @ts-expect-error input is required
  await jobs.mail.send.dispatch();
  // @ts-expect-error wrong input
  await jobs.mail.send.dispatch({ input: { to: 1 } });
  await jobs.mail.ping.dispatch();
  await jobs.mail.ping.dispatch({ priority: 1 });
  await jobs.mail.ping.schedule({ delay: 10 });
  // @ts-expect-error unknown queue
  jobs.nope;
  // @ts-expect-error unknown job
  jobs.mail.nope;

  // Results
  const job = await jobs.mail.send.get("1").retrieve();
  expectTypeOf(job!.result).toEqualTypeOf<{ messageId: string } | undefined>();
  expectTypeOf(job!.input).toEqualTypeOf<{
    to: string;
    copies?: number | undefined;
    at: string;
  }>();
  expectTypeOf(job!.status).toEqualTypeOf<IgniterJobStatus>();

  // Events
  await jobs.mail.send.subscribe((event) => {
    if (event.type === "mail:send:completed") {
      expectTypeOf(event.data.result).toEqualTypeOf<{ messageId: string }>();
    }
    if (event.type === "mail:send:failed") {
      expectTypeOf(event.data.isFinalAttempt).toEqualTypeOf<boolean>();
    }
    // @ts-expect-error unknown event
    if (event.type === "mail:send:nope") return;
  });
  await jobs.subscribe((event) => {
    if (event.type === "mail:cleanup:completed") {
      expectTypeOf(event.data.result).toEqualTypeOf<string>();
    }
    if (event.type === "mail:ping:completed") {
      expectTypeOf(event.data.result).toEqualTypeOf<number>();
    }
  });
  await jobs.mail.send.get("1").stream().subscribe((event) => {
    if (event.type === "chunk") {
      expectTypeOf(event.data).toEqualTypeOf<{ text: string }>();
    }
  });

  // Search
  await jobs.search("jobs", { status: "failed", queue: "mail" });
  await jobs.search("queues");
  // @ts-expect-error unknown status
  await jobs.search("jobs", { status: "nope" });
  // @ts-expect-error unknown filter
  await jobs.search("jobs", { nope: 1 });

  // Scopes and workers
  await jobs.scope("org", 1).mail.send.dispatch({ input });
  // @ts-expect-error unknown scope
  jobs.scope("team", 1);
  await jobs.worker.create().addQueue("mail").start();
  // @ts-expect-error unknown queue
  jobs.worker.create().addQueue("nope");

  // A runtime can be passed where any runtime is accepted
  const generic: IgniterJobsRuntime = jobs;
  await generic.shutdown();

  // @ts-expect-error the context doesn't provide what the queue needs
  base.withContext(() => ({ other: 1 })).addQueue(mail);
  base.withContext(() => ({ other: 1 })).addQueue(
    IgniterQueue.create("free").addJob("a", { handler: () => 1 }).build(),
  );
}

describe("public types", () => {
  it("are checked at compile time", () => {
    expectTypeOf(contract).toBeFunction();
  });
});
