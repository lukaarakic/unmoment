import { applyTransform } from 'jscodeshift/src/testUtils';
import moment from 'moment-timezone';
import { Temporal } from 'temporal-polyfill';
import standIn from '../packages/runtime/compat.js';
import * as runtime from '../packages/runtime/src/index';
import * as transform from '../src/transform';

(globalThis as any).Temporal ??= Temporal;
runtime.useTemporal(Temporal);
moment.suppressDeprecationWarnings = true;

const modules: Record<string, unknown> = { moment, 'moment-timezone': moment, 'temporal-polyfill': { Temporal }, 'unmoment-runtime': runtime, 'unmoment-runtime/compat': standIn };

/** Converts the body of a function that takes `params`. TODO and CHECK comments are left out. */
export function convert(body: string, params: string, options: object): string {
  const source = `const moment = require('moment');\nfunction f(${params}) {\n${body}\n}`;
  return applyTransform(transform, options, { source, path: '/nowhere/x.ts' }).replace(/^\s*\/\/ (CHECK|TODO).*$/gm, '');
}

/** Makes a function of code with simple type annotations. */
export function compile(source: string): (...args: any[]) => unknown {
  const js = source.replace(/: (Date|any|Temporal\.ZonedDateTime)( \| null)?(?=[,) ;=])/g, '').replaceAll(' as Date', '');
  return new Function('require', 'Temporal', `${js}\nreturn f;`)((name: string) => modules[name], Temporal);
}

export const original = (body: string, params: string) => compile(`const moment = require('moment');\nfunction f(${params}) {\n${body}\n}`);
