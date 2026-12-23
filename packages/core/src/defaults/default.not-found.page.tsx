/** @jsxImportSource hono/jsx */
import type { IgniterErrorPageProps } from "../types/page.interface";

export const DefaultNotFoundPage = ({ status, message }: IgniterErrorPageProps) => (
  <div>
    <h1>{status}</h1>
    <p>{message ?? "The page you are looking for could not be found."}</p>
  </div>
);
