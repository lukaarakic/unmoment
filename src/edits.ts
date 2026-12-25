import type { NodePath } from '@babel/traverse';
import type { JSCodeshift } from 'jscodeshift';

/**
 * Collects changes and applies them to the source text, so that everything
 * unmoment doesn't convert keeps its exact formatting.
 */

interface Edit {
  start: number;
  end: number;
  text: string;
}

// Expressions that never need parentheses, wherever they are put.
const ATOMIC = /^(Identifier|\w*Literal|CallExpression|MemberExpression|NewExpression|ThisExpression|ArrayExpression|ParenthesizedExpression)$/;
// Parents that only ever contain a full expression, so a child never needs parentheses.
const LOOSE_PARENT =
  /^(VariableDeclarator|AssignmentExpression|\w*Statement|ObjectProperty|ArrayExpression|TemplateLiteral|JSXExpressionContainer|ArrowFunctionExpression|AssignmentPattern|ClassProperty|ExportDefaultDeclaration|SequenceExpression)$/;

export class SourceEditor {
  private edits: Edit[] = [];
  private readonly newline: string;

  constructor(
    private readonly j: JSCodeshift,
    private readonly source: string,
    readonly quote: '"' | "'",
  ) {
    this.newline = source.includes('\r\n') ? '\r\n' : '\n';
  }

  replaceText(start: number, end: number, text: string) {
    this.edits = this.edits.filter((e) => !(e.start >= start && e.end <= end && e.start < e.end));
    this.edits.push({ start, end, text });
  }

  /** Replaces the code at `path` with a tree that mixes new nodes and nodes from the file. */
  replaceNode(path: NodePath<any>, node: any) {
    const { start, end } = path.node;
    let text = this.print(node);
    if (needsParens(path, node)) text = `(${text})`;
    // `return+m` -> `return m...`
    if (/[\w$]/.test(this.source[start - 1] ?? '') && /^[\w$]/.test(text)) text = ` ${text}`;
    this.replaceText(start, end, this.indent(text, start));
  }

  addComments(at: number, comments: string[]) {
    const above = this.source.slice(0, at).trimEnd();
    const isNew = comments.filter((c) => !this.commentsEnding(above).includes(c));
    if (isNew.length === 0) return;
    const indent = this.indentAt(at);
    this.edits.push({ start: at, end: at, text: isNew.map((c) => c + this.newline + indent).join('') });
  }

  addLineAfter(stmt: any, line: string) {
    const semicolon = this.source[stmt.end - 1] === ';' ? ';' : '';
    this.edits.push({ start: stmt.end, end: stmt.end, text: this.newline + line + semicolon });
  }

  /** Removes a statement together with the line it is on. */
  removeStatement(stmt: any) {
    const added = this.edits.find((e) => e.start === stmt.end && e.end === stmt.end);
    if (added) {
      // Another line was added right after it: let that one take its place.
      added.text = added.text.slice(this.newline.length);
      this.edits = this.edits.filter((e) => e.start < stmt.start || e.start >= stmt.end);
      this.edits.push({ start: stmt.start, end: stmt.end, text: '' });
      return;
    }
    const rest = /^[ \t]*(\r?\n|$)/.exec(this.source.slice(stmt.end));
    let end = stmt.end + (rest?.[0].length ?? 0);
    // Don't leave a blank line at the top of the file.
    if (this.source.slice(0, stmt.start).trim() === '') end += /^(\s*\n)?/.exec(this.source.slice(end))![0].length;
    this.replaceText(stmt.start, end, '');
  }

  /** The current text of a node from the file, including changes made inside it. */
  text(node: any): string {
    return this.apply(node.start, node.end);
  }

  toString(): string {
    return this.apply(0, this.source.length);
  }

  private apply(start: number, end: number): string {
    let out = '';
    let at = start;
    const inside = this.edits.filter((e) => e.start >= start && e.end <= end);
    for (const edit of inside.sort((a, b) => a.start - b.start || a.end - b.end)) {
      out += this.source.slice(at, edit.start) + edit.text;
      at = edit.end;
    }
    return out + this.source.slice(at, end);
  }

  /** Prints new code, copying the parts that come from the file as they are written there. */
  private print(node: any): string {
    const copied: string[] = [];
    const swap = (value: any, parent: any): any => {
      if (Array.isArray(value)) return value.map((v) => swap(v, parent));
      if (!value || typeof value.type !== 'string') return value;
      if (typeof value.start === 'number') {
        const text = this.text(value);
        const tight = /^(BinaryExpression|MemberExpression)$/.test(parent?.type);
        copied.push(tight && !ATOMIC.test(value.type) ? `(${text})` : text);
        return this.j.identifier(`__unmoment${copied.length - 1}__`);
      }
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v, value)]));
    };
    const printed: string = this.j(swap(node, null)).toSource({
      quote: this.quote === '"' ? 'double' : 'single',
      tabWidth: /^ {2}\S/m.test(this.source) ? 2 : 4,
      wrapColumn: 110,
    });
    return printed
      .replace(/\{\s*\n\s*(\w+: [^\n]*)\n\s*\}/g, '{ $1 }') // short options on one line
      .replace(/\r?\n/g, this.newline)
      .replace(/__unmoment(\d+)__/g, (_, i) => copied[Number(i)]);
  }

  private indentAt(offset: number): string {
    const line = this.source.slice(this.source.lastIndexOf('\n', offset - 1) + 1, offset);
    return /^[ \t]*/.exec(line)![0];
  }

  private indent(text: string, offset: number): string {
    // Code with a template literal is left as is: its line breaks may be part of a string.
    return text.includes('`') ? text : text.replaceAll(this.newline, this.newline + this.indentAt(offset));
  }

  private commentsEnding(text: string): string[] {
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const from = lines.findLastIndex((l) => !l.startsWith('//')) + 1;
    return lines.slice(from);
  }
}

function needsParens(path: NodePath<any>, node: any): boolean {
  if (ATOMIC.test(node.type) || path.node.extra?.parenthesized) return false;
  const parent = path.parent as any;
  if (path.listKey === 'arguments' || LOOSE_PARENT.test(parent.type)) return false;
  return !(parent.type === 'LogicalExpression' && node.type === 'BinaryExpression');
}
