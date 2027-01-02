// The ratchet: compares today's faults with levels.json, and levels.json with the one on main.
//   npm run check     fails when anything is worse than levels.json says
//   npm run tighten   writes what has got better into levels.json; it can't write anything worse
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, checks, findPages } from './audit.mjs';
import { compare, looser } from './ratchet.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const site = JSON.parse(readFileSync(join(here, 'site.json'), 'utf8'));
const file = join(here, 'levels.json');
const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

const problems = [];
const base = process.env.BASE ?? 'origin/main';
const onMain = (path) => {
  try {
    return execFileSync('git', ['show', `${base}:${path}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};
const before = { levels: onMain('checks/levels.json'), site: onMain('checks/site.json') };
if (old && before.levels && before.site) problems.push(...looser(JSON.parse(before.levels), old, JSON.parse(before.site), site));

// A page that says when it was last changed has to say so after each change.
for (const page of findPages(root)) {
  const path = (page + (page.endsWith('/') ? 'index.html' : '')).slice(1);
  const was = onMain(path);
  const now = readFileSync(join(root, path), 'utf8');
  const date = /Last changed on ([^.<]+)/;
  const words = (html) => html.match(/<main[\s\S]*<\/main>/)?.[0].replace(date, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  if (was && date.test(now) && words(was) !== words(now) && was.match(date)?.[1] === now.match(date)[1]) problems.push(`${page} has changed, but its date hasn't. Change "Last changed on".`);
}

const { faults, measured } = await audit(root, site);
const now = { checks: Object.keys(checks), axeRules: measured.axeRules, pages: findPages(root), known: faults.map((f) => f.key).sort() };
const { worse, better } = compare(old, now);
for (const line of worse) problems.push(line + (faults.find((f) => line.endsWith(f.key))?.note ? ` (${faults.find((f) => line.endsWith(f.key)).note})` : ''));

if (process.argv.includes('--tighten') && !problems.length) writeFileSync(file, JSON.stringify(now, null, 2) + '\n');
else if (better.length) problems.push(...better.map((line) => `${line}. Run "npm run tighten" in checks, so that it stays so.`));

console.log(`${now.pages.length} pages, ${now.checks.length} checks, ${now.axeRules} axe rules, ${now.known.length} known faults.`);
if (problems.length) {
  console.error('\n' + problems.join('\n') + `\n\n${problems.length} problems.`);
  process.exit(1);
}
console.log('Nothing is worse than before.');
