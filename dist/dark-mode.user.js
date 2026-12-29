// ==UserScript==
// @name         Dark Mode Userscript
// @namespace    https://github.com/lucasvhol/dark-mode-userscript
// @version      1.1.0
// @author       lucasvhol
// @description  Dims, warms or darkens every website, and leaves the ones that are already dark alone.
// @license      GPL-3.0
// @homepageURL  https://github.com/lucasvhol/dark-mode-userscript
// @supportURL   https://github.com/lucasvhol/dark-mode-userscript/issues
// @updateURL    https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/dist/dark-mode.user.js
// @icon         https://raw.githubusercontent.com/lucasvhol/dark-mode-userscript/main/assets/icon-64.png
// @match        *://*/*
// @exclude      https://live.bilibili.com/*
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @sandbox      JavaScript
// @run-at       document-start
// @noframes
// ==/UserScript==

// Inspired by X.I.U's Dark Mode (护眼模式, https://github.com/XIU2/UserScript, GPL-3.0) and started from its
// code in December 2026, with a new interface and new theme and element detection.
// Sampling the page to find its theme is an idea from Dark Reader; processing visible elements first is
// one from Midnight Lizard (both MIT). No code was copied from those two.

(() => {
'use strict';

// ───────────────────────────── Settings ─────────────────────────────
const DEFAULTS = {
    offSites: [],           // hosts where the script does nothing
    onSites: [],            // hosts that are filtered even if they look dark
    duringDay: true,
    followBrowser: false,
    skipDark: true,
    mode: 2,                // 1 dim, 2 warm, 3 invert
    dim: '60|50',           // 'day|night' brightness
    warm: '60|40|50|50',    // 'day brightness|day warmth|night brightness|night warmth'
    invert: '90',           // strength
    exclude: 'img, .img, video, [style*="background"][style*="url"]', // selectors that invert mode leaves alone
    keepHues: true,
    times: '6:00|18:00',    // 'day start|night start'
    dayNight: '',           // 'day mode|night mode', empty = same mode all day
    // Experimental
    cover: false,           // hide the page while it loads
    coverWait: '2',         // for at most this many seconds
    contrast: '100',
    photos: '100',          // brightness of pictures in invert mode
};
const MODES = [null, 'Dim', 'Warm', 'Invert'];

const HOST = location.host;
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const isFirefox = /firefox/i.test(navigator.userAgent);
let cfg;

function loadSettings() {
    cfg = {};
    for (const name in DEFAULTS) cfg[name] = GM_getValue(name) ?? structuredClone(DEFAULTS[name]);
    if (!MODES[cfg.mode]) cfg.mode = DEFAULTS.mode;
    if (!isValidSelector(cfg.exclude)) cfg.exclude = DEFAULTS.exclude;
    for (const name of ['dim', 'warm', 'invert', 'coverWait', 'contrast', 'photos']) if (!isNumberList(cfg[name], DEFAULTS[name].split('|').length)) cfg[name] = DEFAULTS[name];
    if (!isNumberList(cfg.dayNight, 2) || !cfg.dayNight.split('|').every(m => MODES[m])) cfg.dayNight = '';
    if (!cfg.times.split('|').every(t => /^\d{1,2}(:\d{1,2})?$/.test(t)) || cfg.times.split('|').length !== 2) cfg.times = DEFAULTS.times;
}
function save(name, value) {
    cfg[name] = value;
    GM_setValue(name, value);
}
function isNumberList(value, length) {
    const parts = String(value).split('|');
    return parts.length === length && parts.every(p => p.trim() !== '' && isFinite(p));
}
function isValidSelector(selector) {
    try { document.createDocumentFragment().querySelector(selector); return true; } catch { return false; }
}
const numbers = name => String(cfg[name]).split('|').map(Number);

// 'auto' | 'on' | 'off' for the current site
const siteRule = () => cfg.offSites.includes(HOST) ? 'off' : cfg.onSites.includes(HOST) ? 'on' : 'auto';
function setSiteRule(rule, host = HOST) {
    // Read the lists again first: another tab may have changed them.
    for (const [name, own] of [['offSites', 'off'], ['onSites', 'on']]) {
        const list = (GM_getValue(name) || []).filter(h => h !== host);
        if (rule === own) list.push(host);
        save(name, list);
    }
    refresh();
}

// ───────────────────────────── Time of day ─────────────────────────────
let previewDay = null; // while a slider is dragged: show the time of day it belongs to
const minutesOf = time => { const [h, m = 0] = time.split(':').map(Number); return h * 60 + m; };
function isDay() {
    if (previewDay !== null) return previewDay;
    const now = new Date(), t = now.getHours() * 60 + now.getMinutes(), [day, night] = cfg.times.split('|').map(minutesOf);
    return day < night ? t >= day && t < night : t >= day || t < night;
}
const currentMode = () => cfg.dayNight ? +cfg.dayNight.split('|')[isDay() ? 0 : 1] : +cfg.mode;
function setCurrentMode(mode) {
    if (cfg.dayNight) {
        const modes = cfg.dayNight.split('|');
        modes[isDay() ? 0 : 1] = mode;
        save('dayNight', modes.join('|'));
    } else save('mode', mode);
    refresh();
}
let boundaryTimer;
function armDayNightTimer() { // switch over in tabs that stay open
    clearTimeout(boundaryTimer);
    const now = new Date(), t = now.getHours() * 60 + now.getMinutes();
    const next = Math.min(...cfg.times.split('|').map(x => (minutesOf(x) - t + 1440) % 1440 || 1440));
    boundaryTimer = setTimeout(refresh, next * 60000 - now.getSeconds() * 1000 + 500);
}

// ───────────────────────────── Colours ─────────────────────────────
const colorCache = new Map();
// CSS colour as computed by the browser -> [lightness 0..1, alpha 0..1]
function parseColor(text) {
    let result = colorCache.get(text);
    if (result) return result;
    const match = /^([a-z]+)\((.*)\)$/.exec(text);
    result = [1, 0];
    if (match) {
        const space = match[1], parts = match[2].split(/[\s,/]+/).filter(Boolean);
        if (space === 'color') parts.shift(); // srgb, display-p3...
        const [a, b, c, alpha = 1] = parts.map(p => parseFloat(p) || 0);
        let light = .2126 * a + .7152 * b + .0722 * c;
        if (space.startsWith('rgb')) light /= 255;
        // Lab-like spaces carry lightness first; bring it to the same scale as rgb.
        else if (space.startsWith('ok')) light = a ** (3 / 2.2);
        else if (space.startsWith('l')) light = ((a + 16) / 116) ** (3 / 2.2);
        result = [light, alpha];
    }
    if (colorCache.size > 1000) colorCache.clear();
    colorCache.set(text, result);
    return result;
}
const COLOR = /(?:rgba?|color|oklab|oklch|lab|lch)\([^()]*\)/g;
// Lightness and alpha of an element's own background, counting gradients.
function ownBackground(style) {
    const color = parseColor(style.backgroundColor), image = style.backgroundImage;
    if (color[1] === 1 && !image.includes('gradient(')) return color;
    if (!image.includes('gradient(') || image.includes('url(')) return color;
    let light = 0, alpha = 0, count = 0;
    for (const stop of image.match(COLOR) || []) {
        const [l, a] = parseColor(stop);
        light += l * a; alpha += a; count++;
    }
    if (!alpha) return color;
    light /= alpha; alpha /= count;
    const under = color[1] * (1 - alpha);
    return [(light * alpha + color[0] * under) / (alpha + under), alpha + under];
}

// ───────────────────────────── Is the page dark already? ─────────────────────────────
const DARK = .4; // backgrounds below this lightness count as dark
const MEDIA_TAG = /^(img|video|canvas|iframe|embed|object|picture|svg)$/i;
const DARK_TOKEN = /(^|\s)(dark|night|dark-?mode|night-?mode|dark-theme|theme-dark)(\s|$)/i;
const parentOf = el => el.assignedSlot || el.parentElement || el.parentNode?.host;
const isRoot = el => !el || el === document.documentElement || el === document.body;

// The background is drawn in dark colours by the browser itself (color-scheme)
function usesDarkCanvas() {
    let scheme = getComputedStyle(document.documentElement).colorScheme;
    if (!scheme || scheme === 'normal') scheme = document.querySelector('meta[name="color-scheme"]')?.content || '';
    return /\bdark\b/.test(scheme) && (prefersDark.matches || !/\blight\b/.test(scheme));
}

// What is painted behind an element: { light, source }, where source is the element that
// provides the (nearly) opaque layer. null = can't tell.
function backdropOf(start) {
    let light = 0, covered = 0;
    for (let el = start; el; el = parentOf(el)) {
        const style = getComputedStyle(el);
        let [l, a] = ownBackground(style);
        if (a < 1 && style.backgroundImage.includes('url(')) {
            // Pictures can't be read cheaply, but text on top of one gives its lightness away.
            if (!el.textContent.trim()) return null;
            [l, a] = [parseColor(getComputedStyle(start).color)[0] > .6 ? .1 : .9, 1];
        }
        if (!a) continue;
        if (a < 1 && !isRoot(el)) { // see-through layer over the whole window: a dialog's backdrop
            const box = el.getBoundingClientRect();
            if (box.width >= innerWidth * .9 && box.height >= innerHeight * .9) continue;
        }
        light += (1 - covered) * a * l;
        covered += (1 - covered) * a;
        if (covered > .95) return { light: light / covered, source: el };
    }
    // Below a short <body> there is only <html>. If that has no background, the browser fills the window with the body's.
    if (!covered && start === document.documentElement && document.body) return backdropOf(document.body);
    return { light: light + (1 - covered) * (usesDarkCanvas() ? .07 : 1), source: null };
}

// Looks at 16 points of the window. Returns { dark, blank }, where blank = nothing is rendered yet.
function samplePage() {
    // Cloudflare's "are you human" page follows the browser theme
    if (prefersDark.matches && document.querySelector('head>meta[content*="https://challenges.cloudflare.com"]') && document.querySelector('body>script[nonce]')) return { dark: true };
    const root = document.documentElement, body = document.body, seen = new Map();
    const pageHeight = Math.max(root.scrollHeight, body.scrollHeight);
    let dark = 0, light = 0, blank = true;
    for (let i = 0; i < 16; i++) {
        const x = (i % 4 + .5) * innerWidth / 4, y = ((i >> 2) + .5) * innerHeight / 4;
        let el = document.elementFromPoint(x, y);
        for (let inner; el?.shadowRoot && (inner = el.shadowRoot.elementFromPoint(x, y)) && inner !== el;) el = inner;
        if (!isRoot(el)) blank = false;
        if (!el || MEDIA_TAG.test(el.tagName) || el.ownerSVGElement) continue;
        if (!seen.has(el)) {
            const back = backdropOf(el);
            // A dark hero or header says nothing about the page, so only count backgrounds about as tall as the page.
            seen.set(el, back && (isRoot(back.source) || back.source.getBoundingClientRect().height >= pageHeight * .7) ? back.light : null);
        }
        const l = seen.get(el);
        if (l !== null) l < DARK ? dark++ : light++;
    }
    if (dark + light) return { dark: dark > light, blank };
    // Only sections, pictures or videos in view: go by the page's own background and text colour.
    return { dark: backdropOf(body)?.light < DARK || parseColor(getComputedStyle(body).color)[0] > .6, blank };
}
const claimsDark = () => [document.documentElement, document.body].some(el => el && (DARK_TOKEN.test(el.className) || 
    // data-theme="dark", but not GitHub's data-dark-theme="dark", which only names the theme to use when it is dark
    Object.entries(el.dataset).some(([name, value]) => !/dark|light/i.test(name) && DARK_TOKEN.test(value))));

// The last answer is kept in the site's own storage, so the next visit starts out right without a flash.
// It holds one letter per browser theme in which the site was dark.
const REMEMBER = 'dark-mode-userscript', schemeLetter = () => prefersDark.matches ? 'd' : 'l';
function recall() {
    try { return (localStorage.getItem(REMEMBER) || '').includes(schemeLetter()); } catch { return false; }
}
function remember(dark) {
    try {
        const old = localStorage.getItem(REMEMBER) || '', letter = schemeLetter();
        if (old.includes(letter) === dark) return;
        const now = dark ? old + letter : old.replace(letter, '');
        now ? localStorage.setItem(REMEMBER, now) : localStorage.removeItem(REMEMBER);
    } catch { /* storage blocked by the site or the browser */ }
}

let siteIsDark = false; // current answer
let loadedAt = Infinity, checkPending = false, lastCheck = -Infinity, recheckTimer;
const isSettled = () => performance.now() - loadedAt > 2900;

function check() {
    const root = document.documentElement;
    if (!root || !running) return;
    watchRoots();
    if (document.body && !panel && innerWidth && innerHeight) { // an open panel would be sampled instead of the page
        const { dark, blank } = samplePage();
        // An app that hasn't drawn anything yet: use the last answer, or what its markup says.
        siteIsDark = dark || (blank && !isSettled() && (recall() || claimsDark()));
        if (isSettled() && !blank) treeObserver.disconnect();
        if (!blank || isSettled()) lastCheck = performance.now(); // no throttling before the first content, or it would flash
        if (loadedAt !== Infinity && !blank) remember(siteIsDark);
        if (blank && document.readyState === 'loading') scheduleCheck(); // next frame
        refresh();
        liftCoverWhenReady(blank);
        return;
    }
    refresh();
}
// Runs right before a frame is painted, when the browser needs up-to-date layout anyway,
// and at most four times a second.
function scheduleCheck() {
    if (checkPending) return;
    checkPending = true;
    setTimeoutOrNow(() => requestAnimationFrame(() => {
        checkPending = false;
        check();
    }), lastCheck + (cover === 'on' ? 50 : 250) - performance.now());
}
const setTimeoutOrNow = (fn, ms) => ms > 0 ? setTimeout(fn, ms) : fn();
function scheduleCheckTwice() { // the second one is for colours that fade in
    scheduleCheck();
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(scheduleCheck, 450);
}

// ───────────────────────────── Page style ─────────────────────────────
const STYLE_ID = 'dark-mode-userscript';
let styleElement, docSheet, appliedCss = null, reinserts = 0;

// Is the filter wanted right now? Returns the reason if not.
function pausedReason() {
    const rule = siteRule();
    if (rule === 'off') return 'off';
    if (cfg.followBrowser && !prefersDark.matches) return 'browser';
    if (!cfg.duringDay && isDay()) return 'day';
    if (rule === 'auto' && cfg.skipDark && siteIsDark) return 'dark';
    return '';
}

function filterValue(mode, day) {
    const [contrast] = numbers('contrast');
    return modeFilter(mode, day) + (contrast === 100 ? '' : ` contrast(${contrast}%)`);
}
function modeFilter(mode, day) {
    if (mode === 1) return `brightness(${numbers('dim')[day ? 0 : 1]}%)`;
    const warm = numbers('warm');
    if (mode === 2) return `brightness(${warm[day ? 0 : 2]}%) sepia(${warm[day ? 1 : 3]}%)`;
    return `invert(${numbers('invert')[0]}%)${cfg.keepHues ? ' hue-rotate(180deg)' : ''}`;
}

// Pictures that are really text (formulas): these should be inverted with the page.
const TEXT_IMAGES = 'img[alt="[公式]"], img[alt="inline_formula"], .mwe-math-fallback-image-inline, .mwe-math-fallback-image-display, img.latex, img[src*="latex.php"], [data-xdm="ink"]';
// Video players in frames, which this script doesn't run in.
// Pictures in <object> and <embed>, but not SVG: those are mostly line drawings, better inverted.
const EMBEDS = 'image, input[type="image"], :is(object, embed)[type^="image/"]:not([type*="svg"]), iframe[allowfullscreen], iframe[allow*="fullscreen"]';
const SITE_EXCLUDES = [
    [/\.bilibili\.com$/, '.bpx-player-container[data-screen="web"]'],
    [/\.huya\.com$/, '#player-wrap[style="height: 100%;"], .player-loading, .sidebar-show, #player-ctrl-wrap'],
].filter(([host]) => host.test(location.hostname)).map(([, selector]) => ', ' + selector).join('');
const excludeSelector = () => `:is(${cfg.exclude}, ${EMBEDS}${SITE_EXCLUDES})`;

// Brings a picture back to its real colours, dimmed first if that is set.
const photoDim = () => numbers('photos')[0] === 100 ? '' : `brightness(${numbers('photos')[0]}%)`;
const undoFilter = () => `invert(1)${cfg.keepHues ? ' hue-rotate(180deg)' : ''}`;
const mediaFilter = () => `${photoDim()} ${undoFilter()}`.trim();

// Rules for what sits inside the inverted page. They are also used in shadow roots.
// --xdm-media is inherited and holds the filter that brings a picture back to its real colours
// at that place in the page, or none where that has been done already.
function elementCss() {
    const undo = undoFilter(), media = mediaFilter(), exclude = excludeSelector();
    return `
${exclude} {filter: var(--xdm-media, none) !important;}
${exclude} > * {--xdm-media: none;}
${TEXT_IMAGES} {--xdm-media: none;}
[data-xdm="keep"] {filter: ${undo} !important; --xdm-media: ${photoDim() || 'none'};}
[data-xdm="keep"][data-xdm-picture] {filter: ${media} !important; --xdm-media: none;}
[data-xdm="flip"] {filter: ${undo} !important; --xdm-media: ${media};}
[data-xdm-photo="before"]::before, [data-xdm-photo="after"]::after {filter: var(--xdm-media, none) !important;}
[data-xdm-z] {z-index: var(--xdm-z) !important;}
[data-xdm-z=""] {position: relative !important; inset: auto !important;}
:is(dialog:modal, :popover-open)[data-xdm="keep"] {filter: none !important;}
:fullscreen:not(html), :fullscreen:not(html) [data-xdm] {filter: none !important; --xdm-media: none;}`;
}

function pageCss() {
    const mode = currentMode(), filter = filterValue(mode, isDay());
    // Without a background of its own the page is transparent, and there is nothing to filter.
    const body = document.body && getComputedStyle(document.body);
    const bare = !body || (parseColor(body.backgroundColor)[1] === 0 && body.backgroundImage === 'none');
    let css = `
html {filter: ${filter} !important;${isFirefox ? ' background-image: url();' : ''}}
:is(dialog:modal, :popover-open) {filter: ${filter} !important;}`; // these are drawn above the page, out of its filter's reach
    if (mode === 3) {
        css += `
html, :is(dialog:modal, :popover-open) {--xdm-media: ${mediaFilter()};}
html {text-shadow: 0 0 0 !important; scrollbar-color: #3f4752 #22272e !important;}
body {scrollbar-color: auto;}${elementCss()}`;
        if (/\.bilibili\.com$/.test(location.hostname) && location.hostname !== 'search.bilibili.com') css += '\n* {font-weight: bold !important;}';
    }
    return `${bare ? '@layer xdm {html {background-color: Canvas;}}\n' : ''}@media screen {${css}\n}`;
}

function applyCss(css) {
    const root = document.documentElement;
    if (docSheet) { // the page's security policy blocked the style element
        if (css !== appliedCss) docSheet.replaceSync(css);
        if (!document.adoptedStyleSheets.includes(docSheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, docSheet];
    } else {
        if (!styleElement) {
            styleElement = document.createElement('style');
            styleElement.id = STYLE_ID;
        }
        if (css !== appliedCss) styleElement.textContent = css;
        // First in the document, so that the page's own background wins. Some sites remove it; stop fighting eventually.
        if (!styleElement.isConnected && reinserts++ < 20) root.prepend(styleElement);
        if (css && !styleElement.sheet?.cssRules.length && 'adoptedStyleSheets' in document) {
            styleElement.remove();
            docSheet = new CSSStyleSheet();
            appliedCss = null;
            return applyCss(css);
        }
    }
    appliedCss = css;
}

// Brings the page, the menu and the panel in line with the settings and the last check.
function refresh() {
    if (siteRule() !== 'off') start();
    if (document.documentElement && running) {
        const active = !pausedReason();
        applyCss((active ? pageCss() : '') + coverCss());
        active && currentMode() === 3 ? scanner.start() : scanner.stop();
    }
    armDayNightTimer();
    updateMenu();
    panel?.sync();
}

// ───────────────────────────── Elements in invert mode ─────────────────────────────
// Finds what shouldn't be inverted but can't be selected with CSS: areas that are dark already
// (code blocks, dark headers), photos set as CSS backgrounds, also of ::before and ::after, white text on photos, and light boxes
// inside of those. Also finds pictures that should be inverted: dark see-through logos, and light
// ones with dark text on top. Styles are read in idle time and sizes come from an
// IntersectionObserver, so elements far from the window cost next to nothing.
const scanner = (() => {
    const SKIP = /^(script|style|link|meta|noscript|template|br|svg|math|iframe|video|audio|canvas|option)$/i;
    const FORM = /^(input|textarea|select|button)$/i;
    const INLINE = /^(a|span|b|i|em|strong|small|code|label|time|abbr|sup|sub|cite)$/i;
    const MIN_AREA = 20000, MIN_PHOTO_AREA = 10000, ISLAND = .45; // px², px², lightness
    const idle = window.requestIdleCallback ? fn => requestIdleCallback(fn, { timeout: 500 }) : fn => setTimeout(() => fn({ timeRemaining: () => 0, didTimeout: true }), 50);
    const roots = new Set(); // shadow roots found so far
    let on = false, seen = new WeakSet(), queue = [], working = false, sheet, sheetCss = '', exclude;
    const PSEUDO = ['before', 'after'];
    const painted = new WeakSet(); // elements with a picture in ::before or ::after
    const pictures = new WeakSet(); // elements marked because of a picture, not because they are dark
    const candidates = new WeakMap(); // element -> 'dark' | 'light' | 'scrim' | 'photo' | 'pseudo' (nothing but the picture in ::before or ::after) | 'img' (left alone by the selectors) | 'hidden'

    const mutations = new MutationObserver(records => {
        for (const { addedNodes } of records) for (const node of addedNodes) if (node.nodeType === 1) queue.push(node);
        if (queue.length > 2000) queue = [...roots, document.body]; // known elements are skipped, so this is cheaper
        if (queue.length) work();
    });
    const visibility = new IntersectionObserver(entries => {
        const marks = [];
        for (const { target, isIntersecting, boundingClientRect: box } of entries) {
            if (!isIntersecting) continue;
            visibility.unobserve(target);
            const kind = candidates.get(target), found = on && target.isConnected && decide(target, kind, box);
            if (!found) continue;
            const [el, mark] = typeof found === 'string' ? [target, found] : found;
            kind === 'dark' || kind === 'scrim' ? pictures.delete(el) : pictures.add(el);
            marks.push([el, mark]);
        }
        for (const [el, mark] of marks) {
            if (PSEUDO.includes(mark)) { el.dataset.xdmPhoto = mark; continue; }
            if (mark === 'keep') {
                if (el.dataset.xdm) continue;
                if (nearestMark(el) === 'keep') continue; // its parent was marked just now
                for (const inner of el.querySelectorAll('[data-xdm]')) delete inner.dataset.xdm;
            }
            el.dataset.xdm = mark;
            pictures.has(el) ? el.dataset.xdmPicture = '' : delete el.dataset.xdmPicture;
            if (mark === 'keep') { // now light boxes inside matter
                for (const inner of el.getElementsByTagName('*')) seen.delete(inner);
                queue.push(...el.children);
            }
        }
        if (queue.length) work();
    }, { rootMargin: '100%' });

    function nearestMark(el) {
        for (let node = parentOf(el); node; node = node.getRootNode().host) {
            const marked = node.closest('[data-xdm]');
            if (marked) return marked.dataset.xdm;
        }
    }
    function watch(el, kind) {
        candidates.set(el, kind);
        visibility.observe(el);
    }

    // Returns false if the element's children don't need a look.
    function classify(el) {
        if (SKIP.test(el.tagName)) return false;
        if (el.firstChild && !el.firstElementChild && INLINE.test(el.tagName) && el.tagName !== 'A') return false; // a bit of text; about half of a typical page. Links can be whole tiles.
        if (el.shadowRoot) addRoot(el.shadowRoot);
        if (el.matches(exclude)) {
            if (!MEDIA_TAG.test(el.tagName) || el.tagName === 'IMG') watch(el, 'img');
            return false;
        }
        const style = getComputedStyle(el);
        if (el.dataset.xdm === 'keep' && candidates.get(el) === 'dark' && ownBackground(style)[0] >= ISLAND) delete el.dataset.xdm; // not dark any more
        if (style.display === 'none') { // come back when it is shown
            watch(el, 'hidden');
            seen.delete(el);
            return false;
        }
        const hasPainted = el !== document.body && PSEUDO.some(side => isPainted(getComputedStyle(el, '::' + side)));
        hasPainted ? painted.add(el) : painted.delete(el);
        if (hasPainted) watch(el, 'pseudo'); // unless there is more to it, below
        if ((style.backgroundImage.includes('url(') || style.content.includes('url(')) && !FORM.test(el.tagName) && el !== document.body) watch(el, 'photo');
        else {
            const [light, alpha] = ownBackground(style);
            if (alpha > .9 && el !== document.body) {
                if (light < ISLAND) watch(el, 'dark');
                else if (light > .6 && el.tagName !== 'PICTURE') watch(el, 'light');
            } else if (alpha > .2 && light < .2 && !el.childElementCount && style.position === 'fixed') watch(el, 'scrim');
        }
        return true;
    }

    // Returns the mark for the element, or [other element, mark]
    function decide(el, kind, box) {
        const picture = painted.has(el) && decidePainted(el, box);
        return picture === 'keep' ? picture : decideOwn(el, kind, box) || picture;
    }
    function decideOwn(el, kind, box) {
        if (kind === 'pseudo') return;
        const { width, height } = box, area = width * height;
        if (kind === 'hidden') { queue.push(el); return; }
        if (kind === 'img') {
            if (el.complete === false) { seen.delete(el); return; } // its load event brings it back
            return el.tagName === 'IMG' && isDarkLogo(el) ? 'ink' : area >= MIN_PHOTO_AREA && nearestMark(el) !== 'keep' && textOver(el, box);
        }
        const around = nearestMark(el);
        if (kind === 'photo') return around !== 'keep' && area >= MIN_PHOTO_AREA && decidePhoto(el, box);
        if (kind === 'light') return around === 'keep' && area >= MIN_AREA / 4 && canFilter(el, box) && 'flip';
        if (around) return;
        if (kind === 'scrim') return width >= innerWidth * .9 && height >= innerHeight * .9 && 'keep'; // dims the page behind a dialog
        if (kind === 'dark') return area >= MIN_AREA && height >= 32 && canFilter(el, box) && 'keep';
    }
    function decidePhoto(el, box) {
        // Pictures with dark text on them are light textures: these are better inverted.
        const text = textTone(el, box);
        if (text) return text === 'light' && canFilter(el, box) && 'keep';
        const over = textOver(el, box);
        return over ? over !== 'ink' && over : canFilter(el, box) && 'keep';
    }

    const isPainted = style => style.content !== 'none' && style.backgroundImage.includes('url(');
    // A picture in ::before or ::after. Where it fills the element, the element is treated like any other photo.
    // Otherwise, or where the element can't have a filter, only the picture itself gets one.
    function decidePainted(el, box) {
        if (nearestMark(el) === 'keep') return;
        for (const side of PSEUDO) {
            const style = getComputedStyle(el, '::' + side);
            const area = isPainted(style) && pseudoBox(el, side, style, box);
            if (!area || area.width * area.height < MIN_PHOTO_AREA) continue;
            // A filter on the element would move a picture that is placed relative to something further out.
            const fills = area.width * area.height >= box.width * box.height * .8 && (style.position !== 'absolute' || area.parent === el);
            const text = textTone(el, area);
            if (text) {
                if (text === 'light' && fills && canFilter(el, box)) return 'keep';
                continue;
            }
            const over = textOver(el, area);
            if (over === 'ink') continue;
            return over || (fills && canFilter(el, box) ? 'keep' : [el, side]);
        }
    }
    // Pseudo-elements can't be measured, so work it out from their computed style. Transforms are not counted.
    function pseudoBox(el, side, style, box) {
        const px = name => parseFloat(style[name]) || 0;
        if (style.position === 'fixed') return;
        let width = px('width'), height = px('height'), { left, top } = box, parent = el;
        if (style.boxSizing !== 'border-box') { // the height often comes from padding alone, to keep the proportions
            width += px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth');
            height += px('paddingTop') + px('paddingBottom') + px('borderTopWidth') + px('borderBottomWidth');
        }
        if (style.position === 'absolute') {
            while (parent.parentElement && getComputedStyle(parent).position === 'static') parent = parent.parentElement;
            const outer = parent.getBoundingClientRect();
            left = outer.left + parent.clientLeft + px('left') + px('marginLeft');
            top = outer.top + parent.clientTop + px('top') + px('marginTop');
        } else if (side === 'after') top = box.bottom - height;
        return { left, top, width, height, right: left + width, bottom: top + height, parent };
    }

    // Text laid over a picture. If it is light, the box around both has to stay as it is;
    // if it is dark, the picture has to be inverted along with it. Otherwise the text is lost.
    function textOver(picture, box) {
        let around = null;
        for (let el = picture.parentElement, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
            const { width, height } = el.getBoundingClientRect();
            if (width * height > box.width * box.height * 1.25) break;
            around = el;
        }
        const text = around && textTone(around, box);
        if (text === 'dark') return 'ink';
        if (text && canFilter(around, around.getBoundingClientRect())) return [around, 'keep'];
    }
    // Is the visible text of an element that lies within the box light or dark? undefined = there is none.
    function textTone(el, box) {
        const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let light = 0, dark = 0;
        for (let node, i = 0; i < 40 && light + dark < 6 && (node = texts.nextNode()); i++) {
            if (!node.data.trim() || SKIP.test(node.parentElement.tagName)) continue;
            const r = node.parentElement.getBoundingClientRect();
            if (r.width < 2 || r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) continue;
            parseColor(getComputedStyle(node.parentElement).color)[0] > .6 ? light++ : dark++;
        }
        if (light + dark) return dark > light ? 'dark' : 'light';
    }

    // A filter changes how positioned elements inside are placed and stacked. Leave the element alone if that could show.
    function canFilter(el, box) {
        const inner = el.getElementsByTagName('*');
        if (inner.length > 1000) return false;
        const own = getComputedStyle(el), positioned = own.position !== 'static' || own.transform !== 'none';
        const contained = own.overflow !== 'visible' || (positioned && own.zIndex !== 'auto');
        let lift = 0;
        for (const child of inner) {
            const { position, zIndex } = getComputedStyle(child);
            if (position === 'fixed') return false;
            if (position === 'absolute' && !positioned) {
                let parent = child.parentElement;
                while (parent !== el && getComputedStyle(parent).position === 'static') parent = parent.parentElement;
                if (parent === el) return false;
            }
            if (contained || position === 'static' || !(zIndex > 0)) continue;
            const r = child.getBoundingClientRect();
            if (!r.width || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) lift = Math.max(lift, zIndex);
        }
        if (!lift) return true;
        // Menus that open out of a page header: raise the header to their level, so they stay on top.
        if (own.zIndex !== 'auto' || box.width < innerWidth * .9 || box.top + scrollY > 200 || box.height > 200) return false;
        el.style.setProperty('--xdm-z', lift);
        el.dataset.xdmZ = positioned ? 'placed' : '';
        return true;
    }

    // Only pictures this page may read: its own, and data: or blob: ones
    function isReadable(img) {
        const url = img.currentSrc || img.src;
        return !/\.jpe?g(\?|$)/i.test(url) && (/^(data|blob):/.test(url) || url.startsWith(location.origin + '/'));
    }
    let canvas;
    function isDarkLogo(img) {
        if (!img.naturalWidth || img.width * img.height > 120000 || !isReadable(img)) return false;
        try {
            canvas ||= Object.assign(document.createElement('canvas'), { width: 24, height: 24 }).getContext('2d', { willReadFrequently: true });
            canvas.clearRect(0, 0, 24, 24);
            canvas.drawImage(img, 0, 0, 24, 24);
            const { data } = canvas.getImageData(0, 0, 24, 24);
            let clear = 0, dark = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i + 3] < 26) clear++;
                else if ((.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]) / 255 < DARK) dark++;
            }
            const solid = 576 - clear;
            return clear >= 58 && solid > 0 && dark / solid > .8;
        } catch {
            canvas = null; // a redirect to another site made it unreadable
            return false;
        }
    }

    function addRoot(root) {
        if (roots.has(root)) return;
        roots.add(root);
        adopt(root);
        mutations.observe(root, { childList: true, subtree: true });
        queue.push(...root.children);
    }
    function adopt(root) {
        try {
            if (!sheet) (sheet = new CSSStyleSheet()).replaceSync(sheetCss);
            if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        } catch { /* browser too old for shared style sheets */ }
    }
    function setSheet(css) {
        if (css === sheetCss) return;
        sheetCss = css;
        sheet?.replaceSync(css);
    }

    function work() {
        if (working || !on) return;
        working = true;
        // Nobody sees the page while it is covered, so don't wait for idle time then.
        cover === 'on' ? setTimeout(step, 0, { timeRemaining: () => 12, didTimeout: false }) : idle(step);
    }
    function step(deadline) {
        working = false;
        if (!on) return;
        const end = performance.now() + (deadline.didTimeout ? 6 : Math.min(deadline.timeRemaining(), 12));
        // Depth first, so roughly from the top of the page down
        for (let count = 0; queue.length; count++) {
            if (count % 32 === 31 && performance.now() > end) return work();
            const node = queue.pop();
            if (node.nodeType === 11) { queue.push(...node.children); continue; }
            if (!node.isConnected) continue;
            if (!seen.has(node)) {
                seen.add(node);
                if (!classify(node)) continue;
            }
            for (let child = node.lastElementChild; child; child = child.previousElementSibling) queue.push(child);
        }
    }

    return {
        start() {
            setSheet(`@media screen {${elementCss()}}`);
            if (exclude !== excludeSelector()) { exclude = excludeSelector(); seen = new WeakSet(); if (on) this.rescan(); }
            if (on || !document.body) return;
            on = true;
            for (const root of roots) mutations.observe(root, { childList: true, subtree: true });
            this.rescan(true);
            this.watchTree();
        },
        watchTree() {
            if (!on || document.readyState === 'loading') return;
            mutations.observe(document.documentElement, { childList: true, subtree: true });
            this.rescan(); // what the parser added since the last scan
        },
        stop() {
            if (!on) return;
            on = false;
            mutations.disconnect();
            visibility.disconnect();
            queue = [];
            setSheet('');
        },
        isBusy: () => on && (working || queue.length > 0),
        rescan(fresh) { // fresh: styles changed, so look at known elements again
            if (!on) return;
            if (fresh) seen = new WeakSet();
            queue.push(document.body);
            work();
        },
        imageLoaded(img) {
            if (!on || seen.has(img)) return;
            queue.push(img);
            work();
        },
        colorChanged(el) { // look again at just this element
            if (!on || SKIP.test(el.tagName)) return;
            seen.delete(el);
            queue.push(el);
            work();
        },
    };
})();

