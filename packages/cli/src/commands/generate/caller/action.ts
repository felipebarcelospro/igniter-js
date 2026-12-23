import { promises as fs } from "fs";
import path from "path";
import * as p from "@clack/prompts";
import yaml from "js-yaml";
import SwaggerParser from "@apidevtools/swagger-parser";
import type { OpenAPIV3, OpenAPIV3_1 } from "openapi-types";
import { Casing } from "@/utils/casing";
import { generateCallerArtifacts } from "./codegen";

type OpenApiDoc = OpenAPIV3.Document | OpenAPIV3_1.Document;

type GenerateCallerOptions = {
  name?: string;
  url?: string;
  path?: string;
  output?: string;
  onlySchemas?: boolean;
};

export async function handleGenerateCallerAction(
  options: GenerateCallerOptions,
): Promise<void> {
  p.intro("Generate Igniter Caller");

  try {
    const callerName = await resolveCallerName(options.name);
    const source = await resolveSource(options);

    const spinner = p.spinner();
    spinner.start("Loading OpenAPI spec...");

    const parsedDoc = await loadOpenApiDocument(source);
    const outputDir = path.resolve(
      process.cwd(),
      options.output ?? path.join("src", "callers", Casing.toKebabCase(callerName)),
    );

    const baseUrl = inferBaseUrl(source, parsedDoc);
    const artifacts = generateCallerArtifacts({
      callerName,
      doc: parsedDoc,
      baseUrl,
    });

    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(
      path.join(outputDir, "schema.ts"),
      artifacts.schemaFileContents,
      "utf8",
    );

    if (!options.onlySchemas) {
      await fs.writeFile(
        path.join(outputDir, "index.ts"),
        artifacts.callerFileContents,
        "utf8",
      );
    }

    spinner.stop("Caller generated successfully.");

    if (options.onlySchemas) {
      p.log.success(
        `Schemas written to ${path.relative(process.cwd(), path.join(outputDir, "schema.ts"))}`,
      );
    } else {
      p.log.success(
        `Schemas and caller created at ${path.relative(process.cwd(), outputDir)}`,
      );
    }

    p.log.info(
      `Exported schemas: ${artifacts.schemaConstName}` +
        (options.onlySchemas ? "" : ` (caller: ${artifacts.callerVar})`),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    p.log.error(message);
    process.exit(1);
  }
}

type CallerSource =
  | { type: "url"; url: string }
  | { type: "path"; path: string };

async function resolveCallerName(name?: string): Promise<string> {
  if (name) {
    return name.trim();
  }

  const answer = await p.text({
    message: "Caller name (e.g., facebook, billing)",
    validate: (value) =>
      value && value.trim().length > 0 ? undefined : "Name is required",
  });

  if (p.isCancel(answer)) {
    p.cancel("Caller generation cancelled.");
    process.exit(0);
  }

  return String(answer);
}

async function resolveSource(
  options: GenerateCallerOptions,
): Promise<CallerSource> {
  if (options.url && options.path) {
    throw new Error("Use either --url or --path, not both.");
  }

  if (options.url) {
    return { type: "url", url: options.url };
  }
  if (options.path) {
    return { type: "path", path: options.path };
  }

  const sourceChoice = await p.select({
    message: "Where is your OpenAPI spec?",
    options: [
      { label: "Remote URL", value: "url" },
      { label: "Local file path", value: "path" },
    ],
    initialValue: "url",
  });

  if (p.isCancel(sourceChoice)) {
    p.cancel("Caller generation cancelled.");
    process.exit(0);
  }

  if (sourceChoice === "url") {
    const url = await p.text({
      message: "OpenAPI URL",
      placeholder: "https://api.example.com/openapi.json",
      validate: (value) => (!value ? "URL is required" : undefined),
    });
    if (p.isCancel(url)) {
      p.cancel("Caller generation cancelled.");
      process.exit(0);
    }
    return { type: "url", url: String(url) };
  }

  const filePath = await p.text({
    message: "Path to OpenAPI file",
    placeholder: "./openapi.json",
    validate: (value) => (!value ? "Path is required" : undefined),
  });
  if (p.isCancel(filePath)) {
    p.cancel("Caller generation cancelled.");
    process.exit(0);
  }
  return { type: "path", path: String(filePath) };
}

async function loadOpenApiDocument(source: CallerSource): Promise<OpenApiDoc> {
  const raw = await loadRawContent(source);
  const parsed = parseOpenApi(raw);

  const version = parsed.openapi ?? "";
  if (typeof version !== "string" || !version.startsWith("3.")) {
    throw new Error("Only OpenAPI 3.x documents are supported.");
  }

  const bundled = (await SwaggerParser.bundle(parsed as any)) as OpenApiDoc;
  return bundled;
}

async function loadRawContent(source: CallerSource): Promise<string> {
  if (source.type === "url") {
    const response = await fetch(source.url);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch OpenAPI document: ${response.status} ${response.statusText}`,
      );
    }
    return await response.text();
  }

  const filePath = path.resolve(process.cwd(), source.path);
  return await fs.readFile(filePath, "utf8");
}

function parseOpenApi(content: string): any {
  try {
    return JSON.parse(content);
  } catch {
    const parsed = yaml.load(content);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Could not parse OpenAPI document (JSON/YAML).");
    }
    return parsed;
  }
}

function inferBaseUrl(source: CallerSource, doc: OpenApiDoc): string | null {
  if (source.type === "url") {
    const serverUrl = doc.servers?.[0]?.url;
    if (serverUrl) {
      return serverUrl;
    }
    return new URL(source.url).origin;
  }

  const serverUrl = doc.servers?.[0]?.url;
  return serverUrl ?? null;
}
