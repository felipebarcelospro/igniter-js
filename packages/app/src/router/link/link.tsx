import React from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';

/**
 * Props for the IgniterLink component.
 * Extends TanStack Router's LinkProps.
 */
export type IgniterLinkProps = LinkProps & {
  children: React.ReactNode;
};

/**
 * Type-safe navigation link component wrapping TanStack Router's Link.
 *
 * @example
 * ```tsx
 * <IgniterLink to="/workspace/$id" params={{ id: "123" }}>
 *   Dashboard
 * </IgniterLink>
 * ```
 */
export function IgniterLink(props: IgniterLinkProps) {
  return <Link {...props} />;
}
