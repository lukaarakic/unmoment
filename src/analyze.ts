import type { Binding, NodePath } from '@babel/traverse';
import type { JSCodeshift } from 'jscodeshift';
import { DATE_ARGS, durationCall, helperCall, type Helper } from './helpers';
import { builders, convertCall, stringValue, type DateInput, type Kind, type Receiver, type RuleResult, type Zone } from './rules';
import type { TypeLookup } from './types';

/**
 * Decides which Moment expressions can be converted, following local variables.
 *
 * A variable is converted only if its first value, every later assignment and every
 * single use can be converted too. Otherwise all of it stays Moment, so a file never
 * ends up calling a Moment method on a Temporal object.
 */

type Path = NodePath<any>;

type Converted = Receiver & {
  kind: Kind;
  /** The version of `node` that can be null instead of throwing, when that is a different one. */
  safe?: () => any;
  /** False when this is the very object a variable holds, not a new one. */
  fresh: boolean;
  /** The variable whose object this chain changes in place, as in `m.add(1, 'day')`. */
  mutates: Binding | null;
  /** Set when this can hold an invalid date or NaN, because no real date was built from it. */
  unchecked?: boolean;
};
type Failed = { todo: string };

/**
 * How much is certain about a value's type:
 * - valid: it is a valid date or whole number
 * - typed: it is a Date or number, but it can be invalid or NaN
 * - declared: its type says so, but at runtime it could be anything, such as undefined
 */
export type Certainty = 'valid' | 'typed' | 'declared';

/** Something converted code relies on: it throws if `node` is not a valid `kind`. */
export type Risk = { node: any; kind: string };

/** A piece of code to replace as a whole, or the reason it has to stay. */
export type Site = { path: Path; build: () => any; risks: Risk[]; kind: Kind | null; certainty?: Certainty; reassigns?: Binding; nullable?: boolean; zone?: Zone } | (Failed & { path: Path });

const ISO_DATE = /^\d{4}-\d\d-\d\d$/;
const ISO_LOCAL = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/;
const ISO_ANY = /^\d{4}-\d\d-\d\d/;
const ISO_INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/;

export type Inferred = { kind: Kind; certainty: Certainty };

export class Analyzer {
  private readonly b;
  /** Variables holding a moment object: null while convertible, else why not. */
  private readonly vars = new Map<Binding, string | null>();
  private readonly zones = new Map<Binding, Zone>();
  /** Variables that can hold null, for an invalid date. */
  private readonly nullable = new Set<Binding>();
  private readonly kinds = new Map<Binding, 'moment' | 'duration'>();
  /** Variables whose moment object is changed in place. */
  private readonly changed = new Set<Binding>();
  /** Set when native code was built from something that can be null. */
  private readNullable = false;
  /** Bindings already looked at that don't hold a moment object. */
  private readonly notMoment = new Set<Binding>();
  /** What the code built since the last reset relies on. */
  private risks: Risk[] = [];
  /** Types of nodes that were already replaced by converted code. */
  readonly replaced = new Map<any, Inferred>();

  constructor(
    private readonly j: JSCodeshift,
    private readonly momentBindings: Set<Binding>,
    private readonly momentTypes: Set<Binding>,
    private readonly code: string,
    private readonly comments: { start: number; end: number }[],
    private readonly types: TypeLookup | null,
    /** Convert code that relies on declared types or on dates being valid. */
    private readonly trust: boolean,
    /** Builds calls to unmoment-runtime. Null to only write plain Temporal. */
    private readonly helper: Helper | null,
    /** False if the project may use Moment in another language than English. */
    private readonly english: boolean,
    /** True if the project sets another time zone than the computer's with moment.tz.setDefault(). */
    private readonly customZone: boolean,
    /** True if something sets the time with `moment.now = ...`. */
    private readonly customClock: boolean,
    /** Whether the template of a component uses a name. */
    private readonly inTemplate: (name: string) => boolean = () => false,
  ) {
    this.b = builders(j);
  }

  /** Whether a converted variable can hold null. */
  isNullable(variable: Binding): boolean {
    return this.nullable.has(variable);
  }

  /** Whether a converted variable starts with a value that can't be null, though it can hold null later. */
  startsValid(variable: Binding): boolean {
    if (!(variable.path.node as any).init) return true;
    const value = this.convert(variable.path.get('init') as Path);
    return Boolean(value && 'kind' in value && !value.nullable);
  }

  isDuration(variable: Binding): boolean {
    return this.kinds.get(variable) === 'duration';
  }

  /** Variables that will hold a Temporal.ZonedDateTime. */
  convertedVars(): Binding[] {
    return [...this.vars].filter(([, why]) => why === null).map(([v]) => v);
  }

  /** Finds every place to convert, given all `moment(...)` calls in the file. */
  analyze(roots: Path[]): Site[] {
    // Registers variables; a variable initialised from another one is found through its uses.
    const queue = [...roots];
    const seen = new Set<any>();
    for (let path = queue.pop(); path; path = queue.pop()) {
      const declared = this.declaredVariable(path);
      if (!declared || seen.has(declared)) continue;
      seen.add(declared);
      if (this.isMomentVar(declared)) queue.push(...declared.referencePaths);
    }

    // One unconvertible variable can make others unconvertible, so repeat until nothing changes.
    for (let changed = true; changed; ) {
      changed = false;
      for (const [binding, why] of this.vars) {
        if (why !== null) continue;
        const state = () => `${this.zones.get(binding)} ${this.nullable.has(binding)} ${this.changed.size}`;
        const before = state();
        const problem = this.problemWith(binding);
        if (before !== state()) changed = true;
        if (problem) {
          this.vars.set(binding, problem);
          changed = true;
        }
      }
    }

    const sites = new Map<any, Site>();
    for (const path of [...roots, ...this.convertedVars().flatMap((v) => v.referencePaths)]) {
      const site = this.siteOf(path);
      if (!sites.has(site.path.node)) sites.set(site.path.node, site);
    }
    // A variable must never be converted in one place and not in another.
    for (const variable of this.convertedVars()) {
      const places = [this.firstValue(variable)!, ...(variable.constantViolations as Path[]).map((v) => v.get('right') as Path)];
      if (places.some((p) => 'todo' in this.site(p, 'moment')) || variable.referencePaths.some((r) => 'todo' in this.siteOf(r))) {
        throw new Error(`unmoment: '${variable.identifier.name}' would be converted only partly. Please report this file.`);
      }
    }
    return [...sites.values()];
  }

