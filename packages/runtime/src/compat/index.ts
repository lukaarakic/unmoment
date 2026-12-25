import { Clock, clockAt, inZoneOf, keepWall, offsetOf, offsetsUntil, toTemporal } from '../clock.js';
import { formatDate, relativeTo } from '../format.js';
import { inLanguage, settings, useSettings, type Language } from '../language.js';
import { unitName, unitValues } from '../names.js';
import { ISO_8601, RFC_2822, commonDateFormat, newFlags, offsetFromText, type Flags } from '../parse.js';
import { isMomentLike, readValue } from '../read.js';
import { UTC, isZone, offsetZone, systemZone, truncate, zoneId, type Zoned } from '../temporal.js';
import * as units from '../units.js';
import { abbreviation, knownZones, nameChanges } from '../zone-names.js';
import { ISO_WEEK, localeWeek, weeksInYear, type WeekRule } from '../weeks.js';
import { Duration, showMethods } from './duration.js';
import { connect, defineLocale, getLocale, getSetGlobalLocale, listLocales, updateLocale } from './locale.js';

/**
 * Moment's own interface without Moment, for dates that code outside of unmoment's reach still uses as Moment
 * objects. They change in place and have all of Moment's methods.
 */

type Locale = Language & Record<string, any>;

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isPlainObject = (value: unknown): value is Record<string, any> => Object.prototype.toString.call(value) === '[object Object]';

// ---- Warnings about deprecated use ----

const warned = new Set<string>();
function deprecated(name: string | null, message: string): void {
  hooks.deprecationHandler?.(name, message);
  const key = name ?? message;
  if (warned.has(key)) return;
  warned.add(key);
  if (hooks.suppressDeprecationWarnings === false) (globalThis as any).console?.warn(`Deprecation warning: ${message}\n${new Error().stack}`);
}

// ---- Dates ----

/** Until when moment-timezone knows the changes of a zone. */
const LAST_CHANGE = Date.UTC(2500, 0, 1);

/** A zone as moment-timezone has it. Some code walks through its changes: `offsets[i]` and `abbrs[i]` are for the time before `untils[i]`. */
class ZoneInfo {
  private _changes: { untils: number[]; offsets: number[]; abbrs: string[] } | undefined;
  /** What Temporal calls it. */
  readonly id: string;
  constructor(public name: string) { this.id = zoneId(name)!; }

  utcOffset(ms: number): number { return -offsetOf(clockAt(Number(ms), this.name)!) || 0; }
  abbr(ms: number): string { return Number.isNaN(Number(ms)) ? '' : formatDate(clockAt(Number(ms), this.name), 'z'); }
  offset(ms: number): number { return this.utcOffset(ms); }

  get untils() { return this._all().untils; }
  get offsets() { return this._all().offsets; }
  get abbrs() { return this._all().abbrs; }

  /** The offset when the zone's clocks show this time, given as if it was UTC. */
  parse(wall: number): number {
    const { untils, offsets } = this;
    // It never changes, or this version of Temporal can't list the changes.
    if (offsets.length === 1) return -offsetOf(keepWall(new Clock(Number(wall), UTC), this.name)!) || 0;
    const i = untils.findIndex((until, at) => Number(wall) < until - Math.min(offsets[at], offsets[at + 1] ?? Infinity) * 6e4);
    return offsets[i < 0 ? offsets.length - 1 : i];
  }

  private _all() {
    if (this._changes) return this._changes;
    const offsets = offsetsUntil(this.name, LAST_CHANGE);
    const all = { untils: [] as number[], offsets: [] as number[], abbrs: [] as string[] };
    const times = new Set([...offsets.map(({ since }) => since), ...nameChanges(this.name)]);
    let at = 0;
    for (const time of [...times].sort((a, b) => a - b)) {
      while (at + 1 < offsets.length && offsets[at + 1].since <= time) at++;
      const offset = -offsets[at].offset / 6e4 || 0;
      const abbr = abbreviation(this.name, time, -offset) ?? this.abbr(Math.max(time, -8e15));
      if (offset === all.offsets.at(-1) && abbr === all.abbrs.at(-1)) continue;
      if (all.offsets.length) all.untils.push(time);
      all.offsets.push(offset);
      all.abbrs.push(abbr);
    }
    all.untils.push(Infinity);
    return (this._changes = all);
  }
}

const zones = new Map<string, ZoneInfo>();

