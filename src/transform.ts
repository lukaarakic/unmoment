import type { Binding, NodePath } from '@babel/traverse';
import type { API, FileInfo, JSCodeshift, Options } from 'jscodeshift';
import { Analyzer, STATIC } from './analyze';
import { SourceEditor } from './edits';
import { canReplaceMoment, isMomentReplaced, PLUGINS, projectSettings } from './project';
import { typesFor } from './types';

/**
 * unmoment: rewrites Moment.js calls to the Temporal API.
 *
 * Anything that can't be proven safe is left alone and marked with a TODO comment.
 * - rules.ts: what each Moment method becomes
 * - helpers.ts: what it becomes when plain Temporal can't do the same: a function from unmoment-runtime
 * - analyze.ts: which expressions and variables are safe to convert
 * - types.ts: asks TypeScript for types the file itself doesn't show
 * - project.ts: looks for settings elsewhere in the project that change what Moment does
 * - edits.ts: writes the result into the source text, leaving all other code as it was
 * - transform.ts: ties it together, and handles TODO comments and imports
 */

// @babel/traverse is CommonJS with a `default` export.
const traverse: typeof import('@babel/traverse').default =
  require('@babel/traverse').default ?? require('@babel/traverse');

const getParser: (name: string) => { parse(source: string): any } = require('jscodeshift/src/getParser');

const TODO = 'TODO(unmoment):';
const CHECK = 'CHECK(unmoment):';
/** Functions of moment that don't make a date, and work the same in the stand-in. */
const MOMENT_ITSELF = new Set([
  'locale', 'localeData', 'locales', 'defineLocale', 'updateLocale', 'months', 'monthsShort', 'weekdays', 'weekdaysShort', 'weekdaysMin',
  'isMoment', 'isDuration', 'isDate', 'normalizeUnits', 'relativeTimeThreshold', 'relativeTimeRounding', 'now',
  'range', 'rangeFromInterval', 'rangeFromISOString', 'parseZoneRange', 'isRange', 'preciseDiff', // of plugins
]);

/** How many arguments of a helper can be anything Moment reads as a date. */
const READS_DATES: Record<string, number> = {
  toMs: 1, toDate: 1, toISOString: 1, getUnit: 1, formatDate: 1, fromNow: 1, relativeTo: 2, calendar: 1, diff: 2,
  isBefore: 2, isAfter: 2, isSame: 2, isSameOrBefore: 2, isSameOrAfter: 2, isBetween: 3,
  addTime: 1, subtractTime: 1, setUnit: 1, startOf: 1, endOf: 1, inZone: 1, toTimeZone: 1, atOffset: 1,
};
/** The type of what these give depends on the date they get. */
const GIVES_DATES = new Set(['addTime', 'subtractTime', 'setUnit', 'startOf', 'endOf', 'inZone', 'toTimeZone', 'atOffset']);

/** `x` for `toZoned(x)`, and `Date.now()` for the current time: a helper can read those faster than a Temporal date. */
function simplerDate(j: JSCodeshift, node: any, orNow: boolean): any {
  if (node?.type !== 'CallExpression') return node;
  if (node.callee.helper === 'toZoned' && node.arguments.length === 1 && node.arguments[0].type !== 'SpreadElement') return node.arguments[0];
  const { object, property } = node.callee;
  const isNow = property?.name === 'zonedDateTimeISO' && object?.property?.name === 'Now' && /^(globalThis\.)?Temporal_*$/.test(object.object.name) && node.arguments.length === 0;
  return isNow && orNow ? j.callExpression(j.memberExpression(j.identifier('Date'), j.identifier('now')), []) : node;
}

/** What was done to all files so far, for the command line to report. */
export const summary = { converted: 0, skipped: 0, usesHelpers: false, needsMoment: null as string | null, canReplaceMoment: false, isMomentReplaced: false };

