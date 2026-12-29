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
