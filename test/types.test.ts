// Conversions that need types from other files, on a small project in test/project.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jscodeshift from 'jscodeshift';
import { describe, expect, it } from 'vitest';
import * as transform from '../src/transform';

const dir = join(__dirname, 'project/src');
const convert = (name: string, options: object = { 'trust-types': true, helpers: false }) => {
  const path = join(dir, name);
  return transform.default({ path, source: readFileSync(path, 'utf8') }, { jscodeshift } as any, options);
};

describe('types from TypeScript', () => {
  it.each(['typed.input.ts', 'inferred.input.js'])('%s', (name) => {
    expect(convert(name)).toBe(readFileSync(join(dir, name.replace('.input.', '.output.')), 'utf8'));
  });

  it('is only used with --trust-types', () => {
    expect(convert('typed.input.ts', { helpers: false })).not.toContain('order.createdAt.getTime()');
  });
});
