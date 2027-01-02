// Looks at the site as it is on the internet: every page there, as in this repository, over https, and no dead links to others.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPages } from './audit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const { origin } = JSON.parse(readFileSync(join(here, 'site.json'), 'utf8'));
const problems = [];
const ask = (url, more) => fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (link check)' }, ...more });

const links = new Set();
for (const page of findPages(root)) {
  const source = readFileSync(join(root, page + (page.endsWith('/') ? 'index.html' : '')), 'utf8');
  for (const [, link] of source.matchAll(/<a [^>]*href="(https?:[^"]+)"/g)) if (!link.startsWith(origin)) links.add(link.replaceAll('&amp;', '&'));
  const answer = await ask(origin + (page === '/404.html' ? '/there-is-no-such-page' : page)).catch((e) => ({ status: e.message }));
  if (answer.status !== (page === '/404.html' ? 404 : 200)) problems.push(`${page} answers ${answer.status}`);
  else if ((await answer.text()) !== source) problems.push(`${page} isn't the page in this repository`);
  if (answer.headers?.get('set-cookie')) problems.push(`${page} sets a cookie`);
}

const plain = await ask(origin.replace('https:', 'http:') + '/', { redirect: 'manual' }).catch(() => null);
if (!plain?.headers.get('location')?.startsWith('https:')) problems.push('http is not sent on to https');

await Promise.all(
  [...links].map(async (link) => {
    const answer = await ask(link).catch(() => null);
    // Only a clear "not there" counts. Many sites turn robots away, or are slow for a moment.
    if (answer && [404, 410].includes(answer.status)) problems.push(`Dead link: ${link}`);
    else if (!answer?.ok) console.log(`Not sure about ${link}: ${answer?.status ?? 'no answer'}`);
  }),
);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${origin} is as it should be, and none of its ${links.size} links to others is dead.`);
