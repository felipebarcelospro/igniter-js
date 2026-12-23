import { useNavigate, type NavigateOptions } from '@tanstack/react-router';
import { useCallback } from 'react';

/**
 * Type-safe programmatic navigation hook.
 *
 * @example
 * ```tsx
 * const navigate = useIgniterNavigate();
 * navigate.to('/dashboard');
 * navigate.back();
 * ```
 */
export function useIgniterNavigate() {
  const navigate = useNavigate();

  const to = useCallback(
    (opts: NavigateOptions & { to: string; params?: Record<string, string>; search?: Record<string, any> }) => {
      navigate({ to: opts.to, params: opts.params, search: opts.search } as any);
    },
    [navigate]
  );

  const back = useCallback(() => {
    window.history.back();
  }, []);

  const forward = useCallback(() => {
    window.history.forward();
  }, []);

  const refresh = useCallback(() => {
    navigate({} as any);
  }, [navigate]);

  const replace = useCallback(
    (opts: NavigateOptions & { to: string; params?: Record<string, string> }) => {
      navigate({ to: opts.to, params: opts.params, replace: true } as any);
    },
    [navigate]
  );

  return { to, back, forward, refresh, replace };
}
