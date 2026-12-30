// ───────────────────────────── Fixes for single sites (experimental) ─────────────────────────────
// From Dark Reader's inversion-fixes.config, filled in by scripts/build.py. A string, so that it costs
// nothing to load while the setting is off. The list is used under this license:
/*
{{DARK_READER_LICENSE}}
*/
const SITE_FIXES = {{SITE_FIXES}};
const NO_FIX = { keep: '', keepPseudo: '', leave: '', white: '', css: '' };

// Patterns look like example.com, *.example.com, google.* or example.com/path, with $ for the exact path.
// Without a star at the start only the host itself and its www. match.
function matchesPattern(pattern, { hostname, pathname }) {
    const [, host, path, exact] = /^([^/]+)\/?(.*?)\/?(\$?)$/.exec(pattern);
    const source = parts => parts.map(part => part === '*' ? '[^./]+' : part.replace(/[^\w-]/g, '\\$&'));
    const labels = source(host.split('.')).join('\\.');
    if (!new RegExp(`^${host.startsWith('*.') ? '(?:[^.]+\\.)*' : '(?:www\\.)?'}${labels}$`).test(hostname)) return false;
    return !(path || exact) || new RegExp(`^/${source(path.split('/')).join('/')}${exact ? '/?$' : '(?:/|$)'}`).test(pathname);
}

let fixFor = '', currentFix = NO_FIX, fixList;
function siteFix() {
    if (!cfg.siteFixes) return NO_FIX;
    const address = location.hostname + location.pathname;
    if (address === fixFor) return currentFix;
    fixFor = address;
    fixList ||= JSON.parse(SITE_FIXES).map(([urls, ...rest]) => [urls.split(' '), ...rest]);
    const [best] = fixList.filter(([urls]) => urls.some(url => matchesPattern(url, location))).sort((a, b) => b[0][0].length - a[0][0].length);
    currentFix = NO_FIX;
    if (best) {
        const [, keep, keepPseudo, leave, white, css] = best;
        currentFix = { keep, keepPseudo, leave, white, css };
    }
    return currentFix;
}

// The three made-up ids outrank the selectors for pictures, which may match the same elements.
const leaveSelector = () => siteFix().leave && `:is(${siteFix().leave}, #xdm#xdm#xdm)`;
function siteFixCss() {
    const { keepPseudo, white, css } = siteFix(), leave = leaveSelector();
    return `${leave && `
${leave} {filter: none !important;}
${leave} > * {--xdm-media: inherit;}`}${keepPseudo && `
${keepPseudo} {filter: var(--xdm-media, none) !important;}`}${white && `
${white} {background: white !important;}`}
${css}`;
}
