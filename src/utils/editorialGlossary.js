/******************************************************************************
 * @fileoverview Centralized Editorial Glossary Loader & SSR Tip Hydrator
 *
 * Resolves `<editorial-tip term="..." kind="acronym|concept">` references in
 * article HTML on the server before sending the response to the browser:
 * - Single source of truth stored in `src/data/editorial-glossary.json`.
 * - Cached in memory in production; reloaded from disk in development so edits
 *   take effect immediately without restarting Node.
 * - Supports explicit `text="..."` per-tag overrides, graceful fallback when
 *   an entry lacks `acronym` or `concept`, and accent/case-insensitive keys.
 *****************************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const env = require('../config/env');
const { slugSchema } = require('./validators');
const { buildArticlePath, buildArticleCoverPath } = require('./editorialUrls');

const GLOSSARY_PATH = path.resolve(__dirname, '../data/editorial-glossary.json');
const EDITORIAL_TIP_OPEN_TAG_RE = /<editorial-tip\b([^>]*)>/gi;
const HTML_ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const INLINE_FORMATTING_TAG_RE = /<\/?(?:em|strong|code)>/gi;

/**
 * Editorial length ceilings for glossary tooltip copy (protecting mobile
 * `375px` readability). Measured on visible text after stripping allowed
 * inline formatting tags (`<em>`, `<strong>`, `<code>`).
 */
const GLOSSARY_TEXT_LIMITS = Object.freeze({
    maxWords: 60,
    maxCharsWithSpaces: 370,
    maxCharsWithoutSpaces: 310
});

let cachedGlossary = null;

/**
 * Normalizes a glossary key or term reference (strips diacritics, lowercases,
 * and collapses whitespace into hyphens) so `"memória RAM"` and `"memoria-ram"`
 * resolve identically.
 *
 * @param {string} rawKey - Raw term key or alias.
 * @returns {string} Normalized lookup key.
 */
function normalizeGlossaryKey(rawKey) {
    if (typeof rawKey !== 'string') return '';
    return rawKey
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-');
}

/**
 * Escapes characters that could prematurely close or corrupt a double-quoted
 * HTML attribute value (`&`, `"`, `<`, `>`).
 *
 * @param {string} value - Raw text destined for `text="..."`.
 * @returns {string} Attribute-safe string.
 */
