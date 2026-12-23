/**
 * Response Type Resolver
 *
 * Uses the TypeScript Compiler API to resolve `$Infer.$Response` types
 * from an Igniter router and convert them to JSON Schema.
 * Implements entity-only schema deduplication via $ref.
 *
 * This runs WITHOUT executing the user's code — purely static type analysis.
 */
import ts from 'typescript';
import * as fs from 'fs';
import * as path from 'path';

// ─── Types ─────────────────────────────────────────────────
export interface ResponseSchemaEntry {
  method: string;
  responses: Record<string, {
    description: string;
    content: {
      'application/json': {
        schema: any;
      };
    };
  }>;
}

export type ResolvedResponseSchemas = Record<string, Record<string, ResponseSchemaEntry>>;

export interface ResolvedSchemas {
  responses: ResolvedResponseSchemas;
  sharedSchemas: Record<string, any>;
}

// ─── Schema Registry (entity-only deduplication) ──────────
class SchemaRegistry {
  private schemas = new Map<string, { name: string; schema: any }>();
  private usedNames = new Set<string>();

  register(schema: any, preferredName?: string): any {
    const hash = JSON.stringify(schema);
    const existing = this.schemas.get(hash);
    if (existing) return { $ref: `#/components/schemas/${existing.name}` };

    const name = preferredName
      ? this.uniqueName(preferredName)
      : `Schema${this.schemas.size + 1}`;

    this.schemas.set(hash, { name, schema });
    return { $ref: `#/components/schemas/${name}` };
  }

  toComponents(): Record<string, any> {
    const result: Record<string, any> = {};
    for (const { name, schema } of this.schemas.values()) {
      result[name] = schema;
    }
    return result;
  }

  private uniqueName(base: string): string {
    let name = base;
    let counter = 1;
    while (this.usedNames.has(name)) {
      name = `${base}${counter++}`;
    }
    this.usedNames.add(name);
    return name;
  }
}

// ─── Flags ─────────────────────────────────────────────────
const NULLISH = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void;
const isNullish = (t: ts.Type) => !!(t.flags & NULLISH);
const isUnknown = (t: ts.Type) => !!(t.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any));

// ─── Safe type resolution (handles symbols without declarations) ──
function safeGetSymbolType(sym: ts.Symbol, checker: ts.TypeChecker): ts.Type {
  const node = sym.valueDeclaration ?? sym.declarations?.[0];
  if (node) {
    return checker.getTypeOfSymbolAtLocation(sym, node);
  }
  // Fallback for synthetic symbols (e.g., from .d.ts or mapped types)
  return checker.getTypeOfSymbol(sym);
}
const MIN_ENTITY_PROPS = 3;