  /** The variable whose initial value contains this expression at the start of its chain. */
  private declaredVariable(path: Path): Binding | null {
    let p: Path | null = path;
    while (p && !p.isStatement()) {
      if (p.parentPath?.isVariableDeclarator() && p.key === 'init') {
        const id = p.parentPath.node.id as any;
        return id.type === 'Identifier' ? (p.scope.getBinding(id.name) ?? null) : null;
      }
      if (p.parentPath?.isAssignmentExpression() && p.key === 'right') {
        const left = p.parentPath.node.left as any;
        const binding = left.type === 'Identifier' ? p.scope.getBinding(left.name) : null;
        return binding && binding.path.isVariableDeclarator() && !(binding.path.node as any).init ? binding : null;
      }
      p = p.parentPath;
    }
    return null;
  }

  private isMomentVar(binding: Binding): boolean {
    if (this.vars.has(binding)) return true;
    if (this.notMoment.has(binding)) return false;
    this.notMoment.add(binding); // guards against `const a = a.clone()`
    if (!binding.path.isVariableDeclarator() || (binding.path.node.id as any).type !== 'Identifier') return false;
    const first = this.firstValue(binding);
    if (!first) return false;
    const value = this.convert(first);
    if (!value || ('kind' in value && !isDateKind(value.kind))) return false;
    this.notMoment.delete(binding);
    this.vars.set(binding, 'todo' in value ? value.todo : null);
    if (!('todo' in value)) {
      this.zones.set(binding, value.zone);
      this.kinds.set(binding, value.kind as 'moment');
      if (value.nullable) this.nullable.add(binding);
    }
    return true;
  }

  /** The initial value of a variable, or for `let m;` the first one assigned to it. */
  private firstValue(binding: Binding): Path | null {
    const init = binding.path.get('init') as Path;
    if (init.node) return init;
    const first = binding.constantViolations[0] as Path | undefined;
    const inLoop = binding.path.parentPath?.parentPath?.isForXStatement();
    return this.helper && !inLoop && first?.node.type === 'AssignmentExpression' ? (first.get('right') as Path) : null;
  }

  /**
   * Whether a variable is given the object of another variable, and one of them is changed in place.
   * Moment then changes both, while Temporal dates never change.
   */
  private sharesChanges(binding: Binding, value: Converted, path: Path): boolean {
    if (value.mutates) return true;
    if (value.fresh) return false;
    const sources = this.sources(path);
    if (!sources) return true;
    for (const source of sources) {
      // What one variable is changed by counts for all that share its object.
      if (this.changed.has(source) || this.changed.has(binding)) {
        this.changed.add(source).add(binding);
        return true;
      }
    }
    return false;
  }

  /** The variables a value can be the object of. Null if it could be the object of something else. */
  private sources(path: Path): Binding[] | null {
    const { node } = path;
    if (node.type === 'Identifier') {
      const binding = path.scope.getBinding(node.name);
      return binding && this.vars.has(binding) ? [binding] : null;
    }
    let parts: Path[];
    if (node.type === 'ConditionalExpression') parts = [path.get('consequent') as Path, path.get('alternate') as Path];
    else if (node.type === 'CallExpression' && ['max', 'min'].includes(node.callee.property?.name)) {
      const args = path.get('arguments') as Path[];
      parts = args.length === 1 && args[0].node.type === 'ArrayExpression' ? (args[0].get('elements') as unknown as Path[]) : args;
    } else return null;
    const found: Binding[] = [];
    for (const part of parts) {
      const value = part.node && this.convert(part);
      if (!value || 'todo' in value) return null;
      if (value.fresh) continue;
      const sources = this.sources(part);
      if (!sources) return null;
      found.push(...sources);
    }
    return found;
  }

  private problemWith(binding: Binding): string | null {
    const name = binding.identifier.name;
    if (binding.scope.path.isProgram() && this.inTemplate(name)) return 'the template uses it.';
    const init = this.firstValue(binding)!;
    const value = this.convert(init);
    if (!value) return 'its value is not a moment object.';
    if ('todo' in value) return value.todo;
    if (value.nullable) this.nullable.add(binding);
    const kind = this.kinds.get(binding);
    if (value.zone === 'any') this.zones.set(binding, 'any');
    const risk = this.riskOf(() => this.buildDate(init));
    if (risk) return risk;
    const shared = 'it shares one mutable moment object with another variable. Use clone() first.';
    if (this.sharesChanges(binding, value, init)) return shared;

    const annotation = (binding.identifier as any).typeAnnotation;
    if (annotation && !this.isMomentType(annotation.typeAnnotation, binding.path)) {
      return 'its type annotation is not Moment.';
    }

    let mutated = false;
    for (const violation of binding.constantViolations as Path[]) {
      mutated = true;
      const { node } = violation;
      if (node.type !== 'AssignmentExpression' || node.operator !== '=' || node.left.type !== 'Identifier' || !violation.parentPath?.isExpressionStatement()) {
        return 'it is reassigned in a way unmoment does not follow.';
      }
      const next = this.convert(violation.get('right') as Path);
      if (!next) return 'it is also assigned something that is not a known moment object.';
      if ('todo' in next) return next.todo;
      if (next.kind !== kind) return 'it is also assigned something that is not a moment object.';
      if (next.nullable) this.nullable.add(binding);
      const nextRisk = this.riskOf(() => this.buildDate(violation.get('right') as Path));
      if (nextRisk) return nextRisk;
      const zones = new Set([next.zone, this.zones.get(binding)!]);
      if (zones.size > 1) {
        if (zones.has('utc')) return 'it switches between local time and UTC.';
        this.zones.set(binding, 'any');
      }
      if (next.mutates === binding) this.changed.add(binding);
      else if (this.sharesChanges(binding, next, violation.get('right') as Path)) return shared;
    }

    for (const ref of binding.referencePaths as Path[]) {
      if (ref.node.type !== 'Identifier') return 'it is exported.';
      const site = this.siteOf(ref);
      if ('todo' in site) return site.todo;
      if (site.reassigns) {
        mutated = true;
        this.changed.add(binding);
        if (site.nullable) this.nullable.add(binding);
        if (site.zone !== this.zones.get(binding)) this.zones.set(binding, 'any');
      }
    }

    // Uses Babel doesn't list as references, such as `typeof m` in a type.
    const known = new Set<any>([binding.identifier, ...binding.referencePaths.map((r) => r.node)]);
    for (const v of binding.constantViolations as Path[]) known.add(v.node.left);
    let hidden = false;
    binding.scope.path.traverse({
      TSTypeQuery(p) {
        const target = p.node.exprName as any;
        if (target.type === 'Identifier' && target.name === name && !known.has(target)) hidden = true;
      },
    });
    if (hidden) return 'its type is used elsewhere.';

    // `for (let m = ...)` gives closures a copy per iteration, unlike a shared moment object.
    const declaration = binding.path.parentPath;
    if (mutated && declaration?.parentPath?.isForStatement()) {
      const home = binding.path.getFunctionParent()?.node;
      if (binding.referencePaths.some((r) => r.getFunctionParent()?.node !== home)) {
        return 'a function inside the loop uses it while the loop changes it.';
      }
    }
    return null;
  }

