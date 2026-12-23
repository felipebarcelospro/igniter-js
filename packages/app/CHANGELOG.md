# @igniter-js/app

## 0.1.0

- Initial release: type-safe React application shell
  - `IgniterApp` — application builder with context, stores, triggers, middleware
  - `IgniterRouter`, `IgniterLayout`, `IgniterPage` — route tree orchestration
  - `IgniterState` — reactive state with namespaces, persistence, broadcast
  - `IgniterTrigger` / `IgniterTriggerGroup` — command palette system
  - `useForm` — form abstraction with react-hook-form + zod
  - `IgniterResponse` — redirect/notFound helpers
  - `<IgniterLink>` — type-safe navigation link component
  - `useIgniterNavigate` — programmatic navigation hook
  - `<IgniterErrorBoundary>` — error boundary with reset
  - `withHead()` — SEO/metadata management
