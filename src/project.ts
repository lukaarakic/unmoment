import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Settings that change what Moment does everywhere, wherever in the project they are made. */
export interface ProjectSettings {
  /** The project may show dates in another language than Moment's default, English. */
  language: boolean;
  /** `moment.tz.setDefault()` changes what local time is. */
  timeZone: boolean;
  /** `moment.now = ...`, which tests use to set the time. */
  clock: boolean;
  /** Why the project can't use unmoment's stand-in for Moment, if so. */
  needsMoment: string | null;
}

const LANGUAGE =
  /moment(-runtime)?\/(dist\/|src\/)?locale|moment\/min\/|moment-with-locales|\.(update|define)Locale\(|\.relativeTime(Threshold|Rounding)\(|\bmoment\.(calendarFormat|defaultFormat(Utc)?)\s*=[^=]|\.loadP(?:ersian|ashto)|\.locale\((?!\s*\)|\s*(['"`])en\3\s*\))/;
const TIME_ZONE = /\.tz\.setDefault\(/;
const CLOCK = /\bmoment\.now\s*=[^=]/;
/** Plugins that unmoment-runtime has a copy of, which extends the stand-in for Moment. */
export const PLUGINS = ['moment-range', 'moment-duration-format', 'moment-business-days', 'moment-precise-range-plugin', 'moment-jalaali'];
/** These only use the dates they are given, so they work with the stand-in as they are. */
const HARMLESS = ['moment-business', 'moment-parseformat'];
/** Plugins add methods to Moment itself. The others in this list only change how it is bundled. */
const PLUGIN = new RegExp(
  `(?:from|import|require\\(|import\\()\\s*(['"])((?!(?:${[...PLUGINS, ...HARMLESS, 'moment-timezone', 'moment-mini'].join('|')})\\1|[\\w-]*webpack-plugin)moment-[\\w-]+)`,
);
const INSIDES = /\.updateOffset\s*=[^=]|_getDefaultDateParts|\.isDSTShifted\(|\b[mM]oment\w*\.tz\.(?!(?:setDefault|guess|names|zone|apply|call|bind)\b)[a-zA-Z]+/;
const DEEP_IMPORT = /(?:from|require\(|import\(?)\s*(['"])(moment(?:-timezone)?\/(?!(?:dist\/)?locale\/[\w-]+(?:\.js)?\1|min\/locales(?:\.min)?(?:\.js)?\1|moment(?:\.js)?\1)[^'"]*)/;
/**
 * Libraries that use the project's copy of Moment themselves. They pass Moment objects to and from the
 * project, and share its language and time zone settings, so they and the project need the same Moment.
 */
const LIBRARY =
  /(?:from|require\(|import\(?)\s*(['"])(react-dates|react-moment|react-datetime|angular2-moment|ngx-moment|vue-moment|rc-calendar|rc-time-picker|obsidian|(?:react-)?(?:bootstrap-)?daterangepicker|chartjs-adapter-moment|react-native-calendar-(?:strip|picker)|@date-io\/moment|@fullcalendar\/moment(?:-timezone)?|@angular\/material-moment-adapter|@mui\/[\w/-]*AdapterMoment|rc-picker\/[\w/-]*moment)(?:\1|\/)/;
/** Files that are not modules get Moment from elsewhere, which unmoment can't change. */
const AMD = /\bdefine\(\s*(?:['"][^'"]*['"]\s*,\s*)?\[[^\]]*['"]moment(?:-timezone)?['"]/;
const SOURCE = /\.([cm]?[jt]s|[jt]sx|vue|svelte)$/;
const SKIP = /^(node_modules|dist|build|coverage|vendor|bower_components|\..*)$/;
/** Tests and examples change settings for themselves, not for the code the project ships. */
const TESTS = /[._-](test|spec|stories|mock)s?\.|^(__tests__|__mocks__|tests?|specs?|fixtures|e2e|cypress)$/i;

/**
 * Whether unmoment-compat can take Moment's place, for a reason in `needsMoment`: when that is a plugin or a library, and not
 * code that uses Moment's insides, loads single files of it, or gets it from another project.
 */
export const canReplaceMoment = (reason: string): boolean =>
  /^it uses (?!moment(-timezone)?\/|_)@?[\w-]+(\/[\w/-]+)?( 4 or older)?$/.test(reason);

/** Whether unmoment-compat already takes Moment's place for this file, going by the closest package.json that names a Moment. */
export function isMomentReplaced(file: string): boolean {
  for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
    const own = readJson(join(dir, 'package.json'));
    const moment = [own.dependencies, own.devDependencies, own.overrides, own.resolutions, own.pnpm?.overrides].map((list) => list?.moment).find(Boolean);
    if (moment) return /^npm:unmoment-compat(@|$)/.test(moment);
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return false;
  }
}

function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) ?? {};
  } catch {
    return {};
  }
}

const cache = new Map<string, ProjectSettings>();

export function settingsIn(source: string): ProjectSettings {
  const code = source.replace(/^\s*(\/\/|\/?\*).*$/gm, ''); // without comments
  const plugin = PLUGIN.exec(code)?.[2] ?? DEEP_IMPORT.exec(code)?.[2];
  const library = LIBRARY.exec(code)?.[2];
  const inside = INSIDES.exec(code)?.[0];
  return {
    // Obsidian sets the language of the Moment it gives its plugins.
    language: LANGUAGE.test(code) || library === 'obsidian',
    timeZone: TIME_ZONE.test(code),
    clock: CLOCK.test(code),
    needsMoment: plugin ?? library ? `it uses ${plugin ?? library}` : inside ? `it uses ${inside.replace('(', '()')}` : AMD.test(code) ? 'some files load it with define()' : null,
  };
}

/** Looks through the project a file is in. `source` is the file's own text. */
export function projectSettings(file: string, source: string): ProjectSettings {
  const own = settingsIn(source);
  const root = projectRoot(dirname(resolve(file)));
  if (!root) return own;
  if (!cache.has(root)) {
    const found = { language: false, timeZone: false, clock: false, needsMoment: null };
    scan(root, found);
    cache.set(root, found);
  }
  const project = cache.get(root)!;
  return {
    language: own.language || project.language,
    timeZone: own.timeZone || project.timeZone,
    clock: own.clock || project.clock,
    needsMoment: own.needsMoment ?? project.needsMoment,
  };
}

/** The repository's folder, or the outermost one with a package.json. */
function projectRoot(dir: string): string | null {
  let found: string | null = null;
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at;
    if (existsSync(join(at, 'package.json'))) found = at;
    if (dirname(at) === at) return found;
  }
}

/** What a package.json says about sharing Moment with other packages. */
function sharesMoment(file: string): string | null {
  const own = readJson(file);
  if (own.peerDependencies?.moment) return 'it shares Moment with the projects that use it (a peer dependency)';
  if (/^\D*[1-4](\.|$)/.test(own.dependencies?.antd ?? '')) return 'it uses antd 4 or older';
  // Bundlers and script tags can use these without an import that names them.
  for (const name of Object.keys(own.dependencies ?? {})) if (LIBRARY.test(`from '${name}'`)) return `it uses ${name}`;
  for (const name of Object.keys({ ...own.dependencies, ...own.devDependencies })) {
    const installed = readJson(join(dirname(file), 'node_modules', name, 'package.json'));
    if (![...PLUGINS, ...HARMLESS].includes(name) && installed.peerDependencies?.moment && !installed.peerDependenciesMeta?.moment?.optional) return `it uses ${name}`;
  }
  return null;
}

function scan(dir: string, found: ProjectSettings, inTests = false) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (found.language && found.timeZone && found.clock && found.needsMoment) return;
    const isTest = inTests || TESTS.test(entry.name);
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.test(entry.name)) scan(path, found, isTest);
    } else if (entry.name === 'package.json') {
      if (!isTest) found.needsMoment ??= sharesMoment(path);
    } else if (entry.isFile() && SOURCE.test(entry.name) && !/\.min\.js$/.test(entry.name)) {
      const source = readFileSync(path, 'utf8');
      // Also skips copies of Moment itself.
      if (!/moment|obsidian|react-dates|react-datetime|daterangepicker|rc-calendar|rc-time-picker|react-native-calendar-/i.test(source) || /\/\/! moment(-timezone)?\.js/.test(source)) continue;
      const settings = settingsIn(source);
      // A time faked in tests is used by all code, but the rest is only for the tests themselves.
      found.clock ||= settings.clock;
      found.needsMoment ??= settings.needsMoment;
      if (isTest) continue;
      found.language ||= settings.language;
      found.timeZone ||= settings.timeZone;
    }
  }
}
