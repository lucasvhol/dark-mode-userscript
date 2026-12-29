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
const excludeSelector = () => `:is(${cfg.exclude}, ${EMBEDS}${SITE_EXCLUDES}${siteFix().keep && `, ${siteFix().keep}`})`;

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
body {scrollbar-color: auto;}${elementCss()}${siteFixCss()}`;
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