// ───────────────────────────── Cover while loading (experimental) ─────────────────────────────
// A plain layer in the colour the page is going to have, until its style sheets are in, its theme is
// known and the pictures in view are sorted out. It lets clicks through and doesn't hide the page from
// samplePage(), because elementFromPoint() skips it. The idea comes from Dark Reader's fallback style and
// Midnight Lizard's preload stage.
let cover = 'off'; // 'off' | 'on' | 'fading'
let liftPending = false;
const failedSheets = new WeakSet(); // blocked by an ad blocker, for example: these never get a sheet

function startCover() {
    // Only Invert turns parts of a page into negatives; under Dim and Warm a light cover would be a flash of its own.
    if (!cfg.cover || currentMode() !== 3 || document.readyState === 'complete' || pausedReason()) return;
    cover = 'on';
    setTimeout(liftCover, cfg.coverWait * 1000);
    document.addEventListener('error', ({ target }) => { if (target.tagName === 'LINK') failedSheets.add(target); }, true);
}

function coverCss() {
    const reason = pausedReason();
    if (cover === 'off' || (reason && reason !== 'dark')) return '';
    // The page filter also applies to the cover, so this is white under a filter and dark without one.
    return `
@media screen {
html::after {content: "" !important; display: block !important; position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; margin: 0 !important;
  z-index: 2147483647 !important; pointer-events: none !important; background: ${reason ? '#1a1a1a' : '#fff'} !important; border: 0 !important; transform: none !important; animation: none !important;
  visibility: visible !important; opacity: ${cover === 'on' ? 1 : 0} !important; transition: ${cover === 'on' ? 'none' : 'opacity .15s'} !important;}
${cover === 'on' ? 'html, body {transition: none !important;}' : ''}
}`;
}

