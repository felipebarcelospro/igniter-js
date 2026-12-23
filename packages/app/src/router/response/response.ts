import { redirect, notFound } from '@tanstack/react-router';

/**
 * Standardized response helper for Igniter procedures and loaders.
 */
export class IgniterResponse {
  /**
   * Triggers a navigation redirect.
   */
  redirect(url: string, status?: number): never {
    throw redirect({ to: url as any, statusCode: status });
  }

  /**
   * Triggers a 404 Not Found response.
   */
  notFound(): never {
    throw notFound();
  }
}
