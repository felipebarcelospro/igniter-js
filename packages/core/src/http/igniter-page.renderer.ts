import { Hono } from "hono";
import { jsxRenderer } from "hono/jsx-renderer";
import type { Child } from "hono/jsx";
import type { IgniterError } from "../error";
import {
  DefaultErrorPage,
  DefaultGlobalPageLayout,
  DefaultNotFoundPage,
  DefaultUnauthorizedPage,
} from "../defaults";
import type {
  IgniterErrorPageComponent,
  IgniterPageLayoutComponent,
  IgniterPageMetadata,
} from "../types/page.interface";

export interface IgniterPageRendererConfig {
  layout?: IgniterPageLayoutComponent;
  notFoundPage?: IgniterErrorPageComponent;
  errorPage?: IgniterErrorPageComponent;
  unauthorizedPage?: IgniterErrorPageComponent;
}

const finalizeResponse = async (
  response: Response,
  init: ResponseInit = {},
): Promise<Response> => {
  const headers = new Headers(response.headers);

  if (init.headers) {
    const extra = new Headers(init.headers);
    extra.forEach((value, key) => headers.set(key, value));
  }

  return new Response(response.body, {
    status: init.status ?? response.status,
    statusText: init.statusText ?? response.statusText,
    headers,
  });
};

/**
 * Internal page renderer using Hono's jsxRenderer + c.render/c.html APIs.
 * Developers never interact with Hono directly.
 */
export class IgniterPageRenderer {
  private readonly layout: IgniterPageLayoutComponent;
  private readonly notFoundPage: IgniterErrorPageComponent;
  private readonly errorPage: IgniterErrorPageComponent;
  private readonly unauthorizedPage: IgniterErrorPageComponent;

  constructor(config: IgniterPageRendererConfig = {}) {
    this.layout = config.layout ?? DefaultGlobalPageLayout;
    this.notFoundPage = config.notFoundPage ?? DefaultNotFoundPage;
    this.errorPage = config.errorPage ?? DefaultErrorPage;
    this.unauthorizedPage = config.unauthorizedPage ?? DefaultUnauthorizedPage;
  }

  async render(
    content: Child,
    metadata: IgniterPageMetadata = {},
    init: ResponseInit = {},
  ): Promise<Response> {
    const app = new Hono();
    const layout = this.layout;

    app.use(
      "*",
      jsxRenderer(
        (props) =>
          layout({
            children: props.children,
            metadata: {
              title: (props as IgniterPageMetadata).title,
              description: (props as IgniterPageMetadata).description,
            },
          }) as never,
      ),
    );

    app.get("/", (c) =>
      (c as { render: (content: Child, metadata?: IgniterPageMetadata) => Response }).render(
        content,
        metadata,
      ),
    );

    const response = await app.request("http://igniter.internal/");
    return finalizeResponse(response, init);
  }

  async renderNotFound(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderErrorPage(this.notFoundPage, 404, message, error);
  }

  async renderUnauthorized(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderErrorPage(this.unauthorizedPage, 401, message, error);
  }

  async renderForbidden(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderErrorPage(this.unauthorizedPage, 403, message, error);
  }

  async renderError(
    message?: string,
    error?: IgniterError,
    status = 500,
  ): Promise<Response> {
    return this.renderErrorPage(this.errorPage, status, message, error);
  }

  private async renderErrorPage(
    component: IgniterErrorPageComponent,
    status: number,
    message?: string,
    error?: IgniterError,
  ): Promise<Response> {
    return this.render(
      component({ status, message, error }) as Child,
      { title: String(status) },
      { status },
    );
  }
}
