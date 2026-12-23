/**
 * Error Return Analyzer
 *
 * Analyzes each RETURN STATEMENT individually in handler functions
 * to extract full error types without TypeScript union collapsing.
 *
 * Supports 4 cases:
 * 1. Single error return, no data → generic schema
 * 2. Single error return, typed data → full typed data schema
 * 3. Multiple error returns, no `code` in data → anyOf
 * 4. Multiple error returns, all have `code` in data → discriminator + oneOf
 */
import ts from 'typescript';
import * as fs from 'fs';
import * as path from 'path';

// ─── Types ─────────────────────────────────────────────────
export interface ErrorReturnInfo {
  statusCode: number;
  description: string;
  errorDataSchema: any | null;
  discriminatorField?: string;
  isMultiShape: boolean;
}

export interface ActionReturnAnalysis {
  errors: ErrorReturnInfo[];
  usesCreated: boolean;
}

const NULLISH = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void;

const ERROR_CODE_TO_HTTP: Record<string, number> = {
  'ERR_BAD_REQUEST': 400,
  'ERR_UNAUTHORIZED': 401,
  'ERR_FORBIDDEN': 403,
  'ERR_NOT_FOUND': 404,
  'ERR_REDIRECT': 302,
  'ERR_UNKNOWN_ERROR': 500,
};

function isNullish(t: ts.Type): boolean {
  return !!(t.flags & NULLISH);
}

function safeGetType(sym: ts.Symbol, checker: ts.TypeChecker): ts.Type {
  const node = sym.valueDeclaration ?? sym.declarations?.[0];
  if (node) return checker.getTypeOfSymbolAtLocation(sym, node);
  return checker.getTypeOfSymbol(sym);
}

// ─── JSON Schema from type (compact, for error data) ───────
function typeToSchema(type: ts.Type, checker: ts.TypeChecker, visited = new Set<number>()): any {
  const id = (type as any).id;
  if (visited.has(id)) return {};
  visited.add(id);

  const fl = type.flags;

  if (fl & ts.TypeFlags.String) return { type: 'string' };
  if (fl & ts.TypeFlags.Number) return { type: 'number' };
  if (fl & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLiteral)) return { type: 'boolean' };
  if (fl & ts.TypeFlags.Null) return { type: 'null' };
  if (fl & (ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Unknown | ts.TypeFlags.Any)) return {};

  if (fl & ts.TypeFlags.StringLiteral) return { type: 'string', enum: [(type as ts.StringLiteralType).value] };

  if (checker.isArrayType(type)) {
    const el = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    return { type: 'array', items: el ? typeToSchema(el, checker, visited) : {} };
  }

  // Union
  if (type.isUnion()) {
    const stringLits = type.types.filter(t => t.flags & ts.TypeFlags.StringLiteral);
    if (stringLits.length === type.types.length && stringLits.length > 0) {
      return { type: 'string', enum: stringLits.map(t => (t as ts.StringLiteralType).value) };
    }
    // Filter nullish/unknown
    const meaningful = type.types.filter(t => !(t.flags & NULLISH) && !(t.flags & ts.TypeFlags.Unknown));
    if (meaningful.length === 0) return {};
    if (meaningful.length === 1) return typeToSchema(meaningful[0], checker, visited);
    // For objects, try merging or return anyOf
    return { anyOf: meaningful.map(t => typeToSchema(t, checker, new Set(visited))) };
  }

  // Object
  if (fl & ts.TypeFlags.Object) {
    const props = checker.getPropertiesOfType(type).filter(p => {
      const pt = safeGetType(p, checker);
      return pt.getCallSignatures().length === 0;
    });
    if (props.length === 0) return { type: 'object' };

    const properties: Record<string, any> = {};
    const required: string[] = [];

    for (const p of props) {
      const pt = safeGetType(p, checker);
      const isOpt = !!(p.flags & ts.SymbolFlags.Optional) || !!(pt.flags & ts.TypeFlags.Undefined);
      properties[p.getName()] = typeToSchema(pt, checker, new Set(visited));
      if (!isOpt && !(pt.flags & ts.TypeFlags.Undefined)) required.push(p.getName());
    }

    const r: any = { type: 'object', properties };
    if (required.length > 0) r.required = required;
    return r;
  }

  return {};
}

