import { existsSync } from 'node:fs';
import path from 'node:path';
import type TypeScript from 'typescript';
import type { Kind } from './rules';

// Loaded on first use, because TypeScript is large and only --trust-types needs it.
let ts: typeof TypeScript;

/**
 * Asks TypeScript for the type of an expression, for code like `moment(user.createdAt)`.
 * Works for JavaScript too, as far as TypeScript can infer the types.
 */

/** 'moment' here means a value declared as a Moment object. */
export type TypeLookup = (start: number, end: number) => Set<Kind> | null;

const SOURCE = /\.([cm]?[jt]s|[jt]sx)$/;
// One program per folder with a tsconfig.json. They are large, so only the last two are kept:
// files are visited folder by folder, and a repository can have dozens of packages.
const MAX_PROGRAMS = 2;
const programs = new Map<string, TypeScript.Program>();
// Declaration files are shared between programs, which saves most of the memory.
const declarations = new Map<string, TypeScript.SourceFile | undefined>();

export function typesFor(fileName: string, source: string): TypeLookup | null {
  ts ??= require('typescript');
  const file = path.resolve(fileName);
  if (!existsSync(file)) return null;
  const program = programFor(file);
  const sourceFile = program.getSourceFile(file.split(path.sep).join('/'));
  if (!sourceFile || sourceFile.text !== source) return null;

  const checker = program.getTypeChecker();
  return (start, end) => {
    const node = findNode(sourceFile, start, end);
    return node ? kindsOf(checker.getTypeAtLocation(node), program) : null;
  };
}

function programFor(file: string): TypeScript.Program {
  const config = ts.findConfigFile(path.dirname(file), ts.sys.fileExists);
  const manifest = ts.findConfigFile(path.dirname(file), ts.sys.fileExists, 'package.json');
  const root = path.dirname(config ?? manifest ?? file);
  const cached = programs.get(root);
  if (cached?.getSourceFile(file.split(path.sep).join('/'))) return cached;

  const parsed = config
    ? ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config ?? {}, ts.sys, root)
    : null;
  const files = new Set([file, ...(cached?.getRootFileNames() ?? [])]);
  if (!cached) {
    // Declarations can be global, so take them all. Other files matter only if they use moment.
    for (const name of parsed?.fileNames ?? []) if (/\.d\.[cm]?ts$/.test(name)) files.add(name);
    for (const name of ts.sys.readDirectory(root, undefined, ['**/node_modules', '**/dist', '**/build'])) {
      if (SOURCE.test(name) && ts.sys.readFile(name)?.includes('moment')) files.add(name);
    }
  }
  const options: TypeScript.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    ...parsed?.options,
    target: ts.ScriptTarget.ESNext,
    jsx: ts.JsxEmit.Preserve,
    allowJs: true,
    noEmit: true,
    skipLibCheck: true,
    // Shows where null and undefined are possible, even if the project doesn't check for them.
    strict: true,
    strictNullChecks: true,
  };
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile;
  host.getSourceFile = (name, settings, ...rest) => {
    if (!/\.d\.[cm]?ts$/.test(name)) return read(name, settings, ...rest);
    const key = `${name}|${typeof settings === 'object' ? settings.impliedNodeFormat : ''}`;
    if (!declarations.has(key)) declarations.set(key, read(name, settings, ...rest));
    return declarations.get(key);
  };
  const program = ts.createProgram({ rootNames: [...files], oldProgram: cached, options, host });
  programs.delete(root); // so it counts as the newest
  programs.set(root, program);
  if (programs.size > MAX_PROGRAMS) programs.delete(programs.keys().next().value!);
  return program;
}

function findNode(sourceFile: TypeScript.SourceFile, start: number, end: number): TypeScript.Node | null {
  const visit = (node: TypeScript.Node): TypeScript.Node | undefined => {
    if (node.getStart(sourceFile) === start && node.end === end) return node;
    return ts.forEachChild(node, (child) => (child.pos <= start && child.end >= end ? visit(child) : undefined));
  };
  return visit(sourceFile) ?? null;
}

/** The kinds a value can have, or null if any part of its type is something else. */
function kindsOf(type: TypeScript.Type, program: TypeScript.Program): Set<Kind> | null {
  const kinds = new Set<Kind>();
  for (const part of type.isUnion() ? type.types : [type]) {
    const kind = kindOf(part, program);
    if (!kind) return null;
    kinds.add(kind);
  }
  return kinds.size > 0 ? kinds : null;
}

function kindOf(type: TypeScript.Type, program: TypeScript.Program): Kind | null {
  if (type.flags & ts.TypeFlags.NumberLike) return 'number';
  if (type.flags & ts.TypeFlags.StringLike) return 'string';
  const symbol = type.getSymbol();
  const declaredIn = symbol?.declarations?.[0]?.getSourceFile();
  if (!symbol || !declaredIn) return null;
  if (symbol.name === 'Date' && program.isSourceFileDefaultLibrary(declaredIn)) return 'date';
  if (symbol.name === 'Moment' && /\/moment\/(ts3\.1-typings\/)?moment\.d\.ts$/.test(declaredIn.fileName)) return 'moment';
  return null;
}