  isMomentType(type: any, path: Path): boolean {
    if (type?.type !== 'TSTypeReference') return false;
    const name = type.typeName;
    if (name.type === 'Identifier') return this.momentTypes.has(path.scope.getBinding(name.name)!);
    return (
      name.type === 'TSQualifiedName' &&
      name.left.type === 'Identifier' &&
      name.right.name === 'Moment' &&
      this.momentBindings.has(path.scope.getBinding(name.left.name)!)
    );
  }

  /** Converts an expression that starts from moment. Null when it has nothing to do with moment. */
  private convert(path: Path): Converted | Failed | null {
    const { node } = path;
    if (node.type === 'Identifier') {
      const binding = path.scope.getBinding(node.name);
      if (!binding || !this.isMomentVar(binding)) return null;
      if (this.vars.get(binding) !== null) return { todo: `'${node.name}' stays a Moment object.` };
      return this.converted(node, {
        kind: this.kinds.get(binding)!, fresh: false, mutates: null, zone: this.zones.get(binding)!, nullable: this.nullable.has(binding),
      });
    }
    if (node.type === 'ConditionalExpression') return this.convertConditional(path);
    if (node.type !== 'CallExpression') return null;

    const callee = path.get('callee') as Path;
    if (callee.node.type === 'Identifier') {
      return this.momentBindings.has(path.scope.getBinding(callee.node.name)!) ? this.convertRoot(path) : null;
    }
    if (callee.node.type !== 'MemberExpression') return null;
    const receiverPath = callee.get('object') as Path;
    if (receiverPath.node.type === 'Identifier' && this.momentBindings.has(path.scope.getBinding(receiverPath.node.name)!)) {
      return this.convertStatic(path, callee.node.computed ? '' : callee.node.property.name);
    }
    const receiver = this.convert(receiverPath);
    if (!receiver || 'todo' in receiver) return receiver;
    if (!isDateKind(receiver.kind)) return null;
    if (callee.node.computed) return { todo: 'computed method names are not converted.' };

    const { property } = callee.node;
    if (this.losesComment(path, receiverPath.node.end)) return { todo: 'a comment inside this chain would be lost.' };
    if (node.arguments.some((a: any) => a.type === 'SpreadElement')) return { todo: 'spread arguments are not converted.' };

    const args = path.get('arguments') as Path[];
    if (property.name === 'clone' && args.length === 0 && (receiver.fresh || receiver.kind === 'duration')) return receiver;
    const result = this.convertMethod(receiver, property.name, node.arguments, args);
    if ('todo' in result) return result;

    const zone = result.zone ?? receiver.zone;
    const nullable = result.nullable ?? false;
    if (result.kind !== 'moment') {
      // `m.add(1, 'day').format()` both changes m and reads it.
      if (receiver.mutates) return { todo: this.changesInPlace(receiver.mutates) };
      const unchecked = receiver.unchecked || nullable || property.name === 'diff';
      return this.converted(result.node, { kind: result.kind, fresh: true, mutates: null, zone, unchecked, nullable: false });
    }
    if (result.mutates) {
      if (receiver.fresh) return this.converted(result.node, { kind: 'moment', fresh: true, mutates: null, zone, nullable });
      const base = receiver.mutates ?? this.baseVariable(receiverPath);
      if (!base) return { todo: 'this changes a moment object that is also used elsewhere. Use clone() first.' };
      if (zone !== receiver.zone && [zone, receiver.zone].includes('utc')) {
        return { todo: 'a variable that switches between local time and UTC is not converted.' };
      }
      return this.converted(result.node, { kind: 'moment', fresh: false, zone, nullable, mutates: base });
    }
    // clone()
    if (receiver.mutates) return { todo: this.changesInPlace(receiver.mutates) };
    return this.converted(result.node, { kind: 'moment', fresh: true, mutates: null, zone, nullable });
  }

  /** Converts a method to plain Temporal if that behaves the same for sure, and else to a helper function. */
  private convertMethod(receiver: Converted, method: string, args: any[], paths: Path[]): RuleResult {
    const { helper } = this;
    const input = {
      j: this.j,
      helper: helper!,
      args,
      value: (i: number) => this.argument(paths[i]),
    };
    this.readNullable = false;
    if (receiver.kind === 'duration') return durationCall(receiver.node, method, input);
    // Native code needs to know the time zone to compare days, and only writes English.
    const helperOnly = (receiver.zone === 'any' && Object.hasOwn(DATE_ARGS, method)) || (method === 'format' && !this.english) ||
      (method === 'local' && this.customZone) || (this.customClock && args.length === 0 && Object.hasOwn(DATE_ARGS, method));
    if (helper && helperOnly) this.readNullable = true;

    let native: RuleResult | null = null;
    const risks = this.collectRisks(() => {
      native = convertCall(this.j, receiver, method, args, (i) => this.input(paths[i]), (amount) => this.assumeWhole(amount));
    });
    const result = native as unknown as RuleResult;
    const { readNullable } = this;
    this.readNullable = false;
    if (!helper || (!('todo' in result) && !readNullable && (this.trust || risks.length === 0))) {
      this.risks.push(...risks);
      return result;
    }
    const date: Receiver = {
      node: receiver.safe ? receiver.safe() : receiver.node,
      epochMs: () => this.safeMs(receiver),
      zone: receiver.zone,
      nullable: receiver.nullable,
    };
    // Reading the date for a helper is no risk.
    let converted: RuleResult | null = null;
    const helperRisks = this.collectRisks(() => {
      converted = helperCall(date, method, input);
    });
    if (this.trust) this.risks.push(...helperRisks);
    const done = converted as unknown as RuleResult;
    this.readNullable = false;
    return done;
  }

