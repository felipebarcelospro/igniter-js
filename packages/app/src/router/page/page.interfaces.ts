/**
 * API provided to route components for interacting with route state and data.
 */
export interface RouteContextAPI<TLoaderData, TParams, TSearch> {
  useLoaderData: () => TLoaderData;
  useParams: () => TParams;
  useSearch: () => TSearch;
  refresh: () => void;
}
