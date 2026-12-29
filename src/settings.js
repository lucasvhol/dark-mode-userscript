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
    siteFixes: false,       // Dark Reader's fixes for single sites, in invert mode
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