const sheetsPending = () => [...document.querySelectorAll('link[rel~="stylesheet"]')].some(link => !link.sheet && !link.disabled && !failedSheets.has(link));

// Called after every check. Lifts the cover once nothing has been left to do for three frames:
// pictures are judged by an IntersectionObserver, which answers a frame later.
function liftCoverWhenReady(blank) {
    if (cover !== 'on' || liftPending || document.readyState === 'loading' || (blank && document.readyState !== 'complete')) return;
    liftPending = true;
    let quiet = 0;
    const frame = () => {
        if (cover !== 'on') return;
        const busy = checkPending || scanner.isBusy() || (document.readyState !== 'complete' && sheetsPending());
        quiet = busy ? 0 : quiet + 1;
        quiet < 3 ? requestAnimationFrame(frame) : liftCover();
    };
    requestAnimationFrame(frame);
}

function liftCover() {
    if (cover !== 'on') return;
    cover = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'fading';
    refresh();
    if (cover === 'fading') setTimeout(() => { cover = 'off'; refresh(); }, 250);
}

// ───────────────────────────── When to look again ─────────────────────────────
let running = false, watchedRoot, watchedBody;
const attributeObserver = new MutationObserver(scheduleCheckTwice); // theme switches: <html class="dark">
const treeObserver = new MutationObserver(scheduleCheck);           // until the page has settled

