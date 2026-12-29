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
