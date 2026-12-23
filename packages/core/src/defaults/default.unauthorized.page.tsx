/** @jsxImportSource hono/jsx */
import type { IgniterErrorPageProps } from "../types/page.interface";

export const DefaultUnauthorizedPage = ({ status, message, error }: IgniterErrorPageProps) => (
  <div>
    <h1>{status}</h1>
    <p>{message ?? error?.message ?? "You are not authorized to view this page."}</p>
  </div>
);
