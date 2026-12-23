import { describe, expect, it } from "vitest";
import type { OpenAPIV3 } from "openapi-types";
import {
  formatHttpStatusSuffix,
  generateCallerArtifacts,
  resourceFromPath,
  singularizePathSegment,
  stripTrailingDigits,
  topologicalSortComponentNames,
} from "./codegen";

function createDoc(
  overrides: Partial<OpenAPIV3.Document> = {},
): OpenAPIV3.Document {
  return {
    openapi: "3.0.3",
    info: { title: "Test", version: "1.0.0" },
    paths: {},
    ...overrides,
  };
}

describe("caller codegen helpers", () => {
  it("singularizes common path segments", () => {
    expect(singularizePathSegment("routines")).toBe("Routine");
    expect(singularizePathSegment("statuses")).toBe("Status");
  });

  it("extracts resource from path", () => {
    expect(resourceFromPath("/routines/:id")).toBe("Routine");
    expect(resourceFromPath("/agents/me")).toBe("Agent");
  });

  it("strips trailing digits from operation aliases", () => {
    expect(stripTrailingDigits("Update8")).toBe("Update");
    expect(stripTrailingDigits("List14")).toBe("List");
  });

  it("maps HTTP status codes to readable suffixes", () => {
    expect(formatHttpStatusSuffix("404")).toBe("NotFound");
    expect(formatHttpStatusSuffix("500")).toBe("ServerError");
    expect(formatHttpStatusSuffix("200")).toBe("Ok");
  });

  it("topologically sorts component schemas with dependencies first", () => {
    const components: OpenAPIV3.ComponentsObject = {
      schemas: {
        Parent: {
          type: "object",
          properties: {
            child: { $ref: "#/components/schemas/Child" },
          },
        },
        Child: {
          type: "object",
          properties: {
            name: { type: "string" },
          },
        },
      },
    };

    const sorted = topologicalSortComponentNames(components);
    expect(sorted.indexOf("Child")).toBeLessThan(sorted.indexOf("Parent"));
  });
});

describe("generateCallerArtifacts", () => {
  it("emits query and body fields with friendly type aliases", () => {
    const doc = createDoc({
      paths: {
        "/tasks": {
          get: {
            operationId: "listTasks2",
            parameters: [
              {
                name: "page",
                in: "query",
                required: true,
                schema: { type: "integer" },
              },
            ],
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
          post: {
            operationId: "createTask3",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { title: { type: "string" } },
                    required: ["title"],
                  },
                },
              },
            },
            responses: {
              "201": {
                description: "created",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { id: { type: "string" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc,
    });

    expect(schemaFileContents).toContain("query: z.object({");
    expect(schemaFileContents).toContain("body: z.object({");
    expect(schemaFileContents).not.toContain("request:");
    expect(schemaFileContents).toContain("* Query: InlineQuery");
    expect(schemaFileContents).toContain("* Body: InlineBody");
    expect(schemaFileContents).toContain(
      "export type FractalTaskListTasksQuery = ReturnType<",
    );
    expect(schemaFileContents).toContain(
      "export type FractalTaskCreateTaskBody = ReturnType<",
    );
    expect(schemaFileContents).toContain(
      "export type FractalTaskCreateTaskResponseCreated = ReturnType<",
    );
    expect(schemaFileContents).not.toContain("ListTasks2");
    expect(schemaFileContents).not.toContain("CreateTask3Request");
  });

  it("emits z.file() for binary and multipart fields", () => {
    const doc = createDoc({
      paths: {
        "/uploads": {
          post: {
            operationId: "uploadFile",
            requestBody: {
              required: true,
              content: {
                "multipart/form-data": {
                  schema: {
                    type: "object",
                    properties: {
                      file: { type: "string", format: "binary" },
                    },
                    required: ["file"],
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { type: "object", properties: { id: { type: "string" } } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc,
    });

    expect(schemaFileContents).toContain("z.file()");
  });

  it("emits discriminated unions when all variants have literal code", () => {
    const doc = createDoc({
      components: {
        schemas: {
          ErrorResponse: {
            oneOf: [
              {
                type: "object",
                properties: {
                  code: { type: "string", enum: ["NOT_FOUND"] },
                  message: { type: "string" },
                },
                required: ["code", "message"],
              },
              {
                type: "object",
                properties: {
                  code: { type: "string", enum: ["SERVER_ERROR"] },
                  message: { type: "string" },
                },
                required: ["code", "message"],
              },
            ],
          },
        },
      },
      paths: {
        "/errors": {
          get: {
            operationId: "getError",
            responses: {
              "400": {
                description: "error",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/ErrorResponse" },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc,
    });

    expect(schemaFileContents).toContain(
      'z.discriminatedUnion("code", [',
    );
  });

  it("emits z.null() for OpenAPI type null in response envelopes", () => {
    const doc = createDoc({
      paths: {
        "/orders": {
          post: {
            operationId: "createOrder",
            responses: {
              "201": {
                description: "created",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["data", "error"],
                      properties: {
                        data: {
                          type: "object",
                          properties: { id: { type: "string" } },
                          required: ["id"],
                        },
                        error: { type: "null" },
                      },
                    },
                  },
                },
              },
              "400": {
                description: "bad request",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["data", "error"],
                      properties: {
                        data: { type: "null" },
                        error: {
                          type: "object",
                          properties: {
                            code: { type: "string" },
                            message: { type: "string" },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "api",
      doc,
    });

    expect(schemaFileContents).toContain(
      `"data": z.object({ "id": z.string() }), "error": z.null()`,
    );
    expect(schemaFileContents).toContain(
      `"data": z.null(), "error": z.object({ "code": z.string().optional(), "message": z.string().optional() })`,
    );
    expect(schemaFileContents).not.toContain('"error": z.unknown()');
    expect(schemaFileContents).not.toContain('"data": z.unknown()');
  });

  it("supports OPTIONS operations", () => {
    const doc = createDoc({
      paths: {
        "/tasks": {
          options: {
            operationId: "optionsTasks",
            responses: {
              "204": { description: "ok" },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc,
    });

    expect(schemaFileContents).toContain(".options({");
  });

  it("normalizes path params to colon syntax", () => {
    const doc = createDoc({
      paths: {
        "/tasks/{id}": {
          get: {
            operationId: "getTask",
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { type: "object", properties: { id: { type: "string" } } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc,
    });

    expect(schemaFileContents).toContain('.path("/tasks/:id"');
  });

  it("includes baseUrl in generated caller file when provided", () => {
    const { callerFileContents } = generateCallerArtifacts({
      callerName: "fractal",
      doc: createDoc(),
      baseUrl: "https://api.example.com",
    });

    expect(callerFileContents).toContain(
      '.withBaseUrl("https://api.example.com")',
    );
  });

  it("emits headers schema from OpenAPI header parameters", () => {
    const doc = createDoc({
      paths: {
        "/secure": {
          get: {
            operationId: "getSecure",
            parameters: [
              {
                name: "X-Request-Id",
                in: "header",
                required: true,
                schema: { type: "string" },
              },
            ],
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { ok: { type: "boolean" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const { schemaFileContents } = generateCallerArtifacts({
      callerName: "demo",
      doc,
    });

    expect(schemaFileContents).toContain(
      'headers: z.object({ "X-Request-Id":',
    );
  });
});
