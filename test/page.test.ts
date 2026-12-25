import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import jscodeshift from 'jscodeshift';
import { expect, it } from 'vitest';
import transform from '../src/transform';

// If these fail after a change to the converter, run `npm run build:page`.
const docs = join(__dirname, '..', 'docs');
const page = readFileSync(join(docs, 'index.html'), 'utf8');
const { convert } = runInNewContext(`${readFileSync(join(docs, 'converter.js'), 'utf8')};unmoment`) as {
  convert(source: string, options?: Record<string, unknown>): { code?: string; error?: string };
};
const text = (html: string) => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const first = text(/<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(page)![1]);
const examples = [first, ...page.matchAll(/^ {4}`(import moment[\s\S]*?)`,$/gm)].map((e) => (typeof e === 'string' ? e : e[1]));

it('the editor on the webpage converts its examples as the command line does', () => {
  expect(examples).toHaveLength(4);
  for (const source of examples) {
    for (const options of [{}, { helpers: false }, { polyfill: true }]) {
      expect(convert(source, options).code).toBe(transform({ path: '/nowhere/x.tsx', source }, { jscodeshift } as any, options));
    }
  }
});

it('the result the webpage starts with is real', () => {
  expect(text(/<pre id="after"><code>([\s\S]*?)<\/code>/.exec(page)![1])).toBe(convert(first).code);
});

it('the editor explains code it cannot read', () => {
  expect(convert("import moment from 'moment'\nmoment(").error).toContain('Unexpected token');
});
