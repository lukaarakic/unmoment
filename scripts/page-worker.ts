import jscodeshift from 'jscodeshift/src/core';
import transform, { summary } from '../src/transform';

// The converter behind the editor on the webpage. Runs in a web worker, so typing stays smooth.
// `npm run build:page` bundles it into docs/converter.js.

const api: any = { jscodeshift, j: jscodeshift, stats() {}, report() {} };

/** The same as running unmoment on one file, in a project with nothing else in it. */
export function convert(source: string, options: Record<string, unknown> = {}) {
  Object.assign(summary, { converted: 0, skipped: 0, usesHelpers: false, needsMoment: null });
  try {
    // JSX first, as most code people paste is not a .ts file. Only casts like <Type>value need the other.
    let code: string;
    try {
      code = transform({ path: '/page.tsx', source }, api, options) as string;
    } catch (error) {
      try {
        code = transform({ path: '/page.ts', source }, api, options) as string;
      } catch {
        throw error;
      }
    }
    return { code, ...summary };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

if (typeof self !== 'undefined') {
  self.onmessage = ({ data }: MessageEvent) => self.postMessage({ id: data.id, ...convert(data.source, data.options) });
}