export default function transformer(file: FileInfo, api: API, options: Options = {}) {
  if (!file.source.includes('moment')) return file.source;
  if (!/\.(vue|svelte)$/.test(file.path)) return transformScript(file, api, options);
  // The scripts in a component. What its template uses has to stay the same.
  const scripts = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g;
  const template = file.source.replace(scripts, '');
  return file.source.replace(scripts, (whole, open: string, source: string, close: string) => {
    const language = /\blang=["']?(\w+)/.exec(open)?.[1] ?? 'js';
    if (!/^(js|jsx|ts|tsx)$/.test(language)) return whole;
    const path = `${file.path}.${language}`;
    return open + transformScript({ path, source }, api, { ...options, template }) + close;
  });
}

/** `options.template` is the rest of a component. The names in it are in use. */
function transformScript(file: FileInfo, api: API, options: Options) {
  if (!file.source.includes('moment')) return file.source;
  const inTemplate = (name: string) => typeof options.template === 'string' && new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(options.template);
  // `<Type>value` casts are only valid in .ts files, JSX only in the others.
  const ast = getParser(/\.[cm]?ts$/.test(file.path) ? 'ts' : 'tsx').parse(file.source);
  const j = api.jscodeshift;
  const isTypeScript = /\.([cm]?ts|tsx)$/.test(file.path);

  const { values, types } = findMomentBindings(ast);
  const mocks = findMomentMocks(ast);
  const useHelpers = options.helpers !== false;
  const project = projectSettings(file.path, file.source);
  // What stays a Moment object can come from unmoment-runtime too, so that nothing needs Moment itself.
  const standIn = useHelpers && !options['keep-moment'] && !project.needsMoment;
  if (useHelpers && !options['keep-moment'] && project.needsMoment) {
    if (isMomentReplaced(file.path)) summary.isMomentReplaced = true;
    else {
      summary.canReplaceMoment = summary.needsMoment ? summary.canReplaceMoment && canReplaceMoment(project.needsMoment) : canReplaceMoment(project.needsMoment);
      summary.needsMoment ??= project.needsMoment;
    }
  }
  const imports = standIn ? findMomentImports(ast) : [];
  if (values.size === 0 && mocks.length === 0 && imports.length === 0) return file.source;

  const todos = new Map<any, Set<string>>();
  const addTodo = (path: NodePath<any>, message: string, tag = TODO) => {
    const stmt = enclosingStatement(path);
    if (!stmt) return;
    if (!todos.has(stmt)) todos.set(stmt, new Set());
    todos.get(stmt)!.add(`${tag} ${message}`);
  };

  for (const path of mocks) addTodo(path, 'converted code does not use this mock. Fake the time in another way, such as with fake timers.');

  const roots: NodePath<any>[] = [];
  for (const ref of [...values].flatMap((v) => v.referencePaths as NodePath<any>[])) {
    const parent = ref.parentPath!;
    if (parent.isCallExpression() && ref.key === 'callee') {
      roots.push(parent);
    } else if (parent.isMemberExpression() && ref.key === 'object' && !parent.node.computed) {
      const name = (parent.node.property as any).name;
      const outer = parent.parentPath!;
      if (outer.isCallExpression() && parent.key === 'callee') {
        if (useHelpers ? STATIC.has(name) : name === 'utc' || name === 'unix') roots.push(outer);
        else if (!standIn || !MOMENT_ITSELF.has(name)) addTodo(ref, `moment.${name}() is not converted yet.`);
      }
      if (name === 'now' && !useHelpers && outer.isAssignmentExpression()) {
        addTodo(ref, 'converted code ignores moment.now, in this file and in others. Fake the global Date instead.');
      }
    }
  }

  // Helpers get another name in files that already use theirs.
  const taken = new Set<string>();
  j(ast).find(j.Identifier).forEach((p) => {
    const { node, parent } = p;
    const isKey = (parent?.node.property === node || parent?.node.key === node) && !parent.node.computed && !parent.node.shorthand;
    if (!isKey) taken.add(node.name);
  });
  const names = new Map<string, string>();
  const helperName = (name: string) => {
    if (!names.has(name)) {
      let local = name;
      while (taken.has(local)) local += '_';
      names.set(name, local);
    }
    return names.get(name)!;
  };
  const helpers = new Set<string>();

  const polyfill = options.polyfill ? (options.polyfill === true || options.polyfill === 'true' ? 'temporal-polyfill' : String(options.polyfill)) : null;
  // Some files already call something else Temporal, such as `import Temporal from './history'`.
  const temporalName = !hasOtherTemporal(ast, file.source, polyfill) ? 'Temporal' : polyfill ? helperName('Temporal') : 'globalThis.Temporal';

  const editor = new SourceEditor(j, file.source, momentQuote(file.source));
  let converted = 0;
  if (project.timeZone && !useHelpers) {
    for (const path of roots) addTodo(path, 'this project sets a default time zone in moment-timezone, so nothing was converted.');
  } else {
    const trust = Boolean(options['trust-types']);
    const lookup = trust ? typesFor(file.path, file.source) : null;
    const helper = (name: string, args: any[] | null) => {
      const id = Object.assign(j.identifier(helperName(name)), { helper: name });
      args &&= args.map((arg, i) => (i < (READS_DATES[name] ?? 0) ? simplerDate(j, arg, !GIVES_DATES.has(name)) : arg));
      return args ? j.callExpression(id, args!) : id;
    };
    const english = Boolean(options.english) || !project.language;
    const analyzer = new Analyzer(j, values, types, file.source, ast.comments ?? [], lookup, trust, useHelpers ? helper : null, english, project.timeZone, project.clock, inTemplate);
    const sites = analyzer.analyze(roots);
    const nullableLater = new Set(
      analyzer.convertedVars().filter((v) => !analyzer.isDuration(v) && analyzer.isNullable(v) && analyzer.startsValid(v)),
    );
    const depth = (p: NodePath<any>) => p.getAncestry().length;

    // Inner expressions first, so outer ones are built from converted code.
    for (const site of [...sites].sort((a, b) => depth(b.path) - depth(a.path))) {
      if ('todo' in site) {
        addTodo(site.path, site.todo);
        continue;
      }
      let { path } = site;
      let node = site.build();
      if (node === path.node) continue;
      const above = path.parentPath as NodePath<any>;
      if (node.type === 'BinaryExpression' && node.operator === '!==' && above?.node.type === 'UnaryExpression' && above.node.operator === '!') {
        // !(date !== null)
        node = j.binaryExpression('===', node.left, node.right);
        path = above;
      }
      for (const { node: value, kind } of site.risks) {
        const text = file.source.slice(value.start, value.end).replace(/\s+/g, ' ');
        addTodo(path, `this throws if ${text} is not a valid ${kind}, where Moment did not.`, CHECK);
      }
      if (site.reassigns) {
        node = j.assignmentExpression('=', j.identifier(site.reassigns.identifier.name), node);
        const declaration = site.reassigns.path.parent as any;
        if (declaration.kind === 'const') {
          declaration.kind = 'let';
          editor.replaceText(declaration.start, declaration.start + 'const'.length, 'let');
        }
      }
      finishNode(node, helpers, temporalName);
      editor.replaceNode(path, node);
      // Keep the tree in step, so expressions around this one see the new code.
      (path.container as any)[path.key as any] = node;
      path.node = node;
      if (site.kind) analyzer.replaced.set(node, { kind: site.kind, certainty: site.certainty ?? 'valid' });
      converted++;
    }

    for (const variable of analyzer.convertedVars()) {
      const id = variable.identifier as any;
      const annotation = id.typeAnnotation;
      if (annotation) {
        const { start, end } = annotation.typeAnnotation;
        editor.replaceText(start, end, `${temporalName}.ZonedDateTime${analyzer.isNullable(variable) ? ' | null' : ''}`);
        annotation.typeAnnotation = j.tsTypeReference(j.tsQualifiedName(j.identifier(temporalName), j.identifier('ZonedDateTime')));
      } else if (isTypeScript && nullableLater.has(variable)) {
        editor.replaceText(id.end, id.end, `: ${temporalName}.ZonedDateTime | null`);
      }
    }
  }

  for (const [stmt, messages] of todos) {
    editor.addComments(stmt.start, [...messages].map((message) => `// ${message}`));
  }

  for (const { literal, augments } of imports) {
    const to = standInFor(literal.value, Boolean(options.polyfill) && !augments);
    if (to !== literal.value) editor.replaceText(literal.start + 1, literal.end - 1, to);
  }

  if (converted > 0) {
    if (polyfill && new RegExp(`\\b${temporalName}\\.`).test(editor.toString())) {
      addImport(ast, editor, [temporalName === 'Temporal' ? 'Temporal' : `Temporal as ${temporalName}`], polyfill);
    }
    if (helpers.size > 0) {
      const list = [...helpers].sort().map((name) => (helperName(name) === name ? name : `${name} as ${helperName(name)}`));
      // The moment entry follows the language, time zone and time that are set in Moment.
      const entry = [...(!standIn && ((project.language && !options.english) || project.timeZone || project.clock) ? ['moment'] : []), ...(polyfill === 'temporal-polyfill' ? ['polyfilled'] : [])].join('-');
      addImport(ast, editor, list, `unmoment-runtime${entry && `/${entry}`}`);
    }
    removeUnusedMomentImports(j, ast, editor, new Set([...values, ...types].map((b) => b.identifier.name).filter((name) => !inTemplate(name))));
  }
  summary.converted += converted;
  summary.usesHelpers ||= helpers.size > 0 || imports.length > 0;
  for (const messages of todos.values()) summary.skipped += messages.size;
  for (let i = 0; i < converted; i++) api.stats?.('converted');
  for (const messages of todos.values()) for (const message of messages) api.stats?.(message.replace(`${TODO} `, 'todo: '));

  return editor.toString();
}

/** Every place that names a file of Moment: imports, requires, `declare module 'moment'` and mocks in tests. */
function findMomentImports(ast: any) {
  const found: { literal: any; augments: boolean }[] = [];
  const add = (literal: any, augments = false) => {
    if (literal?.type === 'StringLiteral' && (/^moment(-timezone)?($|\/)/.test(literal.value) || PLUGINS.includes(literal.value))) found.push({ literal, augments });
  };
  traverse(ast, {
    ImportDeclaration: ({ node }) => add(node.source),
    ExportNamedDeclaration: ({ node }) => add(node.source),
    ExportAllDeclaration: ({ node }) => add(node.source),
    TSExternalModuleReference: ({ node }) => add(node.expression),
    TSImportType: ({ node }: any) => add(node.argument?.literal ?? node.argument),
    TSModuleDeclaration: ({ node }) => add(node.id, true),
    CallExpression({ node }: any) {
      const { callee } = node;
      const loads = callee.type === 'Import' || callee.name === 'require' || (callee.type === 'MemberExpression' && ['jest', 'vi', 'require'].includes(callee.object.name));
      if (loads) add(node.arguments[0]);
    },
  });
  return found;
}

/** Where unmoment-runtime has the same thing as a file of Moment. */
function standInFor(name: string, polyfill: boolean): string {
  const language = /^moment\/(?:dist\/)?locale\/([\w-]+)/.exec(name);
  if (language) return `unmoment-runtime/locale/${language[1]}`;
  if (name.startsWith('moment/min/locales')) return 'unmoment-runtime/locales';
  if (PLUGINS.includes(name)) return `unmoment-runtime/plugins/${name}${polyfill ? '-polyfilled' : ''}`;
  return `unmoment-runtime/compat${polyfill ? '-polyfilled' : ''}`;
}

/** Calls like `jest.mock('moment', ...)`, which replace Moment in tests. */
function findMomentMocks(ast: any) {
  const mocks: NodePath<any>[] = [];
  traverse(ast, {
    CallExpression(path) {
      const { callee, arguments: args } = path.node as any;
      const isMock = callee.type === 'MemberExpression' && ['jest', 'vi'].includes(callee.object.name) && ['mock', 'doMock'].includes(callee.property.name);
      if (isMock && isMomentPackage(args[0]?.value)) mocks.push(path);
    },
  });
  return mocks;
}

/** Local names for moment itself (`import moment from 'moment'`) and for its Moment type. */
function findMomentBindings(ast: any) {
  const values = new Set<Binding>();
  const types = new Set<Binding>();
  const isMoment = (node: any) => givesMoment(node?.value);
  traverse(ast, {
    Program(program) {
      for (const binding of Object.values(program.scope.bindings)) {
        const { node, parent } = binding.path as NodePath<any>;
        if (binding.constantViolations.length > 0) continue;
        if (parent?.type === 'ImportDeclaration' && isMoment((parent as any).source)) {
          const imported = node.type === 'ImportSpecifier' ? node.imported.name : 'default';
          if (imported === 'default') values.add(binding);
          else if (imported === 'Moment') types.add(binding);
        } else if (node.type === 'TSImportEqualsDeclaration') {
          if (isMoment(node.moduleReference.expression)) values.add(binding);
        } else if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && isMomentRequire(node.init) && binding.path.parentPath?.parentPath?.isProgram()) {
          // Not when it is inside an `if`, as in scripts that also work in a browser without require().
          values.add(binding);
        }
      }
      // `const moment = extendMoment(Moment)` of moment-range gives back the same function.
      for (const binding of Object.values(program.scope.bindings)) {
        const { node } = binding.path as NodePath<any>;
        if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier' || binding.constantViolations.length > 0) continue;
        const { callee, arguments: args } = node.init?.type === 'CallExpression' ? node.init : { callee: null, arguments: [] };
        const name = callee?.type === 'MemberExpression' ? callee.property.name : callee?.name;
        if (name === 'extendMoment' && args[0]?.type === 'Identifier' && values.has(program.scope.bindings[args[0].name])) values.add(binding);
      }
      program.stop();
    },
  });
  return { values, types };
}

