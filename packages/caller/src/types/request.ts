import type { StandardSchemaV1 } from "@igniter-js/common";
import type { z } from 'zod'
import type { IgniterCallerHttpMethod } from './http'
import type { IgniterCallerRetryOptions } from './retry'
import type { IgniterCallerQueryRecord } from '../utils/url'

/**
 * Base configuration options for HTTP requests.
 */
export interface IgniterCallerBaseRequestOptions {
  /** Base URL for all requests (e.g. `https://api.example.com`). */
  baseURL?: string
  /** Default headers merged into each request. */
  headers?: Record<string, string>
  /** Request timeout in milliseconds (default: 30000). */
  timeout?: number
}

/**
 * Complete request configuration extending base options.
 */
export interface IgniterCallerRequestOptions<TBody = unknown>
  extends IgniterCallerBaseRequestOptions {
  method: IgniterCallerHttpMethod
  /** Endpoint URL path. If absolute, `baseURL` is ignored. */
  url: string
  body?: TBody
  /** Path params and/or legacy mixed query bag */
  params?: Record<string, string | number | boolean>
  /** Explicit query string parameters */
  query?: IgniterCallerQueryRecord
  responseSchema?: z.ZodSchema<any> | StandardSchemaV1
  cache?: RequestCache
  /** Optional AbortSignal to cancel the request (merged with internal timeout). */
  signal?: AbortSignal
  /** Fetch credentials mode (`omit` | `same-origin` | `include`). */
  credentials?: RequestCredentials
}

/**
 * Options for the direct request() method (axios-style).
 */
export interface IgniterCallerDirectRequestOptions<TBody = unknown>
  extends IgniterCallerBaseRequestOptions {
  method: IgniterCallerHttpMethod
  url: string
  body?: TBody
  params?: Record<string, string | number | boolean>
  query?: IgniterCallerQueryRecord
  cookies?: Record<string, string>
  responseSchema?: z.ZodSchema<any> | StandardSchemaV1
  cache?: RequestCache
  cacheKey?: string
  staleTime?: number
  retry?: IgniterCallerRetryOptions
  fallback?: () => any
}
