# Changelog

All notable changes to this package will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.0 — 2026-07-20

Major release: React client rewrite, response adapters, schema fidelity, and production type/test gates.

### Added

- **Response adapters** via `.withAdapter()`:
  - Default identity adapter keeps wire bodies unchanged.
  - `IgniterCallerCoreAdapter.create()` (`@igniter-js/caller/adapters`) unwraps Igniter.js `{ data, error }` envelopes into typed `result.data` and domain/framework `result.error.code`.
- **Schema endpoint fields:** `body`, `query`, `headers`, and `meta` on OpenAPI-style schema maps; `.query()` on the request builder; URL path/query split; `validateQuery`; auto-`FormData` for `z.file()`; `OPTIONS` method; endpoint `meta` defaults (e.g. `staleTime` for React queries).
- **Discriminated execute envelopes** with typed success/error narrowing (`ok` / `data` / `error`).
- **React client (`@igniter-js/caller/client`) v2:**
  - Single-caller `IgniterCallerProvider` + `useIgniterCaller<TCaller, TSession>()`.
  - Reduce API from schema `tags` + `operationId` (`api.users.list.useQuery()`), with path fallback (`api.get('/x').useQuery()`).
  - Typed **session** (`resolve` + `strategy` + optional Standard Schema), **request** overlay (`api.request.set`), and **`api.reset({ scope })`**.
  - `api.useSession()` for session observation (`data` / `error` / `isLoading` / `set` / `refresh` / `clear`).
  - Discriminated Provider `onEvent` plus shortcuts (`onQueryError`, `onSessionError`, …).
  - Cache correctness: dedupe, GC, abort, race safety, structural sharing, suspense, optimistic mutations, `select` / `prefetch` / `keepPreviousData`, optional multi-tab persistence.
- **`getAdapter()`** on `IgniterCallerManager` and **`InferCallerAdapter`** so React hooks mirror `execute()` unwrap/error typing when using `IgniterCallerCoreAdapter`.
- **Production test gate:** `npm test` runs Vitest (including RTL/jsdom hook specs) then `tsc --noEmit` so `expectTypeOf` suites are enforced.

### Changed

- React Provider is **single-caller** only (`caller` prop); multi-caller `callers` map removed.
- Provider auth/transport configuration is **`session`** (not `config` / `context` / `contextOptions`).
- Client surface uses **`session` / `request` / `reset({ scope })` / `useSession`** instead of `config` / `invalidateAll` / `clear` / `refreshContext`.
- Mutation hook renamed: **`useMutate` → `useMutation`**.
- Builder `.build()` returns `IgniterCallerManager` directly (no `DeepPrettify` / `Prettify` wrappers) so adapter identity and hook inference stay intact.
- Package version bumped to **0.2.0**; docs (`README.md`, `AGENTS.md`) aligned with the Session + Events + adapter APIs.

### Breaking

- `@igniter-js/caller/client`: remove multi-caller Provider map; remove Provider `config` / `context` / `contextOptions`; remove client `config` / `invalidateAll` / `clear` / `refreshContext`; rename `useMutate` → `useMutation`; `useIgniterCaller` now takes a second generic for session typing.
- Call sites that wrapped or depended on `Prettify`/`DeepPrettify` inference from caller should use the manager/adapter types directly.

### Migration (React client)

```tsx
// Before
<IgniterCallerProvider callers={{ api }} config={…} context={…} />
const api = useIgniterCaller();
api.invalidateAll();
api.users.create.useMutate();

// After
<IgniterCallerProvider
  caller={apiManager}
  session={{ strategy: 'ttl', resolve: async () => ({ … }) }}
  onEvent={(e) => { /* … */ }}
/>
const api = useIgniterCaller<AppCaller, AppSession>();
api.reset({ scope: 'cache' });
api.users.create.useMutation();
```

For Igniter.js backends, pair schemas with the core adapter so hooks and `execute()` share unwrapped `data` / typed errors:

```ts
IgniterCaller.create()
  .withSchemas(schemas)
  .withAdapter(IgniterCallerCoreAdapter.create())
  .build();
```

## 0.1.3

### Added

- Telemetry integration via `@igniter-js/telemetry` with a dedicated subpath export.
- Mock store adapter in `@igniter-js/caller/adapters` for testing.
- Expanded test coverage for core, builders, adapters, and utils.

### Changed

- Standardized builders/core structure and public entrypoint pattern.
- Updated documentation to match the current API and telemetry events.

## 0.1.1

### New Features

- **URL in HTTP methods** - All HTTP methods (`get`, `post`, `put`, `patch`, `delete`, `head`) now accept URL directly:
  ```ts
  // Before
  api.get().url('/users').execute()
  
  // After
  api.get('/users').execute()
  ```

- **axios-style requests** - New `.request()` method for object-based API:
  ```ts
  const result = await api.request({
    method: 'POST',
    url: '/users',
    body: { name: 'John' },
    timeout: 5000,
  })
  ```

- **Auto content-type detection** - Response is automatically parsed based on `Content-Type` header:
  - `application/json` → JSON object
  - `text/xml`, `text/csv`, `text/html`, `text/plain` → Text
  - `image/*`, `audio/*`, `video/*`, `application/pdf` → Blob
  - `application/octet-stream` → Blob

- **GET body → query params** - Body in GET/HEAD requests is automatically converted to query parameters:
  ```ts
  api.get('/search').body({ q: 'test' }).execute()
  // → GET /search?q=test
  ```

- **Response includes status and headers** - API response now includes HTTP status and headers:
  ```ts
  const result = await api.get('/users').execute()
  console.log(result.status)  // 200
  console.log(result.headers?.get('x-request-id'))
  ```

- **HEAD method** - Added `.head()` method for HEAD requests.

### Improvements

- `responseType()` now serves primarily for TypeScript typing. Schema validation only runs for validatable content types (JSON, XML, CSV).
- `.method()` is no longer available when using specific HTTP methods (`get`, `post`, etc.) to prevent confusion.
- Better type inference for schema maps with new utility types.

### Deprecated

- `getFile()` is deprecated. Use `.responseType<Blob>().execute()` or `.responseType<File>().execute()` instead. Content-type detection is automatic.

## 0.1.0

- Initial release of `@igniter-js/caller`.
- Type-safe HTTP client built on `fetch`.
- Fluent builder API (`IgniterCaller.create()` + request builder).
- Request/response interceptors.
- Retry support with linear/exponential backoff.
- In-memory caching with optional store adapter.
- Schema validation via `StandardSchemaV1` (and optional Zod `responseType`).
- Global response events for observability.
