/**
 * Minimal Studio contract used by `@igniter-js/core`.
 *
 * Kept intentionally small so core can mount Studio without a hard
 * runtime dependency on `@igniter-js/studio`.
 */
export interface IgniterStudioHandler {
  /**
   * Handles Studio API + UI requests.
   */
  handle(
    request: Request,
    options?: { basePath?: string },
  ): Promise<Response>;

  /**
   * Optional resolved config (used to discover the Studio base path).
   */
  config?: {
    basePath?: string;
  };
}

/**
 * Resolves the Studio base path from a handler instance.
 */
export function resolveIgniterStudioBasePath(
  studio: IgniterStudioHandler,
  fallback = "/studio",
): string {
  const envBasePath =
    typeof process !== "undefined"
      ? process.env?.IGNITER_STUDIO_BASE_PATH
      : undefined;

  const raw = studio.config?.basePath ?? envBasePath ?? fallback;

  if (!raw || raw === "/") {
    return "";
  }

  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

/**
 * Returns true when the request pathname belongs to Studio.
 */
export function isIgniterStudioPath(
  pathname: string,
  studioBasePath: string,
): boolean {
  if (!studioBasePath) {
    return true;
  }

  return (
    pathname === studioBasePath || pathname.startsWith(`${studioBasePath}/`)
  );
}
