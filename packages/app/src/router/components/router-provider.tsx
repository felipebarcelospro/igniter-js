import React from 'react';
import { RouterProvider, type Router } from '@tanstack/react-router';

/**
 * Props for the IgniterRouterProvider component.
 */
export interface IgniterRouterProviderProps {
  /** The TanStack Router instance built via {@link IgniterRouter}. */
  router: Router<any, any, any>;
  /** Optional children rendered inside the router context. */
  children?: React.ReactNode;
}

/**
 * Type-safe router provider wrapping TanStack Router's RouterProvider.
 *
 * @example
 * ```tsx
 * const router = IgniterRouter.create(app).addRoute(page).build();
 *
 * function App() {
 *   return <IgniterRouterProvider router={router} />;
 * }
 * ```
 */
export function IgniterRouterProvider({ router }: IgniterRouterProviderProps) {
  return <RouterProvider router={router} />;
}