function typeToJsonSchema(
  type: ts.Type,
  checker: ts.TypeChecker,
  registry: SchemaRegistry,
  visited = new Set<number>(),
): any {
  const id = (type as any).id;
  if (visited.has(id)) return {};
  visited.add(id);

  // boolean literal union
  if (type.isUnion() && type.types.length === 2 &&
      type.types.every((t) => !!(t.flags & ts.TypeFlags.BooleanLiteral)))
    return { type: 'boolean' };

  // Union filtering
  if (type.isUnion()) {
    const stringLiterals = type.types.filter((t) => t.flags & ts.TypeFlags.StringLiteral);
    if (stringLiterals.length === type.types.length && stringLiterals.length > 0) {
      return { type: 'string', enum: stringLiterals.map((t) => (t as ts.StringLiteralType).value) };
    }

    const meaningful = type.types.filter((t) => !isNullish(t) && !isUnknown(t));
    if (meaningful.length === 0) return {};
    if (meaningful.length === 1) return typeToJsonSchema(meaningful[0], checker, registry, visited);
    if (meaningful.every((t) => !!(t.flags & ts.TypeFlags.Object)))
      return typeToJsonSchema(meaningful[0], checker, registry, visited);
    return { oneOf: meaningful.map((t) => typeToJsonSchema(t, checker, registry, new Set(visited))) };
  }

  const fl = type.flags;
  if (fl & ts.TypeFlags.String) return { type: 'string' };
  if (fl & ts.TypeFlags.Number) return { type: 'number' };
  if (fl & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLiteral)) return { type: 'boolean' };
  if (fl & ts.TypeFlags.Null) return { type: 'null' };
  if (fl & ts.TypeFlags.Void) return {};
  if (isUnknown(type)) return {};

  // Arrays
  if (checker.isArrayType(type)) {
    const el = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    return { type: 'array', items: el ? typeToJsonSchema(el, checker, registry, visited) : {} };
  }

  // Objects
  if (fl & ts.TypeFlags.Object) {
    const allProps = checker.getPropertiesOfType(type);
    if (allProps.length === 0) return { type: 'object' };

    const props = allProps.filter((p) => {
      const pt = safeGetSymbolType(p, checker);
      return pt.getCallSignatures().length === 0;
    });

    if (props.length === 0) return { type: 'object' };

    const properties: Record<string, any> = {};
    const required: string[] = [];

    for (const p of props) {
      const pt = safeGetSymbolType(p, checker);
      const isOpt = !!(p.flags & ts.SymbolFlags.Optional) || !!(pt.flags & ts.TypeFlags.Undefined);
      properties[p.getName()] = typeToJsonSchema(pt, checker, registry, new Set(visited));
      if (!isOpt && !(pt.flags & ts.TypeFlags.Undefined)) required.push(p.getName());
    }

    const schema: any = { type: 'object', properties };
    if (required.length > 0) schema.required = required;

    // Entity deduplication
    if (props.length >= MIN_ENTITY_PROPS) {
      const entityName = resolveEntityName(type);
      if (entityName) {
        return registry.register(schema, entityName);
      }
    }

    return schema;
  }

  if (fl & ts.TypeFlags.StringLiteral)
    return { type: 'string', enum: [(type as ts.StringLiteralType).value] };

  return {};
}

function resolveEntityName(type: ts.Type): string | null {
  const sym = type.aliasSymbol ?? type.symbol;
  if (!sym) return null;

  const name = sym.getName();
  if (!name || name === '__type' || name === '__object' || name.startsWith('__')) {
    return null;
  }

  // Only extract types from user source code, not node_modules (framework types)
  const declarations = sym.getDeclarations();
  if (declarations && declarations.length > 0) {
    const sourceFile = declarations[0].getSourceFile();
    const fileName = sourceFile.fileName;
    if (fileName.includes('node_modules') || fileName.endsWith('.d.ts')) {
      return null;
    }
  }

  return name;
}

// ─── Error code extraction ─────────────────────────────────
function extractErrorCode(checker: ts.TypeChecker, errorType: ts.Type): string | null {
  if (!(errorType.flags & ts.TypeFlags.Object)) return null;
  const codeProp = checker.getPropertyOfType(errorType, 'code');
  if (!codeProp) return null;
  const codeType = safeGetSymbolType(codeProp, checker);
  if (codeType.flags & ts.TypeFlags.StringLiteral) {
    return (codeType as ts.StringLiteralType).value;
  }
  return null;
}

const ERROR_CODE_TO_HTTP: Record<string, number> = {
  'ERR_BAD_REQUEST': 400,
  'ERR_UNAUTHORIZED': 401,
  'ERR_FORBIDDEN': 403,
  'ERR_NOT_FOUND': 404,
  'ERR_REDIRECT': 302,
  'ERR_UNKNOWN_ERROR': 500,
};

// ─── Response variant analysis ─────────────────────────────
interface AnalyzedVariant {
  type: 'success' | 'error' | 'empty';
  statusCode: number;
  description: string;
  dataSchema: any;
  errorSchema: any;
}

