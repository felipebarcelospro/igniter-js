import type { IgniterJobsScopeEntry } from "./scope";
import type {
  IgniterJobsInferSchemaInput,
  IgniterJobsInferSchemaOutput,
  IgniterJobsSchema,
} from "./schema";

/** Stream event schemas by event type. */
export type IgniterJobsJobStreamSchemaMap = Record<string, IgniterJobsSchema>;

/** Persistence of the stream events of a job. */
export interface IgniterJobsJobStreamPersistenceConfig {
  /** Stores events so that they can be read later. */
  enabled: boolean;
  /** Keeps only the latest N events. Unlimited by default. */
  maxEvents?: number;
}

/** Stream configuration of a job. */
export interface IgniterJobsJobStreamDefinition<
  TEvents extends IgniterJobsJobStreamSchemaMap | undefined = undefined,
> {
  /** Live-only unless enabled. */
  persistence?: IgniterJobsJobStreamPersistenceConfig;
  /** Schemas used to type and validate events. */
  events?: TEvents;
}

/** Event emitted by a running job. */
export interface IgniterJobsJobStreamEvent<
  TType extends string = string,
  TData = unknown,
> {
  /** Event id. Grows with every event of the job. */
  id: string;
  /** Event type. */
  type: TType;
  /** Event data. */
  data: TData;
  /** When the event was emitted. */
  timestamp: Date;
  /** Job id. */
  jobId: string;
  /** Job name. */
  jobName: string;
  /** Queue name. */
  queue: string;
  /** Scope of the job, if any. */
  scope?: IgniterJobsScopeEntry;
}

/** Cursor pagination for persisted stream events. */
export interface IgniterJobsJobStreamReadParams {
  /** Only events after this id. Use `nextCursor` of the previous page. */
  after?: string;
  /** Maximum number of events. @default 100 */
  limit?: number;
}

/** Page of persisted stream events. */
export type IgniterJobsJobStreamReadResult<
  TEvent extends IgniterJobsJobStreamEvent = IgniterJobsJobStreamEvent,
> = {
  /** Events, oldest first. */
  items: TEvent[];
  /** Id of the last event of the page. */
  nextCursor?: string;
  /** Whether there are more events after this page. */
  hasMore: boolean;
};

/** Stream event schemas declared by a job definition. */
export type IgniterJobsStreamEventsFromDefinition<TDef> = TDef extends {
  stream?: { events?: infer TEvents };
}
  ? TEvents extends IgniterJobsJobStreamSchemaMap
    ? TEvents
    : {}
  : {};

type IgniterJobsStreamEventKeys<TDef> = Extract<
  keyof IgniterJobsStreamEventsFromDefinition<TDef>,
  string
>;

/** Stream event types declared by a job definition. */
export type IgniterJobsInferStreamType<TDef> = [
  IgniterJobsStreamEventKeys<TDef>,
] extends [never]
  ? string
  : IgniterJobsStreamEventKeys<TDef>;

/** Data accepted by `job.stream.emit()` for an event type. */
export type IgniterJobsInferStreamEmitData<TDef, TType extends string> = [
  IgniterJobsStreamEventKeys<TDef>,
] extends [never]
  ? unknown
  : TType extends IgniterJobsStreamEventKeys<TDef>
    ? IgniterJobsInferSchemaInput<
        IgniterJobsStreamEventsFromDefinition<TDef>[TType]
      >
    : unknown;

/** Data received by stream readers for an event type. */
export type IgniterJobsInferStreamReadData<TDef, TType extends string> = [
  IgniterJobsStreamEventKeys<TDef>,
] extends [never]
  ? unknown
  : TType extends IgniterJobsStreamEventKeys<TDef>
    ? IgniterJobsInferSchemaOutput<
        IgniterJobsStreamEventsFromDefinition<TDef>[TType]
      >
    : unknown;

/** Union of the stream events of a job, discriminated by `type`. */
export type IgniterJobsInferJobStreamEvent<TDef> = [
  IgniterJobsStreamEventKeys<TDef>,
] extends [never]
  ? IgniterJobsJobStreamEvent<string, unknown>
  : {
      [K in IgniterJobsStreamEventKeys<TDef>]: IgniterJobsJobStreamEvent<
        K,
        IgniterJobsInferStreamReadData<TDef, K>
      >;
    }[IgniterJobsStreamEventKeys<TDef>];

/** Emits stream events from a handler, as `job.stream`. */
export interface IgniterJobsExecutionStreamEmitter<
  TDef = unknown,
  TType extends string = IgniterJobsInferStreamType<TDef>,
> {
  /** Validates and emits an event. Returns the event id. */
  emit<TEventType extends TType>(
    type: TEventType,
    data: IgniterJobsInferStreamEmitData<TDef, TEventType>,
  ): Promise<string>;
}

/** Reads the stream of a job, as `jobs.queue.job.get(id).stream()`. */
export interface IgniterJobsJobStreamAccessor<TDef = unknown> {
  /** Listens to events emitted from now on. Returns the function that stops it. */
  subscribe(
    handler: (
      event: IgniterJobsInferJobStreamEvent<TDef>,
    ) => void | Promise<void>,
  ): Promise<() => Promise<void>>;
  /** Reads stored events. Always empty when persistence is not enabled. */
  read(
    params?: IgniterJobsJobStreamReadParams,
  ): Promise<
    IgniterJobsJobStreamReadResult<IgniterJobsInferJobStreamEvent<TDef>>
  >;
}
