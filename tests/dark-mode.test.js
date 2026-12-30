// Runs the userscript at document-start in the installed Chrome, with GM_* functions, on small pages that
// each hold one thing it has to get right. jsdom has no layout, so theme detection can't be tested there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const source = readFileSync(new URL('../dist/dark-mode.user.js', import.meta.url), 'utf8');
const header = source.slice(0, source.indexOf('// ==/UserScript=='));

const TEXT = '<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod.</p>'.repeat(40);
const page = (css, { html = '', head = '', body = TEXT } = {}) =>
  `<!doctype html><html ${html}><head><meta charset="utf-8"><title>t</title>${head}<style>${css}</style></head><body>${body}</body></html>`;
const picture = (color, inset = 0) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect x="${inset}" y="${inset}" width="${200 - 2 * inset}" height="${120 - 2 * inset}" fill="${color}"/></svg>`)}`;

let browser, server, base;
const routes = new Map();
before(async () => {
  server = createServer(({ url }, res) => {
    const { body = '', type = 'text/html', delay = 0, headers = {} } = routes.get(url) ?? {};
    setTimeout(() => { res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, ...headers }); res.end(body); }, delay);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await puppeteer.launch({ channel: 'chrome', headless: true, defaultViewport: { width: 1280, height: 720 }, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.close(); });

let count = 0;
async function open(content, { settings = { mode: 3 }, scheme = 'light', wait = 900, headers, until = 'load', address } = {}) {
  const url = `/page-${count++}`;
  routes.set(url, { body: content, headers });
  const context = await browser.createBrowserContext(); // its own window, so that frames are painted
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  tab.on('dialog', (d) => { errors.push(`native dialog: ${d.message()}`); d.dismiss(); });
  await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await tab.evaluateOnNewDocument(`if (window === window.top) {
    const store = ${JSON.stringify(settings)}, menu = new Map(); let id = 0;
    const GM_getValue = (k, d) => k in store ? structuredClone(store[k]) : d, GM_setValue = (k, v) => { store[k] = structuredClone(v); };
    const GM_registerMenuCommand = (name, run) => { menu.set(++id, { name, run }); return id; }, GM_unregisterMenuCommand = (i) => menu.delete(i);
    window.gm = { store, menu };
    const attach = Element.prototype.attachShadow; // the panel's root is closed; the tests need to see inside
    Element.prototype.attachShadow = function(init) { const root = attach.call(this, init); if (this.id === 'dark-mode-userscript-panel') window.panel = root; return root; };
    ${source}
  }`);
  if (address) { // pretend to be another site
    await tab.setRequestInterception(true);
    tab.on('request', (r) => r.url() === address ? r.respond({ contentType: 'text/html', body: content }) : r.url().startsWith('data:') ? r.continue() : r.abort());
  }
  await tab.goto(address ?? base + url, { waitUntil: until });
  await new Promise((r) => setTimeout(r, wait));
  return {
    tab, errors,
    filter: () => tab.evaluate(() => getComputedStyle(document.documentElement).filter),
    mark: (selector) => tab.evaluate((s) => document.querySelector(s).dataset.xdm ?? null, selector),
    filterOf: (selector) => tab.evaluate((s) => getComputedStyle(document.querySelector(s)).filter, selector),
    menu: (text) => tab.evaluate((t) => [...window.gm.menu.values()].find((m) => m.name.includes(t)).run(), text),
    close: () => context.close(),
  };
}
const UNDO = 'invert(1) hue-rotate(180deg)';

test('header has the metadata a userscript manager needs, and one version number', () => {
  for (const key of ['@name', '@version', '@match', '@run-at', '@updateURL', '@downloadURL', '@icon', '@license']) assert.match(header, new RegExp(`// ${key}\\s+\\S`), `missing ${key}`);
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(header.match(/@version\s+(\S+)/)[1], version);
});

// ───────── Is the page dark already? ─────────
const dark = true, light = false;
const themes = {
  'no styles at all': [light, page('')],
  'white': [light, page('body{background:#fff;color:#111}')],
  'dark body': [dark, page('body{background:#16181c;color:#eee}')],
  'short dark page': [dark, page('body{background:#16181c;color:#eee}', { body: '<p>Not found</p>' })],
  'short dark body on a white page': [light, page('html{background:#fff}body{background:#16181c;color:#eee}', { body: '<p>Not found</p>' })],
  'short white body, dark color-scheme': [light, page(':root{color-scheme:dark}body{background:#fff;color:#111}', { body: '<p>Not found</p>' })],
  'orange body': [light, page('body{background:rgb(255,99,0)}')],
  'navy body': [dark, page('body{background:rgb(10,10,100);color:#fff}')],
  'oklch() colours': [dark, page('body{background:oklch(0.21 0.034 264.665);color:#fff}')],
  'dark app on an unset body': [dark, page('body{margin:0}#app{background:#1b1b1f;color:#eee}', { body: `<div id="app">${TEXT}</div>` })],
  'dark app on a white body': [dark, page('body{margin:0;background:#fff}#app{background:#1b1b1f;color:#eee}', { body: `<div id="app">${TEXT}</div>` })],
  'dark app in a shadow root': [dark, page('body{margin:0}', { body: `<my-app></my-app><script>document.querySelector('my-app').attachShadow({mode:'open'}).innerHTML='<style>div{background:#121212;color:#eee;min-height:100vh}</style><div>${'x '.repeat(3000)}</div>'</script>` })],
  'dark gradient': [dark, page('body{background-image:linear-gradient(#101020,#202040);color:#eee}')],
  'dark background picture': [dark, page(`body{background-image:url('${picture('#111')}');color:#eee}`)],
  'color-scheme: dark': [dark, page(':root{color-scheme:dark}')],
  'class that only contains "dark"': [light, page('body{background:#fff}', { html: 'class="no-darkmode supports-dark"' })],
  'light-only meta, dark browser': [light, page('body{background:#fff}', { head: '<meta name="color-scheme" content="light">' }), { scheme: 'dark' }],
  'both schemes, light browser': [light, page('', { head: '<meta name="color-scheme" content="light dark">' })],
  'both schemes, dark browser': [dark, page('', { head: '<meta name="color-scheme" content="light dark">' }), { scheme: 'dark' }],
  'dark hero on a light page': [light, page('body{margin:0;background:#fff}.hero{height:100vh;background:#111;color:#fff}', { body: `<div class="hero">Hi</div>${TEXT}` })],
  'stacked dark sections': [dark, page('body{margin:0;color:#eee}section{height:100vh;background:#111}', { body: '<section>a</section><section>b</section><section>c</section>' })],
  'dark sidebar': [light, page('body{margin:0;background:#fff}aside{position:fixed;inset:0 auto 0 0;width:260px;background:#111}main{margin-left:280px}', { body: `<aside>nav</aside><main>${TEXT}</main>` })],
  'dialog backdrop': [light, page('body{background:#fff}.s{position:fixed;inset:0;background:rgba(0,0,0,.75)}', { body: `${TEXT}<div class="s"></div>` })],
  'late style sheet': [dark, page('', { body: `${TEXT}<script>setTimeout(()=>{const l=document.createElement('link');l.rel='stylesheet';l.href='/late.css';document.head.append(l)},50)</script>` }), { wait: 1900 }],
  'theme switched by the visitor': [dark, page('body{background:#fff}html.dark body{background:#111;color:#eee}', { body: `${TEXT}<script>setTimeout(()=>document.documentElement.classList.add('dark'),900)</script>` }), { wait: 1900 }],
};
routes.set('/late.css', { type: 'text/css', delay: 900, body: 'body{background:#111;color:#eee}' });

test('dark pages are left alone and light ones are filtered', { concurrency: 6 }, async (t) => {
  await Promise.all(Object.entries(themes).map(([name, [isDark, content, options]]) => t.test(name, async () => {
    const p = await open(content, options);
    assert.equal(await p.filter() === 'none', isDark);
    assert.deepEqual(p.errors, []);
    await p.close();
  })));
});

// ───────── Elements in invert mode ─────────
test('pictures keep their colours, icons and dark logos are inverted with the page', async () => {
  const photo = picture('#c03020');
  const p = await open(page(`body{background:#fff}.css{width:200px;height:120px;background-image:url("${photo}")}`, { body: `
    <img id="photo" src="${photo}"><div id="css" class="css"></div><div class="img"><img id="nested" src="${photo}"></div>
    <img id="logo" src="${picture('#000', 25)}"><svg id="icon" width="20" height="20"><rect width="20" height="20"/></svg><x-pic></x-pic>
    <script>document.querySelector('x-pic').attachShadow({mode:'open'}).innerHTML='<img src="${photo.replace(/'/g, '%27')}">'</script>` }));
  assert.equal(await p.filterOf('#photo'), UNDO);
  assert.equal(await p.filterOf('#css'), UNDO, 'background set in a style sheet');
  assert.equal(await p.filterOf('#nested'), 'none', 'its wrapper was restored already');
  assert.equal(await p.filterOf('#logo'), 'none');
  assert.equal(await p.filterOf('#icon'), 'none');
  assert.equal(await p.tab.evaluate(() => getComputedStyle(document.querySelector('x-pic').shadowRoot.querySelector('img')).filter), UNDO);
  await p.close();
});

test('dark areas stay dark, and light boxes inside them do not glare', async () => {
  const p = await open(page('body{background:#fff}pre{background:#1e1e1e;color:#eee;height:200px}.box{background:#fff;color:#000;height:100px}', { body: `<pre>code<div class="box">note</div></pre>${TEXT}` }));
  assert.equal(await p.mark('pre'), 'keep');
  assert.equal(await p.mark('.box'), 'flip');
  await p.close();
});

test('text over pictures stays readable', async () => {
  const card = (id, bg, fg) => `<div class="card" id="${id}"><img src="${picture(bg)}"><b style="color:${fg}">Title</b></div>`;
  const p = await open(page('body{background:#fff}.card{position:relative;width:300px;height:150px}.card img{position:absolute;width:100%;height:100%}.card b{position:absolute;top:60px;left:20px}', { body: card('light', '#203050', '#fff') + card('dark', '#f4f4f8', '#000') }));
  assert.equal(await p.mark('#light'), 'keep', 'light text: the whole card stays as it is');
  assert.equal(await p.mark('#dark img'), 'ink', 'dark text: the picture is inverted with it');
  await p.close();
});

// Each photo is drawn in another way. The URLs have no picture extension, as with image handlers (.aspx).
routes.set('/photo.aspx?id=1', { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#c03020"/></svg>' });
const PHOTO = 'url("/photo.aspx?id=1")';
const carriers = {
  'news card: ::before photo, ::after shade, white text in a dark-text card': ['#x{position:relative;overflow:hidden;background:#fff;color:#333}#x::before,#x::after{content:"";position:absolute;inset:0}#x::before{background:var(--cover)}#x::after{background:linear-gradient(#0003,#0009)}#x span{position:relative;z-index:1;color:#fff}', `<div id="x" style='--cover:${PHOTO}'><a href="#"><span>Title</span></a></div>`, 'keep', null],
  '::before photo with dark text on it': [`#x{position:relative}#x::before{content:"";position:absolute;inset:0;z-index:-1;background:${PHOTO}}`, '<div id="x">Title</div>', null, null],
  '::before photo above dark text': [`#x{height:auto}#x::before{content:"";display:block;padding-top:40%;background:${PHOTO}}`, '<div id="x"><p style="height:90px">Title</p></div>', null, 'before'],
  '::after photo placed by an outer element': [`#o{position:relative;height:300px}#x{height:20px}#x::after{content:"";position:absolute;left:300px;top:20px;width:200px;height:120px;background:${PHOTO}}`, '<div id="o"><div id="x">Title</div></div>', null, 'after'],
  'small ::before icon': [`#x::before{content:"";display:block;width:24px;height:24px;background:${PHOTO}}`, '<div id="x"></div>', null, null],
  'dark area with a small ::before icon': [`#x{background:#111;color:#eee}#x::before{content:"";display:block;width:24px;height:24px;background:${PHOTO}}`, '<div id="x">Title</div>', 'keep', null],
  'background photo, white text in a dark-text element': [`#x{color:#333;background:${PHOTO}}#x b{color:#fff}`, '<div id="x"><b>Title</b></div>', 'keep', null],
  'background photo on a link with only text': [`#x{display:block;color:#fff;background:${PHOTO}}`, '<a id="x" href="#">Title</a>', 'keep', null],
  'content: url() on an element': [`#x{content:${PHOTO}}`, '<div id="x"></div>', 'keep', null],
};
test('photos keep their colours however they are drawn', { concurrency: 6 }, async (t) => {
  await Promise.all(Object.entries(carriers).map(([name, [css, body, mark, photo]]) => t.test(name, async () => {
    const p = await open(page(`body{background:#fff}#x{width:240px;height:140px}${css}`, { body: body + TEXT }));
    assert.equal(await p.mark('#x'), mark);
    assert.equal(await p.tab.evaluate(() => document.querySelector('#x').dataset.xdmPhoto ?? null), photo);
    if (photo) assert.equal(await p.tab.evaluate((s) => getComputedStyle(document.querySelector('#x'), s).filter, `::${photo}`), UNDO);
    assert.deepEqual(p.errors, []);
    await p.close();
  })));
});

test('raster pictures in <object> and <embed> keep their colours, SVG drawings do not', async () => {
  const p = await open(page('body{background:#fff}', { body: `<object id="o" type="image/gif"></object><embed id="e" type="image/png"><object id="s" type="image/svg+xml"></object>${TEXT}` }));
  assert.equal(await p.filterOf('#o'), UNDO);
  assert.equal(await p.filterOf('#e'), UNDO);
  assert.equal(await p.filterOf('#s'), 'none');
  await p.close();
});

test('a dark area with fixed elements inside is left alone, because a filter would move them', async () => {
  const p = await open(page('body{background:#fff}header{background:#111;color:#fff;height:80px}header i{position:fixed;inset:0;display:none}', { body: `<header>menu<i></i></header>${TEXT}` }));
  assert.equal(await p.mark('header'), null);
  await p.close();
});

test('areas that fade to another colour are judged again', { concurrency: 2 }, async (t) => {
  const bar = (from, to) => page(`body{background:#fff}#bar{height:80px;background:${from};transition:background-color .3s}#bar.x{background:${to}}`, { body: `<div id="bar">bar</div>${TEXT}<script>setTimeout(()=>bar.classList.add('x'),700)</script>` });
  await Promise.all([['#024', '#fff', null], ['#fff', '#111', 'keep']].map(([from, to, mark]) => t.test(`${from} to ${to}`, async () => {
    const p = await open(bar(from, to), { wait: 1900 });
    assert.equal(await p.mark('#bar'), mark);
    await p.close();
  })));
});

test('modal dialogs are filtered too: the page filter does not reach them', async () => {
  const p = await open(page('body{background:#fff}', { body: `${TEXT}<dialog>hi</dialog><script>document.querySelector('dialog').showModal()</script>` }));
  assert.equal(await p.filterOf('dialog'), 'invert(0.9) hue-rotate(180deg)');
  await p.close();
});

// ───────── Settings ─────────
test('panel: settings apply at once and are saved', async () => {
  const p = await open(page('body{background:#fff}'), { settings: { mode: 1, dim: '70|40', times: '0:00|23:59' } });
  assert.equal(await p.filter(), 'brightness(0.7)');
  await p.menu('Settings');
  const click = (selector) => p.tab.evaluate((s) => window.panel.querySelector(s).click(), selector);
  const store = () => p.tab.evaluate(() => window.gm.store);
  await click('input[name="Mode"][value="3"]');
  assert.equal(await p.filter(), 'invert(0.9) hue-rotate(180deg)');
  await click('input[name="This site"][value="off"]');
  assert.equal(await p.filter(), 'none');
  assert.deepEqual((await store()).offSites, [new URL(base).host]);
  await click('input[name="This site"][value="auto"]');
  assert.deepEqual((await store()).offSites, []);
  await p.tab.evaluate(() => { const box = window.panel.querySelector('textarea'); box.value = 'img, ((('; box.dispatchEvent(new Event('change')); });
  assert.equal((await store()).exclude, undefined, 'an invalid selector is not saved');
  await p.tab.keyboard.press('Escape');
  await p.tab.waitForFunction(() => !document.getElementById('dark-mode-userscript-panel'));
  assert.deepEqual(p.errors, []);
  await p.close();
});

// ───────── Experimental ─────────
const FIXED = { mode: 3, siteFixes: true };
test('site fixes: apply on the sites in the list, and only when turned on', async () => {
  const photo = picture('#c03020');
  const content = page('body{background:#fff}', { body: `<div id="navbar">menu<img id="inner" src="${photo}"></div>
    <div class="dv-tile"><img id="left" src="${photo}"></div><img id="photo" src="${photo}"><div id="nav-flyout-ewc">x</div>${TEXT}` });
  const margin = (p) => p.tab.evaluate(() => getComputedStyle(document.querySelector('#nav-flyout-ewc')).marginRight);
  for (const [name, options, navbar, left, right] of [
    ['on a listed site', { settings: FIXED, address: 'https://www.amazon.com/' }, UNDO, 'none', '-220px'],
    ['off by default', { settings: { mode: 3 }, address: 'https://www.amazon.com/' }, 'none', UNDO, '0px'],
    ['on another site', { settings: FIXED, address: 'https://amazon.com.example.org/' }, 'none', UNDO, '0px'],
  ]) {
    const p = await open(content, options);
    assert.equal(await p.filterOf('#navbar'), navbar, `${name}: kept area`);
    assert.equal(await p.filterOf('#left'), left, `${name}: picture that belongs to the page`);
    assert.equal(await p.filterOf('#photo'), UNDO, `${name}: other pictures`);
    assert.equal(await p.filterOf('#inner'), navbar === UNDO ? 'none' : UNDO, `${name}: picture inside the kept area`);
    assert.equal(await margin(p), right, `${name}: custom rules`);
    assert.deepEqual(p.errors, []);
    await p.close();
  }
});

test('site fixes: their page colours do not confuse the theme detection', async () => {
  // This entry makes <body> white and <html> black. Both have to be judged by the site's own colours.
  for (const [css, isDark] of [['body{background:#111;color:#eee}', true], ['body{background:#eee}', false]]) {
    const p = await open(page(css), { settings: FIXED, address: 'https://mspaintadventures.ru/' });
    assert.equal(await p.filter() === 'none', isDark, css);
    await p.close();
  }
});

const coverOf = (p) => p.tab.evaluate(() => { const s = getComputedStyle(document.documentElement, '::after'); return s.content === 'none' ? null : [s.opacity, s.backgroundColor]; });
const COVERED = { mode: 3, cover: true, coverWait: '1' };
const slowImage = '<img src="/slow.svg">'; // keeps the page from finishing
routes.set('/slow.svg', { type: 'image/svg+xml', delay: 2500, body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
const lateSheet = (href) => `<script>{ const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '${href}'; document.head.append(l); }</script>`;
test('cover: hides the page until its style sheets are in, and never longer than the limit', { concurrency: 6 }, async (t) => {
  routes.set('/late-dark.css', { type: 'text/css', delay: 500, body: 'body{background:#111;color:#eee}' });
  routes.set('/very-late.css', { type: 'text/css', delay: 2500, body: 'body{color:#222}' });
  const cases = {
    'light page, white under the filter, lifted once loaded': [page('body{background:#fff}'), COVERED, null, null],
    'off by default': [page('body{background:#fff}', { body: TEXT + lateSheet('/very-late.css') }), { mode: 3 }, null, null],
    'not in Dim': [page('body{background:#fff}', { body: TEXT + lateSheet('/very-late.css') }), { ...COVERED, mode: 1 }, null, null],
    'waits for a style sheet that a script added': [page('', { body: TEXT + lateSheet('/very-late.css') }), COVERED, ['1', 'rgb(255, 255, 255)'], null],
    'dark page: a dark cover without the filter': [page('body{background:#111;color:#eee}', { body: TEXT + lateSheet('/very-late.css') }), COVERED, ['1', 'rgb(26, 26, 26)'], null],
    'does not wait for a slow picture': [page('body{background:#fff}', { body: TEXT + slowImage }), COVERED, null, null],
    'does not wait for a style sheet that was blocked': [page('body{background:#fff}', { body: TEXT + lateSheet('http://127.0.0.1:1/x.css') + slowImage }), COVERED, null, null],
  };
  await Promise.all(Object.entries(cases).map(([name, [content, settings, early, late]]) => t.test(name, async () => {
    const p = await open(content, { settings, wait: 0, until: 'domcontentloaded' });
    await new Promise((r) => setTimeout(r, 650));
    assert.deepEqual(await coverOf(p), early, 'after 650 ms');
    await new Promise((r) => setTimeout(r, 900));
    assert.deepEqual(await coverOf(p), late, 'after the limit');
    assert.deepEqual(p.errors, []);
    await p.close();
  })));
});

test('photo brightness dims photos but not dark areas, contrast applies to the page', async () => {
  const photo = picture('#c03020');
  const p = await open(page(`body{background:#fff}pre{background:#111;color:#eee;height:200px}.css{width:200px;height:120px;background-image:url("${photo}")}`, { body: `<img id="photo" src="${photo}"><div id="css" class="css"></div><pre>code<img id="inner" src="${photo}"></pre>${TEXT}` }), { settings: { mode: 3, photos: '60', contrast: '80' } });
  assert.equal(await p.filter(), 'invert(0.9) hue-rotate(180deg) contrast(0.8)');
  assert.equal(await p.filterOf('#photo'), `brightness(0.6) ${UNDO}`);
  assert.equal(await p.filterOf('#css'), `brightness(0.6) ${UNDO}`);
  assert.equal(await p.filterOf('pre'), UNDO);
  assert.equal(await p.filterOf('#inner'), 'brightness(0.6)', 'the dark area around it was restored already');
  await p.close();
});

test('damaged settings fall back to the defaults', async () => {
  const p = await open(page('body{background:#fff}'), { settings: { mode: 9, warm: 'junk', contrast: 'x', photos: '', coverWait: 'soon', cover: true, times: 'x', exclude: '(((', dayNight: '7|8' } });
  assert.match(await p.filter(), /^brightness\(0\.\d+\) sepia\(0\.\d+\)$/);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('works where the security policy blocks inline styles and HTML strings', async () => {
  const p = await open(page(''), { headers: { 'content-security-policy': "default-src 'self'; style-src 'self'; require-trusted-types-for 'script'" } });
  assert.equal(await p.filter(), 'invert(0.9) hue-rotate(180deg)');
  await p.menu('Settings');
  assert.equal(await p.tab.evaluate(() => window.panel.querySelector('dialog').offsetWidth), 360);
  assert.deepEqual(p.errors, []);
  await p.close();
});