function analyzeResponseVariants(
  responseType: ts.Type,
  checker: ts.TypeChecker,
  registry: SchemaRegistry,
  method: string,
): AnalyzedVariant[] {
  const members = responseType.isUnion() ? responseType.types : [responseType];
  const variants: AnalyzedVariant[] = [];

  for (const member of members) {
    if (!(member.flags & ts.TypeFlags.Object) || member.isUnion()) continue;

    const dp = checker.getPropertyOfType(member, 'data');
    const ep = checker.getPropertyOfType(member, 'error');
    if (!dp || !ep) continue;

    const dt = safeGetSymbolType(dp, checker);
    const et = safeGetSymbolType(ep, checker);

    // Success — default to 200, actual status determined by response method
    if (!isNullish(dt) && isNullish(et)) {
      variants.push({
        type: 'success',
        statusCode: 200,
        description: 'Success',
        dataSchema: typeToJsonSchema(dt, checker, registry),
        errorSchema: { type: 'null' },
      });
    }
    // Empty (both null) → only 204 if there's no success variant.
    // The { data: null; error: null } from IgniterResponse expansion
    // is a type artifact, not a real response, when a success path exists.
    else if (isNullish(dt) && isNullish(et)) {
      // Defer: will only add 204 if no success was found
    }
    // Error
    else if (isNullish(dt) && !isNullish(et)) {
      const code = extractErrorCode(checker, et);
      const statusCode = code ? (ERROR_CODE_TO_HTTP[code] || 500) : 500;
      if (!variants.some((v) => v.statusCode === statusCode)) {
        variants.push({
          type: 'error',
          statusCode,
          description: errorDescription(statusCode),
          dataSchema: { type: 'null' },
          errorSchema: isUnknown(et)
            ? { type: 'object', properties: { code: { type: 'string', enum: [errorCodeForStatus(statusCode)] }, message: { type: 'string' } } }
            : typeToJsonSchema(et, checker, registry),
        });
      }
    }
  }
  return variants;
}

function errorDescription(code: number): string {
  const map: Record<number, string> = {
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden',
    404: 'Not Found', 302: 'Redirect', 500: 'Internal Server Error',
  };
  return map[code] || `Error ${code}`;
}

function errorCodeForStatus(code: number): string {
  const map: Record<number, string> = {
    400: 'ERR_BAD_REQUEST', 401: 'ERR_UNAUTHORIZED', 403: 'ERR_FORBIDDEN',
    404: 'ERR_NOT_FOUND', 302: 'ERR_REDIRECT', 500: 'ERR_UNKNOWN_ERROR',
  };
  return map[code] || 'ERR_UNKNOWN_ERROR';
}

// ─── Type path resolution ──────────────────────────────────
function resolveDeepType(base: ts.Type, path: string[], checker: ts.TypeChecker): ts.Type | null {
  let cur = base;
  for (const part of path) {
    const prop = checker.getPropertyOfType(cur, part);
    if (!prop) return null;
    cur = safeGetSymbolType(prop, checker);
  }
  return cur;
}

