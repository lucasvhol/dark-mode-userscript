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
