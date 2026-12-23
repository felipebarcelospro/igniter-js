# Changelog - @igniter-js/jobs

## 0.3.0 — 2026-12-22

- Update `bunqueue` to `^2.10.2`. The Bun SQLite adapter now requires Bun `>= 1.4.0`.
- Fix `isFinalAttempt` never being `true` in the Bun SQLite adapter.
- Fix `getJobLogs()` returning raw JSON and losing the log level in the Bun SQLite adapter.
- Fix `schedule()` running one time more than `maxExecutions` in the Bun SQLite adapter.
- **Breaking:** the BullMQ adapter now uses BullMQ 6 directly. `@igniter-js/adapter-bullmq` is no longer needed; install `bullmq@6` and `ioredis` instead. Queues stored in Redis by earlier versions are not read: follow the migration guide in the README before upgrading.
- Remove the unused `@igniter-js/core` peer dependency.
- Fix `schedule()` ignoring `cron`, `tz` and `maxExecutions` in the BullMQ adapter.
- Fix job ids, metadata and scope returned by `getJob()` and searches in the BullMQ adapter.
- Fix schedule rules ignoring the configured timezone in the BullMQ adapter.
- Fix jobs with a `queue` override never being processed in the BullMQ adapter.
- `shutdown()` now closes the BullMQ workers and queues.
- `withAutoStartWorker()` now starts the worker on `build()`. Before, the configuration was stored and ignored.
- Add `backoff` (fixed or exponential) to job definitions, dispatches and queue defaults.
- **Breaking:** `priority` means the same in every adapter: higher runs first. It was inverted in BullMQ.
- **Breaking:** scoped instances no longer list, read or change jobs of other scopes.
- **Breaking:** queue names used by the runtime (`config`, `scope`, `search`, `shutdown`, `subscribe`, `worker`) are rejected.
- Fix `attempts`, `priority`, `delay` and `removeOn*` from definitions and `withQueueDefaults()` being ignored in the memory and Bun SQLite adapters.
- Fix a failed event publication rejecting `dispatch()` after the job was enqueued, or running a finished cron again.
- Add `IgniterQueue.create().withContext<T>()` to type the context of handlers. `addQueue()` rejects queues whose context the runtime does not provide.
- Type lifecycle events, job results and inputs, and search filters. `event.type` narrows `event.data`.
- `input` is optional on `dispatch()` when the job has no schema.
- Fix handler and hook `input` typed as the schema input instead of its output, and hooks receiving it without defaults and transforms.
- Fix `instanceof IgniterJobsError` being false for errors thrown by adapters.
- Fix type resolution for ESM consumers and for the subpaths with `moduleResolution: node`.
- Fix a completed job being repeated when its log could not be written.
- `withAutoStartWorker()` keeps trying while the backend is unavailable.
- Queues defined again on the same adapter, as in hot reload, now use the new handlers.
- `withContext()` throws when called after `addQueue()`. Before, it silently dropped the queues.
- Deprecate the per-job `limiter` option, which never had any effect. Use the worker limiter.
- Document every public type.
- Fix failures not being reported when the context factory throws. The context is now created once per attempt, not once per hook.
- Fix progress events being published only when the job had an `onProgress` hook.
- Fix rejected promises in event subscribers crashing the process with BullMQ. Errors in hooks and subscribers go to the configured logger.
- Fix `event.timestamp` being a string in events received through BullMQ.
- Fix instances sharing one adapter: only the queues of the first one were registered.
- Emit the documented worker, queue, cron and `job.retrying` telemetry events.
- Bun SQLite: fix live stream events lost within the same millisecond, `obliterate()` leaving the queue without handlers, cron `startDate`/`endDate` ignored, schedule rules ignoring the timezone, `search()` with a single status, stream subscriptions kept alive after `shutdown()`, and stream events left behind by `remove()`.
- Memory: run jobs up to the worker concurrency, wait for active jobs on `close()`, call `onFailure` on every attempt, start `attemptsMade` at `0`, and fix delayed jobs running twice after `promote()`, being stuck after a pause, or being duplicated by `jobId`, and apply `removeOnComplete` and `removeOnFail`. Failing hooks no longer fail the job.

## 1.0.0-alpha.0

### Patch Changes

- Updated dependencies
  - @igniter-js/core@*
  - @igniter-js/adapter-bullmq@1.0.0-alpha.0

## 0.1.0

- Bootstrap package scaffolding and initial structure for builders, adapters, and types.
