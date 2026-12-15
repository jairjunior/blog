/******************************************************************************
 * @fileoverview Article Engagement Domain Service
 *
 * Encapsulates business rules for article reactions and bookmarks
 * (`docs/product/business-rules.md` Section 2):
 * - Single reaction per verified user per article across 7 official options
 *   (clicking the active reaction toggles it off; clicking another replaces it)
 * - Idempotent article bookmarking (`saved_articles`)
 * - Ensures target articles exist and are published (`status = 'published'`)
 *****************************************************************************/

const defaultArticleModel = require('../models/articleModel');
const defaultArticleEngagementModel = require('../models/articleEngagementModel');

const REACTION_CATALOG = Object.freeze([
    Object.freeze({ type: 'like', emoji: '👍', label: 'Curti' }),
    Object.freeze({ type: 'dislike', emoji: '👎', label: 'Não curti' }),
    Object.freeze({ type: 'love', emoji: '❤️', label: 'Amei' }),
    Object.freeze({ type: 'rocket', emoji: '🚀', label: 'Incrível' }),
    Object.freeze({ type: 'insightful', emoji: '💡', label: 'Esclarecedor' }),
    Object.freeze({ type: 'fire', emoji: '🔥', label: 'Em alta' }),
    Object.freeze({ type: 'mindblown', emoji: '🤯', label: 'Surpreendente' })
]);

/**
 * Creates an article engagement domain service with injectable persistence
 * adapters (SOLID DIP), defaulting to the MySQL models.
 *
 * @param {object} [deps]
 * @param {object} [deps.articleModel]
 * @param {object} [deps.articleEngagementModel]
 */
function createArticleEngagementService({
    articleModel = defaultArticleModel,
    articleEngagementModel = defaultArticleEngagementModel
} = {}) {
    /**
     * Loads the complete engagement state (reaction counts, user's active reaction,
     * and saved/bookmarked flag) for SSR rendering on an article page.
     *
     * @param {number} articleId - Published article numeric ID.
     * @param {number | null} [userId=null] - Verified user ID when logged in.
     * @returns {Promise<{ counts: Record<string, number>, totalReactions: number, userReaction: string | null, isSaved: boolean }>}
     */
    async function getArticleEngagementState(articleId, userId = null) {
        const [reactionSummary, isSaved] = await Promise.all([
            articleEngagementModel.getReactionSummary(articleId, userId),
            userId ? articleEngagementModel.isArticleSavedByUser(articleId, userId) : false
        ]);

        return {
            ...reactionSummary,
            isSaved: Boolean(isSaved)
        };
    }

    /**
     * Toggles or replaces a verified user's single reaction on a published article.
     * - No existing reaction -> inserts `reactionType` (`action: 'added'`)
     * - Same existing reaction -> deletes it (`action: 'removed'`)
     * - Different existing reaction -> updates to `reactionType` (`action: 'updated'`)
     *
     * @param {object} payload - Validated reaction request.
     * @param {string} payload.categorySlug - Category URL slug.
     * @param {string} payload.articleSlug - Article URL slug.
     * @param {number} payload.userId - Authenticated verified user ID.
     * @param {string} payload.reactionType - One of the 7 valid reaction types.
     */
    async function toggleArticleReaction({ categorySlug, articleSlug, userId, reactionType }) {
        const article = await articleModel.getArticleIdBySlugs(categorySlug, articleSlug);
        if (!article || !article.id) {
            return { status: 'article_not_found' };
        }

        const currentReaction = await articleEngagementModel.getUserReaction(article.id, userId);
        let action;

        if (currentReaction === reactionType) {
            await articleEngagementModel.deleteReaction(article.id, userId);
            action = 'removed';
        } else {
            await articleEngagementModel.upsertReaction(article.id, userId, reactionType);
            action = currentReaction ? 'updated' : 'added';
        }

        const summary = await articleEngagementModel.getReactionSummary(article.id, userId);

        return {
            status: 'ok',
            articleId: article.id,
            action,
            userReaction: summary.userReaction,
            counts: summary.counts,
            totalReactions: summary.totalReactions
        };
    }

    /**
     * Saves or removes an article from a verified user's bookmarks idempotently.
     *
     * @param {object} payload - Validated bookmark request.
     * @param {string} payload.categorySlug - Category URL slug.
     * @param {string} payload.articleSlug - Article URL slug.
     * @param {number} payload.userId - Authenticated verified user ID.
     * @param {boolean} payload.saved - Target saved state (`true` to save, `false` to remove).
     * @returns {Promise<{ status: 'article_not_found' } | { status: 'ok', articleId: number, saved: boolean }>}
     */
    async function setArticleSavedState({ categorySlug, articleSlug, userId, saved }) {
        const article = await articleModel.getArticleIdBySlugs(categorySlug, articleSlug);
        if (!article || !article.id) {
            return { status: 'article_not_found' };
        }

        if (saved) {
            await articleEngagementModel.saveArticle(article.id, userId);
        } else {
            await articleEngagementModel.unsaveArticle(article.id, userId);
        }

        return {
            status: 'ok',
            articleId: article.id,
            saved: Boolean(saved)
        };
    }

    return {
        getArticleEngagementState,
        toggleArticleReaction,
        setArticleSavedState
    };
}

const defaultEngagementService = createArticleEngagementService();

module.exports = {
    REACTION_CATALOG,
    REACTION_TYPES: defaultArticleEngagementModel.REACTION_TYPES,
    createArticleEngagementService,
    ...defaultEngagementService
};