function escapeHtmlAttribute(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Parses a raw glossary JSON object into a normalized lookup `Map` indexing
 * both canonical keys and optional `aliases`.
 *
 * @param {Record<string, { acronym?: string, concept?: string, aliases?: string[] }>} rawObject
 * @returns {Map<string, { acronym: string | null, concept: string | null }>}
 */
function buildGlossaryIndex(rawObject) {
    const index = new Map();
    if (!rawObject || typeof rawObject !== 'object') return index;

    for (const [rawKey, rawEntry] of Object.entries(rawObject)) {
        if (!rawEntry || typeof rawEntry !== 'object') continue;

        const acronym =
            typeof rawEntry.acronym === 'string' && rawEntry.acronym.trim()
                ? rawEntry.acronym.trim()
                : null;
        const concept =
            typeof rawEntry.concept === 'string' && rawEntry.concept.trim()
                ? rawEntry.concept.trim()
                : null;

        if (!acronym && !concept) continue;

        const normalizedEntry = Object.freeze({ acronym, concept });
        const canonicalKey = normalizeGlossaryKey(rawKey);
        if (canonicalKey) {
            index.set(canonicalKey, normalizedEntry);
        }

        if (Array.isArray(rawEntry.aliases)) {
            for (const alias of rawEntry.aliases) {
                const normalizedAlias = normalizeGlossaryKey(alias);
                if (normalizedAlias && !index.has(normalizedAlias)) {
                    index.set(normalizedAlias, normalizedEntry);
                }
            }
        }
    }

    return index;
}

/**
 * Loads the editorial glossary from disk (cached in production, fresh in dev).
 *
 * @param {{ forceReload?: boolean, glossaryPath?: string }} [options]
 * @returns {Map<string, { acronym: string | null, concept: string | null }>}
 */
function loadEditorialGlossary({
    forceReload = !env.isProduction,
    glossaryPath = GLOSSARY_PATH
} = {}) {
    if (!forceReload && cachedGlossary && glossaryPath === GLOSSARY_PATH) {
        return cachedGlossary;
    }

    try {
        const rawJson = fs.readFileSync(glossaryPath, 'utf8');
        const parsed = JSON.parse(rawJson);
        const index = buildGlossaryIndex(parsed);
        if (glossaryPath === GLOSSARY_PATH) {
            cachedGlossary = index;
        }
        return index;
    } catch {
        return cachedGlossary || new Map();
    }
}

/**
 * Parses HTML attributes from a single `<editorial-tip ...>` opening tag.
 *
 * @param {string} attrString - Raw attribute substring inside `<editorial-tip ...>`.
 * @returns {Record<string, string>} Lowercased attribute map.
 */
function parseTagAttributes(attrString) {
    const attrs = {};
    HTML_ATTR_RE.lastIndex = 0;
    let match = HTML_ATTR_RE.exec(attrString);
    while (match !== null) {
        const name = match[1].toLowerCase();
        const value = match[2] !== undefined ? match[2] : match[3] || '';
        attrs[name] = value;
        match = HTML_ATTR_RE.exec(attrString);
    }
    return attrs;
}

/**
 * Hydrates `<editorial-tip term="...">` tags in raw article HTML by injecting
 * the matching glossary definition as an attribute-safe `text="..."` value.
 *
 * Precedence & fallback rules:
 * - Explicit `text="..."` on the tag always wins over the glossary.
 * - Omitting `kind` defaults to `"concept"`.
 * - When `kind="acronym"` is requested on a concept-only entry (or vice versa),
 *   gracefully falls back to whichever field is defined.
 * - Unknown `term` keys invoke `onMissingTerm(term)` and leave the tag unchanged.
 *
 * @param {string} html - Raw article HTML.
 * @param {Map<string, { acronym: string | null, concept: string | null }>} [glossary]
 * @param {{ onMissingTerm?: (term: string) => void }} [options]
 * @returns {string} Hydrated article HTML.
 */
function hydrateEditorialTipsHtml(html, glossary = loadEditorialGlossary(), options = {}) {
    if (typeof html !== 'string' || !html.includes('<editorial-tip')) {
        return html;
    }

    const { onMissingTerm } = options;

    return html.replace(EDITORIAL_TIP_OPEN_TAG_RE, (fullMatch, attrString) => {
        const attrs = parseTagAttributes(attrString);
        const rawTerm = typeof attrs.term === 'string' ? attrs.term.trim() : '';
        const hasExplicitText = typeof attrs.text === 'string' && attrs.text.trim().length > 0;

        if (!rawTerm || hasExplicitText) {
            return fullMatch;
        }

        const entry = glossary.get(normalizeGlossaryKey(rawTerm));
        if (!entry) {
            if (typeof onMissingTerm === 'function') {
                onMissingTerm(rawTerm);
            }
            return fullMatch;
        }

        const requestedKind = (attrs.kind || 'concept').trim().toLowerCase();
        const resolvedText =
            requestedKind === 'acronym'
                ? entry.acronym || entry.concept
                : entry.concept || entry.acronym;

        if (!resolvedText) {
            return fullMatch;
        }

        return `<editorial-tip${attrString} text="${escapeHtmlAttribute(resolvedText)}">`;
    });
}

/**
 * Extracts a deduplicated list of validated article slugs referenced via
 * `<editorial-tip article="slug">` in raw article HTML.
 *
 * @param {string} html - Raw article HTML.
 * @returns {string[]} Unique validated slugs.
 */
function extractEditorialTipArticleSlugs(html) {
    if (typeof html !== 'string' || !html.includes('<editorial-tip')) {
        return [];
    }

    const slugs = new Set();
    EDITORIAL_TIP_OPEN_TAG_RE.lastIndex = 0;
    let match = EDITORIAL_TIP_OPEN_TAG_RE.exec(html);

    while (match !== null) {
        const attrs = parseTagAttributes(match[1]);
        if (typeof attrs.article === 'string') {
            const parsed = slugSchema.safeParse(attrs.article.trim().toLowerCase());
            if (parsed.success) {
                slugs.add(parsed.data);
            }
        }
        match = EDITORIAL_TIP_OPEN_TAG_RE.exec(html);
    }

    return Array.from(slugs);
}

/**
 * Hydrates `<editorial-tip article="slug">` tags in raw article HTML by
 * injecting canonical link, title, category, and 16:9 cover attributes from
 * a batch-fetched `Map<slug, preview>`.
 *
 * @param {string} html - Raw article HTML.
 * @param {Map<string, { slug: string, title: string, cover_image?: string, category_slug: string, category_name: string }>} articlesBySlug
 * @param {{ onMissingArticle?: (slug: string) => void }} [options]
 * @returns {string} Hydrated article HTML.
 */
function hydrateEditorialTipArticlesHtml(html, articlesBySlug = new Map(), options = {}) {
    if (typeof html !== 'string' || !html.includes('<editorial-tip')) {
        return html;
    }

    const { onMissingArticle } = options;

    return html.replace(EDITORIAL_TIP_OPEN_TAG_RE, (fullMatch, attrString) => {
        const attrs = parseTagAttributes(attrString);
        const rawArticle = typeof attrs.article === 'string' ? attrs.article.trim() : '';
        if (!rawArticle) {
            return fullMatch;
        }

        const normalizedSlug = rawArticle.toLowerCase();
        const preview = articlesBySlug.get(normalizedSlug);
        if (!preview || !preview.title || !preview.category_slug) {
            if (typeof onMissingArticle === 'function') {
                onMissingArticle(rawArticle);
            }
            return fullMatch;
        }

        const href = buildArticlePath(preview.category_slug, preview.slug);
        const coverPath = preview.cover_image ? buildArticleCoverPath(preview.cover_image) : '';
        const injectedAttrs = [
            `data-article-href="${escapeHtmlAttribute(href)}"`,
            `data-article-title="${escapeHtmlAttribute(preview.title)}"`,
            preview.category_name
                ? `data-article-category="${escapeHtmlAttribute(preview.category_name)}"`
                : '',
            coverPath ? `data-article-cover="${escapeHtmlAttribute(coverPath)}"` : ''
        ]
            .filter(Boolean)
            .join(' ');

        return `<editorial-tip${attrString} ${injectedAttrs}>`;
    });
}

/**
 * Measures visible words and character counts of a glossary definition after
 * stripping allowed inline HTML tags (`<em>`, `<strong>`, `<code>`).
 *
 * @param {string} rawText - Glossary `acronym` or `concept` string.
 * @returns {{ words: number, charsWithSpaces: number, charsWithoutSpaces: number }}
 */
function measureGlossaryText(rawText) {
    if (typeof rawText !== 'string') {
        return { words: 0, charsWithSpaces: 0, charsWithoutSpaces: 0 };
    }
    const visible = rawText.replace(INLINE_FORMATTING_TAG_RE, '').replace(/\s+/g, ' ').trim();
    if (!visible) {
        return { words: 0, charsWithSpaces: 0, charsWithoutSpaces: 0 };
    }
    return {
        words: visible.split(' ').length,
        charsWithSpaces: visible.length,
        charsWithoutSpaces: visible.replace(/\s+/g, '').length
    };
}

/**
 * Validates a glossary entry text against `GLOSSARY_TEXT_LIMITS`.
 *
 * @param {string} rawText - Glossary `acronym` or `concept` string.
 * @returns {{ valid: boolean, metrics: { words: number, charsWithSpaces: number, charsWithoutSpaces: number }, violations: string[] }}
 */
function validateGlossaryEntryText(rawText) {
    const metrics = measureGlossaryText(rawText);
    const violations = [];

    if (metrics.words > GLOSSARY_TEXT_LIMITS.maxWords) {
        violations.push(`words ${metrics.words}/${GLOSSARY_TEXT_LIMITS.maxWords}`);
    }
    if (metrics.charsWithSpaces > GLOSSARY_TEXT_LIMITS.maxCharsWithSpaces) {
        violations.push(
            `charsWithSpaces ${metrics.charsWithSpaces}/${GLOSSARY_TEXT_LIMITS.maxCharsWithSpaces}`
        );
    }
    if (metrics.charsWithoutSpaces > GLOSSARY_TEXT_LIMITS.maxCharsWithoutSpaces) {
        violations.push(
            `charsWithoutSpaces ${metrics.charsWithoutSpaces}/${GLOSSARY_TEXT_LIMITS.maxCharsWithoutSpaces}`
        );
    }

    return { valid: violations.length === 0, metrics, violations };
}

module.exports = {
    GLOSSARY_PATH,
    GLOSSARY_TEXT_LIMITS,
    normalizeGlossaryKey,
    measureGlossaryText,
    validateGlossaryEntryText,
    buildGlossaryIndex,
    loadEditorialGlossary,
    hydrateEditorialTipsHtml,
    extractEditorialTipArticleSlugs,
    hydrateEditorialTipArticlesHtml
};
