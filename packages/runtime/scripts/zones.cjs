// Writes src/zone-data.ts from the installed moment-timezone. Run it with `npm run zones` after updating that.
//
// Each line is `names|period;period;...`, newest first. A period is `end,offset,abbreviation,offset,abbreviation...`,
// with its end in minutes since 1970 in base 36, and the offsets as moment-timezone has them: positive in the west.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tz } = require('moment-timezone');

const lines = new Map();
for (const name of tz.names()) {
  const { untils, offsets, abbrs } = tz.zone(name);
  const periods = [];
  let end = '';
  let known = new Map();
  for (let i = untils.length - 1; i >= 0; i--) {
    const offset = Number(offsets[i].toFixed(4));
    if ((known.get(offset) ?? abbrs[i]) !== abbrs[i]) {
      periods.push([end, ...[...known].flat()].join());
      known = new Map();
      end = Math.round(untils[i] / 60_000).toString(36);
    }
    known.set(offset, abbrs[i]);
  }
  periods.push([end, ...[...known].flat()].join());
  const line = periods.join(';');
  lines.set(line, [...(lines.get(line) ?? []), name]);
}
const data = [...lines].map(([line, names]) => `${names.join(' ')}|${line}`).join('\n');
writeFileSync(
  join(__dirname, '..', 'src', 'zone-data.ts'),
  `/** Time zone names and abbreviations of moment-timezone ${tz.version} (MIT), data ${tz.dataVersion}. Written by scripts/zones.cjs. */\nexport const ZONE_DATA = \`${data}\`;\n`,
);