function watchRoots() {
    const root = document.documentElement, body = document.body;
    if (root === watchedRoot && body === watchedBody) return;
    attributeObserver.disconnect();
    // childList: the body was replaced, or our style was removed
    attributeObserver.observe(root, { attributes: true, childList: true });
    if (body) attributeObserver.observe(body, { attributes: true });
    watchedRoot = root;
    watchedBody = body;
}

function start() {
    if (running) return;
    running = true;
    siteIsDark = recall();
    // Watching additions while the page is still being parsed would record every single element
    const parsed = () => {
        treeObserver.observe(document, { childList: true, subtree: true });
        scanner.watchTree();
        scheduleCheck();
    };
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', parsed) : parsed();
    document.addEventListener('load', ({ target }) => {
        if (target.tagName === 'LINK' && target.relList.contains('stylesheet')) {
            scheduleCheck();
            scanner.rescan(true);
        } else if (target.tagName === 'IMG') scanner.imageLoaded(target);
    }, true);
    // Colours that faded to something else. Hover effects also end up here, so it has to be cheap.
    document.addEventListener('transitionend', e => { if (e.propertyName === 'background-color') scanner.colorChanged(e.target); }, true);
    document.addEventListener('animationend', e => scanner.colorChanged(e.target), true);
    const loaded = () => {
        loadedAt = performance.now();
        scheduleCheck();
        setTimeout(scheduleCheck, 1000);
        setTimeout(() => { scheduleCheck(); scanner.rescan(true); }, 3000);
    };
    document.readyState === 'complete' ? loaded() : addEventListener('load', loaded, { once: true });
    prefersDark.addEventListener('change', scheduleCheckTwice);
    window.navigation?.addEventListener('navigatesuccess', scheduleCheckTwice); // page changes without a reload
    document.addEventListener('visibilitychange', () => { // pick up changes made in other tabs
        if (document.hidden) return;
        loadSettings();
        refresh();
    });
    scheduleCheck();
}

