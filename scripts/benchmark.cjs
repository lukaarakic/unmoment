/**
 * How fast unmoment's functions are next to Moment and other date libraries.
 *
 *   npm run build
 *   npm install --no-save dayjs date-fns @date-fns/tz luxon
 *   node scripts/benchmark.cjs
 *
 * Each library runs in a process of its own. Without Temporal in Node, only the runs with the polyfill are done.
 */
const { execFileSync } = require('node:child_process');

const [, , lib, mode] = process.argv;
if (!lib) compare();
else measure();

function compare() {
  const runs = [['moment'], ['luxon'], ['dayjs'], ['datefns']];
  for (const name of ['temporal', 'unmoment', 'standin']) runs.push(...(globalThis.Temporal ? [[name, 'native']] : []), [name, 'polyfill']);
  const results = runs.map((args) => JSON.parse(execFileSync(process.execPath, [__filename, ...args], { env: { TZ: 'America/New_York', ...process.env } })));
  const table = {};
  for (const task of Object.keys(results[0].us)) {
    table[task] = Object.fromEntries(results.map((r) => [name(r), r.us[task] && Number(r.us[task].toFixed(2))]));
  }
  // The average of how the times compare, for the tasks each library has.
  table['average, Moment = 1'] = Object.fromEntries(results.map((r) => {
    const ratios = Object.keys(r.us).map((task) => Math.log(r.us[task] / results[0].us[task]));
    return [name(r), Number(Math.exp(ratios.reduce((a, b) => a + b) / ratios.length).toFixed(2))];
  }));
  console.log('Microseconds for each task:');
  console.table(table);
}

function name({ lib, mode }) {
  return mode ? `${lib} (${mode})` : lib;
}

