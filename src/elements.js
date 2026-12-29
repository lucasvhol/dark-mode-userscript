// ───────────────────────────── Elements in invert mode ─────────────────────────────
// Finds what shouldn't be inverted but can't be selected with CSS: areas that are dark already
// (code blocks, dark headers), photos set as CSS backgrounds, white text on photos, and light boxes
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
    const candidates = new WeakMap(); // element -> 'dark' | 'light' | 'scrim' | 'photo' | 'img' (left alone by the selectors) | 'hidden'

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
            const found = on && target.isConnected && decide(target, candidates.get(target), box);
            if (found) marks.push(typeof found === 'string' ? [target, found] : found);
        }
        for (const [el, mark] of marks) {
            if (mark === 'keep') {
                if (el.dataset.xdm) continue;
                if (nearestMark(el) === 'keep') continue; // its parent was marked just now
                for (const inner of el.querySelectorAll('[data-xdm]')) delete inner.dataset.xdm;
            }
            el.dataset.xdm = mark;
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
        if (el.firstChild && !el.firstElementChild && INLINE.test(el.tagName)) return false; // a bit of text; about half of a typical page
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
        if (style.backgroundImage.includes('url(') && !FORM.test(el.tagName) && el !== document.body) watch(el, 'photo');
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
        const { width, height } = box, area = width * height;
        if (kind === 'hidden') { queue.push(el); return; }
        if (kind === 'img') {
            if (el.complete === false) { seen.delete(el); return; } // its load event brings it back
            return el.tagName === 'IMG' && isDarkLogo(el) ? 'ink' : area >= MIN_PHOTO_AREA && nearestMark(el) !== 'keep' && textOver(el, box);
        }
        const around = nearestMark(el);
        if (kind === 'light') return around === 'keep' && area >= MIN_AREA / 4 && canFilter(el, box) && 'flip';
        if (around) return;
        if (kind === 'scrim') return width >= innerWidth * .9 && height >= innerHeight * .9 && 'keep'; // dims the page behind a dialog
        if (kind === 'dark') return area >= MIN_AREA && height >= 32 && canFilter(el, box) && 'keep';
        if (area < MIN_PHOTO_AREA) return;
        // Pictures with dark text on them are light textures: these are better inverted.
        if (el.textContent.trim()) return parseColor(getComputedStyle(el).color)[0] > .6 && canFilter(el, box) && 'keep';
        const over = textOver(el, box);
        return over ? over !== 'ink' && over : canFilter(el, box) && 'keep';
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
        if (!around) return;
        const texts = document.createTreeWalker(around, NodeFilter.SHOW_TEXT);
        let light = 0, dark = 0;
        for (let node, i = 0; i < 40 && light + dark < 6 && (node = texts.nextNode()); i++) {
            if (!node.data.trim() || SKIP.test(node.parentElement.tagName)) continue;
            const r = node.parentElement.getBoundingClientRect();
            if (r.width < 2 || r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) continue;
            parseColor(getComputedStyle(node.parentElement).color)[0] > .6 ? light++ : dark++;
        }
        if (dark > light) return 'ink';
        if (light && canFilter(around, around.getBoundingClientRect())) return [around, 'keep'];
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
        idle(step);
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