  /** Milliseconds that are NaN, instead of an error, when a date is invalid. */
  private safeMs(value: Converted): any {
    return value.nullable && value.kind === 'moment' ? this.helper!('toMs', [value.safe!()]) : value.epochMs();
  }

  /** An argument for a helper: converted if it is a moment object, or as it is written. */
  private argument(path: Path): any {
    const value = this.convert(path);
    if (!value || 'todo' in value || !isDateKind(value.kind) || value.mutates) return path.node;
    return value.safe ? value.safe() : value.node;
  }

  /** Converts `condition ? moment(a) : moment(b)`. */
  private convertConditional(path: Path): Converted | Failed | null {
    const a = this.convert(path.get('consequent') as Path);
    const b = this.convert(path.get('alternate') as Path);
    if (!a || !b) return null;
    if ('todo' in a) return a;
    if ('todo' in b) return b;
    if (a.kind !== b.kind || !isDateKind(a.kind) || a.mutates || b.mutates) return null;
    if (this.comments.some((c) => c.start >= path.node.start && c.end <= path.node.end)) return { todo: 'a comment inside this expression could be lost.' };
    if (a.zone !== b.zone && [a.zone, b.zone].includes('utc')) return { todo: 'this is either in local time or in UTC.' };
    const pick = (read: (value: Converted) => any) => this.j.conditionalExpression(path.node.test, read(a), read(b));
    return this.converted(null, {
      kind: a.kind,
      fresh: a.fresh && b.fresh,
      mutates: null,
      zone: a.zone === b.zone ? a.zone : 'any',
      nullable: a.nullable || b.nullable,
      unchecked: a.unchecked || b.unchecked,
    }, () => pick((v) => (v.safe ? v.safe() : v.node)));
  }

  private converted(node: any, rest: Omit<Converted, 'node' | 'epochMs' | 'safe'>, build?: () => any): Converted {
    const analyzer = this;
    const get = build ?? (() => node);
    return {
      get node() {
        if (rest.nullable) analyzer.readNullable = true;
        return get();
      },
      safe: get,
      epochMs: () => {
        if (rest.kind === 'duration' && this.helper) return this.helper('durationAs', [get(), this.j.stringLiteral('ms')]);
        if (!rest.nullable) return this.b.member(get(), 'epochMilliseconds');
        this.readNullable = true;
        return this.helper ? this.helper('toMs', [get()]) : get();
      },
      ...rest,
    };
  }

  /** Why code can't be converted without trusting types, or null if it can. */
  private riskOf(build: () => any): string | null {
    return this.explainRisk(this.collectRisks(build));
  }

  /** Builds everything in an expression, so that all its risks are seen. */
  private buildDate(path: Path) {
    const value = this.convert(path);
    return value && 'node' in value ? (value.safe ? value.safe() : value.node) : null;
  }

  private explainRisk([risk]: Risk[]): string | null {
    if (!risk || this.trust) return null;
    return `it would throw if ${this.source(risk.node)} is not a valid ${risk.kind}. Use --trust-types if it always is.`;
  }

  private collectRisks(build: () => any): Risk[] {
    const before = this.risks;
    this.risks = [];
    build();
    const risks = this.risks;
    this.risks = before;
    return risks;
  }

  private source(node: any): string {
    return this.code.slice(node.start, node.end).replace(/\s+/g, ' ');
  }

  private assumeWhole(node: any) {
    const value = node.type === 'UnaryExpression' && node.operator === '-' ? node.argument : node;
    if (value.type === 'NumericLiteral' && Number.isInteger(value.value)) return;
    if (this.replaced.get(node)?.certainty === 'valid') return;
    this.risks.push({ node, kind: 'whole number' });
  }

  private changesInPlace(binding: Binding): string {
    const { name } = binding.identifier;
    return `this chain changes '${name}' in place and also uses the result. Use ${name}.clone() if that was not intended.`;
  }

  private baseVariable(path: Path): Binding | null {
    let node = path.node;
    while (node.type === 'CallExpression') node = node.callee.object;
    const binding = node.type === 'Identifier' ? path.scope.getBinding(node.name) : null;
    return binding && this.vars.has(binding) ? binding : null;
  }

  /** Converts `moment()`, `moment(value)`, `moment(value, format)`, and the same for `moment.utc`. */
  private convertRoot(path: Path, zone: Zone = 'local'): Converted | Failed {
    const args = path.get('arguments') as Path[];
    if (this.losesComment(path, path.node.start)) return { todo: 'a comment inside this call would be lost.' };
    if (args.some((a) => a.node.type === 'SpreadElement')) return { todo: 'spread arguments are not converted.' };
    if (args.length === 0 && this.helper && (this.customClock || (this.customZone && zone === 'local'))) {
      const { j } = this;
      const now = this.helper('toZoned', zone === 'utc' ? [j.identifier('undefined'), j.stringLiteral('utc')] : []);
      return this.converted(now, { kind: 'moment', fresh: true, mutates: null, zone: this.customZone && zone === 'local' ? 'any' : zone, nullable: false });
    }
    if (args.length === 0) {
      const now = this.converted(this.now(zone), { kind: 'moment', fresh: true, mutates: null, zone, nullable: false });
      return Object.assign(now, { epochMs: () => this.b.call(this.j.identifier('Date'), 'now') });
    }
    const { helper } = this;
    if (args.length > 1) {
      const name = zone === 'utc' ? 'moment.utc' : 'moment';
      return helper ? this.parsing(args, zone) : { todo: `${name}(...) with a format (parsing) is not converted yet.` };
    }
    const input = this.input(args[0]);
    const utc = zone === 'utc' ? [this.j.stringLiteral('utc')] : [];
    // Temporal dates never change, so there is no need to copy one.
    const isConverted = zone === 'local' && this.argument(args[0]) !== args[0].node;
    const isVariable = zone === 'local' && args[0].node.type === 'Identifier' && !('todo' in input) && input.zone != null;
    const read = () => (isConverted || isVariable ? this.argument(args[0]) : helper!('toZoned', [this.argument(args[0]), ...utc]));
    if ('todo' in input || (zone === 'local' && (input.zone === null || this.customZone))) {
      if (helper) return this.helperRoot(args[0], zone, read);
      return 'todo' in input ? input : { todo: "can't tell whether the copied moment object is in local time or UTC." };
    }
    // moment(other) copies the time zone mode of the other moment object.
    return this.root(input, zone === 'utc' ? zone : (input.zone ?? 'local'), read);
  }

