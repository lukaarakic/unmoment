import { Temporal } from 'temporal-polyfill';
import { useTemporal } from './temporal.js';

useTemporal(Temporal);

export * from './index.js';
