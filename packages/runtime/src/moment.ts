import moment from 'moment';
import { useSettings, type Language } from './language.js';

/**
 * For projects that show dates in several languages or set a default time zone: these, and everything else that
 * is set on Moment itself, keep coming from Moment, also when they change while the program runs.
 */
type Moment = {
  localeData(): unknown;
  relativeTimeThreshold(unit: string): number | boolean;
  relativeTimeRounding(): unknown;
  defaultFormat: string;
  defaultFormatUtc: string;
  now(): number;
  /** Set by moment-timezone. */
  defaultZone?: { name: string } | null;
};
const settings = moment as unknown as Moment;

useSettings({
  language: () => settings.localeData() as Language,
  threshold(unit) {
    const limit = settings.relativeTimeThreshold(unit);
    return typeof limit === 'number' ? limit : null;
  },
  round: (value) => (settings.relativeTimeRounding() as (n: number) => number)(value),
  defaultFormat: (utc) => (utc ? settings.defaultFormatUtc : settings.defaultFormat),
  timeZone: () => settings.defaultZone?.name,
  now: () => settings.now(),
});

export * from './index.js';
