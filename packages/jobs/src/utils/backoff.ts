import type { IgniterJobsBackoff } from "../types/job";

/**
 * Helpers for the delay applied between attempts.
 */
export class IgniterJobsBackoffUtils {
  /**
   * Calculates the delay before the next attempt.
   *
   * @param backoff - The configured backoff
   * @param failedAttempts - Attempts that already failed (starts at 1)
   */
  public static getDelay(
    backoff: number | IgniterJobsBackoff | undefined,
    failedAttempts: number,
  ): number {
    if (backoff === undefined) return 0;
    if (typeof backoff === "number") return backoff;
    return backoff.type === "exponential"
      ? backoff.delay * 2 ** (failedAttempts - 1)
      : backoff.delay;
  }
}
