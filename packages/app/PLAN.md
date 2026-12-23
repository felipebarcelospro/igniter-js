# PLAN: @igniter-js/app — Initial Release

> **Plan ID:** PLN-2026-07-13-APP-INITIAL
> **Status:** ✅ Complete — All phases delivered
> **Created:** 2026-07-13
> **Target:** `@igniter-js/app@0.1.0`
> **Type:** New Package

---

## Context

Prototype abstraction layer over **TanStack Router** for building type-safe React applications. Includes:

- `IgniterApp` — application builder (context, stores, triggers, middleware)
- `IgniterRouter`, `IgniterLayout`, `IgniterPage` — route tree orchestration
- `IgniterState` — reactive state with namespaces, persistence, broadcast
- `IgniterTrigger` / `IgniterTriggerGroup` — command palette system
- `useForm` — form abstraction with react-hook-form + zod
- `IgniterResponse` — redirect/notFound helpers

Code currently lives flat in `packages/app-router/src/`. Goal: transform into a proper Igniter.js package.

---

## Objective

Ship `@igniter-js/app@0.1.0` — type-safe React application shell (routing, state, commands, forms, SEO) on top of TanStack Router.

---

## Non-Goals (Out of Scope)

- CLI integration
- Plugin execution (only interface defined)
- Telemetry integration
- Unification with `@igniter-js/store`
- Bundle optimization
- SSR beyond TanStack Router defaults

---

## Specifications

### Package Identity

| Field | Value |
|---|---|
| Name | `@igniter-js/app` |
| Version | `0.1.0` |
| Description | Type-safe React application shell — routing, state, commands, and forms |
| License | MIT |
| Type | Client-side React |

### Dependencies

#### `dependencies`
| Package | Version | Reason |
|---|---|---|
| `lodash.isequal` | `^4.5.0` | Deep equality (replaces `ai` SDK) |

#### `peerDependencies` (required)
| Package | Version | Reason |
|---|---|---|
| `@tanstack/react-router` | `^1.x` | Core routing framework — consumer must install and configure |
| `react` | `^19.0.0` | React 19 only |
| `react-dom` | `^19.0.0` | React DOM 19 only |
| `zod` | `^4.x` | Schema validation (v4 latest: 4.4.3) |

#### `peerDependencies` (optional)
| Package | Version | Used By |
|---|---|---|
| `react-hook-form` | `^7.81.0` | `useForm` |
| `@hookform/resolvers` | `^5.4.0` | `useForm` zod resolver |
| `@igniter-js/core` | `>=0.3.40` | `useIgniterQueryClient` (latest published) |

#### `devDependencies`
| Package | Version |
|---|---|
| `@igniter-js/typescript-config` | `*` |
| `@tanstack/react-router` | `^1.x` |
| `@types/react` | `^19.x` |
| `@types/react-dom` | `^19.x` |
| `react` | `^19.x` |
| `react-dom` | `^19.x` |
| `zod` | `^4.x` |
| `typescript` | `^5.6.3` |
| `tsup` | `^8.3.5` |
| `vitest` | `^2.x` |
| `@testing-library/react` | `^16.x` |

### Subpath Exports

```
@igniter-js/app           → Core barrel
@igniter-js/app/state     → IgniterState, builder, registry
@igniter-js/app/trigger   → IgniterTrigger, IgniterTriggerGroup
@igniter-js/app/form      → useForm + types
```

### File Structure

> **Convention:** Every feature lives in its own sub-folder. No loose files at domain root except `index.ts`. Tests co-located (`foo.ts` + `foo.test.ts`). Interfaces and helpers scoped to their feature.

