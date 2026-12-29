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
