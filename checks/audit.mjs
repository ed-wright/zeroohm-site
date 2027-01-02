// Opens every page of a site in a browser and lists its faults. The same file serves every site; what differs is in site.json.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { extname, join, normalize, relative, resolve, sep } from 'node:path';
import { HtmlValidate } from 'html-validate';
import { chromium } from 'playwright';

const axeCode = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];

// Every check by its name. levels.json keeps this list, and the ratchet refuses to lose one.
export const checks = {
  html: 'The HTML is valid',
  head: 'Language, title, description, and zooming is allowed',
  outline: 'One h1, one main, and a first link that skips to the content',
  axe: 'axe-core finds no fault (WCAG 2.2 A and AA, and its best practice)',
  'photo-contrast': 'Text on pictures stands out enough, measured from the pixels',
  reflow: 'No sideways scrolling at 320 px, which is also 400% zoom',
  'text-size': 'Text follows the size that readers set in their browser, and still fits',
  'text-spacing': 'Nothing is cut off when readers widen the spacing of text',
  keyboard: 'The keyboard reaches every link and button, and shows where it is',
  'focus-contrast': 'The mark around the chosen link stands out from what is behind it',
  motion: 'Lasting motion can be stopped, and is off for readers who ask for less',
  'forced-colours': 'The chosen button can be told from the others in high contrast mode',
  'without-script': 'The words are there without JavaScript',
  links: 'Every link, picture and file on this site exists, and outside links use https',
  company: 'The company behind the site is named in full, as UK law asks',
  policies: 'Every page links to the policies',
  private: 'No cookies, no storage, no request to anybody else, no form and no frame',
  'content-policy': 'A content security policy lets the page load only its own files',
  errors: 'The page loads without an error',
  brands: 'Every logo is the one of the game, no old picture is back, and no page names a brand that is gone',
};

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8' };

export function findPages(root) {
  const pages = [];
  const walk = (folder) => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (item.name.startsWith('.') || item.name === 'node_modules' || (folder === root && item.name === 'checks')) continue;
      const path = join(folder, item.name);
      if (item.isDirectory()) walk(path);
      else if (item.name.endsWith('.html')) pages.push('/' + relative(root, path).split(sep).join('/').replace(/(^|\/)index\.html$/, '$1'));
    }
  };
  walk(root);
  return pages.sort();
}

