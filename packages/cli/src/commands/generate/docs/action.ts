import { OpenAPIGenerator } from '@/core/openapi';
import { RouterInstrospector } from '@/core/router-instrospector';
import { resolveResponseSchemas } from '@/core/response-type-resolver';
import { analyzeErrorReturns, type ActionReturnAnalysis } from '@/core/error-return-analyzer';
import * as p from '@clack/prompts';
import * as fs from 'fs';
import * as path from 'path';

export interface DocsGenerationResult {
  durationMs: number;
  sizeKb: number;
  outputPath: string;
}

export async function generateDocsWatchMode(routerPath: string, outputDir: string): Promise<DocsGenerationResult> {
  const startTime = Date.now();

  const outputDirFull = path.resolve(outputDir);
  if (!fs.existsSync(outputDirFull)) {
    fs.mkdirSync(outputDirFull, { recursive: true });
  }

  const outputPath = path.join(outputDirFull, 'openapi.json');

  if (!fs.existsSync(outputPath)) {
    fs.writeFileSync(outputPath, '{}', 'utf8');
  }

  const routerInstrospector = RouterInstrospector.create();
  const router = await routerInstrospector.loadRouter(routerPath);

  if (!router) throw new Error(`Router not found at: ${routerPath}`);
  if (!router.config.docs) throw new Error('Router does not have docs configuration');

  const { schema: introspectedRouter } = routerInstrospector.introspectRouter(router);

  // Step 1: TS Compiler API — resolve success response schemas + entity dedup
  let responseSchemas: Record<string, Record<string, any>> = {};
  let sharedSchemas: Record<string, any> = {};
  try {
    const resolved = resolveResponseSchemas(routerPath);
    responseSchemas = resolved.responses;
    sharedSchemas = resolved.sharedSchemas;
  } catch (error) {
    p.log.warn(`⚠ Could not resolve response types: ${error instanceof Error ? error.message : String(error)}`);
    p.log.info('Response schemas will use generic defaults.');
  }

  // Step 2: AST return-statement analysis — extract typed error schemas per status code
  try {
    const errorReturns = analyzeErrorReturns(routerPath);
    responseSchemas = mergeErrorReturnSchemas(responseSchemas, errorReturns);
  } catch (error) {
    // Non-critical
  }

  // Step 3: Add default validation error (400) for mutations with body schemas
  responseSchemas = addValidationErrors(introspectedRouter, responseSchemas);

  const openapiGenerator = OpenAPIGenerator.create(router.config.docs);
  const openapi = openapiGenerator.generate(introspectedRouter, responseSchemas, sharedSchemas);

  fs.writeFileSync(outputPath, JSON.stringify(openapi, null, 2), 'utf8');

  const sizeKb = fs.statSync(outputPath).size / 1024;

  return {
    durationMs: Date.now() - startTime,
    sizeKb,
    outputPath,
  };
}

/** Map HTTP status code → error code string. */
const STATUS_TO_ERROR_CODE: Record<string, string> = {
  '400': 'ERR_BAD_REQUEST',
  '401': 'ERR_UNAUTHORIZED',
  '403': 'ERR_FORBIDDEN',
  '404': 'ERR_NOT_FOUND',
  '302': 'ERR_REDIRECT',
  '500': 'ERR_UNKNOWN_ERROR',
};

/**
 * Merge return-statement-analyzed error schemas into response schemas.
 * Handles 4 cases: single generic, single typed, multi anyOf, multi oneOf+discriminator.
 */
function mergeErrorReturnSchemas(
  schemas: Record<string, Record<string, any>>,
  errorReturns: Record<string, Record<string, ActionReturnAnalysis>>,
): Record<string, Record<string, any>> {
  const result = { ...schemas };

  for (const [ctrlKey, actions] of Object.entries(errorReturns)) {
    if (!result[ctrlKey]) result[ctrlKey] = {};

    for (const [actionKey, analysis] of Object.entries(actions)) {
      const existing = result[ctrlKey][actionKey];
      if (!existing) continue;

      const responses = { ...(existing.responses || {}) };

      // Apply usesCreated → change 200 to 201
      if (analysis.usesCreated && responses['200']) {
        responses['201'] = {
          ...responses['200'],
          description: 'Created',
        };
        delete responses['200'];
      }

      // Merge error schemas
      for (const err of analysis.errors) {
        const code = String(err.statusCode);
        const errorCode = STATUS_TO_ERROR_CODE[code] || 'ERR_UNKNOWN_ERROR';

        let errorSchema: any = {
          type: 'object',
          properties: {
            code: { type: 'string', enum: [errorCode] },
            message: { type: 'string' },
          },
        };

        if (err.errorDataSchema) {
          if (err.isMultiShape && err.discriminatorField) {
            errorSchema.properties.data = err.errorDataSchema;
          } else if (err.isMultiShape) {
            errorSchema.properties.data = err.errorDataSchema;
          } else {
            errorSchema.properties.data = err.errorDataSchema;
          }
        }

        responses[code] = {
          description: err.description,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['data', 'error'],
                properties: {
                  data: { type: 'null' },
                  error: errorSchema,
                },
              },
            },
          },
        };
      }

      result[ctrlKey][actionKey] = { ...existing, responses };
    }
  }

  return result;
}

