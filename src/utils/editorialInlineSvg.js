/* **************************************************************************
 * Editorial Inline SVG Hydrator
 *
 * Server-side helper that replaces `<img src="/content/...svg" data-inline-svg>`
 * tags inside trusted editorial HTML with the raw `<svg>` markup read from
 * `public/content/`. Inlining allows vector illustrations to inherit host CSS
 * design tokens (`var(--text-primary)`, `var(--accent-primary)`) and render
 * with a transparent background across Light and Dark themes.
 * ************************************************************************** */

const fs = require('fs');
const path = require('path');

const DEFAULT_CONTENT_ROOT = path.resolve(__dirname, '../../public/content');
const CONTENT_URL_PREFIX = '/content/';

// Linear-time tag matcher for <img> elements carrying the `data-inline-svg` attribute.
const INLINE_SVG_IMG_PATTERN = /<img\b[^>]*>/gi;
const DATA_INLINE_SVG_ATTR_PATTERN =
    /\bdata-inline-svg(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?(?=\s|\/?>|$)/i;
const SRC_ATTR_PATTERN = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i;
const ALT_ATTR_PATTERN = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const WIDTH_ATTR_PATTERN = /\bwidth\s*=\s*(?:"(\d+(?:\.\d+)?)"|'(\d+(?:\.\d+)?)'|(\d+(?:\.\d+)?))/i;
const HEIGHT_ATTR_PATTERN =
    /\bheight\s*=\s*(?:"(\d+(?:\.\d+)?)"|'(\d+(?:\.\d+)?)'|(\d+(?:\.\d+)?))/i;
const VIEWBOX_ATTR_PATTERN = /\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i;
const UNSAFE_SVG_PATTERN = /<script\b|\bon[a-z]+\s*=/i;

/**
 * Escapes HTML attribute characters to prevent markup injection when copying
 * an `alt` attribute onto an inline `<svg>` element.
 *
 * @param {string} value - Raw attribute value.
 * @returns {string} Escaped attribute text.
 */
function escapeAttr(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Resolves a `/content/.../*.svg` URL to an absolute filesystem path strictly
 * confined inside `contentRoot` (mitigates CWE-22 path traversal).
 *
 * @param {string} src - Image `src` attribute value.
 * @param {string} contentRoot - Absolute root directory for `/content/` assets.
 * @returns {string | null} Safe absolute path, or `null` if invalid.
 */
function resolveSafeContentSvgPath(src, contentRoot) {
    if (typeof src !== 'string') return null;

    const trimmed = src.trim();
    if (!trimmed.startsWith(CONTENT_URL_PREFIX)) return null;
    if (trimmed.includes('\0') || trimmed.includes('\\')) return null;

    const cleanUrlPath = trimmed.split(/[?#]/)[0];
    if (!cleanUrlPath.toLowerCase().endsWith('.svg')) return null;

    const relativeSubPath = cleanUrlPath.slice(CONTENT_URL_PREFIX.length);
    if (!relativeSubPath) return null;

    const resolvedRoot = path.resolve(contentRoot);
    const resolvedTarget = path.resolve(resolvedRoot, relativeSubPath);

    if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
        return null;
    }

    return resolvedTarget;
}

/**
 * Extracts a positive numeric dimension from a regex match.
 *
 * @param {RegExpExecArray | null} match
 * @returns {number | null}
 */
function parsePositiveDimension(match) {
    if (!match) return null;
    const raw = match[1] || match[2] || match[3];
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

/**
 * Parses intrinsic width and height from an SVG `viewBox="minX minY width height"`.
 *
 * @param {string} svgAttrs
 * @returns {{ width: number, height: number } | null}
 */
function parseViewBoxDimensions(svgAttrs) {
    const match = VIEWBOX_ATTR_PATTERN.exec(svgAttrs);
    if (!match) return null;
    const raw = (match[1] || match[2] || '').trim();
    const parts = raw.split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
    const [, , vbW, vbH] = parts;
    return vbW > 0 && vbH > 0 ? { width: vbW, height: vbH } : null;
}

/**
 * Normalizes raw SVG file contents for safe HTML5 inline embedding.
 * Strips XML/DOCTYPE prologs, injects accessible `role="img"` and `aria-label`
 * from the source `<img>` when missing, and applies explicit `width`/`height`
 * overrides while automatically preserving the `viewBox` aspect ratio when
 * only one dimension is provided.
 *
 * @param {string} rawSvg - Raw UTF-8 contents of the `.svg` file.
 * @param {string} [fallbackAlt=''] - Optional `alt` text from the source `<img>`.
 * @param {{ width?: number | null, height?: number | null }} [dimensions]
 * @returns {string | null} Clean inline `<svg>` markup, or `null` if invalid/unsafe.
 */
function normalizeInlineSvgMarkup(rawSvg, fallbackAlt = '', dimensions = {}) {
    if (typeof rawSvg !== 'string') return null;

    const stripped = rawSvg
        .replace(/^\uFEFF/, '')
        .replace(/<\?xml[\s\S]*?\?>\s*/i, '')
        .replace(/<!DOCTYPE[\s\S]*?>\s*/i, '')
        .trim();

    if (!/^<svg\b/i.test(stripped) || !/<\/svg>\s*$/i.test(stripped)) {
        return null;
    }

    if (UNSAFE_SVG_PATTERN.test(stripped)) {
        return null;
    }

    const reqWidth = dimensions.width || null;
    const reqHeight = dimensions.height || null;

    return stripped.replace(/^<svg\b([^>]*)>/i, (_match, rawAttrs) => {
        let attrs = rawAttrs;
        const viewBox = parseViewBoxDimensions(attrs);

        let targetWidth = reqWidth;
        let targetHeight = reqHeight;

        if (reqWidth && !reqHeight && viewBox) {
            targetHeight = Math.max(1, Math.round(reqWidth * (viewBox.height / viewBox.width)));
        } else if (reqHeight && !reqWidth && viewBox) {
            targetWidth = Math.max(1, Math.round(reqHeight * (viewBox.width / viewBox.height)));
        }

        const isSingleAxisOverride = Boolean(reqWidth) !== Boolean(reqHeight);
        const differsFromViewBox =
            Boolean(viewBox) &&
            ((targetWidth && targetWidth !== Math.round(viewBox.width)) ||
                (targetHeight && targetHeight !== Math.round(viewBox.height)));

        if (targetWidth || targetHeight) {
            attrs = attrs.replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
            attrs = attrs.replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
            if (targetWidth) attrs += ` width="${targetWidth}"`;
            if (targetHeight) attrs += ` height="${targetHeight}"`;
            if (isSingleAxisOverride || differsFromViewBox) {
                attrs += ' data-explicit-size="true"';
            }
        }

        if (!/\brole\s*=/i.test(attrs)) {
            attrs += ' role="img"';
        }
        if (fallbackAlt && !/\baria-label\s*=/i.test(attrs)) {
            attrs += ` aria-label="${escapeAttr(fallbackAlt)}"`;
        }
        return `<svg${attrs}>`;
    });
}

/**
 * Replaces `<img src="/content/...svg" data-inline-svg>` occurrences in article
 * HTML with their corresponding inline `<svg>` markup from `public/content/`.
 * Fails open by leaving the original `<img>` tag intact when a file is missing
 * or fails validation.
 *
 * @param {string} html - Article HTML content.
 * @param {{ contentRoot?: string, onMissingSvg?: (src: string) => void }} [options]
 * @returns {string} HTML with eligible SVGs inlined.
 */
function hydrateEditorialInlineSvgs(html, options = {}) {
    if (typeof html !== 'string' || !html.toLowerCase().includes('data-inline-svg')) {
        return html;
    }

    const contentRoot = options.contentRoot || DEFAULT_CONTENT_ROOT;
    const onMissingSvg = typeof options.onMissingSvg === 'function' ? options.onMissingSvg : null;

    return html.replace(INLINE_SVG_IMG_PATTERN, (imgTag) => {
        if (!DATA_INLINE_SVG_ATTR_PATTERN.test(imgTag)) {
            return imgTag;
        }

        const srcMatch = SRC_ATTR_PATTERN.exec(imgTag);
        const src = srcMatch ? srcMatch[1] || srcMatch[2] || '' : '';
        const safePath = resolveSafeContentSvgPath(src, contentRoot);

        if (!safePath) {
            if (onMissingSvg) onMissingSvg(src || '(empty src)');
            return imgTag;
        }

        let rawSvg;
        try {
            rawSvg = fs.readFileSync(safePath, 'utf8');
        } catch {
            if (onMissingSvg) onMissingSvg(src);
            return imgTag;
        }

        const altMatch = ALT_ATTR_PATTERN.exec(imgTag);
        const altText = altMatch ? altMatch[1] || altMatch[2] || '' : '';
        const width = parsePositiveDimension(WIDTH_ATTR_PATTERN.exec(imgTag));
        const height = parsePositiveDimension(HEIGHT_ATTR_PATTERN.exec(imgTag));
        const normalizedSvg = normalizeInlineSvgMarkup(rawSvg, altText, { width, height });

        if (!normalizedSvg) {
            if (onMissingSvg) onMissingSvg(src);
            return imgTag;
        }

        return normalizedSvg;
    });
}

module.exports = {
    resolveSafeContentSvgPath,
    normalizeInlineSvgMarkup,
    hydrateEditorialInlineSvgs
};
