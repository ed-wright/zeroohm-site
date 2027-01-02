// Tests the tests: a page with every fault has to fail every check, a sound page none, and the ratchet has to hold.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { audit, checks } from './audit.mjs';
import { compare, dateIsStale, looser } from './ratchet.mjs';

const site = { origin: 'https://example.com', company: ['Example Ltd'], policies: ['/privacy.html'], oldPictures: ['e3b0c44298fc1c14'] };

const sound = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sound</title>
<meta name="description" content="A sound page.">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="sound.css">
</head>
<body>
<header><a href="#content">Skip to the content</a></header>
<main id="content"><h1>Sound</h1><p>Example Ltd keeps this page sound.</p></main>
<footer><a href="privacy.html">Privacy</a></footer>
</body>
</html>
`;

const faulty = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>Faulty</title>
<style>
html { scroll-behavior: smooth; }
p { font-size: 16px; }
.photo { background: linear-gradient(90deg, #fff, #ddd); color: #eee; }
.wide { width: 900px; }
.cut { height: 20px; overflow: hidden; line-height: 20px; }
:focus { outline: none; }
a:focus { outline: 3px solid #ffe; }
button { appearance: none; border: 1px solid; background: #fff; color: #000; forced-color-adjust: none; }
@keyframes go { to { translate: 100px; } }
.goes { animation: go 60s infinite; }
</style>
</head>
<body>
<h1>One</h1><h1>Two</h1>
<div id="twice"></div><div id="twice"></div>
<p class="photo">Dim words on a picture</p>
<p class="wide">Words that are far too wide for a narrow window, so that one has to scroll sideways to read to the end of every single line of them</p>
<p class="cut">Words that fit by a hair until somebody needs more room between them and then vanish from sight without a trace</p>
<p class="goes">Goes on</p>
<img src="gone.png">
<a href="nowhere.html">Nowhere</a>
<form><input></form>
<div role="group"><button type="button" aria-pressed="true">A</button><button type="button" aria-pressed="false">B</button></div>
<script>localStorage.setItem('seen', '1'); throw new Error('broken');</script>
</body>
</html>
`;

const folder = mkdtempSync(join(tmpdir(), 'faulty-'));
try {
  writeFileSync(join(folder, 'index.html'), faulty);
  writeFileSync(join(folder, 'sound.html'), sound);
  writeFileSync(join(folder, 'privacy.html'), sound.replace('<title>Sound', '<title>Privacy'));
  writeFileSync(join(folder, 'sound.css'), ':focus-visible { outline: 3px solid; }');
  writeFileSync(join(folder, 'old.png'), '');
  writeFileSync(join(folder, 'logo.svg'), '<svg/>');
  writeFileSync(join(folder, 'made-from.json'), JSON.stringify({ gone: ['Dim words'], files: { 'logo.svg': 'another' } }));
  const { faults } = await audit(folder, site);
  const caught = new Set(faults.filter((f) => f.key.split(' ')[1] === '/').map((f) => f.key.split(' ')[0]));
  assert.deepEqual(Object.keys(checks).filter((c) => !caught.has(c)), [], 'These checks let a faulty page pass');
  assert.deepEqual(faults.filter((f) => f.key.split(' ')[1] !== '/'), [], 'A sound page is refused');
  for (const what of ['old.png', 'logo.svg', 'Dim words']) assert(faults.some((f) => f.key === `brands / ${what}`), `${what} gets past the check of the brands`);
} finally {
  rmSync(folder, { recursive: true });
}

const level = { checks: ['a', 'b'], axeRules: 10, pages: ['/', '/privacy/'], known: ['x'] };
const count = (change) => compare(level, { ...level, ...change }).worse.length;
assert.equal(count({}), 0);
assert.equal(count({ known: [], pages: ['/', '/privacy/', '/new/'], checks: ['a', 'b', 'c'], axeRules: 11 }), 0);
assert.equal(count({ known: ['x', 'y'] }), 1);
assert.equal(count({ known: ['y'] }), 1, 'mending one fault must not pay for another');
assert.equal(count({ pages: ['/'] }), 1);
assert.equal(count({ checks: ['a'] }), 1);
assert.equal(count({ axeRules: 9 }), 1);
assert.equal(looser(level, level, site, site).length, 0);
assert.equal(looser(level, { ...level, known: ['x', 'y'] }, site, { ...site, company: [], httpOnly: ['y.com'] }).length, 3);
const dated = (words, day) => `<main><p>Last changed on ${day}.</p><p>${words}</p></main>`;
const noon = new Date('2027-01-02T12:00:00Z');
assert.equal(dateIsStale(dated('Old', '1 January 2027'), dated('New', '1 January 2027'), noon), true);
assert.equal(dateIsStale(dated('Old', '1 January 2027'), dated('New', '2 January 2027'), noon), false);
assert.equal(dateIsStale(dated('Old', '2 January 2027'), dated('New', '2 January 2027'), noon), false);
assert.equal(dateIsStale(dated('Old', '1 January 2027'), dated('Old', '1 January 2027'), noon), false);
assert.equal(dateIsStale(dated('Old', '1 January 2027'), dated('New', '31 December 2026'), noon), true, 'an older date is no new date');
assert.equal(dateIsStale(dated('Old', '1 January 2027'), dated('New', 'a fine day'), noon), true);
assert.equal(dateIsStale(dated('Old', '1 January 2027'), '<main><p>Old</p></main>', noon), true, 'a date may not vanish');
console.log(`All ${Object.keys(checks).length} checks catch their fault, a sound page passes, and the ratchet holds.`);