function zoneInfo(given: string): ZoneInfo {
  let zone = zones.get(given);
  if (zone) return zone;
  const name = knownZones().get(given.toLowerCase().replace(/ /g, '_'))?.name ?? given;
  zone = zones.get(name) ?? new ZoneInfo(name);
  zones.set(name, zone).set(given, zone);
  return zone;
}

const offsetZones = new Map<number, string>();

/** Offsets Temporal has no zone for, such as those with seconds, are rounded or ignored. */
function zoneAt(offset: number): string {
  if (offset === 0 || !(Math.abs(offset) < 1440)) return UTC;
  let zone = offsetZones.get(offset);
  if (!zone) offsetZones.set(offset, (zone = offsetZone(Math.trunc(offset))));
  return zone;
}

export class Moment {
  _isAMomentObject = true as const;
  _i: unknown;
  _f: unknown;
  _l: unknown;
  _strict: unknown;
  _tzm: number | undefined;
  _pf: Flags | undefined;
  /** Whether `_f` was found by reading the text, and not given. */
  _iso: boolean | undefined;
  _isUTC = false;
  _offset: number | undefined;
  _z: ZoneInfo | null = null;
  _locale!: Locale;
  /** As in Moment: what the clock shows, written as if it was UTC, for dates that aren't in local time. */
  _d: Date;
  /** This date as it was last worked out. Private, so that comparing two dates field by field doesn't see it. */
  #clock: Clock | null = null;

