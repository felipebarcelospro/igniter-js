import type { IgniterLogger } from "../types/logger.interface";

/**
 * Custom error class for Igniter.js.
 * Provides structured error handling with optional logger integration.
 *
 * Generics are additive (`TCode`/`TDetails` default to `string`/`unknown`) so
 * existing call sites remain compatible while callers can narrow on `code`.
 */
export class IgniterError<
  TCode extends string = string,
  TDetails = unknown,
> extends Error {
  public readonly code: TCode;
  public readonly statusCode: number;
  public readonly details?: TDetails;
  public readonly metadata?: Record<string, unknown>;
  public readonly causer?: string;
  public readonly cause?: Error;
  public readonly stackTrace?: string;

  constructor({
    message,
    code,
    statusCode,
    causer,
    details,
    metadata,
    logger,
    cause,
  }: {
    message: string;
    code: TCode;
    statusCode?: number;
    causer?: string;
    details?: TDetails;
    metadata?: Record<string, unknown>;
    logger?: IgniterLogger;
    cause?: Error;
  }) {
    super(message);

    this.name = "IgniterError";
    this.code = code;
    this.statusCode = statusCode ?? 500;
    this.details = details;
    this.metadata = metadata;
    this.causer = causer;
    this.stackTrace = this.stack;
    this.cause = cause;

    if (logger) {
      logger.error(this.message, {
        statusCode: this.statusCode,
        code: this.code,
        details: this.details,
        metadata: this.metadata,
        stackTrace: this.stackTrace,
      });
    }
  }

  /**
   * Creates a serializable version of the error.
   */
  public toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      details: this.details,
      metadata: this.metadata,
      stackTrace: this.stackTrace,
    };
  }
}
