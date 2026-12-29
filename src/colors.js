// ───────────────────────────── Colours ─────────────────────────────
const colorCache = new Map();
// CSS colour as computed by the browser -> [lightness 0..1, alpha 0..1]
function parseColor(text) {
    let result = colorCache.get(text);
    if (result) return result;
    const match = /^([a-z]+)\((.*)\)$/.exec(text);
    result = [1, 0];
    if (match) {
        const space = match[1], parts = match[2].split(/[\s,/]+/).filter(Boolean);
        if (space === 'color') parts.shift(); // srgb, display-p3...
        const [a, b, c, alpha = 1] = parts.map(p => parseFloat(p) || 0);
        let light = .2126 * a + .7152 * b + .0722 * c;
        if (space.startsWith('rgb')) light /= 255;
        // Lab-like spaces carry lightness first; bring it to the same scale as rgb.
        else if (space.startsWith('ok')) light = a ** (3 / 2.2);
        else if (space.startsWith('l')) light = ((a + 16) / 116) ** (3 / 2.2);
        result = [light, alpha];
    }
    if (colorCache.size > 1000) colorCache.clear();
    colorCache.set(text, result);
    return result;
}
const COLOR = /(?:rgba?|color|oklab|oklch|lab|lch)\([^()]*\)/g;
// Lightness and alpha of an element's own background, counting gradients.
function ownBackground(style) {
    const color = parseColor(style.backgroundColor), image = style.backgroundImage;
    if (color[1] === 1 && !image.includes('gradient(')) return color;
    if (!image.includes('gradient(') || image.includes('url(')) return color;
    let light = 0, alpha = 0, count = 0;
    for (const stop of image.match(COLOR) || []) {
        const [l, a] = parseColor(stop);
        light += l * a; alpha += a; count++;
    }
    if (!alpha) return color;
    light /= alpha; alpha /= count;
    const under = color[1] * (1 - alpha);
    return [(light * alpha + color[0] * under) / (alpha + under), alpha + under];
}
