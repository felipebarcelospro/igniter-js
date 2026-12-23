import { describe, expect, it, vi } from "vitest";
import { createTelemetrySpy, validateTelemetryEvents } from "../test/telemetry";
import { IgniterHttpEngine } from "../http/igniter-http.engine";

describe("RouteResolverProcessor telemetry", () => {
  it("emits error telemetry when route resolution fails", async () => {
    const { RouteResolverProcessor } = await import(
      "./route-resolver.processor"
    );
    const { telemetry, events } = createTelemetrySpy();
    const engine = new IgniterHttpEngine();

    vi.spyOn(engine, "match").mockImplementation(() => {
      throw new Error("boom");
    });

    expect(() =>
      RouteResolverProcessor.resolve(
        engine,
        "GET",
        "/boom",
        undefined,
        telemetry,
      ),
    ).toThrow("boom");

    const names = events.map((event) => event.name);
    expect(names).toEqual(
      expect.arrayContaining(["igniter.core.route.resolve.error"]),
    );

    const failures = await validateTelemetryEvents(events);
    expect(failures).toEqual([]);
  });
});