function measure() {
  if (mode === 'polyfill') delete globalThis.Temporal;
  const N = 1000; let seed = 7; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const ms = Array.from({length: N}, () => Date.UTC(2015,0,1) + Math.floor(rnd() * 3.4e11));
  const iso = ms.map(x => new Date(x).toISOString()), other = iso.map((_, i) => iso[(i * 7 + 3) % N]);
  const p2 = n => String(n).padStart(2, '0');
  const dmy = ms.map(x => { const d = new Date(x); return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`; });
  const Z = 'Asia/Tokyo', F = 'YYYY-MM-DD HH:mm', L = 'MMMM D, YYYY h:mm A';
  const like = (m, tz) => ({
    'read + write number date': i => m(iso[i]).format(F),
    'read + write long date': i => m(iso[i]).format(L),
    'add month, start of day': i => m(iso[i]).add(1,'month').startOf('day').format('YYYY-MM-DD'),
    'days between': i => m(iso[i]).diff(m(other[i]),'days'),
    'is before (day)': i => m(iso[i]).isBefore(m(other[i]),'day'),
    'read DD/MM/YYYY': i => m(dmy[i],'DD/MM/YYYY').format('YYYY-MM-DD'),
    'to Tokyo time': i => tz(m, iso[i]).format(F),
    '3 days ago text': i => m(iso[i]).fromNow(),
  });
  const libs = {
    moment: () => like(require('moment-timezone'), (m, s) => m(s).tz(Z)),
    dayjs: () => { const d = require('dayjs'); for (const p of ['utc','timezone','customParseFormat','relativeTime']) d.extend(require('dayjs/plugin/'+p)); return like(d, (m, s) => m(s).tz(Z)); },
    standin: () => like(require(mode==='polyfill'?'unmoment-runtime/compat-polyfilled':'unmoment-runtime/compat'), (m, s) => m(s).tz(Z)),
    datefns: () => { const f = require('date-fns'), { TZDate } = require('@date-fns/tz'); return {
      'read + write number date': i => f.format(f.parseISO(iso[i]),'yyyy-MM-dd HH:mm'),
      'read + write long date': i => f.format(f.parseISO(iso[i]),'MMMM d, yyyy h:mm a'),
      'add month, start of day': i => f.format(f.startOfDay(f.addMonths(f.parseISO(iso[i]),1)),'yyyy-MM-dd'),
      'days between': i => f.differenceInDays(f.parseISO(iso[i]),f.parseISO(other[i])),
      'is before (day)': i => f.isBefore(f.startOfDay(f.parseISO(iso[i])),f.startOfDay(f.parseISO(other[i]))),
      'read DD/MM/YYYY': i => f.format(f.parse(dmy[i],'dd/MM/yyyy',new Date()),'yyyy-MM-dd'),
      'to Tokyo time': i => f.format(new TZDate(iso[i],Z),'yyyy-MM-dd HH:mm'),
      '3 days ago text': i => f.formatDistanceToNow(f.parseISO(iso[i]),{addSuffix:true}) }; },
    luxon: () => { const { DateTime: D } = require('luxon'); return {
      'read + write number date': i => D.fromISO(iso[i]).toFormat('yyyy-MM-dd HH:mm'),
      'read + write long date': i => D.fromISO(iso[i]).toFormat('MMMM d, yyyy h:mm a'),
      'add month, start of day': i => D.fromISO(iso[i]).plus({months:1}).startOf('day').toFormat('yyyy-MM-dd'),
      'days between': i => Math.trunc(D.fromISO(iso[i]).diff(D.fromISO(other[i]),'days').days),
      'is before (day)': i => D.fromISO(iso[i]).startOf('day') < D.fromISO(other[i]).startOf('day'),
      'read DD/MM/YYYY': i => D.fromFormat(dmy[i],'dd/MM/yyyy').toFormat('yyyy-MM-dd'),
      'to Tokyo time': i => D.fromISO(iso[i]).setZone(Z).toFormat('yyyy-MM-dd HH:mm'),
      '3 days ago text': i => D.fromISO(iso[i]).toRelative() }; },
    temporal: () => { const T = mode==='polyfill' ? require('temporal-polyfill').Temporal : Temporal; const here = T.Now.timeZoneId();
      const z = s => T.Instant.from(s).toZonedDateTimeISO(here), out = d => `${d.toPlainDate()} ${p2(d.hour)}:${p2(d.minute)}`;
      const long = new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:here});
      return {
      'read + write number date': i => out(z(iso[i])),
      'read + write long date': i => long.format(T.Instant.from(iso[i]).epochMilliseconds).replace(' at ', ' ').replace(/(\d{4}), /,'$1 ').replace('\u202f',' '),
      'add month, start of day': i => z(iso[i]).add({months:1}).toPlainDate().toString(),
      'days between': i => z(iso[i]).since(z(other[i]),{largestUnit:'day'}).days,
      'is before (day)': i => T.PlainDate.compare(z(iso[i]).toPlainDate(), z(other[i]).toPlainDate()) < 0,
      'read DD/MM/YYYY': i => { const [d,m,y] = dmy[i].split('/'); return T.PlainDate.from({year:+y,month:+m,day:+d}).toString(); },
      'to Tokyo time': i => out(z(iso[i]).withTimeZone(Z)) }; },
    unmoment: () => { const u = require(mode==='polyfill'?'unmoment-runtime/polyfilled':'unmoment-runtime'); return {
      'read + write number date': i => u.formatDate(iso[i],F),
      'read + write long date': i => u.formatDate(iso[i],L),
      'add month, start of day': i => u.formatDate(u.startOf(u.addTime(iso[i],1,'month'),'day'),'YYYY-MM-DD'),
      'days between': i => u.diff(iso[i],other[i],'days'),
      'is before (day)': i => u.isBefore(iso[i],other[i],'day'),
      'read DD/MM/YYYY': i => u.formatDate(u.parseDate(dmy[i],'DD/MM/YYYY'),'YYYY-MM-DD'),
      'to Tokyo time': i => u.formatDate(u.toTimeZone(iso[i],Z),F),
      '3 days ago text': i => u.fromNow(iso[i]) }; },
  };
  const tasks = libs[lib]();
  const res = { lib, mode, us: {} };
  let sink = 0;
  for (const [name, fn] of Object.entries(tasks)) {
    const pass = () => { const t = performance.now(); for (let i = 0; i < N; i++) sink += String(fn(i)).length; return performance.now() - t; };
    const w = performance.now(); while (performance.now() - w < 400) pass();
    const s = []; const b = performance.now(); while (s.length < 15 || performance.now() - b < 900) s.push(pass());
    s.sort((a,b)=>a-b); res.us[name] = s[s.length>>1]; // ms per 1000 = us per op
  }
  console.log(JSON.stringify(res));
}
