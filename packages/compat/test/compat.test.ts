// Checks that the package has every file Moment and moment-timezone have that code loads, and that they all lead to one moment.
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '..');
const moment = require(root);
const files = (name: string, folder: string) =>
  readdirSync(join(dirname(require.resolve(`${name}/package.json`)), folder)).filter((file) => file.endsWith('.js')).map((file) => (folder ? `${folder}/${file}` : file));

describe('in place of Moment', () => {
  const paths = [
    ...['', 'min', 'locale', 'dist', 'dist/locale'].flatMap((folder) => files('moment', folder)),
    ...['', 'builds'].flatMap((folder) => files('moment-timezone', folder)),
  ].filter((path) => !/^(dojo\.profile|ender|moment-timezone-utils)\.js$/.test(path));

  it.each(paths)('has %s', (path) => {
    const loaded = require(join(root, path));
    if (!/locale/.test(path)) expect(loaded).toBe(moment);
  });

  it('has the version of Moment that it stands for, which other libraries ask for', () => {
    expect(require(join(root, 'package.json')).version).toBe(moment.version);
  });

  it('loads languages by itself', () => {
    expect(moment('2024-01-01').locale('fr').format('LL')).toBe('1 janvier 2024');
  });

  it('takes time zone data, which it does not need', () => {
    moment.tz.load(require(join(root, 'data/packed/latest.json')));
    moment.tz.load(require('moment-timezone/data/packed/latest.json'));
    expect(() => moment.tz.add('Mars/Base|A|0|0|')).toThrow('Mars/Base');
    expect(moment.tz.zoneExists('Asia/Tokyo')).toBe(true);
    expect(moment.tz.zoneExists('Mars/Base')).toBe(false);
  });

  it('gives the same offsets for wall-clock times as moment-timezone', () => {
    const real = require('moment-timezone');
    for (const zone of ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'Australia/Lord_Howe']) {
      for (let hour = 0; hour < 366 * 24; hour += 5) {
        const wall = Date.UTC(2024, 0, 1, hour);
        expect(moment.tz.zone(zone).parse(wall), `${zone} ${new Date(wall).toISOString()}`).toBe(real.tz.zone(zone).parse(wall));
      }
    }
  });
});
