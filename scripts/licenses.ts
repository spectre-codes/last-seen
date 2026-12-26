// The licences of everything from others that ends up in the built page, taken word for word from the installed packages.
//   node scripts/licenses.ts      writes public/THIRD_PARTY_LICENSES.txt; a test fails when that file is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const read = (f: string): string => readFileSync(new URL(`../node_modules/${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const part = (s: string, from: string, to: string): string => {
  const [i, j] = [s.indexOf(from), s.indexOf(to)];
  if (i < 0 || j <= i) throw new Error(`no licence between "${from}" and "${to}"`);
  return s.slice(i, j);
};
/** Package, what it does here, its licence, and where the text stands. */
const FROM: [string, string, string, () => string][] = [
  ['three', 'draws the picture', 'MIT', () => read('three/LICENSE')],
  ['astronomy-engine', 'where the sun, the moon and Venus stand', 'MIT', () => part(read('astronomy-engine/esm/astronomy.js'), 'MIT License', '*/').replace(/^ {4}/gm, '')],
  ['geomagnetism', 'the difference between magnetic and true north', 'Apache-2.0', () => read('geomagnetism/LICENSE')],
  ['@fontsource-variable/archivo', 'the typeface Archivo', 'OFL-1.1', () => read('@fontsource-variable/archivo/LICENSE')],
  ['@fontsource/noto-nastaliq-urdu', 'the typeface Noto Nastaliq Urdu', 'OFL-1.1', () => read('@fontsource/noto-nastaliq-urdu/LICENSE')],
  ['vite', 'a few lines that load the parts of the page', 'MIT', () => part(read('vite/LICENSE.md'), 'MIT License', '# Licenses of bundled dependencies')],
  ['rolldown', 'a few lines that join the parts of the page', 'MIT', () => part(read('rolldown/LICENSE'), 'MIT License', 'end of terms and conditions')],
];
export const PACKAGES = FROM.map(([name]) => name);
export function licenses(): string {
  const line = '='.repeat(78);
  return [`LAST SEEN: licences of the software and typefaces from others in the built page.\nData, pictures and their credits: https://github.com/spectre-codes/last-seen/blob/main/CREDITS.md\n`,
    ...FROM.map(([name, what, licence, text]) => `${line}\n${name} ${(JSON.parse(read(`${name}/package.json`)) as { version: string }).version}: ${what}\n${licence}\n${line}\n\n${text().trim()}\n`)].join('\n');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL('../public/THIRD_PARTY_LICENSES.txt', import.meta.url), licenses());