  /** A date read by a helper, for a value that could be anything. */
  private helperRoot(arg: Path | null, zone: Zone, read: () => any): Converted {
    const kinds = arg && this.kindsOf(arg);
    // Only a moment object brings its own time zone.
    const own = zone === 'local' && (this.customZone || !(kinds && !kinds.has('moment')));
    return this.converted(null, { kind: 'moment', fresh: true, mutates: null, zone: own ? 'any' : zone, nullable: true }, read);
  }

  /** What a value can be, or null if nothing is known. */
  private kindsOf(path: Path): Set<Kind> | null {
    if (stringValue(path.node) !== null || path.node.type === 'TemplateLiteral') return new Set<Kind>(['string']);
    const value = this.convert(path);
    if (value) return new Set<Kind>(['todo' in value ? 'moment' : value.kind]);
    const inferred = this.inferKind(path);
    return inferred ? new Set([inferred.kind]) : this.typesOf(path.node);
  }

  /** Converts `moment(value, format, strict)`. */
  private parsing(args: Path[], zone: Zone, helper = 'parseDate', timeZone: any = zone === 'utc' ? this.j.stringLiteral('utc') : null): Converted | Failed {
    const { j } = this;
    const nodes = args.map((a) => a.node);
    if (nodes.length > 3 || (nodes[2] && nodes[2].type !== 'BooleanLiteral')) {
      return { todo: 'parsing with a language, or with a third argument other than true or false, is not converted.' };
    }
    const formats = nodes[1].type === 'ArrayExpression' ? nodes[1].elements : [nodes[1]];
    const isConstant = (n: any) =>
      n?.type === 'MemberExpression' && !n.computed && ['ISO_8601', 'RFC_2822'].includes(n.property.name) &&
      n.object.type === 'Identifier' && this.momentBindings.has(args[1].scope.getBinding(n.object.name)!);
    const convert = (n: any) => (isConstant(n) ? this.helper!(n.property.name, null as any) : n);
    const format = !formats.some(isConstant) ? nodes[1] : nodes[1].type === 'ArrayExpression' ? j.arrayExpression(formats.map(convert)) : convert(nodes[1]);
    const strict = nodes[2] ?? (timeZone ? j.booleanLiteral(false) : null);
    return this.helperRoot(args[0], zone, () => this.helper!(helper, [
      this.argument(args[0]), format, ...(strict ? [strict] : []), ...(timeZone ? [timeZone] : []),
    ]));
  }

  /** A new date from an input. It is only built when something needs more than its milliseconds. */
  private root(input: DateInput, zone: Zone, read?: () => any): Converted {
    const nullable = Boolean(this.helper && read && (input.nullable || (input.unchecked && !this.trust)));
    const analyzer = this;
    return {
      get node() {
        if (nullable) analyzer.readNullable = true;
        return input.zoned(zone, zone);
      },
      safe: nullable ? read : () => input.zoned(zone, zone),
      epochMs: () => input.epochMs(zone),
      kind: 'moment',
      fresh: true,
      mutates: null,
      zone,
      nullable,
      unchecked: input.unchecked,
    };
  }

  /** Converts `moment.utc(...)`, `moment.unix(seconds)` and other functions of moment itself. */
  private convertStatic(path: Path, name: string): Converted | Failed | null {
    if (name === 'utc') return this.convertRoot(path, 'utc');
    const { node } = path;
    const args = path.get('arguments') as Path[];
    if (!STATIC.has(name) || (name !== 'unix' && !this.helper)) return null;
    if (this.losesComment(path, node.start)) return { todo: 'a comment inside this call would be lost.' };
    if (name !== 'max' && name !== 'min' && node.arguments.some((a: any) => a.type === 'SpreadElement')) return { todo: 'spread arguments are not converted.' };
    if (name === 'duration') {
      if (args.length > 2) return { todo: 'moment.duration() takes two arguments.' };
      return this.converted(this.helper!('toDuration', node.arguments), { kind: 'duration', fresh: true, mutates: null, zone: 'local', nullable: false });
    }
    if (name === 'parseZone') {
      if (args.length > 1) return this.parsing(args, 'any', 'parseZone');
      return this.converted(null, { kind: 'moment', fresh: true, mutates: null, zone: 'any', nullable: true }, () =>
        this.helper!('parseZone', args.map((a) => this.argument(a))));
    }
    if (name === 'max' || name === 'min') return this.extreme(name, args);
    if (name === 'tz') {
      const last = args.at(-1)?.node;
      if (!last || args.length > 4) return { todo: 'moment.tz() is only converted in the form moment.tz(value, zone).' };
      const read = (args.length < 3 ? ['toZoned', () => [args.length === 2 ? this.argument(args[0]) : this.j.identifier('undefined'), last]] : null) as
        [string, () => any[]] | null;
      if (!read) return this.parsing(args.slice(0, -1), 'any', 'parseDate', last);
      const nullable = args.length === 2;
      return this.converted(null, { kind: 'moment', fresh: true, mutates: null, zone: 'any', nullable }, () => this.helper!(read[0], read[1]()));
    }

    if (node.arguments.length !== 1) return { todo: 'moment.unix() takes one argument.' };
    const seconds = node.arguments[0];
    const whole = this.replaced.get(seconds)?.certainty === 'valid' || (seconds.type === 'NumericLiteral' && Number.isInteger(seconds.value));
    const product = () => this.j.binaryExpression('*', seconds, this.j.numericLiteral(1000));
    const ms = () => (whole ? product() : this.truncate(product()));
    // NaN compares the same as an invalid moment object, so only building a date is a risk.
    const zoned = (zone: Zone) => {
      if (!whole) this.risks.push({ node: seconds, kind: 'number' });
      return this.zonedFromMs(ms(), zone);
    };
    const epochMs = () => {
      if (!whole && !this.trust) this.risks.push({ node: seconds, kind: 'number' });
      return ms();
    };
    return this.root({ zoned, epochMs, unchecked: !whole }, 'local', () => this.helper!('toZoned', [product()]));
  }

