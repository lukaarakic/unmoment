import { ZONE_DATA } from './zone-data.js';

let zones: Map<string, { name: string; periods: string }> | undefined;

/** The zones moment-timezone knows, by their name in lower case. */
export function knownZones(): Map<string, { name: string; periods: string }> {
  if (!zones) {
    zones = new Map();
    for (const line of ZONE_DATA.split('\n')) {
      const [names, periods] = line.split('|');
      for (const name of names.split(' ')) zones.set(name.toLowerCase(), { name, periods });
    }
  }
  return zones;
}

/** What moment-timezone calls a zone at some time, such as `CEST`. `offset` is in minutes, positive in the east. */
export function abbreviation(zone: string, ms: number, offset: number): string | undefined {
  const periods = knownZones().get(zone.toLowerCase())?.periods.split(';');
  if (!periods) return undefined;
  let names: string[] = [];
  for (const period of periods) {
    const [end, ...rest] = period.split(',');
    if (end && ms >= parseInt(end, 36) * 60_000) break;
    names = rest;
  }
  const at = names.findIndex((value, i) => i % 2 === 0 && Math.abs(Number(value) + offset) < 0.001);
  return at < 0 ? undefined : names[at + 1];
}

/** Times at which the name of a zone can change while its offset does not. */
export const nameChanges = (zone: string): number[] =>
  (knownZones().get(zone.toLowerCase())?.periods.split(';') ?? []).flatMap((period) => {
    const end = period.split(',')[0];
    return end ? [parseInt(end, 36) * 60_000] : [];
  });