// ─── Main resolver ─────────────────────────────────────────
export function resolveResponseSchemas(routerPath: string): ResolvedSchemas {
  const cwd = process.cwd();
  const fullPath = path.resolve(cwd, routerPath);
  const srcDir = detectSrcDir(fullPath);
  const tsconfigPath = findTsconfig(fullPath);
  const tsconfigOptions = loadTsconfigOptions(tsconfigPath, srcDir);

  const program = ts.createProgram([fullPath], { ...tsconfigOptions, noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const routerFile = program.getSourceFile(fullPath);
  if (!routerFile) throw new Error(`Could not read router file: ${routerPath}`);

  let appRouterSym: ts.Symbol | undefined;
  ts.forEachChild(routerFile, (node) => {
    if (ts.isVariableStatement(node))
      for (const d of node.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.name.text === 'AppRouter')
          appRouterSym = checker.getSymbolAtLocation(d.name);
  });
  if (!appRouterSym) throw new Error('AppRouter export not found');

  const appRouterType = safeGetSymbolType(appRouterSym, checker);
  const cp = checker.getPropertyOfType(appRouterType, 'controllers');
  if (!cp) throw new Error('controllers not found');
  const ct = safeGetSymbolType(cp, checker);

  const registry = new SchemaRegistry();
  const results: ResolvedResponseSchemas = {};

  for (const ctrl of checker.getPropertiesOfType(ct)) {
    const ctrlName = ctrl.getName();
    const ctrlType = safeGetSymbolType(ctrl, checker);
    const actionsType = resolveDeepType(ctrlType, ['actions'], checker);
    if (!actionsType) continue;

    const actionSchemas: Record<string, ResponseSchemaEntry> = {};

    for (const act of checker.getPropertiesOfType(actionsType)) {
      const actName = act.getName();
      const actType = safeGetSymbolType(act, checker);

      const mp = checker.getPropertyOfType(actType, 'method');
      const methodVal = mp
        ? (safeGetSymbolType(mp, checker) as any)?.value ?? 'GET'
        : 'GET';

      const responseType = resolveDeepType(actType, ['$Infer', '$Response'], checker);
      if (!responseType) continue;

      const variants = analyzeResponseVariants(responseType, checker, registry, methodVal);

      // Only add 204 (No Content) when there's no success variant.
      // The { data: null; error: null } from IgniterResponse expansion
      // is a type artifact, not a real response, when success exists.
      const hasSuccess = variants.some((v) => v.type === 'success');
      if (!hasSuccess) {
        const members = responseType.isUnion() ? responseType.types : [responseType];
        const hasErrorOrEmpty = members.some((m) => {
          if (!(m.flags & ts.TypeFlags.Object) || m.isUnion()) return false;
          const dp = checker.getPropertyOfType(m, 'data');
          const ep = checker.getPropertyOfType(m, 'error');
          if (!dp || !ep) return false;
          return isNullish(safeGetSymbolType(dp, checker));
        });
        if (hasErrorOrEmpty) {
          variants.push({ type: 'empty', statusCode: 204, description: 'No Content', dataSchema: null, errorSchema: null });
        }
      }

      const responses: Record<string, any> = {};

      const hasErrorCodes = variants.some((v) => v.type === 'error');
      if (!hasErrorCodes) {
        addGenericError(responses, 400, 'Bad Request');
        addGenericError(responses, 404, 'Not Found');
        addGenericError(responses, 500, 'Internal Server Error');
      }

      for (const v of variants) {
        if (v.type === 'empty') {
          responses[String(v.statusCode)] = { description: v.description };
        } else {
          responses[String(v.statusCode)] = {
            description: v.description,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data', 'error'],
                  properties: { data: v.dataSchema ?? {}, error: v.errorSchema ?? {} },
                },
              },
            },
          };
        }
      }

      actionSchemas[actName] = { method: methodVal, responses };
    }

    if (Object.keys(actionSchemas).length > 0) results[ctrlName] = actionSchemas;
  }

  return { responses: results, sharedSchemas: registry.toComponents() };
}

function addGenericError(responses: Record<string, any>, code: number, desc: string) {
  const errorCodeMap: Record<number, string> = { 400: 'ERR_BAD_REQUEST', 401: 'ERR_UNAUTHORIZED', 403: 'ERR_FORBIDDEN', 404: 'ERR_NOT_FOUND', 302: 'ERR_REDIRECT', 500: 'ERR_UNKNOWN_ERROR' };
  const errorCode = errorCodeMap[code] || 'ERR_UNKNOWN_ERROR';

  responses[String(code)] = {
    description: desc,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['data', 'error'],
          properties: {
            data: { type: 'null' },
            error: { type: 'object', properties: { code: { type: 'string', enum: [errorCode] }, message: { type: 'string' } } },
          },
        },
      },
    },
  };
}

// ─── TSConfig helpers ──────────────────────────────────────
function findTsconfig(routerPath: string): string | null {
  let dir = path.dirname(routerPath);
  while (dir !== path.parse(dir).root) {
    const tc = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(tc)) return tc;
    dir = path.dirname(dir);
  }
  return null;
}

function loadTsconfigOptions(tsconfigPath: string | null, srcDir: string): ts.CompilerOptions {
  const defaults: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true,
    baseUrl: srcDir, paths: {}, noEmit: true, skipLibCheck: true,
  };
  if (!tsconfigPath) return defaults;
  try {
    const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (configFile.error) return defaults;
    const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(tsconfigPath));
    return {
      ...defaults,
      target: parsed.options.target || defaults.target,
      module: parsed.options.module || defaults.module,
      moduleResolution: parsed.options.moduleResolution || defaults.moduleResolution,
      paths: parsed.options.paths || defaults.paths,
      baseUrl: parsed.options.baseUrl || defaults.baseUrl,
    };
  } catch { return defaults; }
}

function detectSrcDir(routerPath: string): string {
  const parts = routerPath.split(path.sep);
  const srcIdx = parts.lastIndexOf('src');
  if (srcIdx >= 0) return parts.slice(0, srcIdx).join(path.sep) || path.parse(routerPath).root;
  return path.dirname(routerPath);
}