  /** Converts `moment.max(a, b)`, which gives back one of its arguments, or `moment.max(list)`. */
  private extreme(name: 'max' | 'min', paths: Path[]): Converted | Failed {
    const helper = name === 'max' ? 'latest' : 'earliest';
    const dates = paths.length === 1 && paths[0].node.type === 'ArrayExpression' ? (paths[0].get('elements') as unknown as Path[]) : paths;
    const values = dates.map((d) => (d.node && d.node.type !== 'SpreadElement' ? this.convert(d) : null));
    let args: any[];
    let fresh = false;
    let zones = new Set<Zone>();
    if (dates.length > 0 && values.every((v): v is Converted => v !== null && !('todo' in v) && v.kind === 'moment' && !v.mutates)) {
      fresh = values.every((v) => v.fresh);
      zones = new Set(values.map((v) => v.zone));
      // Which one it is, and so its time zone, is only known when the code runs.
      args = dates.map((d, i) =>
        values[i]!.zone === 'utc' && zones.size > 1 ? this.helper!('inZone', [this.argument(d), this.j.stringLiteral('utc')]) : this.argument(d));
    } else if (values.some((v) => v && !('todo' in v))) {
      return { todo: 'only some of these dates can be converted.' };
    } else if (paths.length === 1 && paths[0].node.type !== 'SpreadElement') {
      args = [paths[0].node];
    } else {
      args = [this.j.arrayExpression(paths.map((p) => p.node))];
    }
    const zone = zones.size === 1 ? [...zones][0] : 'any';
    return this.converted(null, { kind: 'moment', fresh, mutates: null, zone, nullable: true }, () => this.helper!(helper, args));
  }

  /** Date drops fractions of a millisecond, while Temporal throws on them. */
  private truncate(ms: any) {
    return this.b.call(this.j.identifier('Math'), 'trunc', [ms]);
  }

  private zonedFromMs(ms: any, zone: Zone) {
    const { b } = this;
    return b.call(b.temporal('Instant', 'fromEpochMilliseconds', [ms]), 'toZonedDateTimeISO', [b.timeZone(zone)]);
  }

  /** Whether a call has a comment, from offset `from` on, that is not inside one of its arguments. */
  private losesComment({ node }: Path, from: number): boolean {
    return this.comments.some(
      (c) => c.start >= from && c.end <= node.end && !node.arguments.some((a: any) => a.start <= c.start && c.end <= a.end),
    );
  }

  private now(zone: Zone) {
    return this.j.callExpression(
      this.b.member(this.j.identifier('Temporal'), 'Now', 'zonedDateTimeISO'),
      zone === 'utc' ? [this.b.timeZone('utc')] : [],
    );
  }

  private input(path: Path): DateInput | Failed {
    const { j, b } = this;
    const { node } = path;
    const fromMs = (ms: () => any, certainty: Certainty, kind: string, zone?: null): DateInput => {
      const assume = (isRisk: boolean) => {
        if (isRisk) this.risks.push({ node, kind });
      };
      return {
        zoned: (z) => {
          assume(certainty !== 'valid');
          return this.zonedFromMs(ms(), z);
        },
        epochMs: () => {
          // A number can be beyond the range of dates, which gives an invalid moment object.
          assume(certainty === 'declared' || (certainty === 'typed' && kind === 'number' && !this.trust));
          return ms();
        },
        zone,
        unchecked: certainty !== 'valid',
      };
    };

    const value = this.convert(path);
    // A moment object that stays Moment can still be compared with.
    const staysMoment = () => fromMs(() => b.call(node, 'valueOf'), 'declared', 'Moment object', null);
    if (value && 'todo' in value) return this.isOnly(this.typesOf(node), 'moment') ? staysMoment() : value;
    if (value?.kind === 'moment') {
      if (value.mutates) return { todo: this.changesInPlace(value.mutates) };
      return {
        zoned: (z) => (z === value.zone || z === 'any' ? value.node : b.call(value.node, 'withTimeZone', [b.timeZone(z)])),
        epochMs: value.epochMs,
        zone: value.zone,
        unchecked: value.unchecked,
        nullable: value.nullable,
      };
    }

    const text = stringValue(node);
    if (text !== null) {
      let zoned: ((zone: Zone) => any) | null = null;
      if (isRealDate(text)) {
        if (ISO_DATE.test(text)) zoned = (z) => b.call(b.temporal('PlainDate', 'from', [node]), 'toZonedDateTime', [b.timeZone(z)]);
        else if (ISO_LOCAL.test(text)) zoned = (z) => b.call(b.temporal('PlainDateTime', 'from', [node]), 'toZonedDateTime', [b.timeZone(z)]);
        else if (ISO_INSTANT.test(text)) zoned = (z) => b.call(b.temporal('Instant', 'from', [node]), 'toZonedDateTimeISO', [b.timeZone(z)]);
      }
      if (!zoned) return { todo: `'${text}' is not a full ISO 8601 date, so it is not converted.` };
      const read = zoned;
      return {
        zoned: (z, readIn = 'local') => (z === readIn ? read(z) : b.call(read(readIn), 'withTimeZone', [b.timeZone(z)])),
        epochMs: (z = 'local') => b.member(read(z), 'epochMilliseconds'),
      };
    }

    const known: Inferred | null = value ? { kind: value.kind, certainty: value.unchecked ? 'typed' : 'valid' } : this.inferKind(path);
    const kinds = known ? new Set([known.kind]) : this.typesOf(node);
    const certainty = known?.certainty ?? 'declared';
    if (node.type === 'NewExpression' && known?.kind === 'date' && node.arguments.length === 0) {
      return { zoned: (z) => this.now(z), epochMs: () => b.call(j.identifier('Date'), 'now') };
    }
    if (this.isOnly(kinds, 'date')) return fromMs(() => b.call(node, 'getTime'), certainty, 'Date');
    if (this.isOnly(kinds, 'number')) {
      const fraction = node.type === 'BinaryExpression' && certainty !== 'valid';
      return fromMs(() => (fraction ? this.truncate(node) : node), certainty, 'number');
    }
    if (this.isOnly(kinds, 'moment')) return staysMoment();
    if (kinds && [...kinds].every((k) => k === 'date' || k === 'number')) {
      return fromMs(() => b.call(j.newExpression(j.identifier('Date'), [node]), 'getTime'), 'declared', 'Date or number');
    }

    const shown = node.type === 'Identifier' ? `'${node.name}'` : 'this value';
    if (this.isOnly(kinds, 'string')) {
      return { todo: `${shown} is a string, and Moment accepts more date formats than Temporal does. Use Temporal.PlainDate.from() or Temporal.Instant.from() if you know its format.` };
    }
    return {
      todo: `can't tell whether ${shown} is a Date, number, string or moment object. If it is a Date, give it a Date type or wrap it in new Date().`,
    };
  }