  /** Another date with everything Moment keeps about it, whether it is one of these or of Moment itself. */
  constructor(from: any, ms: number = from._d == null || (from.isValid && !from.isValid()) ? NaN : from._d.getTime()) {
    this._i = from._i;
    this._f = from._f;
    this._l = from._l;
    this._strict = from._strict;
    this._tzm = from._tzm;
    this._pf = from._pf;
    this._iso = from._iso;
    if (from._isUTC !== undefined) this._isUTC = from._isUTC;
    this._offset = from._offset;
    if (hooks.momentProperties.length) for (const key of hooks.momentProperties) if (from[key] !== undefined) (this as any)[key] = from[key];
    if (from._z) this._z = zoneInfo(from._z.name);
    this._locale = from._locale ?? getLocale();
    this._d = new Date(ms);
    if (#clock in from) this.#clock = (from as Moment).#clock;
  }

  // ---- Between this and the functions converted code calls ----

  _zone(): string {
    return this._z ? this._z.id : this._isUTC ? zoneAt(this._offset ?? 0) : '';
  }

  /** This date, or null if it is invalid. */
  _get(): Clock | null {
    if (!this.isValid()) return null;
    const ms = this.valueOf();
    const zone = this._zone();
    // Proxies, which Vue and MobX put around objects, don't have private fields.
    if (!(#clock in this)) return new Clock(ms, zone);
    const known = this.#clock;
    // Plugins can change `_d` themselves, and tests the computer's time zone.
    if (known && known.epochMilliseconds === ms && known.zone === zone && (zone || known.offset === this._d.getTimezoneOffset() * -6e4)) return known;
    return (this.#clock = new Clock(ms, zone));
  }

  _set(date: Clock | null): this {
    if (!date) {
      this._d = new Date(NaN);
      return this;
    }
    const ms = date.epochMilliseconds;
    if (this._z) this._offset = offsetOf(date);
    this._d = new Date(this._isUTC ? ms + (this._offset ?? 0) * 60_000 : ms);
    if (#clock in this) this.#clock = date;
    return this;
  }

  _in<T>(run: () => T): T {
    return inLanguage(this._locale, run);
  }

  _change(change: (date: Clock) => Clock | null): this {
    const date = this._get();
    return date ? this._set(this._in(() => change(date))) : this;
  }

  _unit(unit: string, value?: unknown): any {
    if (value == null) return this._in(() => units.getUnit(this._get(), unit));
    return this._change((date) => units.setUnit(date, unit, value));
  }

  // ---- Reading ----

  isValid(): boolean { return !Number.isNaN(this._d.getTime()) && !this._pf?.userInvalidated; }
  valueOf(): number { return this._d.getTime() - (this._offset || 0) * 60_000; }
  unix(): number { return Math.floor(this.valueOf() / 1000); }
  toDate(): Date { return new Date(this.valueOf()); }
  clone(): Moment { return new Moment(this); }
  /** This date as a `Temporal.ZonedDateTime`. Null if it is invalid. */
  toTemporal(): Zoned | null {
    return this.isValid() ? toTemporal(new Clock(this.valueOf(), this._zone())) : null;
  }

  get(unit: any): any {
    const method = (this as any)[unitName(unit)!];
    return typeof method === 'function' ? method.call(this) : this;
  }

  set(unit: any, value?: unknown): any {
    if (typeof unit === 'object') {
      const values = unitValues(unit ?? {});
      for (const name of units.inOrder(Object.keys(values))) (this as any)[name](values[name]);
      return this;
    }
    const method = (this as any)[unitName(unit)!];
    return typeof method === 'function' ? method.call(this, value) : this;
  }

  year(value?: any): any { return value != null ? this._unit('year', value) : this._isUTC ? this._d.getUTCFullYear() : this._d.getFullYear(); }
  month(value?: any): any { return value != null ? this._unit('month', value) : this._isUTC ? this._d.getUTCMonth() : this._d.getMonth(); }
  date(value?: any): any { return value != null ? this._unit('date', value) : this._isUTC ? this._d.getUTCDate() : this._d.getDate(); }
  day(value?: any): any { return value != null ? this._unit('day', value) : this._isUTC ? this._d.getUTCDay() : this._d.getDay(); }
  hour(value?: any): any { return value != null ? this._unit('hour', value) : this._isUTC ? this._d.getUTCHours() : this._d.getHours(); }
  minute(value?: any): any { return value != null ? this._unit('minute', value) : this._isUTC ? this._d.getUTCMinutes() : this._d.getMinutes(); }
  second(value?: any): any { return value != null ? this._unit('second', value) : this._isUTC ? this._d.getUTCSeconds() : this._d.getSeconds(); }
  millisecond(value?: any): any { return value != null ? this._unit('millisecond', value) : this._isUTC ? this._d.getUTCMilliseconds() : this._d.getMilliseconds(); }
  quarter(value?: any): any { return this._unit('quarter', value); }
  week(value?: any): any { return this._unit('week', value); }
  isoWeek(value?: any): any { return this._unit('isoWeek', value); }
  weekYear(value?: any): any { return this._unit('weekYear', value); }
  isoWeekYear(value?: any): any { return this._unit('isoWeekYear', value); }
  weekday(value?: any): any { return this._unit('weekday', value); }
  isoWeekday(value?: any): any { return value != null ? this._unit('isoWeekday', value) : this.day() || 7; }
  dayOfYear(value?: any): any { return this._unit('dayOfYear', value); }

  daysInMonth(): number { return units.getUnit(this._get(), 'daysInMonth'); }
  isLeapYear(): boolean { return this._get()?.inLeapYear ?? false; }
  _weeksIn(year: number, rule: WeekRule): number { return weeksInYear(year, rule); }
  weeksInYear(): number { return this._weeksIn(this.year(), this._in(localeWeek)); }
  weeksInWeekYear(): number { return this._weeksIn(this.weekYear(), this._in(localeWeek)); }
  isoWeeksInYear(): number { return this._weeksIn(this.year(), ISO_WEEK); }
  isoWeeksInISOWeekYear(): number { return this._weeksIn(this.isoWeekYear(), ISO_WEEK); }

  toArray(): number[] {
    return [this.year(), this.month(), this.date(), this.hour(), this.minute(), this.second(), this.millisecond()];
  }
  toObject(): Record<string, number> {
    const [years, months, date, hours, minutes, seconds, milliseconds] = this.toArray();
    return { years, months, date, hours, minutes, seconds, milliseconds };
  }

  _era() {
    const day = this.clone().startOf('day').valueOf();
    return this._locale.eras!().find((era: any) => (era.since <= day && day <= era.until) || (era.until <= day && day <= era.since));
  }
  eraName(): string { return this._era()?.name ?? ''; }
  eraNarrow(): string { return this._era()?.narrow ?? ''; }
  eraAbbr(): string { return this._era()?.abbr ?? ''; }
  eraYear(): number {
    const era = this._era();
    if (!era) return this.year();
    return (this.year() - createLocal(era.since).year()) * (era.since <= era.until ? 1 : -1) + era.offset;
  }

  // ---- Changing ----

  _add(name: 'add' | 'subtract', amount: unknown, unit: unknown): this {
    if (unit !== null && !Number.isNaN(Number(unit))) {
      deprecated(name, `moment().${name}(period, number) is deprecated. Please use moment().${name}(number, period). See http://momentjs.com/guides/#/warnings/add-inverted-param/ for more info.`);
      [amount, unit] = [unit, amount];
    }
    const change = name === 'add' ? units.addTime : units.subtractTime;
    return this._change((date) => change(date, amount, unit as string));
  }
  add(amount?: unknown, unit?: unknown): this { return this._add('add', amount, unit); }
  subtract(amount?: unknown, unit?: unknown): this { return this._add('subtract', amount, unit); }
  startOf(unit?: string): this { return this._change((date) => units.startOf(date, unit)); }
  endOf(unit?: string): this { return this._change((date) => units.endOf(date, unit)); }

  // ---- Time zones ----

  utcOffset(): number;
  utcOffset(offset: number | string, keepLocalTime?: boolean, keepMinutes?: boolean): this;
  utcOffset(offset?: number | string, keepLocalTime?: boolean, keepMinutes?: boolean): number | this {
    const date = this._get();
    if (offset == null) return date ? (this._isUTC && !this._z ? (this._offset ?? 0) : offsetOf(date)) : NaN;
    this._z = null;
    if (!date) return this;
    let minutes: number | null = typeof offset === 'string' ? offsetFromText(offset) : offset;
    if (minutes === null) return this;
    if (typeof offset !== 'string' && Math.abs(minutes) < 16 && !keepMinutes) minutes *= 60;
    const clock = keepLocalTime ? date.wall : date.epochMilliseconds + minutes * 60_000;
    this._isUTC = true;
    this._offset = minutes;
    this._d = new Date(clock);
    return this;
  }

  utc(keepLocalTime?: boolean): this {
    this._z = null;
    return this.utcOffset(0, keepLocalTime);
  }

  local(keepLocalTime?: boolean): this {
    this._z = null;
    if (!this._isUTC) return this;
    const date = this._get();
    const clock = keepLocalTime && date ? keepWall(new Clock(this._d.getTime(), UTC), '') : date;
    this._isUTC = false;
    this._offset = 0;
    return this._set(clock);
  }

  tz(): string | undefined;
  tz(name: string, keepLocalTime?: boolean): this;
  tz(name?: string, keepLocalTime?: boolean): string | undefined | this {
    if (!name) return this._z?.name;
    if (typeof name !== 'string') throw new Error(`Time zone name must be a string, got ${name} [${typeof name}]`);
    const date = this._get();
    if (!isZone(name)) {
      (globalThis as any).console?.error(`There is no time zone called ${name}.`);
      this._z = null;
      return this;
    }
    this._z = zoneInfo(name);
    if (!date) return this;
    this._isUTC = true;
    return this._set(units.toTimeZone(date, name, keepLocalTime));
  }

  parseZone(): this {
    if (this._tzm != null) return this.utcOffset(this._tzm, false, true);
    if (typeof this._i === 'string') {
      const offset = offsetFromText(this._i, /Z|[+-]\d\d:?\d\d/gi);
      return offset != null ? this.utcOffset(offset) : this.utcOffset(0, true);
    }
    return this;
  }

  hasAlignedHourOffset(input?: unknown): boolean {
    return this.isValid() && (this.utcOffset() - (input ? createLocal(input).utcOffset() : 0)) % 60 === 0;
  }
  isDST(): boolean {
    return this.utcOffset() > this.clone().month(0).utcOffset() || this.utcOffset() > this.clone().month(5).utcOffset();
  }
  isLocal(): boolean { return this.isValid() && !this._isUTC; }
  isUtcOffset(): boolean { return this.isValid() && this._isUTC; }
  isUtc(): boolean { return this.isValid() && this._isUTC && (this._offset ?? 0) === 0; }
  isUTC(): boolean { return this.isUtc(); }
  zoneAbbr(): string { return this._z ? this._z.abbr(this.valueOf()) : this._isUTC ? 'UTC' : ''; }
  zoneName(): string { return this._z ? this._z.abbr(this.valueOf()) : this._isUTC ? 'Coordinated Universal Time' : ''; }

  // ---- Comparing ----

  _compare(name: 'isBefore' | 'isAfter' | 'isSame', value: unknown, unit?: string): boolean {
    const ms = msOf(value);
    if (!unit || Number.isNaN(ms)) return units[name](this._get(), ms);
    return this._in(() => units[name](this._get(), ms, unit));
  }
  isBefore(value?: unknown, unit?: any): boolean { return this._compare('isBefore', value, unit); }
  isAfter(value?: unknown, unit?: any): boolean { return this._compare('isAfter', value, unit); }
  isSame(value?: unknown, unit?: any): boolean { return this._compare('isSame', value, unit); }
  isSameOrBefore(value?: unknown, unit?: any): boolean { return this.isSame(value, unit) || this.isBefore(value, unit); }
  isSameOrAfter(value?: unknown, unit?: any): boolean { return this.isSame(value, unit) || this.isAfter(value, unit); }
  isBetween(from: unknown, to: unknown, unit?: any, bounds?: string): boolean {
    const [start, end] = [msOf(from), msOf(to)];
    return this._in(() => units.isBetween(this._get(), start, end, unit, bounds || '()'));
  }
  diff(value?: unknown, unit?: any, precise?: boolean): number {
    return units.diff(this._get(), createLocalOrSelf(value)._get(), unit, precise);
  }

  // ---- Showing ----

  format(format?: string): string {
    // With the name it was given, as GMT and UTC are printed differently.
    const date = this._z?.id === UTC && this.isValid() ? new Clock(this.valueOf(), this._z.name) : this._get();
    return this._in(() => formatDate(date, format || (this.isUtc() ? hooks.defaultFormatUtc : hooks.defaultFormat)));
  }
  toString(): string { return this.clone().locale('en').format('ddd MMM DD YYYY HH:mm:ss [GMT]ZZ'); }
  toISOString(keepOffset?: boolean): string | null {
    const date = this._get();
    if (!date) return null;
    if (keepOffset !== true) return new Date(this.valueOf()).toISOString();
    return new Date(this.valueOf() + this.utcOffset() * 60_000).toISOString().replace('Z', formatDate(date, 'Z'));
  }
  toJSON(): string | null { return this.isValid() ? this.toISOString() : null; }
  inspect(): string {
    if (!this.isValid()) return `moment.invalid(/* ${this._i} */)`;
    const local = this.isLocal();
    const name = local ? 'moment' : this.utcOffset() === 0 ? 'moment.utc' : 'moment.parseZone';
    const year = this.year() >= 0 && this.year() <= 9999 ? 'YYYY' : 'YYYYYY';
    return this.format(`[${name}("]${year}-MM-DD[T]HH:mm:ss.SSS${local ? '' : 'Z'}[")]`);
  }

  from(value?: unknown, withoutSuffix?: boolean): string { return this._relative(createLocalOrSelf(value), this, withoutSuffix); }
  to(value?: unknown, withoutSuffix?: boolean): string { return this._relative(this, createLocalOrSelf(value), withoutSuffix); }
  fromNow(withoutSuffix?: boolean): string { return this.from(createLocal(), withoutSuffix); }
  toNow(withoutSuffix?: boolean): string { return this.to(createLocal(), withoutSuffix); }
  _relative(from: Moment, to: Moment, withoutSuffix?: boolean): string {
    return this._in(() => relativeTo(to._get(), from._get(), Boolean(withoutSuffix)));
  }

  calendar(...args: any[]): string {
    let [value, formats] = args;
    if (args.length === 1) {
      const isFormats = isPlainObject(value) && ['sameDay', 'nextDay', 'lastDay', 'nextWeek', 'lastWeek', 'sameElse'].some((key) => Object.hasOwn(value, key));
      if (!value) value = undefined;
      else if (isFormats) [value, formats] = [undefined, value];
    }
    const now = value || createLocal();
    const day = this.clone();
    const today = createLocalOrSelf(now)._get();
    day._set(today && inZoneOf(today, this._zone())).startOf('day');
    const key = hooks.calendarFormat(this, day) || 'sameElse';
    const own = formats && (typeof formats[key] === 'function' ? formats[key].call(this, now) : formats[key]);
    return this.format(own || this._locale.calendar(key, this, createLocal(now)));
  }

  // ---- Language, and what Moment calls deprecated ----

  locale(): string;
  locale(name: string | string[] | boolean): this;
  locale(name?: any): string | this {
    if (name === undefined) return this._locale._abbr;
    this._locale = getLocale(name) ?? this._locale;
    return this;
  }
  localeData(): Locale { return this._locale; }
  /** What was wrong with the text this date was read from. */
  parsingFlags(): Flags {
    // Text written the usual way is read without keeping these, so it is read again if someone asks.
    this._pf ??= (typeof this._i === 'string' && this._in(() => readValue(this._i, undefined, (!this._iso && (this._f as any)) || undefined, this._strict === true, true).flags)) || newFlags();
    return { ...this._pf };
  }
  invalidAt(): number { return this.parsingFlags().overflow; }
  creationData() {
    return { input: this._i, format: this._f, locale: this._locale, isUTC: this._isUTC, strict: this._strict };
  }
  lang(name?: any): any {
    deprecated(null, 'moment().lang() is deprecated. Instead, use moment().localeData() to get the language configuration. Use moment().locale() to change languages.');
    return name === undefined ? this.localeData() : this.locale(name);
  }
  zone(offset?: any, keepLocalTime?: boolean): any {
    deprecated(null, 'moment().zone is deprecated, use moment().utcOffset instead. http://momentjs.com/guides/#/warnings/zone/');
    if (offset == null) return -this.utcOffset();
    return this.utcOffset(typeof offset === 'string' ? offset : -offset, keepLocalTime);
  }
  min(...args: any[]): Moment {
    deprecated(null, 'moment().min is deprecated, use moment.max instead. http://momentjs.com/guides/#/warnings/min-max/');
    const other = createLocal(...args);
    return this.isValid() && other.isValid() ? (other < this ? this : other) : createInvalid();
  }
  max(...args: any[]): Moment {
    deprecated(null, 'moment().max is deprecated, use moment.min instead. http://momentjs.com/guides/#/warnings/min-max/');
    const other = createLocal(...args);
    return this.isValid() && other.isValid() ? (other > this ? this : other) : createInvalid();
  }
}

showMethods(Moment.prototype);
const proto = Moment.prototype as any;
for (const unit of ['quarter', 'week', 'isoWeek', 'day', 'hour', 'minute', 'second', 'millisecond']) proto[`${unit}s`] = proto[unit];
for (const [old, unit] of [['dates', 'date'], ['months', 'month'], ['years', 'year']]) {
  proto[old] = function (this: Moment, value?: unknown) {
    deprecated(null, `${old} accessor is deprecated. Use ${unit} instead${old === 'dates' ? '.' : ''}`);
    return proto[unit].call(this, value);
  };
}
proto[Symbol.for('nodejs.util.inspect.custom')] = function (this: Moment) {
  return `Moment<${this.format()}>`;
};

// ---- Making dates ----

type CreateArgs = [input?: unknown, format?: any, locale?: any, strict?: any];

/** `zone` is a name for `moment.tz()`, `'utc'` for `moment.utc()`. */
function create([input, format, locale, strict]: CreateArgs, zone?: string): Moment {
  if (isBoolean(format)) [strict, format] = [format, undefined];
  if (isBoolean(locale)) [strict, locale] = [locale, undefined];
  if (typeof input === 'object' && ((isPlainObject(input) && Object.getOwnPropertyNames(input).length === 0) || (Array.isArray(input) && input.length === 0))) input = undefined;
  const language = getLocale(locale);

  if (isMomentLike(input)) {
    const copy = new Moment(input);
    if (locale === undefined && !(input as any)._locale) copy._locale = language;
    return zone === undefined ? copy : zone === 'utc' ? copy.utc() : copy.tz(zone);
  }
  if (input === null || (input === '' && format === undefined)) {
    const none = createInvalid({ nullInput: true });
    return zone === undefined || zone === 'utc' ? none : none.tz(zone);
  }
  if (Array.isArray(format) && format.length === 0) return createInvalid({ invalidFormat: true });
  const value = inLanguage(language, () => readValue(input, zoneId(zone), format || undefined, strict === true));
  const result = new Moment({
    _i: input, _f: value.format ?? format ?? (value.common ? commonDateFormat(input as string) : undefined), _l: locale, _strict: strict,
    _tzm: value.offset, _pf: value.flags, _iso: value.common, _isUTC: undefined, _offset: undefined, _z: null, _locale: language,
  }, value.ms);
  // Moment has these in UTC from the start, also when they are invalid.
  if (zone !== undefined && !result.isValid()) result._isUTC = true;
  if (zone !== undefined) return zone === 'utc' ? result.utc() : result.tz(zone);
  // A Temporal date keeps its zone.
  if (value.zone === UTC) return result.utc();
  if (value.zone && /^[+-]/.test(value.zone)) return result.utcOffset(value.zone);
  const shown = value.zone === undefined ? settings.timeZone() : value.zone && value.zone !== systemZone() ? value.zone : undefined;
  return shown ? result.tz(shown) : result;
}

function createLocal(...args: unknown[]): Moment { return create(args as CreateArgs); }
function createUTC(...args: unknown[]): Moment { return create(args as CreateArgs, 'utc'); }
function createInvalid(flags: object = { userInvalidated: true }): Moment {
  const date = createUTC(NaN);
  date._pf = newFlags(flags);
  return date;
}
const createLocalOrSelf = (value: unknown): Moment => (value instanceof Moment ? value : createLocal(value));
const msOf = (value: unknown): number => {
  const date = createLocalOrSelf(value);
  return date.isValid() ? date.valueOf() : NaN;
};

/** Any object with Moment's marker counts, whichever copy of Moment made it. */
const isMoment = (value: any): boolean => value instanceof Moment || (value != null && value._isAMomentObject != null);

function pick(name: 'isBefore' | 'isAfter', args: any[]): Moment {
  const list: any[] = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  if (!list.length) return createLocal();
  const dates = list.filter(isMoment);
  if (!dates.length) return createInvalid();
  return dates.reduce((best, date) => (!date.isValid() || date[name](best) ? date : best));
}

// ---- moment.tz ----

function tz(...args: any[]): Moment {
  const zone = args.pop();
  if (typeof zone === 'string' && isZone(zone)) return create(args as CreateArgs, zone);
  const date = createUTC(...args);
  return zone ? date.tz(zone) : date;
}
/** Rules for time zones can't be added, and don't have to be for those that Temporal knows already. */
function addZones(packed?: string | string[]): void {
  for (const zone of [packed ?? []].flat()) {
    const unknown = zone.split('|')[0].split(' ').find((name) => !isZone(name));
    if (unknown) throw new Error(`unmoment can't add the time zone ${unknown}. It uses the time zones that come with JavaScript.`);
  }
}

Object.assign(tz, {
  version: '0.6.6',
  dataVersion: '2026f',
  moveInvalidForward: true,
  moveAmbiguousForward: false,
  zoneExists: isZone,
  add: addZones,
  link: (links?: string | string[]) => addZones([links ?? []].flat().map((names) => names.replace('|', ' '))),
  load: (data?: { zones?: string[] }) => addZones(data?.zones),
  setDefault(name?: string) {
    hooks.defaultZone = name && isZone(name) ? zoneInfo(name) : null;
    return hooks;
  },
  guess: () => systemZone(),
  names: () => [...knownZones().values()].map((zone) => zone.name).sort(),
  zone: (name: unknown) => (isZone(name) ? zoneInfo(name) : null),
});

// ---- moment itself ----

const limits: Record<string, any> = { ss: 44, s: 45, m: 45, h: 22, d: 26, w: null, M: 11 };
let round: (value: number) => number = Math.round;

function list(field: string, unit: 'month' | 'day', count: number, args: any[]) {
  const locale = getLocale();
  let sorted = false;
  if (unit === 'day' && isBoolean(args[0])) sorted = args.shift();
  let [format, index] = args;
  if (typeof format === 'number') [format, index] = [undefined, format];
  const shift = sorted ? locale._week.dow : 0;
  const name = (i: number) => locale[field](createUTC([2000, 0, 1])[unit]((i + shift) % count), format || '');
  return index != null ? name(index) : Array.from({ length: count }, (_, i) => name(i));
}

const hooks: any = function moment(...args: any[]) { return createLocal(...args); };
Object.assign(hooks, {
  version: '2.31.0',
  fn: Moment.prototype,
  momentProperties: [] as string[],
  /** For plugins that change `_d` themselves. Moment calls it after every change, this never does. */
  updateOffset(date: Moment) { if (date._z) date._set(date._get()); },
  suppressDeprecationWarnings: false,
  deprecationHandler: null,
  defaultFormat: 'YYYY-MM-DDTHH:mm:ssZ',
  defaultFormatUtc: 'YYYY-MM-DDTHH:mm:ss[Z]',
  defaultZone: null,
  ISO_8601,
  RFC_2822,
  HTML5_FMT: {
    DATETIME_LOCAL: 'YYYY-MM-DDTHH:mm', DATETIME_LOCAL_SECONDS: 'YYYY-MM-DDTHH:mm:ss', DATETIME_LOCAL_MS: 'YYYY-MM-DDTHH:mm:ss.SSS',
    DATE: 'YYYY-MM-DD', TIME: 'HH:mm', TIME_SECONDS: 'HH:mm:ss', TIME_MS: 'HH:mm:ss.SSS', WEEK: 'GGGG-[W]WW', MONTH: 'YYYY-MM',
  },
  now: () => Date.now(),
  utc: createUTC,
  unix: (seconds: number) => createLocal(seconds * 1000),
  invalid: createInvalid,
  parseZone: (...args: any[]) => createLocal(...args).parseZone(),
  tz,
  min: (...args: any[]) => pick('isBefore', args),
  max: (...args: any[]) => pick('isAfter', args),
  duration: Object.assign((input?: unknown, unit?: string) => new Duration(input, unit), {
    fn: Duration.prototype,
    invalid: () => new Duration(NaN),
  }),
  isMoment,
  isDuration: (value: unknown) => value instanceof Duration,
  isDate: (value: unknown) => value instanceof Date || Object.prototype.toString.call(value) === '[object Date]',
  locale: getSetGlobalLocale,
  localeData: getLocale,
  locales: listLocales,
  defineLocale,
  updateLocale,
  months: (...args: any[]) => list('months', 'month', 12, args),
  monthsShort: (...args: any[]) => list('monthsShort', 'month', 12, args),
  weekdays: (...args: any[]) => list('weekdays', 'day', 7, args),
  weekdaysShort: (...args: any[]) => list('weekdaysShort', 'day', 7, args),
  weekdaysMin: (...args: any[]) => list('weekdaysMin', 'day', 7, args),
  normalizeUnits: (unit: unknown) => unitName(unit),
  relativeTimeRounding(rounding?: unknown) {
    if (rounding === undefined) return round;
    if (typeof rounding !== 'function') return false;
    round = rounding as typeof round;
    return true;
  },
  relativeTimeThreshold(unit: string, limit?: number | null) {
    if (limits[unit] === undefined) return false;
    if (limit === undefined) return limits[unit];
    limits[unit] = limit;
    if (unit === 's') limits.ss = limit! - 1;
    return true;
  },
  calendarFormat(date: Moment, now: Moment) {
    const days = date.diff(now, 'days', true);
    if (!(days >= -6 && days < 7)) return 'sameElse';
    return days < -1 ? 'lastWeek' : days < 0 ? 'lastDay' : days < 1 ? 'sameDay' : days < 2 ? 'nextDay' : 'nextWeek';
  },
  parseTwoDigitYear: (text: string) => truncate(Number(text)) + (truncate(Number(text)) > 68 ? 1900 : 2000),
  createFromInputFallback(config: { _i: unknown; _useUTC: boolean; _d?: Date }) {
    config._d = new Date(`${config._i}${config._useUTC ? ' UTC' : ''}`);
  },
  lang(...args: any[]) {
    deprecated(null, 'moment.lang is deprecated. Use moment.locale instead.');
    return getSetGlobalLocale(...args);
  },
  langData(...args: any[]) {
    deprecated(null, 'moment.langData is deprecated. Use moment.localeData instead.');
    return getLocale(...args);
  },
});
hooks.prototype = hooks.fn;

const durationProto = Duration.prototype as any;
durationProto.toIsoString = function (this: Duration) {
  deprecated(null, 'toIsoString() is deprecated. Please use toISOString() instead (notice the capitals)');
  return this.toISOString();
};
durationProto.lang = proto.lang;

connect({ createUTC, createLocal, deprecateSimple: deprecated });

// The functions converted code calls follow everything that is set here.
useSettings({
  language: () => getLocale(),
  threshold: (unit) => limits[unit],
  round: (value) => round(value),
  defaultFormat: (utc) => (utc ? hooks.defaultFormatUtc : hooks.defaultFormat),
  timeZone: () => hooks.defaultZone?.name,
  now: () => hooks.now(),
  twoDigitYear: (text) => hooks.parseTwoDigitYear(text),
  fallback(input, utc) {
    const config: { _i: unknown; _useUTC: boolean; _d?: Date } = { _i: input, _useUTC: utc };
    hooks.createFromInputFallback(config);
    return config._d ? config._d.getTime() : NaN;
  },
});

export default hooks;