// The logos come from the game's repository with made-from.json, which says what each must be (unreal/Tools/brands.cjs there).
// oldPictures in site.json has the first 16 letters of the hash of every picture that showed older ones.
export function brandFaults(root, site) {
  const faults = [];
  const hashOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const files = readdirSync(root, { recursive: true }).map((f) => f.split(sep).join('/')).filter((f) => !/(^|\/)(\.|node_modules)|^checks\//.test(f) && statSync(join(root, f)).isFile());
  for (const file of files) if (/\.(webp|png|jpe?g|svg)$/.test(file) && site.oldPictures?.includes(hashOf(join(root, file)).slice(0, 16))) faults.push(['/', file, 'an old picture is back']);
  for (const list of files.filter((f) => f.endsWith('made-from.json'))) {
    const said = JSON.parse(readFileSync(join(root, list), 'utf8'));
    const folder = list.slice(0, -'made-from.json'.length);
    for (const file of files) if (file.startsWith(folder) && file !== list && said.files[file.slice(folder.length)] !== hashOf(join(root, file))) faults.push(['/', file, "is not the game's logo"]);
    for (const page of findPages(root)) {
      const text = words(readFileSync(fileOf(root, page), 'utf8').replaceAll('&amp;', '&'));
      for (const name of said.gone) if (text.includes(name)) faults.push([page, name, 'is not one of our brands any more']);
    }
  }
  return faults;
}

function fileOf(root, path) {
  const file = join(root, normalize(decodeURIComponent(path)));
  if (!file.startsWith(root)) return null;
  if (!existsSync(file)) return null;
  if (!statSync(file).isDirectory()) return file;
  const index = join(file, 'index.html');
  return existsSync(index) ? index : null;
}

function serve(root) {
  const server = createServer((request, answer) => {
    const file = fileOf(root, new URL(request.url, 'http://x').pathname);
    const found = file ?? join(root, '404.html');
    if (!existsSync(found)) return answer.writeHead(404).end();
    answer.writeHead(file ? 200 : 404, { 'content-type': types[extname(found)] ?? 'application/octet-stream' }).end(readFileSync(found));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

// Runs in the page: a short, steady name for an element, so that a known fault keeps its name.
const naming = () => {
  window.nameOf = (e) => {
    const parts = [];
    for (let at = e; at && at !== document.body && parts.length < 3; at = at.parentElement) {
      if (at.id) {
        parts.unshift('#' + at.id);
        break;
      }
      parts.unshift(at.localName + (at.classList[0] ? '.' + at.classList[0] : ''));
    }
    return parts.join(' > ') + ' "' + (e.innerText || e.getAttribute('aria-label') || e.alt || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
  };
  window.isShown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1;
  window.textElements = () =>
    [...document.body.querySelectorAll('*')].filter((e) => isShown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
};

async function open(context, url) {
  const page = await context.newPage();
  await page.addInitScript(naming);
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(async () => {
    for (const image of document.images) image.loading = 'eager';
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    await document.fonts.ready;
  });
  return page;
}

const tooWide = (page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const inClipped = (e) => {
      for (let at = e.parentElement; at && at !== document.body; at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible') return true;
      return false;
    };
    return textElements()
      .filter((e) => !e.closest('[aria-hidden=true]') && !inClipped(e))
      .filter((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const box = range.getBoundingClientRect();
        return box.right > width + 1 || box.left < -1;
      })
      .map(nameOf);
  });

const cutOff = (page) =>
  page.evaluate(() =>
    [...document.body.querySelectorAll('*')]
      .filter((e) => isShown(e) && !e.closest('[aria-hidden=true]') && e.innerText?.trim())
      .filter((e) => {
        const style = getComputedStyle(e);
        return (style.overflowY !== 'visible' && style.overflowY !== 'auto' && e.scrollHeight > e.clientHeight + 2 && textElements().some((t) => e.contains(t) && t.getBoundingClientRect().bottom > e.getBoundingClientRect().bottom + 2)) || (style.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1);
      })
      .map(nameOf),
  );

// axe can't judge text on a picture. Here the text is made invisible and the pixels behind it are measured.
async function photoContrast(page, selectors) {
  const faults = [];
  for (const selector of selectors) {
    const it = await page.evaluate((selector) => {
      const e = document.querySelector(selector);
      if (!e || !isShown(e)) return null;
      const style = getComputedStyle(e);
      const range = document.createRange();
      const words = [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
      if (!words.length) return null;
      range.setStart(words[0], 0);
      range.setEnd(words.at(-1), words.at(-1).length);
      const box = range.getBoundingClientRect();
      const size = parseFloat(style.fontSize);
      const result = { name: nameOf(e), color: style.color, large: size >= 24 || (size >= 18.66 && style.fontWeight >= 700), box: { x: Math.max(0, box.x + scrollX), y: Math.max(0, box.y + scrollY), width: box.width, height: box.height } };
      e.style.setProperty('transition', 'none', 'important');
      e.style.setProperty('color', 'transparent', 'important');
      return result;
    }, selector);
    if (!it || it.box.width < 1 || it.box.height < 1) continue;
    const picture = await page.screenshot({ fullPage: true, clip: it.box, animations: 'disabled' });
    const ratio = await page.evaluate(
      async ({ selector, color, data }) => {
        document.querySelector(selector).style.removeProperty('color');
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const pen = canvas.getContext('2d');
        pen.drawImage(bitmap, 0, 0);
        const pixels = pen.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const line = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const light = (r, g, b) => 0.2126 * line(r) + 0.7152 * line(g) + 0.0722 * line(b);
        const text = light(...color.match(/[\d.]+/g).slice(0, 3).map(Number));
        const ratios = [];
        for (let i = 0; i < pixels.length; i += 4) {
          const ground = light(pixels[i], pixels[i + 1], pixels[i + 2]);
          ratios.push((Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05));
        }
        // The worst twentieth of the pixels counts, so that one bright speck doesn't.
        return ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 20)];
      },
      { selector, color: it.color, data: picture.toString('base64') },
    );
    if (ratio < (it.large ? 3 : 4.5)) faults.push({ name: it.name, ratio });
  }
  return faults;
}

const words = (text) => text.replace(/\s+/g, ' ');

export async function audit(folder, site, only) {
  const root = resolve(folder);
  const faults = [];
  const measured = { axeRules: 0 };
  const server = await serve(root);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const html = new HtmlValidate({
    extends: ['html-validate:standard'],
    // role="list" is said twice on purpose: Safari forgets that a list is one when its bullets are off.
    rules: { 'no-redundant-role': 'off', 'no-inline-style': 'off', 'long-title': 'off', 'void-style': 'off', 'tel-non-breaking': 'off', 'require-sri': 'off' },
  });
  const css = new Set();
  for (const [path, detail, note] of brandFaults(root, site)) faults.push({ key: `brands ${path} ${detail}`, note });

  try {
    const auditPage = async (path) => {
      const add = (check, detail, note) => {
        const key = `${check} ${path} ${detail}`;
        if (!faults.some((f) => f.key === key)) faults.push({ key, note });
      };
      const file = fileOf(root, path);
      const source = readFileSync(file, 'utf8');
      const url = origin + path;
      const isMissingPage = path === '/404.html';

      for (const message of (await html.validateString(source, file)).results.flatMap((r) => r.messages)) add('html', `${message.ruleId} ${message.selector ?? ''}`, `line ${message.line}: ${message.message}`);

      // A wide window, once by day and once by night, and a narrow one.
      for (const [width, height, colorScheme] of [[1280, 800, 'light'], [1280, 800, 'dark'], [320, 640, 'light']]) {
        const context = await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce', bypassCSP: true });
        const page = await open(context, url);
        await page.evaluate(axeCode);
        const found = await page.evaluate((tags) => axe.run(document, { runOnly: tags, resultTypes: ['violations', 'incomplete'] }), axeTags);
        measured.axeRules = Math.max(measured.axeRules, await page.evaluate((tags) => axe.getRules(tags).length, axeTags));
        for (const fault of found.violations) for (const node of fault.nodes) add('axe', `${fault.id} ${node.target.join(' ')}`, fault.help);
        const unsure = found.incomplete.filter((f) => f.id === 'color-contrast').flatMap((f) => f.nodes.map((n) => n.target.join(' ')));
        for (const fault of await photoContrast(page, unsure)) add('photo-contrast', fault.name, `${fault.ratio.toFixed(2)} to 1, ${width} px wide`);
        if (width === 320) {
          for (const name of await tooWide(page)) add('reflow', name);
          if (await page.evaluate(() => (scrollTo(50, 0), scrollX > 0))) add('reflow', 'the page');
        }
        await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }' });
        for (const name of [...(await cutOff(page)), ...(await tooWide(page))]) add('text-spacing', name);
        await context.close();
      }

      // As a visitor gets it: what is asked for, what is kept, and what the page says about itself.
      {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        await page.addInitScript(naming);
        page.on('request', (r) => !r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()) && add('private', 'asks ' + new URL(r.url()).host));
        page.on('pageerror', (e) => add('errors', e.message));
        page.on('console', (m) => m.type() === 'error' && add('errors', words(m.text()).replaceAll(origin, '').slice(0, 120)));
        page.on('response', (r) => r.status() >= 400 && add('errors', r.status() + ' ' + r.url().replace(origin, '')));
        await page.goto(url, { waitUntil: 'load' });
        await page.evaluate(async () => {
          for (const image of document.images) image.loading = 'eager';
          await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
        });
        for (const button of await page.locator('button:visible').all()) await button.click();
        const facts = await page.evaluate(() => {
          const first = document.querySelector('a[href], button, input, select, textarea, [tabindex]');
          const target = first?.getAttribute('href')?.startsWith('#') ? document.getElementById(first.getAttribute('href').slice(1)) : null;
          return {
            lang: document.documentElement.lang,
            title: document.title.trim(),
            description: document.querySelector('meta[name=description]')?.content.trim(),
            noindex: !!document.querySelector('meta[name=robots][content*=noindex]'),
            viewport: document.querySelector('meta[name=viewport]')?.content ?? '',
            h1: document.querySelectorAll('h1').length,
            main: document.querySelectorAll('main').length,
            skips: !!target && !!target.closest('main'),
            kept: [document.cookie && 'a cookie', localStorage.length && 'local storage', sessionStorage.length && 'session storage'].filter(Boolean),
            forbidden: [...document.querySelectorAll('form, iframe, input, textarea, object, embed')].map(nameOf),
            policy: document.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.content ?? '',
            policyFirst: !document.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.matches('link ~ *, script ~ *, style ~ *'),
            text: document.body.innerText,
            main_: document.querySelector('main')?.innerText.length ?? 0,
            links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
            resolved: [...document.querySelectorAll('a[href]')].map((a) => a.href),
            files: [...document.querySelectorAll('[src], link[href], [srcset]')].flatMap((e) => [e.getAttribute('src'), e.localName === 'link' ? e.getAttribute('href') : null, ...(e.getAttribute('srcset') ?? '').split(',').map((s) => s.trim().split(/\s/)[0])]).filter(Boolean),
          };
        });
        if (!facts.lang) add('head', 'no language');
        if (!facts.title) add('head', 'no title');
        if (!facts.description && !facts.noindex) add('head', 'no description');
        if (/user-scalable\s*=\s*(no|0)|maximum-scale/.test(facts.viewport) || !facts.viewport.includes('width=device-width')) add('head', 'viewport');
        if (facts.h1 !== 1) add('outline', 'h1', `${facts.h1} of them`);
        if (facts.main !== 1) add('outline', 'main', `${facts.main} of them`);
        if (!facts.skips) add('outline', 'no link that skips to the content');
        for (const kept of [...facts.kept, ...((await context.cookies()).length ? ['a cookie'] : [])]) add('private', 'keeps ' + kept);
        for (const name of facts.forbidden) add('private', 'has ' + name);
        if (!/default-src 'none'/.test(facts.policy)) add('content-policy', "no default-src 'none'");
        else if (/https?:|\*|unsafe-eval|(script|style)-src [^;]*'unsafe-inline'/.test(facts.policy)) add('content-policy', 'too loose', facts.policy);
        else if (!facts.policyFirst) add('content-policy', 'comes after the first file');
        for (const part of site.company) if (!words(facts.text).includes(part)) add('company', part);
        for (const policy of site.policies) if (path === policy.split('#')[0] ? policy.includes('#') && !source.includes(`id="${policy.split('#')[1]}"`) : !facts.resolved.some((l) => l.replace(origin, '').split('#')[0] === policy || l.replace(origin, '') === policy || l.startsWith(policy))) add('policies', policy);

        const check = (link, from) => {
          if (/^(mailto|tel|data):/.test(link)) return;
          const to = new URL(link, from);
          if (to.origin !== origin && to.origin !== site.origin) {
            if (to.protocol !== 'https:' && !site.httpOnly?.includes(to.host)) add('links', link, 'not https');
            return;
          }
          const target = fileOf(root, to.pathname);
          if (!target) return add('links', link, 'not there');
          if (to.hash.length > 1 && target.endsWith('.html') && !new RegExp(`\\sid=["']?${to.hash.slice(1)}["'\\s>]`).test(readFileSync(target, 'utf8'))) add('links', link, 'no such place on the page');
          if (target.endsWith('.css') && !css.has(target)) {
            css.add(target);
            for (const [, name] of readFileSync(target, 'utf8').matchAll(/url\(["']?([^"')]+)["']?\)/g)) check(name, to);
          }
        };
        for (const link of [...facts.links, ...facts.files]) check(link, isMissingPage && !link.startsWith('#') ? origin + '/' : url);

        const bare = await browser.newContext({ javaScriptEnabled: false });
        const still = await bare.newPage();
        await still.goto(url);
        const left = ((await still.locator('main').count()) ? await still.locator('main').first().innerText() : '').length;
        if (!left || left < facts.main_ * 0.9) add('without-script', 'main');
        await bare.close();
        await context.close();
      }

      // The size of text that a reader has set in the browser, here doubled.
      {
        const context = await browser.newContext({ viewport: { width: 640, height: 800 }, reducedMotion: 'reduce', bypassCSP: true });
        const page = await open(context, url);
        const sizes = () => page.evaluate(() => textElements().map((e) => [nameOf(e), parseFloat(getComputedStyle(e).fontSize)]));
        const before = await sizes();
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        const after = await sizes();
        before.forEach(([name, size], i) => size < 24 && after[i]?.[1] < size * 1.5 && add('text-size', name, 'stays ' + size + ' px'));
        for (const name of [...(await tooWide(page)), ...(await cutOff(page))]) add('text-size', name, "doesn't fit when doubled");
        await context.close();
      }

      // The keyboard alone.
      for (const width of [1280, 320]) {
        const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce', bypassCSP: true });
        const page = await open(context, url);
        const all = await page.evaluate(() => {
          const list = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [onclick], [role=button]')].filter((e) => e.checkVisibility({ visibilityProperty: true }));
          list.forEach((e, i) => (e.dataset.stop = i));
          return list.map(nameOf);
        });
        const reached = new Set();
        for (let i = 0; i < all.length + 2; i++) {
          await page.keyboard.press('Tab');
          const at = await page.evaluate(() => {
            const e = document.activeElement;
            if (!e || e === document.body) return null;
            const style = getComputedStyle(e);
            const box = e.getClientRects()[0];
            const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            // The nearest colour behind the mark, against the mark itself.
            let behind = e.parentElement;
            while (behind && /, 0\)$|transparent/.test(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement;
            const light = (color) => {
              const [r, g, b] = color.match(/[\d.]+/g).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
              return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
            };
            const [a, b] = [light(style.outlineColor), light(behind ? getComputedStyle(behind).backgroundColor : 'rgb(255, 255, 255)')];
            return { ratio: Math.max(a, b) / Math.min(a, b), stop: e.dataset.stop, name: nameOf(e), marked: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2, seen: !!top && (e.contains(top) || top.contains(e)) };
          });
          if (!at) continue;
          reached.add(at.stop);
          if (!at.marked) add('keyboard', at.name, 'no outline when chosen');
          if (at.marked && at.ratio < 3) add('focus-contrast', at.name, `${at.ratio.toFixed(2)} to 1`);
          if (!at.seen) add('keyboard', at.name, 'out of sight when chosen');
        }
        all.forEach((name, i) => reached.has(String(i)) || add('keyboard', name, 'not reached'));
        await context.close();
      }

      // Motion, with and without the wish for less of it, and the colours of high contrast mode.
      {
        const moving = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().endTime > 5000).map((a) => nameOf(a.effect.target)));
        const context = await browser.newContext({ bypassCSP: true });
        const page = await open(context, url);
        if ((await moving(page)).length) {
          const stop = page.locator('[data-stops-motion]');
          if (await stop.count()) await stop.first().click();
          for (const name of await moving(page)) add('motion', name, 'moves for over 5 seconds and nothing stops it');
        }
        await page.emulateMedia({ reducedMotion: 'reduce' });
        for (const name of await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => nameOf(a.effect.target)))) add('motion', name, 'moves although less motion is asked for');
        if (await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior === 'smooth')) add('motion', 'scrolling', 'glides although less motion is asked for');

        await page.emulateMedia({ forcedColors: 'active' });
        const same = await page.evaluate(() => {
          const look = (e) => ['outlineStyle', 'borderTopWidth', 'borderTopColor', 'borderTopStyle', 'backgroundColor', 'color', 'textDecorationLine', 'fontSize'].map((k) => getComputedStyle(e)[k]).join();
          return [...document.querySelectorAll('[aria-pressed=true], [aria-current], [aria-selected=true]')].filter((e) => {
            const other = [...(e.closest('ul, [role=group], nav') ?? document).querySelectorAll(e.localName)].find((o) => o !== e && o.getAttribute('aria-pressed') !== 'true' && !o.hasAttribute('aria-current'));
            return other && look(e) === look(other);
          }).map(nameOf);
        });
        for (const name of same) add('forced-colours', name);
        await context.close();
      }
    };
    // A few pages at a time.
    const waiting = [...(only ?? findPages(root))];
    const worker = async () => {
      while (waiting.length) await auditPage(waiting.shift());
    };
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
  } finally {
    await browser.close();
    server.close();
  }
  return { faults, measured };
}