  private isOnly(kinds: Set<Kind> | null, kind: Kind): boolean {
    return kinds?.size === 1 && kinds.has(kind);
  }

  /** What TypeScript says about code from the original file. */
  private typesOf(node: any): Set<Kind> | null {
    return this.types && typeof node.start === 'number' ? this.types(node.start, node.end) : null;
  }

  /** The type of a non-moment expression, as far as the file itself shows it. */
  private inferKind(path: Path, depth = 0): Inferred | null {
    const { node, scope } = path;
    const is = (kind: Kind | null, certainty: Certainty) => (kind ? { kind, certainty } : null);
    if (this.replaced.has(node)) return this.replaced.get(node)!;
    const isGlobalDate = (n: any) => n.type === 'Identifier' && n.name === 'Date' && !scope.getBinding('Date');
    switch (node.type) {
      case 'NumericLiteral':
        return is('number', Number.isInteger(node.value) ? 'valid' : 'typed');
      case 'NewExpression': {
        if (!isGlobalDate(node.callee)) return null;
        const text = stringValue(node.arguments[0]);
        const isValid =
          node.arguments.every((a: any) => a.type === 'NumericLiteral') ||
          (node.arguments.length === 1 && text !== null && ISO_ANY.test(text) && isRealDate(text));
        return is('date', isValid ? 'valid' : 'typed');
      }
      case 'TSAsExpression':
        return is(typeKind(node.typeAnnotation, scope), 'declared');
      case 'BinaryExpression':
        if (!['*', '-', '/'].includes(node.operator)) return null;
        // Whole numbers stay whole under * and -.
        return is('number', node.operator !== '/' && ['left', 'right'].every((side) => {
          const value = this.inferKind(path.get(side) as Path, depth + 1);
          return value?.kind === 'number' && value.certainty === 'valid';
        }) ? 'valid' : 'typed');
      case 'CallExpression': {
        const { callee } = node;
        if (callee.type !== 'MemberExpression' || callee.computed) return null;
        if (isGlobalDate(callee.object)) return is(callee.property.name === 'now' ? 'number' : null, 'valid');
        if (!['getTime', 'valueOf'].includes(callee.property.name)) return null;
        const object = this.inferKind(path.get('callee.object') as Path, depth);
        return object?.kind === 'date' ? is('number', object.certainty) : null;
      }
      case 'Identifier': {
        const binding = scope.getBinding(node.name);
        if (!binding || depth > 5) return null;
        const id = binding.identifier as any;
        if (id.typeAnnotation && !id.optional) {
          return is(typeKind(id.typeAnnotation.typeAnnotation, binding.scope), 'declared');
        }
        if (binding.constantViolations.length > 0 || !binding.path.isVariableDeclarator() || (binding.path.node.id as any) !== id) return null;
        const init = binding.path.get('init') as Path;
        if (!init.node) return null;
        const value = this.convert(init);
        if (value) return 'todo' in value ? null : is(value.kind, value.unchecked ? 'typed' : 'valid');
        const inferred = this.inferKind(init, depth + 1);
        // A Date can be changed after it is created, for example with setTime(NaN).
        return inferred?.kind === 'date' && inferred.certainty === 'valid' ? is('date', 'typed') : inferred;
      }
      default:
        return null;
    }
  }

