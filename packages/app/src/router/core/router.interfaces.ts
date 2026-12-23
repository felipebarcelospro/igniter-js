/** Options for building the IgniterRouter. */
export interface IgniterRouterBuildOptions {
  /**
   * Default error component rendered when a route loader or component throws.
   */
  defaultErrorComponent?: import('@tanstack/react-router').ErrorRouteComponent;
  /**
   * Whether route matching is case-sensitive.
   */
  caseSensitive?: boolean;
  /**
   * Trailing slash behavior. Default: "never".
   */
  trailingSlash?: 'always' | 'never' | 'preserve';
}