function isMomentRequire(init: any, accepts = givesMoment): boolean {
  return init?.type === 'CallExpression' && init.callee.name === 'require' && accepts(init.arguments[0]?.value);
}

/** moment-timezone gives the same functions as moment, and adds time zones. */
function isMomentPackage(name: unknown): boolean {
  return typeof name === 'string' && /^(moment(-timezone)?|unmoment-runtime\/compat(-polyfilled)?)$/.test(name);
}

/** These plugins export Moment itself, with more methods. Their imports have to stay for those. */
function givesMoment(name: unknown): boolean {
  return isMomentPackage(name) || (typeof name === 'string' && /^(unmoment-runtime\/plugins\/)?moment-(business-days|precise-range-plugin)(-polyfilled)?$/.test(name));
}

/** The quote character the file uses for its moment import. */
function momentQuote(source: string): '"' | "'" {
  return /(['"])(?:moment(?:-timezone)?|unmoment-runtime\/compat(?:-polyfilled)?)\1/.exec(source)?.[1] === '"' ? '"' : "'";
}

function removeUnusedMomentImports(j: JSCodeshift, ast: any, editor: SourceEditor, names: Set<string>) {
  const unused = new Set([...names].filter((name) => {
    const uses = j(ast).find(j.Identifier, { name }).filter((p) => {
      const parent = p.parent.node;
      if (/^(Import\w*Specifier|TSImportEqualsDeclaration)$/.test(parent.type)) return false;
      if (parent.type === 'VariableDeclarator' && parent.id === p.node) return false;
      if (parent.type === 'MemberExpression' && parent.property === p.node && !parent.computed) return false;
      if (parent.type === 'ObjectProperty' && parent.key === p.node && !parent.computed && !parent.shorthand) return false;
      return true;
    });
    return uses.size() === 0 && j(ast).find(j.JSXIdentifier, { name }).size() === 0;
  }));

  for (const stmt of ast.program.body) {
    if (stmt.type === 'ImportDeclaration' && isMomentPackage(stmt.source.value)) {
      const rest = stmt.specifiers.filter((s: any) => !unused.has(s.local.name));
      if (rest.length === stmt.specifiers.length) continue;
      if (rest.length === 0) {
        editor.removeStatement(stmt);
      } else {
        const named = rest.filter((s: any) => s.type === 'ImportSpecifier').map((s: any) => editor.text(s));
        const other = rest.filter((s: any) => s.type !== 'ImportSpecifier').map((s: any) => editor.text(s));
        const list = [...other, ...(named.length ? [`{ ${named.join(', ')} }`] : [])].join(', ');
        const keyword = stmt.importKind === 'type' ? 'import type' : 'import';
        editor.replaceText(stmt.start, stmt.source.start, `${keyword} ${list} from `);
      }
    } else if (stmt.type === 'TSImportEqualsDeclaration' && unused.has(stmt.id.name) && isMomentPackage(stmt.moduleReference.expression?.value)) {
      editor.removeStatement(stmt);
    } else if (stmt.type === 'VariableDeclaration') {
      const all = stmt.declarations;
      const i = all.findIndex((d: any) => unused.has(d.id.name) && isMomentRequire(d.init, isMomentPackage));
      if (i < 0) continue;
      if (all.length === 1) editor.removeStatement(stmt);
      else if (i === 0) editor.replaceText(all[0].start, all[1].start, '');
      else editor.replaceText(all[i - 1].end, all[i].end, '');
    }
  }
}

/** Adds `import { names } from 'pkg'`, or a require in CommonJS files. A name can be `a as b`. */
function addImport(ast: any, editor: SourceEditor, names: string[], pkg: string) {
  const body: any[] = ast.program.body;
  const imported = new Set<string>();
  for (const s of body) {
    if (!/^Temporal\b/.test(names[0]) && s.source?.value !== pkg && !s.declarations) continue;
    for (const n of s.specifiers ?? []) if (n.local) imported.add(n.local.name);
    for (const d of s.declarations ?? []) for (const p of d.id.properties ?? []) if (p.value?.name) imported.add(p.value.name);
  }
  const missing = names.filter((n) => !imported.has(n.split(' ').at(-1)!));
  if (missing.length === 0) return;

  const { quote } = editor;
  if (body.some((s) => /^(Import|Export)\w*Declaration$/.test(s.type))) {
    const last = body.findLast((s) => s.type === 'ImportDeclaration' || s.type === 'TSImportEqualsDeclaration')
      ?? body.find((s) => s.declarations?.some((d: any) => isMomentRequire(d.init)));
    editor.addLineAfter(last, `import { ${missing.join(', ')} } from ${quote}${pkg}${quote}`);
    return;
  }
  // CommonJS: put it right after the moment require.
  const at = body.find((s) => s.type === 'TSImportEqualsDeclaration' || s.declarations?.some((d: any) => isMomentRequire(d.init)));
  editor.addLineAfter(at, `const { ${missing.join(', ').replaceAll(' as ', ': ')} } = require(${quote}${pkg}${quote})`);
}

/** Collects which unmoment-runtime functions new code calls, and gives Temporal the name it has in this file. */
function finishNode(node: any, found: Set<string>, temporalName: string) {
  if (!node || typeof node !== 'object' || typeof node.start === 'number') return;
  if (node.helper) found.add(node.helper);
  if (node.type === 'Identifier' && node.name === 'Temporal') node.name = temporalName;
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach((v) => finishNode(v, found, temporalName));
    else finishNode(value, found, temporalName);
  }
}

/** Whether the name `Temporal` stands for something else than the Temporal API, anywhere in the file. */
function hasOtherTemporal(ast: any, source: string, polyfill: string | null): boolean {
  if (!/\bTemporal\b/.test(source)) return false;
  const usedAsTemporal = /\bTemporal\.(Now|Instant|Plain\w+|ZonedDateTime|Duration)\b/.test(source);
  const isTemporalPackage = (name: unknown) => usedAsTemporal || name === polyfill || name === 'temporal-polyfill' || name === '@js-temporal/polyfill';
  /** `import { Temporal } from`, `const { Temporal } = require()` and `const Temporal = globalThis.Temporal`. */
  const isTemporal = ({ node, parent }: any) => {
    if (node.type === 'ImportSpecifier') {
      const isType = node.importKind === 'type' || parent.importKind === 'type';
      return (node.imported.name ?? node.imported.value) === 'Temporal' && !isType && isTemporalPackage(parent.source.value);
    }
    if (node.type !== 'VariableDeclarator') return false;
    if (node.id.type === 'Identifier') return node.init?.type === 'MemberExpression' && node.init.property.name === 'Temporal';
    const key = node.id.properties?.find((p: any) => p.value?.name === 'Temporal')?.key;
    return key?.name === 'Temporal' && isTemporalPackage(node.init?.arguments?.[0]?.value);
  };
  let found = false;
  traverse(ast, {
    Scopable({ scope }: any) {
      const binding = scope.getOwnBinding('Temporal');
      if (binding && !isTemporal(binding.path)) found = true;
    },
    // Types are not in the scope.
    'TSInterfaceDeclaration|TSTypeAliasDeclaration|TSModuleDeclaration|TSEnumDeclaration|TSImportEqualsDeclaration|TSTypeParameter'({ node }: any) {
      if ((node.id?.name ?? node.name?.name ?? node.name) === 'Temporal' && !node.declare) found = true;
    },
  } as any);
  return found;
}

/** The closest statement that sits in a list of statements, where a comment line can go. */
function enclosingStatement(path: NodePath<any>): any {
  return path.findParent((p) => (p.isStatement() || p.isDeclaration()) && (p.listKey === 'body' || p.listKey === 'consequent'))?.node;
}

export const parser = 'tsx';
