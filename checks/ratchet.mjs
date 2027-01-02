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
    ...['company', 'policies'].flatMap((k) => gone(oldSite[k], site[k]).map((x) => `site.json no longer asks for: ${x}`)),
    ...gone(site.httpOnly ?? [], oldSite.httpOnly ?? []).map((x) => `site.json lets another address go without https: ${x}`),
  ];
}