// ───────────────────────────── Menu ─────────────────────────────
let menuIds = [], menuLabels = '';
function updateMenu() {
    const reason = pausedReason();
    const items = [['Settings', openPanel]];
    if (reason === 'off') items.push([`Turn on for ${HOST}`, () => setSiteRule('auto')]);
    else if (reason === 'dark') items.push([`Turn on for ${HOST} (skipped: already dark)`, () => setSiteRule('on')]);
    else items.push([`Turn off for ${HOST}`, () => setSiteRule('off')]);
    const nextMode = currentMode() % 3 + 1;
    items.push([`Mode: ${MODES[currentMode()]} (switch to ${MODES[nextMode]})`, () => setCurrentMode(nextMode)]);

    const labels = items.map(i => i[0]).join('\n');
    if (labels === menuLabels) return;
    menuLabels = labels;
    menuIds.forEach(id => GM_unregisterMenuCommand(id));
    menuIds = items.map(([label, run]) => GM_registerMenuCommand(label, run));
}

// ───────────────────────────── Settings panel ─────────────────────────────
let panel = null;

const PANEL_CSS = `
:host {all: initial;}
* {box-sizing: border-box;}
[hidden] {display: none !important;}
dialog {position: fixed; inset: 16px 16px auto auto; width: min(360px, calc(100vw - 32px)); max-height: calc(100vh - 32px); margin: 0; padding: 0;
  overflow: auto; overscroll-behavior: contain; color-scheme: dark; background: #1b1c20; color: #e6e6e9; border: 1px solid #36383f; border-radius: 14px;
  box-shadow: 0 18px 50px rgb(0 0 0 / 55%); font: 13px/1.45 system-ui, sans-serif; accent-color: #e0a458;}
dialog::backdrop {background: transparent;}
header {position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding: 12px 10px 10px 16px; background: #1b1c20;}
h2 {margin: 0; font-size: 15px; font-weight: 600;}
h3 {margin: 0 0 8px; font-size: 12px; font-weight: 600; color: #a5a7b0;}
section {padding: 12px 16px; border-top: 1px solid #2a2c32;}
button, input, textarea, select {font: inherit; color: inherit;}
button {padding: 5px 10px; border: 1px solid #3d4048; border-radius: 7px; background: #26282e; cursor: pointer;}
button:hover {background: #30333a;}
:is(button, textarea, select, input, summary):focus-visible, .choice input:focus-visible + span {outline: 2px solid #e0a458; outline-offset: 2px;}
.close {width: 30px; height: 30px; padding: 0; border: 0; background: none; font-size: 18px; line-height: 1;}
.host {font-weight: 600; overflow-wrap: anywhere;}
.status {margin: 2px 0 10px; color: #a5a7b0;}
.choices {display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px;}
.choice {position: relative; cursor: pointer; text-align: center;}
.choice input {position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer;}
.choice > span {display: block; padding: 6px; border: 1px solid #3d4048; border-radius: 8px; background: #26282e;}
.choice input:checked + span {border-color: #e0a458; background: #3a3024;}
.page {display: block; height: 46px; margin-bottom: 6px; padding: 7px; border-radius: 4px; background: #fff; text-align: left;}
.page i {display: block; height: 4px; margin-bottom: 4px; border-radius: 2px; background: #333;}
.page i:first-child {width: 45%; background: #2457c5;} .page i:last-child {width: 70%;}
.row {display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px;}
.row > input[type=range] {flex: 1; min-width: 0;}
.row > .name {flex: 0 0 108px;}
.row > output {flex: 0 0 38px; text-align: right; font-variant-numeric: tabular-nums;}
input[type=checkbox] {flex: none; width: 16px; height: 16px; margin: 0;}
input[type=time], select, textarea {padding: 4px 6px; border: 1px solid #3d4048; border-radius: 7px; background: #26282e;}
textarea {display: block; width: 100%; margin: 6px 0; resize: vertical; font: 12px/1.4 ui-monospace, monospace;}
.hint {margin: 0; color: #a5a7b0; font-size: 12px;} .error {color: #ff9b8a;}
details {margin-top: 6px;} summary {cursor: pointer; padding: 4px 0;}
ul {margin: 0; padding: 0; list-style: none;} li {overflow-wrap: anywhere;}`;

