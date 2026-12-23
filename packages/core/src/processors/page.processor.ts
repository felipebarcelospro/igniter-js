import { z } from "zod";
import type { Child } from "hono/jsx";
import { IgniterError } from "../error";
import { IgniterResponseProcessor } from "./response.processor";
import { MiddlewareExecutorProcessor } from "./middleware-executor.processor";
import { PageErrorHandler } from "./page-error-handler.processor";
import { CacheResponseProcessor } from "./cache-response.processor";
import {
  ContextBuilderProcessor,
  type ProcessedContext,
} from "./context-builder.processor";
import type { RouteResult } from "./route-resolver.processor";
import type { RequestProcessorConfig } from "../types/request.processor";
import type { IgniterRouter, IgniterLogger, IgniterProcedure } from "../types";
import type { IgniterPageConfig, IgniterPageMetadata, IgniterPageContext } from "../types/page.interface";
import type { IgniterCoreTelemetryManager } from "../types/telemetry.interface";

export class PageProcessor<
  TRouter extends IgniterRouter<any, any, any, any, any>,
  TConfig extends RequestProcessorConfig<TRouter> = RequestProcessorConfig<TRouter>,
> {
  private readonly pageErrorHandler: PageErrorHandler;

  constructor(
    private readonly config: TConfig,
    private readonly logger?: IgniterLogger,
  ) {
    this.pageErrorHandler = new PageErrorHandler({
      layout: config.$builder?.globalPageLayout,
      notFoundPage: config.$builder?.notFoundPage,
      errorPage: config.$builder?.errorPage,
      unauthorizedPage: config.$builder?.unauthorizedPage,
    });
  }

  async process(
    request: Request,
    routeResult: RouteResult,
    context: ProcessedContext,
    startTime: number,
    telemetry?: IgniterCoreTelemetryManager | null,
  ): Promise<Response> {
    const page = routeResult.page!;
    const params = routeResult.params ?? {};

    context.request.params = params;

    if (page.use?.length) {
      const actionResult = await MiddlewareExecutorProcessor.executeAction(
        context,
        page.use as IgniterProcedure<unknown, unknown, unknown>[],
        this.logger,
        telemetry,
      );

      if (!actionResult.success) {
        return actionResult.earlyReturn!;
      }

      context = actionResult.updatedContext;
    }

    try {
      if (page.query) {
        context.request.query = page.query.parse(context.request.query);
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        return this.pageErrorHandler.renderError("Validation Error", undefined, 400);
      }
      throw error;
    }

    const metadata = await this.resolveMetadata(page, context);

    context.response.bindCacheContext({
      cache: this.config.cache,
      store: this.config.store,
      context: context.$context,
      logger: this.logger,
      telemetry,
      request: {
        path: context.request.path,
        params: context.request.params,
        query: context.request.query,
      },
      action: {
        pathKey: page.$meta?.pathKey ?? context.request.path,
      },
    });

    if (this.config.cache) {
      const cachedResponse = await CacheResponseProcessor.tryGet({
        cache: this.config.cache,
        pathKey: page.$meta?.pathKey ?? context.request.path,
        params: context.request.params,
        query: context.request.query,
        scopes: context.response.getCacheScopeKeys(),
        telemetry,
      });

      if (cachedResponse) {
        this.logger?.debug("Serving cached page response", {
          pathKey: page.$meta?.pathKey,
        });
        return cachedResponse;
      }
    }

    try {
      const pageContext = ContextBuilderProcessor.toHandlerContext({
        processed: context,
        request,
        method: "GET",
        telemetry,
        realtime: this.config.realtime,
        cache: this.config.cache,
      });

      const renderResult = await page.render(
        pageContext as IgniterPageContext<any, any, any, any, any>,
      );

      if (renderResult instanceof Response) {
        return renderResult;
      }

      const processor =
        renderResult instanceof IgniterResponseProcessor
          ? renderResult
          : context.response;

      if (processor.isErrorState) {
        return this.mapProcessorErrorToPage(processor);
      }

      if (processor.responseMode !== "page") {
        return this.pageErrorHandler.renderError(
          "Page render must return response.page(jsx)",
          undefined,
          500,
        );
      }

      const renderer = this.pageErrorHandler.getRenderer();
      const { headers, status } = processor.collectResponseInit();
      const response = await renderer.render(
        processor.pageContent as Child,
        metadata,
        { status, headers },
      );
      const html = await response.clone().text();

      await processor.persistRenderedPageCache(html);

      return response;
    } catch (error) {
      if (error instanceof IgniterError) {
        return this.mapIgniterErrorToPage(error);
      }

      if (error instanceof z.ZodError) {
        return this.pageErrorHandler.renderError("Validation Error", undefined, 400);
      }

      this.logger?.error("Page render failed", {
        component: "PageProcessor",
        error: error instanceof Error ? error.message : "Unknown error",
      });

      return this.pageErrorHandler.renderError(
        error instanceof Error ? error.message : "Internal Server Error",
        undefined,
        500,
      );
    }
  }

  renderNotFound(message?: string): Promise<Response> {
    return this.pageErrorHandler.renderNotFound(message);
  }

  private async resolveMetadata(
    page: IgniterPageConfig<any, any, any, any, any>,
    context: ProcessedContext,
  ): Promise<IgniterPageMetadata> {
    if (!page.metadata) {
      return {};
    }

    if (typeof page.metadata === "function") {
      return page.metadata({ context: context.$context });
    }

    return page.metadata;
  }

  private mapProcessorErrorToPage(
    processor: IgniterResponseProcessor,
  ): Promise<Response> {
    const message =
      processor.responseError &&
      typeof processor.responseError === "object" &&
      "message" in processor.responseError
        ? String((processor.responseError as { message?: string }).message)
        : undefined;
    const code = processor.errorCode;

    if (code === "ERR_NOT_FOUND" || processor.statusCode === 404) {
      return this.pageErrorHandler.renderNotFound(message);
    }

    if (code === "ERR_UNAUTHORIZED" || processor.statusCode === 401) {
      return this.pageErrorHandler.renderUnauthorized(message);
    }

    if (code === "ERR_FORBIDDEN" || processor.statusCode === 403) {
      return this.pageErrorHandler.renderForbidden(message);
    }

    return this.pageErrorHandler.renderError(message, undefined, processor.statusCode);
  }

  private mapIgniterErrorToPage(error: IgniterError): Promise<Response> {
    if (error.statusCode === 404) {
      return this.pageErrorHandler.renderNotFound(error.message, error);
    }

    if (error.statusCode === 401 || error.statusCode === 403) {
      return error.statusCode === 401
        ? this.pageErrorHandler.renderUnauthorized(error.message, error)
        : this.pageErrorHandler.renderForbidden(error.message, error);
    }

    return this.pageErrorHandler.renderError(error.message, error, error.statusCode);
  }
}