```
packages/app/
├── src/
│   ├── index.ts
│   │
│   ├── app/                              # Domain: Application Builder
│   │   ├── index.ts
│   │   ├── core/
│   │   │   ├── app.ts                    # IgniterApp class
│   │   │   ├── app.test.ts
│   │   │   └── app.interfaces.ts         # IIgniterAppBuilder, IgniterAppConfig, IgniterAppBuilt
│   │   ├── error-boundary/
│   │   │   ├── error-boundary.tsx        # <IgniterErrorBoundary>
│   │   │   ├── error-boundary.test.tsx
│   │   │   └── error-boundary.interfaces.ts
│   │   └── helpers/
│   │       └── plugin.ts                 # IgniterAppPlugin interface (future-proof)
│   │
│   ├── router/                           # Domain: Router & Navigation
│   │   ├── index.ts
│   │   ├── core/
│   │   │   ├── router.ts                 # IgniterRouter class
│   │   │   ├── router.test.ts
│   │   │   └── router.interfaces.ts
│   │   ├── layout/
│   │   │   ├── layout.ts                 # IgniterLayout class
│   │   │   ├── layout.test.ts
│   │   │   └── layout.interfaces.ts
│   │   ├── page/
│   │   │   ├── page.ts                   # IgniterPage class
│   │   │   ├── page.test.ts
│   │   │   ├── page.interfaces.ts        # RouteContextAPI, etc.
│   │   │   └── helpers/
│   │   │       └── wrap-component.tsx    # Internal page component wrapper
│   │   ├── middleware/
│   │   │   ├── middleware.ts             # IgniterMiddleware class
│   │   │   ├── middleware.test.ts
│   │   │   └── middleware.interfaces.ts
│   │   ├── response/
│   │   │   ├── response.ts               # IgniterResponse class
│   │   │   └── response.test.ts
│   │   ├── link/
│   │   │   ├── link.tsx                  # <IgniterLink> component
│   │   │   ├── link.test.tsx
│   │   │   └── link.interfaces.ts
│   │   └── navigate/
│   │       ├── use-navigate.ts           # useIgniterNavigate hook
│   │       └── use-navigate.test.ts
│   │
│   ├── state/                            # Domain: Reactive State
│   │   ├── index.ts
│   │   ├── core/
│   │   │   ├── state.ts                  # IgniterState class
│   │   │   ├── state.test.ts
│   │   │   └── state.interfaces.ts       # IgniterStateConfig, Interfaces
│   │   ├── builder/
│   │   │   ├── builder.ts                # IgniterStateBuilder class
│   │   │   └── builder.test.ts
│   │   ├── registry/
│   │   │   ├── registry.ts               # createRegistryHelper, Registry types
│   │   │   └── registry.test.ts
│   │   └── helpers/
│   │       ├── serialize.ts              # serializePlainValue, cloneState
│   │       ├── merge.ts                  # mergeState, isPlainObject
│   │       └── namespace.ts              # Namespace resolution, scoped keys
│   │
│   ├── trigger/                          # Domain: Command Palette
│   │   ├── index.ts
│   │   ├── core/
│   │   │   ├── trigger.ts                # IgniterTrigger class
│   │   │   ├── trigger.test.ts
│   │   │   └── trigger.interfaces.ts     # IgniterTriggerDef, IgniterTriggerAPI, etc.
│   │   ├── group/
│   │   │   ├── group.ts                  # IgniterTriggerGroup class
│   │   │   └── group.test.ts
│   │   └── helpers/
│   │       └── keybind.ts                # Keyboard shortcut parser
│   │
│   ├── form/                             # Domain: Form Abstraction
│   │   ├── index.ts
│   │   ├── core/
│   │   │   ├── use-form.ts              # useForm hook
│   │   │   ├── use-form.test.ts
│   │   │   └── form.interfaces.ts        # IgniterUseFormOptions, IgniterFormReturn, MutationPath
│   │   └── helpers/
│   │       ├── execute-mutation.ts       # Mutation execution logic
│   │       └── sync-values.ts            # External value sync + onChange debounce
│   │
│   └── shared/                           # Cross-domain utilities
│       ├── index.ts
│       ├── types.ts                      # DefaultContext, shared generics
│       └── head/
│           ├── head.ts                   # withHead / updateMetaTags
│           └── head.test.ts
│
├── PLAN.md
├── package.json
├── tsconfig.json
├── tsup.config.ts
├── vitest.config.ts
├── AGENTS.md
├── README.md
└── CHANGELOG.md
```

---

## Tasks

### Phase 1 — Foundation (Package Setup & Code Migration)

---

#### Task 1.1: Create package infrastructure

