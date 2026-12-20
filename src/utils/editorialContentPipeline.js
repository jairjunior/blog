/******************************************************************************
 * @fileoverview Editorial Article Content SSR Hydration Pipeline
 *
 * Orchestrates all server-side editorial HTML transformations in a single
 * deterministic pipeline so `articleDiscoveryService` stays focused on
 * discovery/persistence orchestration rather than tag-level transforms:
 *   1. Glossary & tip kind hydration (`<editorial-tip term="..." kind="...">`)
 *   2. Cross-article preview card hydration (`<editorial-tip article="slug">`)
 *   3. Technical reading-time estimation (before inline SVG injection so
 *      vector markup never skews word counts)
 *   4. Theme-adaptive inline SVG hydration (`<img data-inline-svg>`)
 *****************************************************************************/

const { estimateReadingMinutes } = require('./readingTime');
const {
    loadEditorialGlossary,
    hydrateEditorialTipsHtml,
    extractEditorialTipArticleSlugs,
    hydrateEditorialTipArticlesHtml
} = require('./editorialGlossary');
const { hydrateEditorialInlineSvgs } = require('./editorialInlineSvg');
const { hydrateCodeIdeHtml } = require('../components/code-ide');
const { printConsoleWarning } = require('./logger');

/**
 * Runs the full editorial SSR pipeline over raw article HTML, returning the
 * hydrated HTML string and the calculated technical reading time in minutes.
 *
 * @param {string} rawHtml - Raw article HTML content.
 * @param {{
 *   articleSlug: string,
 *   isProduction: boolean,
 *   fetchArticlePreviewsBySlugs?: (slugs: string[]) => Promise<Map<string, object>>
 * }} context
 * @returns {Promise<{ content: string, readingMinutes: number | null }>}
 */
async function hydrateEditorialArticleContent(
    rawHtml,
    {
        articleSlug,
        isProduction,
        fetchArticlePreviewsBySlugs,
        authState = 'guest',
        loginUrl = '/login',
        verifyUrl = '/informacoes-para-verificar-conta'
    }
) {
    if (typeof rawHtml !== 'string') {
        return { content: rawHtml, readingMinutes: null };
    }

    const warnInDev = !isProduction
        ? (eventCode, message) => printConsoleWarning(eventCode, message)
        : null;

    let hydratedContent = hydrateEditorialTipsHtml(rawHtml, loadEditorialGlossary(), {
        onMissingTerm: warnInDev
            ? (missingTerm) =>
                  warnInDev(
                      'EDITORIAL_WARN_GLOSSARY_TERM_NOT_FOUND',
                      `Unknown <editorial-tip term="${missingTerm}"> in article "${articleSlug}".`
                  )
            : undefined,
        onInvalidKind: warnInDev
            ? (invalidKind) =>
                  warnInDev(
                      'EDITORIAL_WARN_TIP_INVALID_KIND',
                      `Invalid <editorial-tip kind="${invalidKind}"> in article "${articleSlug}". Allowed: concept, acronym, explanation, author-note, sarcasm.`
                  )
            : undefined
    });

    const referencedSlugs = extractEditorialTipArticleSlugs(hydratedContent);
    if (referencedSlugs.length > 0) {
        const previewsBySlug =
            typeof fetchArticlePreviewsBySlugs === 'function'
                ? await fetchArticlePreviewsBySlugs(referencedSlugs).catch(() => new Map())
                : new Map();
        hydratedContent = hydrateEditorialTipArticlesHtml(hydratedContent, previewsBySlug, {
            onMissingArticle: warnInDev
                ? (missingSlug) =>
                      warnInDev(
                          'EDITORIAL_WARN_ARTICLE_TIP_NOT_FOUND',
                          `Unknown or unpublished <editorial-tip article="${missingSlug}"> in article "${articleSlug}".`
                      )
                : undefined
        });
    }

    // Estimate reading time before inlining SVGs so vector markup never affects word count
    const readingMinutes = estimateReadingMinutes(hydratedContent);

    hydratedContent = hydrateEditorialInlineSvgs(hydratedContent, {
        onMissingSvg: warnInDev
            ? (missingSrc) =>
                  warnInDev(
                      'EDITORIAL_WARN_INLINE_SVG_NOT_FOUND',
                      `Could not inline <img data-inline-svg src="${missingSrc}"> in article "${articleSlug}".`
                  )
            : undefined
    });

    hydratedContent = hydrateCodeIdeHtml(hydratedContent, {
        authState,
        loginUrl,
        verifyUrl
    });

    return { content: hydratedContent, readingMinutes };
}

module.exports = {
    hydrateEditorialArticleContent
};