  /** The whole expression to replace for a `moment(...)` call or a variable that holds a moment object. */
  siteOf(start: Path): Site {
    let path = start;
    for (;;) {
      const value = this.convert(path);
      if (!value) return { path, todo: 'this use is not converted.' };
      if ('todo' in value) return { path, todo: this.explain(path, value.todo) };
      if (!isDateKind(value.kind)) return this.site(path, value.kind, value.unchecked ? 'typed' : 'valid');

      const parent = path.parentPath!;
      const { node } = parent;
      if (node.type === 'MemberExpression' && path.key === 'object') {
        const call = parent.parentPath!;
        if (call.node.type !== 'CallExpression' || parent.key !== 'callee') {
          return { path, todo: 'reading properties of a moment object is not converted.' };
        }
        path = call;
        continue;
      }
      const discarded = node.type === 'ExpressionStatement' || (node.type === 'ForStatement' && path.key === 'update');
      const stored = node.type === 'VariableDeclarator' || node.type === 'AssignmentExpression';
      // `a.isBefore(b.add(1, 'day'))` both changes b and reads it.
      if (value.mutates && !discarded && !stored) return { path, todo: this.changesInPlace(value.mutates) };
      if (node.type === 'CallExpression' && path.listKey === 'arguments' && this.takesDate(parent, path.key as number) && this.convert(parent)) {
        path = parent; // an argument of isBefore(), diff() or moment()
        continue;
      }

      if (node.type === 'ArrayExpression' && parent.listKey === 'arguments' && this.takesDate(parent.parentPath!, Infinity) && this.convert(parent.parentPath!)) {
        path = parent.parentPath!; // moment.max([a, b])
        continue;
      }
      if (node.type === 'ConditionalExpression' && path.key !== 'test' && this.convert(parent)) {
        path = parent;
        continue;
      }

      // The value is still a date object here, so look at where it goes.
      if (node.type === 'BinaryExpression' && ['<', '>', '<=', '>=', '-'].includes(node.operator)) {
        for (const key of ['left', 'right']) {
          const side = this.side(parent.get(key) as Path);
          if ('todo' in side) return { path, todo: side.todo };
        }
        return this.site(parent, node.operator === '-' ? 'number' : 'boolean', 'typed');
      }
      let wrapper = parent;
      while (/^TS(As|NonNull)Expression$/.test(wrapper.node.type)) wrapper = wrapper.parentPath!;
      const outer = wrapper.node as any;
      const toNumber = outer.callee?.type === 'Identifier' && ['Date', 'Number'].includes(outer.callee.name) && !path.scope.getBinding(outer.callee.name);
      if (this.helper && toNumber && outer.arguments.length === 1 && (outer.type === 'NewExpression' || outer.callee.name === 'Number')) {
        return this.site(path, 'number', 'typed', true);
      }
      if (node.type === 'UnaryExpression' && node.operator === '+') return this.site(parent, 'number', 'typed');

      if (discarded) return { ...this.site(path, null), ...(value.mutates && { reassigns: value.mutates, nullable: value.nullable, zone: value.zone }) };

      let target: Binding | null = null;
      if (node.type === 'VariableDeclarator' && path.key === 'init' && node.id.type === 'Identifier') {
        target = path.scope.getBinding(node.id.name) ?? null;
      } else if (node.type === 'AssignmentExpression' && path.key === 'right' && node.left.type === 'Identifier') {
        target = path.scope.getBinding(node.left.name) ?? null;
      }
      if (target && this.isMomentVar(target)) {
        const why = this.vars.get(target)!;
        return why === null ? this.site(path, 'moment') : { path, todo: this.explain(path, why, target) };
      }
      return { path, todo: describeEscape(node) };
    }
  }

  /** Whether an argument of a call is read as a date. */
  private takesDate(call: Path, index: number): boolean {
    const { callee } = call.node;
    if (callee?.type === 'Identifier') return index === 0;
    if (callee?.type !== 'MemberExpression' || callee.computed) return false;
    const { name } = callee.property;
    if (index === Infinity) return name === 'max' || name === 'min';
    if (['utc', 'parseZone', 'tz', 'add', 'subtract'].includes(name)) return index === 0;
    return index < (Object.hasOwn(DATE_ARGS, name) ? DATE_ARGS[name] : 0);
  }

  /** One side of `a < b` or `a - b`, which compare milliseconds. */
  private side(path: Path): { build: () => any } | Failed {
    const input = this.input(path);
    if (!('todo' in input) && (this.trust || this.collectRisks(() => input.epochMs()).length === 0)) return { build: () => input.epochMs() };
    if (!this.helper) return 'todo' in input ? input : { build: () => input.epochMs() };
    const value = this.convert(path);
    if (value && 'todo' in value) return { build: () => this.b.call(path.node, 'valueOf') };
    // Anything else already gives a number here, just as it did next to a moment object.
    return { build: () => (value && isDateKind(value.kind) ? this.safeMs(value) : path.node) };
  }

  /** Says which variable is to blame, when the reason is about a variable. */
  private explain(path: Path, todo: string, variable?: Binding | null): string {
    variable ??= path.node.type === 'Identifier' ? path.scope.getBinding(path.node.name) : null;
    return variable ? `'${variable.identifier.name}' stays a Moment object: ${todo}` : todo;
  }

  private site(path: Path, kind: Kind | null, certainty: Certainty = 'valid', asMs = false): Site {
    const build = () => {
      const { node } = path;
      if (node.type === 'BinaryExpression') {
        const side = (key: string) => (this.side(path.get(key) as Path) as { build: () => any }).build();
        return this.j.binaryExpression(node.operator, side('left'), side('right'));
      }
      const unary = node.type === 'UnaryExpression';
      const value = this.convert(unary ? (path.get('argument') as Path) : path) as Converted;
      if (!value || 'todo' in value) throw new Error('unmoment: a conversion changed its mind. Please report this file.');
      if (asMs) return this.helper ? this.safeMs(value) : value.epochMs();
      return unary ? (this.helper ? this.safeMs(value) : value.epochMs()) : value.safe ? value.safe() : value.node;
    };
    const risks = this.collectRisks(build);
    const todo = this.explainRisk(risks);
    return todo ? { path, todo } : { path, kind, certainty, build, risks };
  }
}

/** Functions of moment itself that can be converted. */
export const STATIC = new Set(['utc', 'unix', 'duration', 'parseZone', 'max', 'min', 'tz']);

const isDateKind = (kind: Kind) => kind === 'moment' || kind === 'duration';

function describeEscape(parent: any): string {
  const why = 'Moment and Temporal objects are not interchangeable, so the code that receives it has to change too.';
  switch (parent.type) {
    case 'ReturnStatement':
    case 'ArrowFunctionExpression':
      return `this function returns a moment object. ${why}`;
    case 'CallExpression':
    case 'NewExpression':
      return `a moment object is passed to a function. ${why}`;
    default:
      return `a moment object is stored or used where unmoment can't follow it. ${why}`;
  }
}

function typeKind(type: any, scope: any): Kind | null {
  if (type?.type === 'TSNumberKeyword') return 'number';
  if (type?.type === 'TSTypeReference' && type.typeName.name === 'Date' && !scope.getBinding('Date')) return 'date';
  return null;
}

/** Rejects dates like 2024-02-31, which Moment calls invalid and Date would roll over. */
function isRealDate(text: string): boolean {
  const day = text.slice(0, 10);
  const ms = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(day) && !Number.isNaN(Date.parse(text)) && !text.includes('T24');
}
