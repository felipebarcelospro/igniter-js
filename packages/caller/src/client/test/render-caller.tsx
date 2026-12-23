/**
 * Shared RTL helpers for React client integration specs.
 */
import React, { type ReactElement, type ReactNode } from 'react'
import { render, renderHook, type RenderHookOptions } from '@testing-library/react'
import { z } from 'zod'
import { IgniterCaller } from '../../builders/main.builder'
import { IgniterCallerMock } from '../../builders/mock.builder'
import {
  IgniterCallerProvider,
  useIgniterCaller,
} from '../builders/provider.builder'

export const TestUserSchema = z.object({
  id: z.string(),
  name: z.string(),
})

export const testSchemas = {
  '/users': {
    GET: {
      responses: { 200: z.array(TestUserSchema) },
      tags: ['Users'] as const,
      operationId: 'list' as const,
    },
    POST: {
      body: z.object({ name: z.string() }),
      responses: {
        201: TestUserSchema,
        400: z.object({ message: z.string() }),
      },
      tags: ['Users'] as const,
      operationId: 'create' as const,
    },
  },
  '/users/:id': {
    GET: {
      responses: { 200: TestUserSchema },
      tags: ['Users'] as const,
      operationId: 'get' as const,
    },
  },
}

export type TestSession = { id: string; name: string }

/**
 * Builds a mocked caller for React client tests.
 *
 * Note: baseURL must not include a path prefix — `normalizeMockPath` would
 * otherwise resolve `/users` as `/api/users` and miss the mock registry.
 */
export function createTestCaller(options?: {
  listResponse?: Array<{ id: string; name: string }>
  createResponse?: { id: string; name: string }
  getResponse?: { id: string; name: string }
  failCreate?: boolean
}) {
  const listResponse = options?.listResponse ?? [{ id: '1', name: 'Ada' }]
  const createResponse = options?.createResponse ?? { id: '2', name: 'Grace' }
  const getResponse = options?.getResponse ?? { id: '1', name: 'Ada' }

  const mock = IgniterCallerMock.create()
    .withSchemas(testSchemas)
    .mock('/users', {
      GET: {
        status: 200,
        response: listResponse,
      },
      POST: options?.failCreate
        ? { status: 400 as const, response: { message: 'bad' } }
        : { status: 201 as const, response: createResponse },
    })
    .mock('/users/:id', {
      GET: {
        status: 200,
        response: getResponse,
      },
    })
    .build()

  return IgniterCaller.create()
    .withBaseUrl('https://api.test')
    .withSchemas(testSchemas, { mode: 'off' })
    .withMock({ enabled: true, mock })
    .build()
}

export type TestCaller = ReturnType<typeof createTestCaller>

/**
 * Wraps UI with IgniterCallerProvider using a test caller.
 */
export function createCallerWrapper(
  caller: TestCaller,
  providerProps?: Omit<
    React.ComponentProps<typeof IgniterCallerProvider<TestCaller, TestSession>>,
    'caller' | 'children'
  >,
) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <IgniterCallerProvider<TestCaller, TestSession>
        caller={caller}
        {...providerProps}
      >
        {children}
      </IgniterCallerProvider>
    )
  }
}

/**
 * renderHook bound to a Provider with the given caller.
 */
export function renderCallerHook<TResult>(
  hook: () => TResult,
  options?: {
    caller?: TestCaller
    providerProps?: Omit<
      React.ComponentProps<typeof IgniterCallerProvider<TestCaller, TestSession>>,
      'caller' | 'children'
    >
    renderOptions?: Omit<RenderHookOptions<TResult>, 'wrapper'>
  },
) {
  const caller = options?.caller ?? createTestCaller()
  const wrapper = createCallerWrapper(caller, options?.providerProps)
  return {
    caller,
    ...renderHook(hook, { wrapper, ...options?.renderOptions }),
  }
}

/**
 * Renders a component tree under the caller Provider.
 */
export function renderWithCaller(
  ui: ReactElement,
  options?: {
    caller?: TestCaller
    providerProps?: Omit<
      React.ComponentProps<typeof IgniterCallerProvider<TestCaller, TestSession>>,
      'caller' | 'children'
    >
  },
) {
  const caller = options?.caller ?? createTestCaller()
  const wrapper = createCallerWrapper(caller, options?.providerProps)
  return {
    caller,
    ...render(ui, { wrapper }),
  }
}

export { useIgniterCaller }