/** Default validation error schema for mutations with body schemas. */
const VALIDATION_ERROR_SCHEMA = {
  type: 'object' as const,
  properties: {
    code: { type: 'string' as const, enum: ['ERR_BAD_REQUEST'] },
    message: { type: 'string' as const },
    data: {
      type: 'object' as const,
      properties: {
        code: { type: 'string' as const, enum: ['BODY_INVALID'] },
        details: {
          type: 'array' as const,
          items: {
            type: 'object' as const,
            properties: {
              code: { type: 'string' as const },
              path: { type: 'array' as const, items: { type: 'string' as const } },
              message: { type: 'string' as const },
            },
          },
        },
      },
    },
  },
};

/** Add validation error 400 for every mutation action that has a body schema. */
function addValidationErrors(
  introspectedRouter: any,
  schemas: Record<string, Record<string, any>>,
): Record<string, Record<string, any>> {
  const result = { ...schemas };

  for (const [ctrlKey, controller] of Object.entries(introspectedRouter.controllers || {})) {
    for (const [actionKey, action] of Object.entries((controller as any).actions || {})) {
      const method = (action as any).method?.toLowerCase?.();
      const hasBody = !!(action as any).bodySchema;

      // Only for mutation-like methods with body schemas
      if (!hasBody || !method || method === 'get') continue;

      if (!result[ctrlKey]) result[ctrlKey] = {};
      const existing = result[ctrlKey]?.[actionKey];
      if (!existing) continue;

      const responses = { ...(existing.responses || {}) };

      // Build the 400 response, merging with existing badRequest if present
      const existing400 = responses['400'];
      if (existing400) {
        const existingErr = existing400?.content?.['application/json']?.schema?.properties?.error;
        const existingData = existingErr?.properties?.data;

        if (existingData) {
          // Merge validation error into existing data
          if (existingData.discriminator && existingData.oneOf) {
            existingData.oneOf.push({ title: 'BODY_INVALID', ...VALIDATION_ERROR_SCHEMA.properties.data });
          } else if (existingData.anyOf) {
            existingData.anyOf.push(VALIDATION_ERROR_SCHEMA.properties.data);
          } else if (existingData.type === 'object') {
            existingErr.properties.data = { anyOf: [existingData, VALIDATION_ERROR_SCHEMA.properties.data] };
          }
        } else {
          // Existing 400 has no data — add validation data
          existingErr.properties.data = VALIDATION_ERROR_SCHEMA.properties.data;
        }
        // Add ERR_BAD_REQUEST code if missing
        if (existingErr.properties.code && !existingErr.properties.code.enum) {
          existingErr.properties.code = { type: 'string', enum: ['ERR_BAD_REQUEST'] };
        }
      } else {
        // No existing 400 — add validation error
        responses['400'] = {
          description: 'Validation Error',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['data', 'error'],
                properties: {
                  data: { type: 'null' },
                  error: VALIDATION_ERROR_SCHEMA,
                },
              },
            },
          },
        };
      }

      result[ctrlKey][actionKey] = { ...existing, responses };
    }
  }

  return result;
}

export async function handleGenerateDocsAction(options: { router: string; output: string }) {
  try {
    p.intro('Generate OpenAPI documentation');
    const spinner = p.spinner();
    spinner.start('Generating OpenAPI documentation...');

    const result = await generateDocsWatchMode(options.router, options.output);

    spinner.stop('OpenAPI documentation generated successfully.');
    p.log.success(`Docs generated in ${(result.durationMs / 1000).toFixed(2)}s (${result.sizeKb.toFixed(1)} KB)`);
    p.log.info('Test your API on Igniter Studio at:  http://localhost:3000/api/v1/docs');
    process.exit(0);
  } catch (error) {
    p.log.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
