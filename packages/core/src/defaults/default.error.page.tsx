/** @jsxImportSource hono/jsx */
import type { IgniterErrorPageProps } from "../types/page.interface";

export const DefaultErrorPage = ({ status, message, error }: IgniterErrorPageProps) => (
  <div>
    <h1>{status}</h1>
    <p>{message ?? error?.message ?? "Something went wrong."}</p>
  </div>
);
