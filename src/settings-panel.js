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
                setting('Use Dark Reader\'s fixes for single sites', 'siteFixes'),
                bind(h('p', { className: 'hint' }), el => { el.hidden = !cfg.siteFixes; el.textContent = siteFix() === NO_FIX ? 'The list has nothing for this site.' : 'The list has fixes for this site. Some are old; turn this off if it looks worse.'; }),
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
