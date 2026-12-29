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
