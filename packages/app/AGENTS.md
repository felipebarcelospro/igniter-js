

### 8. Quick Start — Step-by-Step Guide

This guide scaffolds a full feature following the [Recommended Project Structure](#recommended-project-structure). Every step shows the exact file path.

---

**Step 1 — Create feature state:** `src/features/task/presentation/states/task.state.ts`

```typescript
import { IgniterState } from '@igniter-js/app';

export const TaskState = IgniterState.create('task')
  .withState({ items: [] as { id: string; title: string; done: boolean }[] })
  .addAction('add', (ctx) => (title: string) => {
    ctx.state.set((s) => ({
      items: [...s.items, { id: crypto.randomUUID(), title, done: false }],
    }));
  })
  .addAction('toggle', (ctx) => (id: string) => {
    ctx.state.set((s) => ({
      items: s.items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)),
    }));
  })
  .withPersistence({ enabled: true })
  .build();
```

**Step 2 — Wire all states:** `src/igniter/states.tsx`

```typescript
import { IgniterState } from '@igniter-js/app';
import { TaskState } from '@/features/task/presentation/states/task.state';

export const AppStates = IgniterState.router({
  prefix: 'myapp',
  stores: { task: TaskState },
});
```

**Step 3 — Create feature triggers:** `src/features/task/presentation/triggers/task.trigger.ts`

```typescript
import { IgniterTriggerGroup } from '@igniter-js/app';
import { z } from 'zod';

export const TaskTriggerGroup = IgniterTriggerGroup.create('task')
  .addTrigger({
    id: 'task-create',
    label: 'Create Task',
    keybind: 'mod+n',
    schema: z.object({ title: z.string().min(1) }),
    handler: async ({ input, stores }) => {
      stores.task.actions.add(input.title);
    },
  })
  .build();
```

**Step 4 — Wire all triggers:** `src/igniter/triggers.tsx`

```typescript
import { IgniterTrigger } from '@igniter-js/app';
import { TaskTriggerGroup } from '@/features/task/presentation/triggers/task.trigger';

export const AppTriggers = IgniterTrigger.create()
  .addGroup(TaskTriggerGroup)
  .build();
```

**Step 5 — Create app instance:** `src/app.igniter.tsx`

```typescript
import { IgniterApp } from '@igniter-js/app';
import { AppStates } from '@/igniter/states';
import { AppTriggers } from '@/igniter/triggers';
import { client } from '@/lib/client';

export const app = IgniterApp.create()
  .withClient(client)
  .withStores(AppStates)
  .withTriggers(AppTriggers)
  .withContext(async ({ client, stores }) => {
    await stores.task.init();
    return { user: await client.auth.me.query() };
  })
  .build();
```

**Step 6 — Create first page:** `src/features/task/presentation/pages/home/page.tsx`

```typescript
import { app } from '@/app.igniter';

export const TaskListPage = app.page('/')
  .withMetadata({ title: 'Tasks', description: 'Manage your tasks' })
  .withComponent(() => {
    const items = app.stores.task.useState((s) => s.items);
    const { add, toggle } = app.stores.task.useActions();

    return (
      <div>
        <h1>Tasks ({items.length})</h1>
        <button onClick={() => add('New Task')}>Add</button>
        {items.map((item) => (
          <div key={item.id} onClick={() => toggle(item.id)}>
            {item.done ? '✅' : '⬜'} {item.title}
          </div>
        ))}
      </div>
    );
  })
  .build();
```

**Step 7 — Create router:** `src/igniter/pages.tsx`

```typescript
import { IgniterRouter } from '@igniter-js/app';
import { app } from '@/app.igniter';
import { TaskListPage } from '@/features/task/presentation/pages/home/page';

export const router = IgniterRouter.create(app).addRoute(TaskListPage).build();
```

**Step 8 — Render root component:** `src/main.tsx`

```typescript
import { IgniterRouterProvider } from '@igniter-js/app';
import { router } from '@/igniter/pages';

export function App() {
  return <IgniterRouterProvider router={router} />;
}
```

#### File Map Summary

| File | Exports | Purpose |
|---|---|---|
| `src/features/{f}/presentation/states/{f}.state.ts` | `XState` | Feature state + actions |
| `src/igniter/states.tsx` | `AppStates` | Wire all states via `IgniterState.router()` |
| `src/features/{f}/presentation/triggers/{f}.trigger.ts` | `XTriggerGroup` | Feature trigger group |
| `src/igniter/triggers.tsx` | `AppTriggers` | Wire all triggers via `IgniterTrigger.create()` |
| `src/app.igniter.tsx` | `app` | `IgniterApp` with client, states, triggers, context |
| `src/igniter/pages.tsx` | `router` | `IgniterRouter` with all routes |
| `src/main.tsx` | `App` | `<IgniterRouterProvider router={router} />` |

---

### 9. Real-World Use Case Library

Each case follows the recommended structure and shows exact file paths.

#### Case A: Task CRUD with Loader

**Files:** `src/features/task/presentation/states/task.state.ts`, `src/features/task/presentation/pages/home/page.tsx`, `src/features/task/presentation/pages/$id/page.tsx`

```typescript
// src/features/task/presentation/states/task.state.ts
import { IgniterState } from '@igniter-js/app';

export const TaskState = IgniterState.create('task')
  .withState({ items: [] as { id: string; title: string; done: boolean }[] })
  .addAction('setItems', (ctx) => (items: typeof TaskState extends IgniterState<infer S, any> ? S['items'] : never) => {
    ctx.state.set({ items });
  })
  .withPersistence({ enabled: true })
  .build();

// src/features/task/presentation/pages/home/page.tsx — list page
import { app } from '@/app.igniter';

export const TaskListPage = app.page('/')
  .withMetadata({ title: 'Tasks' })
  .withLoader(async ({ client }) => {
    const tasks = await client.tasks.list.query();
    return { tasks };
  })
  .withComponent(({ route }) => {
    const { tasks } = route.useLoaderData();
    const items = app.stores.task.useState((s) => s.items);
    return (
      <div>
        {tasks.map((t) => (
          <IgniterLink key={t.id} to="/task/$id" params={{ id: t.id }}>
            {t.title}
          </IgniterLink>
        ))}
      </div>
    );
  })
  .build();

// src/features/task/presentation/pages/$id/page.tsx — detail page
export const TaskDetailPage = app.page('/task/$id')
  .withMetadata({ title: 'Task Detail' })
  .withLoader(async ({ params, client }) => {
    const task = await client.tasks.get.query({ params: { id: params.id } });
    return { task };
  })
  .withComponent(({ route }) => {
    const { task } = route.useLoaderData();
    return <TaskDetail task={task} />;
  })
  .build();
```

#### Case B: SaaS Multi-Tenant Workspace

**Files:** `src/features/workspace/presentation/states/workspace.state.ts`, `src/igniter/states.tsx`

```typescript
// src/features/workspace/presentation/states/workspace.state.ts
import { IgniterState } from '@igniter-js/app';

export const WorkspaceState = IgniterState.create('workspace')
  .withState({ name: '', members: [] as { id: string; name: string }[] })
  .addAction('setName', (ctx) => (name: string) => ctx.state.set({ name }))
  .withNamespace({
    resolver: ({ namespaces }) => namespaces.workspaceId,
    strategy: 'memory-partition',
  })
  .withPersistence({ enabled: true })
  .build();

// src/igniter/states.tsx
export const AppStates = IgniterState.router({
  prefix: 'saas',
  stores: { workspace: WorkspaceState },
});

// src/app.igniter.tsx
const app = IgniterApp.create()
  .withStores(AppStates)
  .withContext(async ({ client, stores }) => {
    const user = await client.auth.me.query();
    await stores.namespace.set({ workspaceId: user.defaultWorkspaceId });
    return { user };
  })
  .build();

// Switching workspace — all state auto-switches
await app.stores.namespace.set({ workspaceId: 'ws-456' });
```

#### Case C: Admin Command Palette

**Files:** `src/features/admin/presentation/triggers/admin.trigger.ts`, `src/igniter/triggers.tsx`

```typescript
// src/features/admin/presentation/triggers/admin.trigger.ts
import { IgniterTriggerGroup } from '@igniter-js/app';
import { z } from 'zod';

export const AdminTriggerGroup = IgniterTriggerGroup.create('admin')
  .withOrder(0)
  .addTrigger({
    id: 'admin-create-user',
    label: 'Create User',
    keybind: 'mod+shift+n',
    schema: z.object({ email: z.string().email(), role: z.enum(['admin', 'user']) }),
    handler: async ({ input, client, stores }) => {
      const result = await client.admin.users.create.mutate({ body: input });
      return result;
    },
  })
  .build();

// src/igniter/triggers.tsx
import { IgniterTrigger } from '@igniter-js/app';
import { AdminTriggerGroup } from '@/features/admin/presentation/triggers/admin.trigger';

export const AppTriggers = IgniterTrigger.create()
  .addGroup(AdminTriggerGroup)
  .build();

// Usage in any component
function CommandBar() {
  const { mutate, data } = app.triggers.use({ trigger: 'admin-create-user' });
}
```

#### Case D: Auth Middleware

**Files:** `src/features/auth/presentation/middlewares/auth.middleware.ts`

```typescript
// src/features/auth/presentation/middlewares/auth.middleware.ts
import { app } from '@/app.igniter';

export const AuthMiddleware = app.middleware()
  .withLoader(async ({ context, response }) => {
    if (!context.user) {
      response.redirect('/login');
      return {};
    }
    return { user: context.user };
  })
  .build();

// Usage in any page
const protectedPage = app.page('/admin')
  .use(AuthMiddleware())
  .withComponent(() => <AdminPanel />)
  .build();
```

#### Case E: E-Commerce Product Page

**Files:** `src/features/product/presentation/pages/$id/page.tsx`

```typescript
// src/features/product/presentation/pages/$id/page.tsx
import { app } from '@/app.igniter';
import { z } from 'zod';

export const ProductPage = app.page('/products/$productId')
  .withMetadata({ title: 'Product' })
  .withQuery(z.object({ variant: z.string().optional() }))
  .withLoader(async ({ params, query, client }) => {
    const [product, reviews] = await Promise.all([
      client.products.get.query({ params: { id: params.productId } }),
      client.reviews.list.query({ params: { productId: params.productId } }),
    ]);
    return { product, reviews, variant: query.variant };
  })
  .withComponent(({ route }) => {
    const { product, reviews, variant } = route.useLoaderData();
    return <ProductDetail product={product} reviews={reviews} variant={variant} />;
  })
  .build();
```

#### Case F: Fintech with Optimistic Updates

**Files:** `src/features/balance/presentation/states/balance.state.ts`, `src/features/transfer/presentation/pages/home/page.tsx`

```typescript
// src/features/balance/presentation/states/balance.state.ts
export const BalanceState = IgniterState.create('balance')
  .withState({ amount: 0, currency: 'BRL' as const })
  .addAction('debit', (ctx) => (amount: number) => {
    ctx.state.set((s) => ({ amount: s.amount - amount }));
  })
  .addAction('credit', (ctx) => (amount: number) => {
    ctx.state.set((s) => ({ amount: s.amount + amount }));
  })
  .withPersistence({ enabled: true, storage: 'sessionstorage' })
  .build();

// src/features/transfer/presentation/pages/home/page.tsx
export const TransferPage = app.page('/transfer')
  .withComponent(() => {
    const balance = app.stores.balance.useState((s) => s.amount);
    const { debit } = app.stores.balance.useActions();

    const form = app.useForm({
      schema: z.object({ amount: z.number().positive(), destination: z.string() }),
      mutation: 'transfers.send',
      onSubmit: async (values) => {
        debit(values.amount); // optimistic
        return { body: values };
      },
      onResponse: ({ error }) => {
        if (error) app.stores.balance.actions.credit(form.getValues().amount); // rollback
      },
    });

    return <TransferForm form={form} balance={balance} />;
  })
  .build();
```

#### Case G: Layout Routes with Sidebar

**Files:** `src/features/shared/presentation/components/layout.component.tsx`, `src/features/dashboard/presentation/pages/home/page.tsx`

```typescript
// src/features/shared/presentation/components/layout.component.tsx
import { app } from '@/app.igniter';
import { IgniterLink } from '@igniter-js/app';

export const DashboardLayout = app.layout()
  .withComponent(() => (
    <div style={{ display: 'flex' }}>
      <nav>
        <IgniterLink to="/dashboard">Home</IgniterLink>
        <IgniterLink to="/dashboard/analytics">Analytics</IgniterLink>
      </nav>
      <main style={{ flex: 1 }}>
        <Outlet />
      </main>
    </div>
  ))
  .build();

// src/features/dashboard/presentation/pages/home/page.tsx
import { DashboardLayout } from '@/features/shared/presentation/components/layout.component';

export const DashboardPage = app.page('/dashboard')
  .withLayout(DashboardLayout)
  .withLoader(async ({ client }) => ({ stats: await client.analytics.get.query() }))
  .withComponent(({ route }) => <Dashboard data={route.useLoaderData().stats} />)
  .build();
```

---

### 10. Domain-Specific Guidance

#### Recommended Project Structure

See the full structure in [Section 2 — FileSystem Topology](#2-filesystem-topology-maintenance). The key convention:

```
src/features/{feature}/presentation/
├── states/{feature}.state.ts       → export const XState
├── triggers/{feature}.trigger.ts   → export const XTriggerGroup
├── middlewares/{name}.middleware.ts → export const XMiddleware
├── pages/$home/page.tsx            → export const XListPage
├── pages/$id/page.tsx              → export const XDetailPage
├── components/{name}.component.tsx  → shared UI components
└── helpers/{name}.helper.ts        → static utility class
```

Registration files (one per app):
- `src/igniter/states.tsx` → `IgniterState.router()` → `AppStates`
- `src/igniter/triggers.tsx` → `IgniterTrigger.create()` → `AppTriggers`
- `src/app.igniter.tsx` → `IgniterApp.create()` → `app`
- `src/igniter/pages.tsx` → `IgniterRouter.create(app)` → `router`

#### High-Performance Routing

- Use `defaultPreload: 'intent'` for preloading on hover
- Set `staleTime` on the root route (default: 60000ms)

#### SEO Optimization

- Use `withMetadata()` on every page for title, description, and OG tags
- Metadata auto-restores on navigation away
- Use `IgniterLink` instead of raw `<a>` tags

---

### 11. Best Practices & Anti-Patterns

| Practice | Why? |
|---|---|
| ✅ Register stores BEFORE context | States must be initialized before context resolution |
| ✅ Use `IgniterRouterProvider` | Keeps TanStack imports out of app code |
| ✅ Use `withMetadata()` for SEO | Auto-cleanup on unmount |
| ✅ Compose middleware with `.use()` | Reusable auth, logging, etc. |
| ✅ Use `IgniterLink` for internal links | Type-safe, preloading support |
| ✅ Follow the file structure convention | Enables feature reuse across projects |
| ❌ Don't fetch in `withComponent` | Use `withLoader` for data fetching |
| ❌ Don't set `document.title` manually | Use `withMetadata` |
| ❌ Don't import `RouterProvider` directly | Use `IgniterRouterProvider` |
| ❌ Don't use state/trigger variables directly in components | Use `app.stores.X` and `app.triggers` |

---

## III. TECHNICAL REFERENCE & RESILIENCE

### 12. Exhaustive API Reference

#### IgniterApp

| Member | Signature | Description |
|---|---|---|
| `create()` | `<TClient, TContext, TStores>(): IIgniterAppBuilder` | Create app builder |
| `withClient(client)` | `<T>(client: T): Builder<T, ...>` | Set API client |
| `withContext(fn)` | `<T>(fn: ContextFn): Builder<..., T, ...>` | Set context resolver |
| `withStores(stores, handler?)` | `<T>(stores: T, handler?): Builder<..., ..., T>` | Register state stores |
| `withTriggers(triggers)` | `<T>(triggers: T): Builder<..., ..., ..., T>` | Register triggers |
| `withLayout(component)` | `(comp: RouteComponent): this` | Set root layout |
| `withNotFoundComponent(comp)` | `(comp: RouteComponent): this` | Set 404 component |
| `build()` | `(): IgniterAppBuilt` | Build app instance |

#### IgniterAppBuilt

| Member | Type | Description |
|---|---|---|
| `rootRoute` | `TRootRoute` | TanStack root route |
| `client` | `TClient` | API client |
| `stores` | `TStores` | State stores with namespace |
| `triggers` | `IgniterTriggerAPI` | Trigger API (list, dispatch, use) |
| `layout()` | `() => IgniterLayout` | Layout builder factory |
| `page(path)` | `(path: string) => IgniterPage` | Page builder factory |
| `middleware()` | `() => IgniterMiddleware` | Middleware builder factory |
| `useContext()` | `() => TContext` | Context access hook |
| `useForm(options)` | `(opts) => IgniterFormReturn` | Form hook |

#### IgniterState (Factory)

| Member | Signature | Description |
|---|---|---|
| `create(name)` | `(name: string) => IgniterStateBuilder` | Create state builder |
| `registry(data?)` | `<T>(data?: Record<string, T>) => IgniterRegistry<T>` | Create registry |
| `router(opts)` | `({ prefix, stores }) => TStores & { namespace }` | Wire stores |

#### IgniterStateInstance

| Member | Type | Description |
|---|---|---|
| `name` | `string` | Store name |
| `state` | `TState` (getter) | Current state snapshot |
| `actions` | `TActions` (getter) | Bound actions |
| `isInitialized` | `boolean` | Whether init() completed |
| `init(prefix?)` | `() => Promise<void>` | Initialize (hydrate) |
| `sync()` | `() => Promise<void>` | Sync namespace |
| `useState()` | `() => TState` | React hook — full state |
| `useState(sel, eq?)` | `<T>(fn, eq?) => T` | React hook — selected |
| `useActions()` | `() => TActions` | React hook — actions |
| `useSubscribe(opts)` | `({ condition?, on }) => void` | Subscribe to changes |

#### IgniterRouter

| Member | Signature |
|---|---|
| `create(app)` | `(app: IgniterAppBuilt) => IgniterRouter` |
| `addRoute(route)` | `<T>(route: T) => Builder` |
| `build(opts?)` | `(opts?: { defaultErrorComponent? }) => Router` |

#### IgniterPage

| Member | Signature | Description |
|---|---|---|
| `withMetadata(config)` | `(config: IgniterMetadata) => this` | SEO metadata |
| `withLayout(route)` | `<T>(route: T) => Builder<..., T>` | Parent layout |
| `withQuery(schema)` | `<T>(schema: T) => Builder<..., T>` | Search params |
| `use(procedure)` | `(proc: Procedure) => Builder` | Inject middleware |
| `withLoader(fn)` | `<T>(fn: LoaderFn) => Builder<..., T>` | Data loader |
| `withComponent(fn)` | `(fn: PageComponent) => this` | Page component |
| `build()` | `() => Route` | Build route |

#### IgniterResponse

| Member | Signature |
|---|---|
| `redirect(url, status?)` | `(url: string, status?: number) => never` |
| `notFound()` | `() => never` |

---

### 13. Telemetry & Observability Registry

> Telemetry integration is planned for a future release. Proposed events:

| Event Group | Event | Attributes |
|---|---|---|
| `igniter.app` | `app.initialized` | `ctx.app.store_count`, `ctx.app.trigger_count` |
| `igniter.app` | `app.page.load.start` | `ctx.page.path` |
| `igniter.app` | `app.page.load.complete` | `ctx.page.path`, `ctx.page.duration_ms` |
| `igniter.state` | `state.init.start` | `ctx.state.name` |
| `igniter.state` | `state.init.complete` | `ctx.state.name`, `ctx.state.duration_ms` |
| `igniter.state` | `state.namespace.switch` | `ctx.state.name`, `ctx.state.namespace.previous`, `ctx.state.namespace.next` |
| `igniter.trigger` | `trigger.dispatch` | `ctx.trigger.id`, `ctx.trigger.duration_ms` |
| `igniter.form` | `form.mutation.start` | `ctx.form.mutation_path` |
| `igniter.form` | `form.mutation.complete` | `ctx.form.mutation_path`, `ctx.form.duration_ms` |
| `igniter.form` | `form.mutation.error` | `ctx.form.mutation_path`, `ctx.form.error_code` |

---

### 14. Troubleshooting & Error Code Library

#### STATE_NAMESPACE_RESERVED

- **Context:** `IgniterState.router()` with a store keyed `"namespace"`
- **Cause:** `"namespace"` is reserved
- **Solution:** Rename store key: `stores: { myStore: store }`

#### MUTATION_PATH_INVALID

- **Context:** `useForm` mutation path doesn't resolve
- **Cause:** Path `"controller.action"` doesn't exist or lacks `mutate`
- **Solution:** Verify `client.controller.action.mutate` exists

#### STATE_REGISTRY_TYPE_ERROR

- **Context:** `ctx.registry(key)` on non-registry state key
- **Cause:** State key was initialized as plain value
- **Solution:** `withState({ items: IgniterState.registry<ItemType>() })`

#### STORE_NOT_INITIALIZED

- **Context:** Accessing state before `store.init()`
- **Cause:** Store not initialized
- **Solution:** Register via `withStores()` (auto-initialized) or call `await store.init()`

#### BROADCAST_SERIALIZATION_ERROR

- **Context:** `[IgniterState] Failed to broadcast state` warning
- **Cause:** Non-serializable values (Map, Set, functions)
- **Solution:** Use `pick` option: `withBroadcast({ pick: (s) => ({ metrics: s.metrics }) })`

#### TRIGGER_NOT_FOUND

- **Context:** `app.triggers.dispatch('id')` throws
- **Cause:** Trigger ID not in any registered group
- **Solution:** Verify `withTriggers()` was called and ID matches exactly

#### CONTEXT_NOT_AVAILABLE

- **Context:** `app.useContext()` returns `{}`
- **Cause:** `withContext()` not configured
- **Solution:** `app.withContext(async ({ client }) => ({ user: await client.auth.me.query() }))`

---

## End of Manual
