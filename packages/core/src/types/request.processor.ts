import type { IgniterHttpEngine } from "../http/igniter-http.engine";
import type { IgniterAction } from "./action.interface";
import type { IgniterRouter } from "./router.interface";
import { DocsConfig } from "./builder.interface";
import type { IgniterLogger } from "./logger.interface";
import type { IgniterStoreManager } from "./store.interface";
import type { IgniterStoreRealtimeProcessor } from "../services/realtime.service";
import type { IgniterStoreCacheProcessor } from "../services/cache.processor";
import type { IgniterCoreTelemetryManager } from "./telemetry.interface";

export interface RequestProcessorConfig<
  TConfig extends IgniterRouter<any, any, any, any, any>,
> {
  baseURL?: TConfig["config"]["baseURL"];
  basePATH?: TConfig["config"]["basePATH"];
  pageBase?: TConfig["config"]["pageBase"];
  controllers: TConfig["controllers"];
  context: TConfig["$Infer"]["$context"];
  plugins?: Record<string, any>;
  docs?: DocsConfig;
  logger?: IgniterLogger;
  telemetry?: IgniterCoreTelemetryManager;
  store?: IgniterStoreManager;
  realtime?: IgniterStoreRealtimeProcessor;
  cache?: IgniterStoreCacheProcessor;
  $builder?: TConfig["$builder"];
}

export interface RequestProcessorInterface<
  TRouter extends IgniterRouter<any, any, any, any, any>,
  TConfig extends RequestProcessorConfig<TRouter>,
> {
  engine: IgniterHttpEngine;

  /**
   * Process an incoming HTTP request
   * @param request The incoming HTTP request
   */
  process(request: Request): Promise<Response>;

  /**
   * Make a direct call to a specific controller action
   */
  call<
    TControllerKey extends keyof TConfig["controllers"],
    TActionKey extends keyof TConfig["controllers"][TControllerKey]["actions"],
    TAction extends
    TConfig["controllers"][TControllerKey]["actions"][TActionKey],
  >(
    controllerKey: TControllerKey,
    actionKey: TActionKey,
    input: TAction["$Infer"]["$Input"] & {
      params?: Record<string, string | number>;
    },
  ): Promise<TAction["$Infer"]["$Output"]>;
}
