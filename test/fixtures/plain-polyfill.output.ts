import { readFile } from 'node:fs/promises';
import { Temporal } from 'temporal-polyfill';

export const stamp = Temporal.Now.zonedDateTimeISO().toPlainDateTime().toString({ smallestUnit: 'second' });
