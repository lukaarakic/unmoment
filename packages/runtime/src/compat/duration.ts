import { durationAs, durationParts, humanize, readDuration, simpleDuration, type MomentDuration } from '../duration.js';
import { inLanguage, settings, type Language } from '../language.js';
import { unitName } from '../names.js';
import { truncate } from '../temporal.js';
import { getLocale } from './locale.js';

/** Moment's methods show up in `for...in`, so some code copies them. */
export function showMethods(prototype: object): void {
  for (const name of Object.getOwnPropertyNames(prototype)) {
    if (name !== 'constructor') Object.defineProperty(prototype, name, { enumerable: true });
  }
}

/** The object `moment.duration()` gives: like Moment's, it changes in place. */
export class Duration {
  _isValid: boolean;
  _milliseconds: number;
  _days: number;
  _months: number;
  _data: Record<string, number> = {};
  _locale: Language & { _abbr: string };

  constructor(input?: any, unit?: string) {
    const simple = typeof input === 'number' && !Number.isNaN(input) && simpleDuration(input, unitName(unit || 'ms'));
    const { valid = true, months, days, milliseconds }: MomentDuration & { valid?: boolean } = simple || readDuration(input, unit);
    this._isValid = valid;
    this._milliseconds = milliseconds;
    this._days = days;
    this._months = months;
    this._locale = (input instanceof Duration && input._locale) || getLocale();
    this._bubble();
  }

  _bubble(): this {
    this._data = durationParts(this._parts());
    return this;
  }

  _parts(): MomentDuration {
    return { months: this._months, days: this._days, milliseconds: this._milliseconds };
  }

  _add(input: unknown, unit: string | undefined, sign: 1 | -1): this {
    const other = new Duration(input, unit);
    this._milliseconds += sign * other._milliseconds;
    this._days += sign * other._days;
    this._months += sign * other._months;
    return this._bubble();
  }

  isValid(): boolean { return this._isValid; }
  clone(): Duration { return new Duration(this); }
  add(input: unknown, unit?: string): this { return this._add(input, unit, 1); }
  subtract(input: unknown, unit?: string): this { return this._add(input, unit, -1); }

  abs(): this {
    for (const part of ['_milliseconds', '_days', '_months'] as const) this[part] = Math.abs(this[part]);
    for (const part of Object.keys(this._data)) if (part !== 'days') this._data[part] = Math.abs(this._data[part]);
    return this;
  }

  as(unit: string): number { return this._isValid ? durationAs(this._parts(), unit) : NaN; }
  asMilliseconds(): number { return this.as('ms'); }
  asSeconds(): number { return this.as('s'); }
  asMinutes(): number { return this.as('m'); }
  asHours(): number { return this.as('h'); }
  asDays(): number { return this.as('d'); }
  asWeeks(): number { return this.as('w'); }
  asMonths(): number { return this.as('M'); }
  asQuarters(): number { return this.as('Q'); }
  asYears(): number { return this.as('y'); }
  valueOf(): number { return this.as('ms'); }

  get(unit: string): number { return this._isValid ? (this as any)[`${unitName(unit)}s`]() : NaN; }
  milliseconds(): number { return this._part('milliseconds'); }
  seconds(): number { return this._part('seconds'); }
  minutes(): number { return this._part('minutes'); }
  hours(): number { return this._part('hours'); }
  days(): number { return this._part('days'); }
  weeks(): number { return this._isValid ? truncate(this.days() / 7) : NaN; }
  months(): number { return this._part('months'); }
  years(): number { return this._part('years'); }
  _part(unit: string): number { return this._isValid ? this._data[unit] : NaN; }

  humanize(suffix?: any, limits?: any): string {
    if (!this._isValid) return this._locale.invalidDate();
    if (typeof suffix === 'object') [suffix, limits] = [false, suffix];
    const { threshold } = settings;
    if (typeof limits === 'object') {
      const own = { ...limits };
      if (own.s != null && own.ss == null) own.ss = own.s - 1;
      settings.threshold = (unit) => (unit in own ? own[unit] : threshold(unit));
    }
    try {
      return inLanguage(this._locale, () => humanize(this._parts(), suffix === true));
    } finally {
      settings.threshold = threshold;
    }
  }

  /** ISO 8601 text, such as `P1Y2DT3H`. */
  toISOString(): string {
    if (!this._isValid) return this._locale.invalidDate();
    const total = this.asSeconds();
    if (!total) return 'P0D';
    const months = Math.abs(this._months);
    const days = Math.abs(this._days);
    const seconds = Math.abs(this._milliseconds) / 1000;
    const minutes = truncate(seconds / 60);
    const sign = (value: number) => (Math.sign(value) !== Math.sign(total) ? '-' : '');
    const part = (value: number | string, unit: string, of: number) => (value ? `${sign(of)}${value}${unit}` : '');
    const rest = seconds % 60 ? (seconds % 60).toFixed(3).replace(/\.?0+$/, '') : '';
    const time =
      part(truncate(minutes / 60), 'H', this._milliseconds) + part(minutes % 60, 'M', this._milliseconds) + part(rest, 'S', this._milliseconds);
    return `${total < 0 ? '-' : ''}P${part(truncate(months / 12), 'Y', this._months)}${part(months % 12, 'M', this._months)}${part(days, 'D', this._days)}${time && `T${time}`}`;
  }
  toString(): string { return this.toISOString(); }
  toJSON(): string { return this.toISOString(); }

  locale(): string;
  locale(name: string | string[]): this;
  locale(name?: string | string[]): string | this {
    if (name === undefined) return this._locale._abbr;
    this._locale = getLocale(name) ?? this._locale;
    return this;
  }
  localeData(): Language { return this._locale; }
}
showMethods(Duration.prototype);