function h(tag, props, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
}

function openPanel() {
    if (panel || !document.documentElement) return;
    const syncs = [];                    // functions that copy the settings into the controls
    const bind = (el, fn) => { syncs.push(() => fn(el)); return el; };

    const choices = (name, options, get, set) => h('div', { className: 'choices', role: 'radiogroup', ariaLabel: name },
        ...options.map(([value, ...label]) => h('label', { className: 'choice' },
            bind(h('input', { type: 'radio', name, value, onchange: () => set(value) }), el => { el.checked = get() === value; }),
            h('span', {}, ...label))));

    const toggle = (label, get, set) => h('label', { className: 'row' }, label,
        bind(h('input', { type: 'checkbox', onchange: e => { set(e.target.checked); refresh(); } }), el => { el.checked = get(); }));
    const setting = (label, name) => toggle(label, () => cfg[name], value => save(name, value));

    // One number of a 'a|b|c' setting. day: which time of day to show while dragging
    let previewTimer;
    const slider = (label, name, index, day, min = 10, max = 100) => {
        const output = h('output');
        const input = h('input', { type: 'range', min, max, oninput() {
            const values = numbers(name);
            values[index] = +input.value;
            save(name, values.join('|'));
            previewDay = day;
            refresh();
        }, onchange() {
            clearTimeout(previewTimer);
            previewTimer = setTimeout(() => { previewDay = null; refresh(); }, 700);
        } });
        return h('label', { className: 'row' }, h('span', { className: 'name' }, label), input, bind(output, () => {
            input.value = numbers(name)[index];
            output.value = input.value + '%';
        }));
    };
    const forMode = (mode, ...children) => bind(h('div', {}, ...children), el => { el.hidden = currentMode() !== mode; });

    const modeTile = mode => [mode,
        bind(h('span', { className: 'page' }, h('i'), h('i'), h('i')), el => { el.style.filter = filterValue(mode, isDay()); }), MODES[mode]];
    const modeSelect = (label, index) => h('label', { className: 'row' }, label,
        bind(h('select', { onchange: e => {
            const modes = cfg.dayNight.split('|');
            modes[index] = e.target.value;
            save('dayNight', modes.join('|'));
            refresh();
        } }, ...[1, 2, 3].map(m => h('option', { value: m }, MODES[m]))), el => { el.value = cfg.dayNight.split('|')[index]; }));
    const time = (label, index) => h('label', { className: 'row' }, label,
        bind(h('input', { type: 'time', onchange: e => {
            if (!e.target.value) return panel.sync();
            const times = cfg.times.split('|');
            times[index] = e.target.value;
            save('times', times.join('|'));
            refresh();
        } }), el => {
            const minutes = minutesOf(cfg.times.split('|')[index]);
            el.value = [minutes / 60 | 0, minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
        }));

    const excludeError = h('p', { className: 'hint error', role: 'alert', hidden: true }, 'That isn\'t a valid CSS selector, so it wasn\'t saved.');
    const excludeBox = h('textarea', { rows: 3, spellcheck: false, ariaLabel: 'CSS selectors to leave alone', onchange() {
        const value = excludeBox.value.trim() || DEFAULTS.exclude;
        excludeError.hidden = isValidSelector(value);
        if (excludeError.hidden) { save('exclude', value); refresh(); }
    } });
    syncs.push(() => { if (excludeError.hidden) excludeBox.value = cfg.exclude; });

    const STATUS = {
        '': 'Filter is on.',
        off: 'Off for this site.',
        dark: 'Already dark, so the filter is off.',
        day: 'Paused until night.',
        browser: 'Paused: your browser is in light mode.',
    };
    const siteList = bind(h('ul'), el => {
        const sites = [...cfg.offSites.map(s => [s, 'Off']), ...cfg.onSites.map(s => [s, 'On'])];
        el.replaceChildren(...(sites.length ? sites.map(([site, rule]) => h('li', { className: 'row' }, `${site}: ${rule}`,
            h('button', { ariaLabel: `Remove ${site}`, onclick: () => setSiteRule('auto', site) }, 'Remove'))) : [h('li', { className: 'hint' }, 'None yet. Set a site to On or Off and it appears here.')]));
    });

    const dialog = h('dialog', { ariaLabel: 'Dark Mode Userscript settings' },
        h('header', {}, h('h2', {}, 'Dark Mode'), h('button', { className: 'close', ariaLabel: 'Close', onclick: () => dialog.close() }, '×')),
        h('section', {},
            h('div', { className: 'host' }, HOST),
            bind(h('p', { className: 'status', role: 'status' }), el => { const text = STATUS[pausedReason()]; if (el.textContent !== text) el.textContent = text; }),
            choices('This site', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], siteRule, setSiteRule)),
        h('section', {},
            bind(h('h3'), el => { el.textContent = cfg.dayNight ? `Mode (${isDay() ? 'day' : 'night'})` : 'Mode'; }),
            choices('Mode', [1, 2, 3].map(modeTile), currentMode, setCurrentMode),
            h('div', { style: 'margin-top:10px' },
                forMode(1, slider('Day brightness', 'dim', 0, true), slider('Night brightness', 'dim', 1, false)),
                forMode(2, slider('Day brightness', 'warm', 0, true), slider('Day warmth', 'warm', 1, true, 0), slider('Night brightness', 'warm', 2, false), slider('Night warmth', 'warm', 3, false, 0)),
                forMode(3, slider('Strength', 'invert', 0, null, 60), setting('Keep original hues', 'keepHues'),
                    h('details', {}, h('summary', {}, 'Elements to leave alone'), excludeBox, excludeError,
                        h('p', { className: 'hint' }, 'CSS selectors, separated by commas. Clear the box to restore the default.'))))),
        h('section', {},
            h('h3', {}, 'Day and night'),
            time('Day starts', 0), time('Night starts', 1),
            setting('Stay on during the day', 'duringDay'),
            toggle('Use a different mode at night', () => !!cfg.dayNight, value => {
                const mode = currentMode();
                save('dayNight', value ? `${mode}|${mode}` : '');
                if (!value) save('mode', mode);
            }),
            bind(h('div', {}, modeSelect('Day mode', 0), modeSelect('Night mode', 1)), el => { el.hidden = !cfg.dayNight; })),
        h('section', {},
            h('h3', {}, 'All sites'),
            setting('Skip sites that are already dark', 'skipDark'),
            setting('Only when the browser is in dark mode', 'followBrowser'),
            h('details', {}, h('summary', {}, 'Saved sites'), siteList)),
        h('section', {},
            h('h3', {}, 'Experimental'),
            forMode(3, setting('Hide pages until they are ready', 'cover'), bind(h('label', { className: 'row' }, 'Wait at most',
                bind(h('select', { onchange: e => { save('coverWait', e.target.value); } },
                    ...[1, 2, 4].map(s => h('option', { value: s }, `${s} s`))), el => { el.value = cfg.coverWait; })), el => { el.hidden = !cfg.cover; }),
                h('p', { className: 'hint' }, 'Shows a plain dark page instead of flashes while a site loads. Takes effect on the next page.'),
                slider('Photo brightness', 'photos', 0, null, 30)),
            slider('Contrast', 'contrast', 0, null, 50, 150)),
        h('section', {}, h('button', { onclick() {
            for (const name in DEFAULTS) if (!name.endsWith('Sites')) save(name, structuredClone(DEFAULTS[name]));
            excludeError.hidden = true;
            refresh();
        } }, 'Reset settings'), h('p', { className: 'hint', style: 'margin-top:6px' }, 'Keeps your saved sites.')));

    const host = h('div', { id: 'dark-mode-userscript-panel' }), root = host.attachShadow({ mode: 'closed' });
    try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(PANEL_CSS);
        root.adoptedStyleSheets = [sheet];
    } catch { root.append(h('style', { textContent: PANEL_CSS })); }
    root.append(dialog);
    dialog.addEventListener('pointerdown', e => { // outside the panel
        const box = dialog.getBoundingClientRect();
        if (e.target === dialog && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) dialog.close();
    });
    // The page shouldn't react to typing in here
    for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, e => e.stopPropagation());
    dialog.addEventListener('close', () => {
        host.remove();
        panel = null;
        previewDay = null;
        clearTimeout(previewTimer);
        refresh();
        if (running) scheduleCheck();
    });

    panel = { sync: () => syncs.forEach(fn => fn()) };
    panel.sync();
    document.documentElement.append(host);
    dialog.showModal(); // above everything on the page, and out of reach of our own filter
}

// ───────────────────────────── Go ─────────────────────────────
loadSettings();
if (document.documentElement) init();
else new MutationObserver((_, observer) => { // very slow sites: not even <html> has arrived
    if (!document.documentElement) return;
    observer.disconnect();
    init();
}).observe(document, { childList: true });

function init() {
    if (document.documentElement.namespaceURI !== 'http://www.w3.org/1999/xhtml') return; // an SVG or XML file
    startCover();
    refresh();
}
})();
