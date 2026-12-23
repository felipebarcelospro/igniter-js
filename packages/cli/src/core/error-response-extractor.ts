/**
 * Error Response Extractor
 *
 * Parses handler function source code (handler.toString()) to detect
 * which response error methods are called (notFound, unauthorized, etc.).
 *
 * This works around TypeScript's limitation of collapsing specific error
 * types to `unknown` when a success variant exists in the return union.
 *
 * Runs on the RUNTIME router (after esbuild load), not static analysis.
 */
import type { IgniterRouter, IgniterControllerConfig } from '@igniter-js/core';

const ERROR_METHOD_TO_STATUS: Record<string, number> = {
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  redirect: 302,
};

const ERROR_METHOD_TO_DESC: Record<string, string> = {
  badRequest: 'Bad Request',
  unauthorized: 'Unauthorized',
  forbidden: 'Forbidden',
  notFound: 'Not Found',
  redirect: 'Redirect',
};

export interface ExtractedErrorInfo {
  method: string;
  statusCode: number;
  description: string;
}

/**
 * Extract error response calls from a handler function's source code.
 */
function extractErrorCalls(handlerSrc: string): string[] {
  const calls = new Set<string>();
  const regex = /response\.(\w+)\s*\(/g;
  let match;
  while ((match = regex.exec(handlerSrc)) !== null) {
    const method = match[1];
    if (method in ERROR_METHOD_TO_STATUS) {
      calls.add(method);
    }
  }
  return [...calls];
}

/**
 * Scan all actions in a loaded router and extract error response info
 * from handler source code.
 *
 * Returns a map: controllerKey -> actionKey -> error info[]
 */
export function extractErrorResponses(
  router: IgniterRouter<any, any, any, any, any>,
): Record<string, Record<string, ExtractedErrorInfo[]>> {
  const result: Record<string, Record<string, ExtractedErrorInfo[]>> = {};

  for (const [ctrlKey, controller] of Object.entries(router.controllers)) {
    const typedController = controller as IgniterControllerConfig<any>;
    if (!typedController?.actions) continue;

    for (const [actionKey, action] of Object.entries(typedController.actions)) {
      const typedAction = action as any;
      if (!typedAction?.handler) continue;

      const handlerSrc = typedAction.handler.toString();
      const errorMethods = extractErrorCalls(handlerSrc);

      if (errorMethods.length > 0) {
        if (!result[ctrlKey]) result[ctrlKey] = {};
        result[ctrlKey][actionKey] = errorMethods.map((method) => ({
          method,
          statusCode: ERROR_METHOD_TO_STATUS[method],
          description: ERROR_METHOD_TO_DESC[method] || method,
        }));
      }
    }
  }

  return result;
}
