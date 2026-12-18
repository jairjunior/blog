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
 * Normalizes raw SVG file contents for safe HTML5 inline embedding.
 * Strips XML/DOCTYPE prologs and injects accessible `role="img"` and
 * `aria-label` from the source `<img>` when not already defined on `<svg>`.
 *
 * @param {string} rawSvg - Raw UTF-8 contents of the `.svg` file.
 * @param {string} fallbackAlt - Optional `alt` text from the source `<img>`.
 * @returns {string | null} Clean inline `<svg>` markup, or `null` if invalid/unsafe.
 */
function normalizeInlineSvgMarkup(rawSvg, fallbackAlt = '') {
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

    return stripped.replace(/^<svg\b([^>]*)>/i, (_match, rawAttrs) => {
        let attrs = rawAttrs;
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
        const normalizedSvg = normalizeInlineSvgMarkup(rawSvg, altText);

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
