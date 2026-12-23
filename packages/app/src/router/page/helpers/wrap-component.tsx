import React from 'react';
import { useRouter } from '@tanstack/react-router';

interface WrapComponentProps {
  component: any;
  route: any;
  client: any;
}

/**
 * Internal component wrapper to provide route-specific context and helpers.
 */
export function wrapPageComponent({ component, route, client }: WrapComponentProps): React.ReactNode {
  const router = useRouter();

  return component({
    route: route as any,
    client,
  });
}
