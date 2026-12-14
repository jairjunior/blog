/**
 * @fileoverview Shared CustomEvent contract for unidirectional synchronization
 * from global reader surfaces (e.g., `#accountActivityDrawer`) to the active
 * article reading page without coupling header modules to article DOM markup.
 */

export const ARTICLE_EVENTS = Object.freeze({
    BOOKMARK_CHANGED: 'article:bookmark-changed',
    REACTION_CHANGED: 'article:reaction-changed',
    COMMENT_DELETED: 'article:comment-deleted'
});

/**
 * Dispatches a typed article synchronization event on `document`.
 *
 * @param {string} eventName - One of `ARTICLE_EVENTS`.
 * @param {Record<string, unknown>} detail - Event payload including `categorySlug` and `articleSlug`.
 */
export function dispatchArticleEvent(eventName, detail) {
    document.dispatchEvent(new CustomEvent(eventName, { detail }));
}

/**
 * Checks whether an article synchronization event payload targets the currently
 * open article page.
 *
 * @param {Record<string, unknown> | null | undefined} detail - `CustomEvent.detail` payload.
 * @param {string} categorySlug - Active article category slug.
 * @param {string} articleSlug - Active article slug.
 * @returns {boolean}
 */
export function matchesArticleSlugs(detail, categorySlug, articleSlug) {
    return Boolean(
        categorySlug &&
        articleSlug &&
        detail &&
        detail.categorySlug === categorySlug &&
        detail.articleSlug === articleSlug
    );
}
