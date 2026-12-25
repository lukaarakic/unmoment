import { language } from './language.js';

/** Week numbering. `dow` is the first day of the week, and January `7 + dow - doy` is always in week 1. */
export interface WeekRule { dow: number; doy: number }
export const ISO_WEEK: WeekRule = { dow: 1, doy: 4 };
/** The rule of the current language. */
export const localeWeek = (): WeekRule => ({ dow: language().firstDayOfWeek(), doy: language().firstDayOfYear() });

export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
export const daysInYear = (year: number) => (isLeapYear(year) ? 366 : 365);

export function daysInMonth(year: number, month: number): number {
  const inYear = ((month % 12) + 12) % 12;
  if (inYear === 1) return isLeapYear(year + (month - inYear) / 12) ? 29 : 28;
  return 31 - ((inYear % 7) % 2);
}

/** Milliseconds of midnight UTC. Unlike Date.UTC, years 0 to 99 are taken as they are. */
export const utcMs = (year: number, month: number, day: number) => new Date(0).setUTCFullYear(year, month, day);

function firstWeekOffset(year: number, { dow, doy }: WeekRule): number {
  const january = 7 + dow - doy;
  return january - 1 - ((7 + new Date(utcMs(year, 0, january)).getUTCDay() - dow) % 7);
}

export function weeksInYear(year: number, rule: WeekRule): number {
  return (daysInYear(year) - firstWeekOffset(year, rule) + firstWeekOffset(year + 1, rule)) / 7;
}

export function weekOfYear(year: number, dayOfYear: number, rule: WeekRule): { week: number; year: number } {
  const week = Math.floor((dayOfYear - firstWeekOffset(year, rule) - 1) / 7) + 1;
  if (week < 1) return { year: year - 1, week: week + weeksInYear(year - 1, rule) };
  const count = weeksInYear(year, rule);
  return week > count ? { year: year + 1, week: week - count } : { year, week };
}

export function dayOfYearFromWeek(year: number, week: number, weekday: number, rule: WeekRule): { year: number; dayOfYear: number } {
  const dayOfYear = 1 + 7 * (week - 1) + ((7 + weekday - rule.dow) % 7) + firstWeekOffset(year, rule);
  if (dayOfYear <= 0) return { year: year - 1, dayOfYear: daysInYear(year - 1) + dayOfYear };
  if (dayOfYear > daysInYear(year)) return { year: year + 1, dayOfYear: dayOfYear - daysInYear(year) };
  return { year, dayOfYear };
}
