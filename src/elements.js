// ───────────────────────────── Elements in invert mode ─────────────────────────────
// Finds what shouldn't be inverted but can't be selected with CSS: areas that are dark already
// (code blocks, dark headers), photos set as CSS backgrounds, also of ::before and ::after, white text on photos, and light boxes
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
    let on = false, seen = new WeakSet(), queue = [], working = false, sheet, sheetCss = '', exclude, leave;
    const PSEUDO = ['before', 'after'];
    const painted = new WeakSet(); // elements with a picture in ::before or ::after
    const pictures = new WeakSet(); // elements marked because of a picture, not because they are dark
    const candidates = new WeakMap(); // element -> 'dark' | 'light' | 'scrim' | 'photo' | 'pseudo' (nothing but the picture in ::before or ::after) | 'img' (left alone by the selectors) | 'hidden'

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
            const kind = candidates.get(target), found = on && target.isConnected && decide(target, kind, box);
            if (!found) continue;
            const [el, mark] = typeof found === 'string' ? [target, found] : found;
            kind === 'dark' || kind === 'scrim' ? pictures.delete(el) : pictures.add(el);
            marks.push([el, mark]);
        }
        for (const [el, mark] of marks) {
            if (PSEUDO.includes(mark)) { el.dataset.xdmPhoto = mark; continue; }
            if (mark === 'keep') {
                if (el.dataset.xdm) continue;
                if (nearestMark(el) === 'keep') continue; // its parent was marked just now
                for (const inner of el.querySelectorAll('[data-xdm]')) delete inner.dataset.xdm;
            }
            el.dataset.xdm = mark;
            pictures.has(el) ? el.dataset.xdmPicture = '' : delete el.dataset.xdmPicture;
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
        if (el.firstChild && !el.firstElementChild && INLINE.test(el.tagName) && el.tagName !== 'A') return false; // a bit of text; about half of a typical page. Links can be whole tiles.
        if (el.shadowRoot) addRoot(el.shadowRoot);
        if (leave && el.matches(leave)) return true; // a site fix says that it belongs to the inverted page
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
        const hasPainted = el !== document.body && PSEUDO.some(side => isPainted(getComputedStyle(el, '::' + side)));
        hasPainted ? painted.add(el) : painted.delete(el);
        if (hasPainted) watch(el, 'pseudo'); // unless there is more to it, below
        if ((style.backgroundImage.includes('url(') || style.content.includes('url(')) && !FORM.test(el.tagName) && el !== document.body) watch(el, 'photo');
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
        const picture = painted.has(el) && decidePainted(el, box);
        return picture === 'keep' ? picture : decideOwn(el, kind, box) || picture;
    }
    function decideOwn(el, kind, box) {
        if (kind === 'pseudo') return;
        const { width, height } = box, area = width * height;
        if (kind === 'hidden') { queue.push(el); return; }
        if (kind === 'img') {
            if (el.complete === false) { seen.delete(el); return; } // its load event brings it back
            return el.tagName === 'IMG' && isDarkLogo(el) ? 'ink' : area >= MIN_PHOTO_AREA && nearestMark(el) !== 'keep' && textOver(el, box);
        }
        const around = nearestMark(el);
        if (kind === 'photo') return around !== 'keep' && area >= MIN_PHOTO_AREA && decidePhoto(el, box);
        if (kind === 'light') return around === 'keep' && area >= MIN_AREA / 4 && canFilter(el, box) && 'flip';
        if (around) return;
        if (kind === 'scrim') return width >= innerWidth * .9 && height >= innerHeight * .9 && 'keep'; // dims the page behind a dialog
        if (kind === 'dark') return area >= MIN_AREA && height >= 32 && canFilter(el, box) && 'keep';
    }
    function decidePhoto(el, box) {
        // Pictures with dark text on them are light textures: these are better inverted.
        const text = textTone(el, box);
        if (text) return text === 'light' && canFilter(el, box) && 'keep';
        const over = textOver(el, box);
        return over ? over !== 'ink' && over : canFilter(el, box) && 'keep';
    }

    const isPainted = style => style.content !== 'none' && style.backgroundImage.includes('url(');
    // A picture in ::before or ::after. Where it fills the element, the element is treated like any other photo.
    // Otherwise, or where the element can't have a filter, only the picture itself gets one.
    function decidePainted(el, box) {
        if (nearestMark(el) === 'keep') return;
        for (const side of PSEUDO) {
            const style = getComputedStyle(el, '::' + side);
            const area = isPainted(style) && pseudoBox(el, side, style, box);
            if (!area || area.width * area.height < MIN_PHOTO_AREA) continue;
            // A filter on the element would move a picture that is placed relative to something further out.
            const fills = area.width * area.height >= box.width * box.height * .8 && (style.position !== 'absolute' || area.parent === el);
            const text = textTone(el, area);
            if (text) {
                if (text === 'light' && fills && canFilter(el, box)) return 'keep';
                continue;
            }
            const over = textOver(el, area);
            if (over === 'ink') continue;
            return over || (fills && canFilter(el, box) ? 'keep' : [el, side]);
        }
    }
    // Pseudo-elements can't be measured, so work it out from their computed style. Transforms are not counted.
    function pseudoBox(el, side, style, box) {
        const px = name => parseFloat(style[name]) || 0;
        if (style.position === 'fixed') return;
        let width = px('width'), height = px('height'), { left, top } = box, parent = el;
        if (style.boxSizing !== 'border-box') { // the height often comes from padding alone, to keep the proportions
            width += px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth');
            height += px('paddingTop') + px('paddingBottom') + px('borderTopWidth') + px('borderBottomWidth');
        }
        if (style.position === 'absolute') {
            while (parent.parentElement && getComputedStyle(parent).position === 'static') parent = parent.parentElement;
            const outer = parent.getBoundingClientRect();
            left = outer.left + parent.clientLeft + px('left') + px('marginLeft');
            top = outer.top + parent.clientTop + px('top') + px('marginTop');
        } else if (side === 'after') top = box.bottom - height;
        return { left, top, width, height, right: left + width, bottom: top + height, parent };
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
        const text = around && textTone(around, box);
        if (text === 'dark') return 'ink';
        if (text && canFilter(around, around.getBoundingClientRect())) return [around, 'keep'];
    }
    // Is the visible text of an element that lies within the box light or dark? undefined = there is none.
    function textTone(el, box) {
        const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let light = 0, dark = 0;
        for (let node, i = 0; i < 40 && light + dark < 6 && (node = texts.nextNode()); i++) {
            if (!node.data.trim() || SKIP.test(node.parentElement.tagName)) continue;
            const r = node.parentElement.getBoundingClientRect();
            if (r.width < 2 || r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) continue;
            parseColor(getComputedStyle(node.parentElement).color)[0] > .6 ? light++ : dark++;
        }
        if (light + dark) return dark > light ? 'dark' : 'light';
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
        // Nobody sees the page while it is covered, so don't wait for idle time then.
        cover === 'on' ? setTimeout(step, 0, { timeRemaining: () => 12, didTimeout: false }) : idle(step);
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
            if (exclude !== excludeSelector() || leave !== leaveSelector()) { exclude = excludeSelector(); leave = leaveSelector(); seen = new WeakSet(); if (on) this.rescan(); }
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
        isBusy: () => on && (working || queue.length > 0),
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