// ─── Find handler in source AST ────────────────────────────
function findHandlerNode(sourceFile: ts.SourceFile, actionName: string): ts.ArrowFunction | ts.FunctionExpression | null {
  let result: ts.ArrowFunction | ts.FunctionExpression | null = null;

  function visit(node: ts.Node) {
    if (result) return;
    // Look for property assignment: actionName: { ... handler: (arrow) }
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === actionName) {
      const obj = ts.isCallExpression(node.initializer)
        ? node.initializer.arguments[0]
        : node.initializer;
      if (obj && ts.isObjectLiteralExpression(obj)) {
        for (const prop of obj.properties) {
          if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === 'handler') {
            if (ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer)) {
              result = prop.initializer;
            }
            return;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return result;
}

// ─── Extract error info from a single return expression ────
interface SingleErrorReturn {
  code: string | null;
  httpStatus: number;
  dataSchema: any | null;
  hasDiscriminator: boolean;
  discriminatorValue: string | null;
}

function extractErrorFromReturn(
  returnExpr: ts.Expression,
  checker: ts.TypeChecker,
  defaultStatusCode: number,
): SingleErrorReturn | null {
  const exprType = checker.getTypeAtLocation(returnExpr);

  // The expression might be an IgniterResponse union or a plain object type
  // Look for variant with data: null and error: non-null
  const members = exprType.isUnion() ? exprType.types : [exprType];

  for (const member of members) {
    if (!(member.flags & ts.TypeFlags.Object) || member.isUnion()) continue;

    const dp = checker.getPropertyOfType(member, 'data');
    const ep = checker.getPropertyOfType(member, 'error');
    if (!dp || !ep) continue;

    const dt = safeGetType(dp, checker);
    const et = safeGetType(ep, checker);

    // Must be error variant: data null, error non-null and not unknown
    // (unknown error is a type artifact from IgniterResponse<T, unknown> expansion)
    if (!isNullish(dt) || isNullish(et)) continue;
    if (et.flags & ts.TypeFlags.Unknown) continue;

    // Extract error code
    const codeProp = checker.getPropertyOfType(et, 'code');
    const code = codeProp ? checker.typeToString(safeGetType(codeProp, checker)).replace(/"/g, '') : null;

    const httpStatus = code ? (ERROR_CODE_TO_HTTP[code] || defaultStatusCode) : defaultStatusCode;

    // Extract data from error
    const dataProp = checker.getPropertyOfType(et, 'data');
    let dataSchema: any = null;
    let hasDiscriminator = false;
    let discriminatorValue: string | null = null;

    if (dataProp) {
      const dataType = safeGetType(dataProp, checker);
      if (!isNullish(dataType) && !(dataType.flags & ts.TypeFlags.Unknown)) {
        dataSchema = typeToSchema(dataType, checker);
        // Check if data has a 'code' field (potential discriminator)
        if (dataSchema?.properties?.code?.enum?.length) {
          hasDiscriminator = true;
          discriminatorValue = dataSchema.properties.code.enum[0];
        }
      }
    }

    return { code, httpStatus, dataSchema, hasDiscriminator, discriminatorValue };
  }

  return null;
}

// ─── Find all return statements in a function ──────────────
function findAllReturns(funcNode: ts.ArrowFunction | ts.FunctionExpression): ts.Expression[] {
  const returns: ts.Expression[] = [];
  function visit(node: ts.Node) {
    if (ts.isReturnStatement(node) && node.expression) {
      returns.push(node.expression);
    }
    ts.forEachChild(node, visit);
  }
  visit(funcNode.body);
  return returns;
}

// ─── Main analyzer ─────────────────────────────────────────
export function analyzeErrorReturns(
  routerPath: string,
): Record<string, Record<string, ActionReturnAnalysis>> {
  const cwd = process.cwd();
  const fullPath = path.resolve(cwd, routerPath);
  const tsconfigPath = findTsconfig(fullPath);
  const srcDir = detectSrcDir(fullPath);
  const tsconfigOptions = loadTsconfigOptions(tsconfigPath, srcDir);

  const program = ts.createProgram([fullPath], { ...tsconfigOptions, noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();

  // Find all controller source files imported by the router
  const routerFile = program.getSourceFile(fullPath);
  if (!routerFile) throw new Error('Router file not found');

  // Collect all imported source files (controller files)
  const controllerFiles = new Map<string, ts.SourceFile>(); // controllerName → sourceFile
  for (const sf of program.getSourceFiles()) {
    const fileName = sf.fileName;
    if (fileName.includes('node_modules') || fileName.endsWith('.d.ts')) continue;
    if (!fileName.includes('/features/') && !fileName.includes('/controllers/')) continue;
    // Extract controller name from file path
    const baseName = path.basename(fileName, '.controller.ts');
    if (baseName) {
      controllerFiles.set(fileName, sf);
    }
  }

  // Resolve router type to get controller → action mapping
  let appRouterSym: ts.Symbol | undefined;
  ts.forEachChild(routerFile, (node) => {
    if (ts.isVariableStatement(node))
      for (const d of node.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.name.text === 'AppRouter')
          appRouterSym = checker.getSymbolAtLocation(d.name);
  });
  if (!appRouterSym) throw new Error('AppRouter not found');

  const appRouterType = safeGetType(appRouterSym, checker);
  const cp = checker.getPropertyOfType(appRouterType, 'controllers');
  if (!cp) throw new Error('controllers not found');
  const ct = safeGetType(cp, checker);

  const results: Record<string, Record<string, ActionReturnAnalysis>> = {};

  // For each controller, find its source file and analyze handlers
  for (const ctrl of checker.getPropertiesOfType(ct)) {
    const ctrlName = ctrl.getName();
    const ctrlType = safeGetType(ctrl, checker);

    // Resolve controller source file via aliased symbol
    const decl = ctrl.valueDeclaration;
    let controllerSource: ts.SourceFile | null = null;
    if (decl && ts.isPropertyAssignment(decl)) {
      const initSym = checker.getSymbolAtLocation(decl.initializer);
      const aliased = initSym ? checker.getAliasedSymbol(initSym) : null;
      const origDecl = aliased?.getDeclarations()?.[0];
      if (origDecl) {
        controllerSource = origDecl.getSourceFile();
      }
    }
    if (!controllerSource || controllerSource.fileName.includes('node_modules')) continue;

    // Resolve actions
    const actionsProp = checker.getPropertyOfType(ctrlType, 'actions');
    if (!actionsProp) continue;
    const actionsType = safeGetType(actionsProp, checker);

    const actionResults: Record<string, ActionReturnAnalysis> = {};

    for (const act of checker.getPropertiesOfType(actionsType)) {
      const actName = act.getName();

      // Get HTTP method for default status code
      const actType = safeGetType(act, checker);
      const mp = checker.getPropertyOfType(actType, 'method');
      const method = mp
        ? checker.typeToString(safeGetType(mp, checker)).replace(/"/g, '')
        : 'GET';

      const defaultStatus = method === 'POST' ? 201 : method === 'DELETE' ? 204 : 200;

      let handlerNode: ts.ArrowFunction | ts.FunctionExpression | null = null;

      // Find handler in source AST
      handlerNode = findHandlerNode(controllerSource, actName);
      if (!handlerNode) continue;

      // Detect if this action uses response.created() (→ 201 instead of 200)
      const usesCreated = detectResponseCreated(handlerNode);

      // Find all return statements
      const returnExprs = findAllReturns(handlerNode);

      // Extract error returns
      const errorReturns: SingleErrorReturn[] = [];
      for (const expr of returnExprs) {
        const err = extractErrorFromReturn(expr, checker, defaultStatus);
        if (err) errorReturns.push(err);
      }

      // If there are error returns, generate error schemas
      const schemas: ErrorReturnInfo[] = [];

      if (errorReturns.length > 0) {
        // Group by HTTP status code
        const byStatus = new Map<number, SingleErrorReturn[]>();
        for (const err of errorReturns) {
          const key = err.httpStatus;
          if (!byStatus.has(key)) byStatus.set(key, []);
          byStatus.get(key)!.push(err);
        }

        // Generate schemas per status code
        for (const [statusCode, errors] of byStatus) {
          const desc = getErrorDescription(statusCode);

          if (errors.length === 1) {
          // Case 1 or 2: single error return
          const err = errors[0];
          if (err.dataSchema) {
            // Case 2: typed data
            schemas.push({
              statusCode,
              description: desc,
              errorDataSchema: err.dataSchema,
              isMultiShape: false,
            });
          } else {
            // Case 1: no data, generic
            schemas.push({
              statusCode,
              description: desc,
              errorDataSchema: null,
              isMultiShape: false,
            });
          }
        } else {
          // Case 3 or 4: multiple error shapes
          const allHaveCode = errors.every(
            (e) => e.hasDiscriminator && e.dataSchema?.properties?.code
          );

          if (allHaveCode) {
            // Case 4: discriminator + oneOf — add title from code.enum
            const variants = errors.map((e) => {
              const schema = e.dataSchema!;
              const title = schema.properties?.code?.enum?.[0] || 'Error';
              return { title, ...schema };
            });

            schemas.push({
              statusCode,
              description: desc,
              errorDataSchema: {
                discriminator: { propertyName: 'code' },
                oneOf: variants,
              },
              discriminatorField: 'code',
              isMultiShape: true,
            });
          } else {
            // Case 3: anyOf
            schemas.push({
              statusCode,
              description: desc,
              errorDataSchema: {
                anyOf: errors.map((e) => e.dataSchema || { type: 'object' }),
              },
              isMultiShape: true,
            });
          }
        }
        }
      }

      actionResults[actName] = { errors: schemas, usesCreated };
    }

    if (Object.keys(actionResults).length > 0) {
      results[ctrlName] = actionResults;
    }
  }

  return results;
}

function getErrorDescription(code: number): string {
  const map: Record<number, string> = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 302: 'Redirect', 500: 'Internal Server Error' };
  return map[code] || `Error ${code}`;
}

/** Detect if a handler function calls response.created() anywhere in its body. */
function detectResponseCreated(handlerNode: ts.ArrowFunction | ts.FunctionExpression): boolean {
  const sourceFile = handlerNode.getSourceFile();
  const text = handlerNode.body.getText(sourceFile);
  return /\bresponse\.created\s*\(/.test(text);
}

// Helper: find controller source files in the TS program
function findControllerSources(program: ts.Program): ts.SourceFile[] {
  const sources: ts.SourceFile[] = [];
  for (const sf of program.getSourceFiles()) {
    const fn = sf.fileName;
    if (fn.includes('node_modules') || fn.endsWith('.d.ts')) continue;
    if (fn.includes('/controllers/') || fn.includes('.controller.ts')) {
      sources.push(sf);
    }
  }
  return sources;
}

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
    return ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(tsconfigPath)).options;
  } catch { return defaults; }
}

function detectSrcDir(routerPath: string): string {
  const parts = routerPath.split(path.sep);
  const srcIdx = parts.lastIndexOf('src');
  if (srcIdx >= 0) return parts.slice(0, srcIdx).join(path.sep) || path.parse(routerPath).root;
  return path.dirname(routerPath);
}