**Touchpoints:** `package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `CHANGELOG.md`, directory rename

**Subtasks:**
- [ ] 1.1.1 Rename `packages/app-router` → `packages/app`
- [ ] 1.1.2 Create `package.json`
  - Name: `@igniter-js/app`, version: `0.1.0`
  - Exports: `.` → `dist/index`, `./state` → `dist/state/index`, `./trigger` → `dist/trigger/index`, `./form` → `dist/form/index`
  - Dependencies, peerDependencies, devDependencies per spec
  - Scripts: `build`, `dev`, `test`, `typecheck`, `lint`, `clean`
  - `files: ["dist", "README.md", "CHANGELOG.md", "AGENTS.md"]`
  - `publishConfig: { "access": "public" }`
- [ ] 1.1.3 Create `tsconfig.json` extending `@igniter-js/typescript-config/base.json`
  - `jsx: "react-jsx"`, `lib: ["ES2020", "DOM", "DOM.Iterable"]`
  - `paths: { "@/*": ["./src/*"] }`
- [ ] 1.1.4 Create `tsup.config.ts`
  - Entry 1: `src/index.ts` → `dist/` (CJS + ESM, externalize all peer deps)
  - Entry 2: `src/state/index.ts` → `dist/state/`
  - Entry 3: `src/trigger/index.ts` → `dist/trigger/`
  - Entry 4: `src/form/index.ts` → `dist/form/`
  - All: `format: ["cjs", "esm"]`, `dts: false`, `clean: true`, `treeshake: true`
- [ ] 1.1.5 Create `vitest.config.ts` — jsdom, path alias `@/` → `src/`
- [ ] 1.1.6 Create `CHANGELOG.md` with `0.1.0` entry

**Acceptance Criteria:**
- `npm install` succeeds
- `npx tsc --noEmit` passes
- `npx vitest run` finds and runs tests
- `npm run build` generates `dist/` with all 4 subpaths

---

#### Task 1.2: Create directory structure and migrate files

**Touchpoints:** All `src/**/*.ts`, `src/**/*.tsx`

**Subtasks:**
- [ ] 1.2.1 Create all directories per file structure spec
- [ ] 1.2.2 Migrate + split `app.tsx`:
  - `IgniterApp` class → `src/app/core/app.ts`
  - Interfaces → `src/app/core/app.interfaces.ts`
  - Test scaffolding → `src/app/core/app.test.ts`
- [ ] 1.2.3 Migrate + split `router.ts`:
  - `IgniterRouter` class → `src/router/core/router.ts`
  - Interfaces → `src/router/core/router.interfaces.ts`
  - Test scaffolding → `src/router/core/router.test.ts`
- [ ] 1.2.4 Migrate + split `layout.ts`:
  - Class → `src/router/layout/layout.ts`
  - Interfaces → `src/router/layout/layout.interfaces.ts`
  - Test scaffolding → `src/router/layout/layout.test.ts`
- [ ] 1.2.5 Migrate + split `page.ts`:
  - Class → `src/router/page/page.ts`
  - Interfaces → `src/router/page/page.interfaces.ts`
  - Internal wrapper → `src/router/page/helpers/wrap-component.tsx`
  - Test scaffolding → `src/router/page/page.test.ts`
- [ ] 1.2.6 Migrate + split `middleware.ts`:
  - Class → `src/router/middleware/middleware.ts`
  - Interfaces → `src/router/middleware/middleware.interfaces.ts`
  - Test scaffolding → `src/router/middleware/middleware.test.ts`
- [ ] 1.2.7 Migrate `response.ts` → `src/router/response/response.ts` + test
- [ ] 1.2.8 Migrate + rename `store.ts` → `state/` domain:
  - `IgniterStoreBuilt` → `IgniterState` → `src/state/core/state.ts`
  - `IgniterStoreBuilder` → `IgniterStateBuilder` → `src/state/builder/builder.ts`
  - Registry → `src/state/registry/registry.ts`
  - Interfaces → `src/state/core/state.interfaces.ts`
  - Helpers → `src/state/helpers/serialize.ts`, `merge.ts`, `namespace.ts`
  - Existing test → `src/state/core/state.test.ts`
  - Builder test → `src/state/builder/builder.test.ts`
  - Registry test → `src/state/registry/registry.test.ts`
- [ ] 1.2.9 Migrate + split `trigger.ts`:
  - `IgniterTrigger` → `src/trigger/core/trigger.ts`
  - `IgniterTriggerGroup` → `src/trigger/group/group.ts`
  - Interfaces → `src/trigger/core/trigger.interfaces.ts`
  - Keybind helper → `src/trigger/helpers/keybind.ts`
  - Tests → `src/trigger/core/trigger.test.ts`, `src/trigger/group/group.test.ts`
- [ ] 1.2.10 Extract `useForm` from `app.ts`:
  - Hook → `src/form/core/use-form.ts`
  - Interfaces → `src/form/core/form.interfaces.ts`
  - Helpers → `src/form/helpers/execute-mutation.ts`, `sync-values.ts`
  - Test → `src/form/core/use-form.test.ts`
- [ ] 1.2.11 Move shared types (`DefaultContext`, etc.) → `src/shared/types.ts`
- [ ] 1.2.12 Create all domain `index.ts` barrel files
- [ ] 1.2.13 Create root `src/index.ts` re-exporting from all domains
- [ ] 1.2.14 Delete old flat files from `src/` (after migration verified)

**Acceptance Criteria:**
- No loose `.ts`/`.tsx` files at domain root (only `index.ts`)
- Every feature has its own sub-folder with `*.ts`, `*.test.ts`, `*.interfaces.ts`
- All imports resolve correctly across new paths
- `npx tsc --noEmit` passes
- Existing test still passes in new location

---

### Phase 2 — Code Fixes & Improvements

---

#### Task 2.1: Remove broken external imports

**Touchpoints:** `src/app/core/app.ts`, `src/form/core/form.interfaces.ts`, `src/trigger/core/trigger.interfaces.ts`

**Subtasks:**
- [ ] 2.1.1 Remove `import { AppRouterType } from "@/igniter.router"` references
  - `useIgniterQueryClient` now accepts generic `<TRouter>` parameter
  - `useForm` MutationPath inference uses `TClient` only (no router dependency)
- [ ] 2.1.2 Replace `import { isDeepEqualData } from "ai"` with `import isEqual from "lodash.isequal"` in `src/form/helpers/sync-values.ts`
- [ ] 2.1.3 Replace `keyof typeof icons` (lucide-react) with `string` in `IgniterTriggerDef.icon`

**Acceptance Criteria:**
- No imports from `@/igniter.router`, `ai`, or `lucide-react`
- `useIgniterQueryClient<TRouter>()` compiles with generic
- Deep equality works with lodash

---

#### Task 2.2: Remove dead code and complete renaming

**Touchpoints:** `src/app/core/app.ts`, all `src/state/**` files

**Subtasks:**
- [ ] 2.2.1 Remove duplicate `commands` property from `IgniterApp.build()` (keep only `triggers`)
- [ ] 2.2.2 Ensure all `IgniterStore*` → `IgniterState*` renames are complete:
  - Classes: `IgniterStoreBuilt` → `IgniterState`, `IgniterStoreBuilder` → `IgniterStateBuilder`
  - Types: `IgniterStoresMap` → `IgniterStatesMap`, `IgniterStoresCollection` → `IgniterStatesCollection`, `IgniterStoreConfig` → `IgniterStateConfig`
  - Contexts: `StoreFactoryContext` → `StateFactoryContext`, etc.
  - Functions: `cloneStoreState` → `cloneState`, `mergeStoreState` → `mergeState`
- [ ] 2.2.3 Update all domain barrels to export new names

**Acceptance Criteria:**
- `grep "IgniterStore" src/` returns zero results (except historical comments)
- `IgniterApp.build()` has single `triggers` property
- All tests pass with new names

---

### Phase 3 — New Features

---

#### Task 3.1: Implement `<IgniterLink>` component

**Touchpoints:** `src/router/link/`

**Subtasks:**
- [ ] 3.1.1 Create `link.tsx` wrapping TanStack Router's `<Link>`
- [ ] 3.1.2 Create `link.interfaces.ts` with `IgniterLinkProps`
- [ ] 3.1.3 Support all TanStack `<Link>` props: `to`, `params`, `search`, `hash`, `state`, `preload`, `preloadDelay`, `activeProps`, `inactiveProps`, `className`, `style`, `children`
- [ ] 3.1.4 Create `link.test.tsx` — render + click navigation + active class
- [ ] 3.1.5 Export from `src/router/link/` barrel and `src/router/index.ts`

**Acceptance Criteria:**
- `<IgniterLink to="/workspace/$id" params={{ id: "123" }}>Dashboard</IgniterLink>` renders and navigates
- Active/inactive styling works
- Preloading triggers on hover (default)

---

#### Task 3.2: Implement `useIgniterNavigate` hook

**Touchpoints:** `src/router/navigate/`

**Subtasks:**
- [ ] 3.2.1 Create `use-navigate.ts` wrapping TanStack Router's `useNavigate()`
- [ ] 3.2.2 Provide: `to(path, options)`, `back()`, `forward()`, `refresh()`, `replace(path, options)`
- [ ] 3.2.3 Create `use-navigate.test.ts`
- [ ] 3.2.4 Export from `src/router/navigate/` and `src/router/index.ts`

**Acceptance Criteria:**
- `navigate.to("/dashboard")` triggers navigation
- `navigate.back()` goes to previous route
- `navigate.refresh()` re-runs current route loader

---

#### Task 3.3: Implement `<IgniterErrorBoundary>` component

**Touchpoints:** `src/app/error-boundary/`

**Subtasks:**
- [ ] 3.3.1 Create `error-boundary.tsx` — React class component error boundary
- [ ] 3.3.2 Create `error-boundary.interfaces.ts`:
  - `fallback: (error: Error, reset: () => void) => React.ReactNode`
  - `onError?: (error: Error, errorInfo: React.ErrorInfo) => void`
  - `children: React.ReactNode`
- [ ] 3.3.3 Create `error-boundary.test.tsx` — throw + catch + reset
- [ ] 3.3.4 Export from `src/app/error-boundary/` and `src/app/index.ts`

**Acceptance Criteria:**
- Throwing inside children renders fallback
- Reset button re-renders children
- `onError` callback fires with error info

---

#### Task 3.4: Implement `withHead()` — metadata/SEO

**Touchpoints:** `src/shared/head/`, `src/router/page/`

**Subtasks:**
- [ ] 3.4.1 Create `src/shared/head/head.ts`:
  - `IgniterHeadConfig` type: `{ title?, description?, ogImage?, ogType?, twitterCard? }`
  - `updateHead(config)` — sets `document.title` + meta tags
  - `restoreHead(previous)` — restores on unmount
- [ ] 3.4.2 Create `src/shared/head/head.test.ts`
- [ ] 3.4.3 Update `IgniterPage`:
  - Replace `withMetadata()` → `withHead(config: IgniterHeadConfig)`
  - Call `updateHead()` in component wrapper on mount
  - Restore on unmount
- [ ] 3.4.4 Add `withHead()` to `IgniterApp` for global defaults

**Acceptance Criteria:**
- Page with `withHead({ title: "About" })` sets `document.title` and meta
- Navigating away restores previous head state
- Global `withHead` on app serves as default

---

#### Task 3.5: Prepare plugin infrastructure

**Touchpoints:** `src/app/helpers/plugin.ts`, `src/app/core/app.ts`

**Subtasks:**
- [ ] 3.5.1 Create `src/app/helpers/plugin.ts`:
  ```typescript
  export interface IgniterAppPlugin<TClient, TContext, TStores> {
    name: string;
    install(app: IgniterAppBuilt<TClient, TContext, TStores>): void | Promise<void>;
  }
  ```
- [ ] 3.5.2 Add `withPlugin(plugin)` to `IIgniterAppBuilder` — stores reference
- [ ] 3.5.3 After `build()`, iterate plugins and call `install(app)` on each
- [ ] 3.5.4 Document in AGENTS.md as future feature

**Acceptance Criteria:**
- `IgniterAppPlugin` interface exported
- `.withPlugin()` stores plugin
- Plugin `install()` called after `build()`
- No runtime errors with zero plugins

---

### Phase 4 — Testing

---

#### Task 4.1: Core domain unit tests

**Touchpoints:** All `*.test.ts` / `*.test.tsx` files

**Subtests by domain:**
- [ ] 4.1.1 `app/core/app.test.ts` — `IgniterApp.create().withClient().withContext().build()` produces valid structure
- [ ] 4.1.2 `router/core/router.test.ts` — `IgniterRouter.create(app).addRoute(page).build()` creates TanStack Router instance
- [ ] 4.1.3 `router/layout/layout.test.ts` — layout builder chain
- [ ] 4.1.4 `router/page/page.test.ts` — page builder: `.withQuery().withLoader().withComponent().build()`
- [ ] 4.1.5 `router/middleware/middleware.test.ts` — `.withOptions().withLoader().build()`
- [ ] 4.1.6 `router/response/response.test.ts` — `redirect()` and `notFound()` throw expected
- [ ] 4.1.7 `state/core/state.test.ts` — namespace isolation, persistence, broadcast
- [ ] 4.1.8 `state/builder/builder.test.ts` — builder immutability pattern
- [ ] 4.1.9 `state/registry/registry.test.ts` — CRUD operations
- [ ] 4.1.10 `trigger/core/trigger.test.ts` — group creation, trigger registration, list/dispatch/use
- [ ] 4.1.11 `trigger/group/group.test.ts` — group builder with order, metadata, triggers
- [ ] 4.1.12 `form/core/use-form.test.ts` — submit, onChange mode, navigation blocking

**Acceptance Criteria:**
- All test files have >80% coverage on their domain
- Tests run in vitest + jsdom
- No tests depend on unmocked browser APIs

---

#### Task 4.2: Component & integration tests

**Touchpoints:** `link/`, `navigate/`, `error-boundary/`, `head/`

- [ ] 4.2.1 `router/link/link.test.tsx` — render, active class, click navigation
- [ ] 4.2.2 `router/navigate/use-navigate.test.ts` — `navigate.to()`, `back()`, `refresh()`
- [ ] 4.2.3 `app/error-boundary/error-boundary.test.tsx` — error capture + reset
- [ ] 4.2.4 `shared/head/head.test.ts` — `updateHead()` sets title + meta

**Acceptance Criteria:**
- Component tests use `@testing-library/react`
- Navigation tests use a test router instance
- Error boundary tests throw and recover

---

### Phase 5 — Documentation

---

#### Task 5.1: Create AGENTS.md

**Touchpoints:** `AGENTS.md`

**Structure (following `@igniter-js/core/AGENTS.md`):**

- [ ] 5.1.1 **MAINTAINER section:**
  - Scope, language, ground rules
  - Package vision and context
  - File system topology (full directory map)
  - Architecture deep-dive: App → Router → Route Tree → TanStack data flow
  - Operational flow mappings: each builder's lifecycle, state hydration, trigger dispatch
  - State & immutability guidelines
  - Dependency and type graph
  - Maintenance checklist
- [ ] 5.1.2 **CONSUMER section:**
  - Distribution anatomy (subpath exports)
  - Quick start: `IgniterApp.create().withClient().withContext().build()`
  - Common patterns: layout routes, middleware composition, state namespaces, triggers, forms
  - Best practices vs anti-patterns
- [ ] 5.1.3 **TECHNICAL REFERENCE section:**
  - Exhaustive API reference for all public exports
  - Error handling guide
  - Testing guidance

---

#### Task 5.2: Create README.md

**Touchpoints:** `README.md`

- [ ] 5.2.1 Package description + badges
- [ ] 5.2.2 Installation (`npm install @igniter-js/app @tanstack/react-router`)
- [ ] 5.2.3 Quick start (minimal app with one page — 20 lines)
- [ ] 5.2.4 Feature overview: routing, state, triggers, forms
- [ ] 5.2.5 Link to docs site

---

## Rollback Strategy

New package — rollback is `rm -rf packages/app/`. No downstream dependencies exist yet.

---

## Definition of Done

- [ ] All Phase 1-5 tasks complete
- [ ] `npm run build` succeeds (tsup → `dist/` with 4 subpaths)
- [ ] `npm run typecheck` passes (zero errors)
- [ ] `npm run test` passes (all test suites green)
- [ ] `AGENTS.md` complete per Igniter.js standards
- [ ] `README.md` published-ready
- [ ] No imports from `@/igniter.router`, `ai`, `lucide-react`
- [ ] No dead code (duplicate `commands`)
- [ ] All `IgniterStore*` → `IgniterState*`
- [ ] `IgniterAppPlugin` interface exported

---

## Resources

| Type | Path | Description |
|---|---|---|
| Source (prototype) | `packages/app-router/src/` | 11 prototype files |
| Reference package | `packages/core/` | Canonical structure |
| Reference package | `packages/mail/` | Smaller package reference |
| Instructions | `.github/instructions/packages.instructions.md` | Package standards |
| Instructions | `.github/instructions/content.instructions.md` | Documentation standards |
| Config | `@igniter-js/typescript-config/base.json` | Shared TS config |
