import { IgniterPageRenderer } from "../http/igniter-page.renderer";
import type { IgniterError } from "../error";
import type {
  IgniterErrorPageComponent,
  IgniterPageLayoutComponent,
} from "../types/page.interface";

export interface PageErrorHandlerConfig {
  layout?: IgniterPageLayoutComponent;
  notFoundPage?: IgniterErrorPageComponent;
  errorPage?: IgniterErrorPageComponent;
  unauthorizedPage?: IgniterErrorPageComponent;
}

/**
 * Renders HTML error pages for the page pipeline via Hono's JSX renderer.
 */
export class PageErrorHandler {
  private readonly renderer: IgniterPageRenderer;

  constructor(config: PageErrorHandlerConfig = {}) {
    this.renderer = new IgniterPageRenderer(config);
  }

  renderNotFound(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderer.renderNotFound(message, error);
  }

  renderUnauthorized(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderer.renderUnauthorized(message, error);
  }

  renderForbidden(message?: string, error?: IgniterError): Promise<Response> {
    return this.renderer.renderForbidden(message, error);
  }

  renderError(message?: string, error?: IgniterError, status = 500): Promise<Response> {
    return this.renderer.renderError(message, error, status);
  }

  getRenderer(): IgniterPageRenderer {
    return this.renderer;
  }
}
