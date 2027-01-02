// What counts as worse. No browser and no files in here, so that prove.mjs can try it.
const gone = (was, now) => was.filter((x) => !now.includes(x));

export function compare(old, now) {
  if (!old) return { worse: [], better: [] };
  const worse = [
    ...gone(now.known, old.known).map((x) => 'New fault: ' + x),
    ...gone(old.pages, now.pages).map((x) => 'Page is gone: ' + x),
    ...gone(old.checks, now.checks).map((x) => 'Check is gone: ' + x),
    ...(now.axeRules < old.axeRules ? [`axe has ${now.axeRules} rules, and had ${old.axeRules}`] : []),
  ];
  const better = [
    ...gone(old.known, now.known).map((x) => 'Mended: ' + x),
    ...gone(now.pages, old.pages).map((x) => 'New page: ' + x),
    ...gone(now.checks, old.checks).map((x) => 'New check: ' + x),
    ...(now.axeRules > old.axeRules ? [`axe now has ${now.axeRules} rules`] : []),
  ];
  return { worse, better };
}

// The levels and the site's own rules may not be loosened by editing their files either.
export function looser(oldLevels, levels, oldSite, site) {
  return [
    ...compare(oldLevels, levels).worse.map((x) => 'levels.json is looser than on main. ' + x),
    ...['company', 'policies', 'oldPictures'].flatMap((k) => gone(oldSite[k] ?? [], site[k] ?? []).map((x) => `site.json no longer asks for: ${x}`)),
    ...gone(site.httpOnly ?? [], oldSite.httpOnly ?? []).map((x) => `site.json lets another address go without https: ${x}`),
  ];
}

const date = /Last changed on ([^.<]+)/;
const words = (html) => html.match(/<main[\s\S]*<\/main>/)?.[0].replace(date, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const inLondon = (day) => day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// A page whose words are new needs a later date than before, or today's. A page that had a date keeps one.
export function dateIsStale(was, now, today = new Date()) {
  const before = was.match(date)?.[1].trim();
  const says = now.match(date)?.[1].trim();
  if (!before || words(was) === words(now)) return !!before && !says;
  return !says || (says !== inLondon(today) && !(Date.parse(says) > Date.parse(before)));
}
