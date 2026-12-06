/******************************************************************************
 * @fileoverview Comment Domain Service
 *
 * Encapsulates business rules for article comment submission:
 * - Ensures target articles exist and are published (`status = 'published'`)
 * - Enforces server-side anti-spam cooldown (`COMMENT_COOLDOWN_SECONDS = 120`)
 * - Structured as the single domain entry point ready for Phase 4.1/4.3 rules
 *   (progressive cooldown 2min -> 5min -> max 3, lexical blocklist, editing,
 *   moderation, and flagging)
 *****************************************************************************/

const articleModel = require('../models/articleModel');
const commentModel = require('../models/commentModel');

const COMMENT_COOLDOWN_SECONDS = 120;

/**
 * Checks whether a user is allowed to post a new comment on the specified
 * article according to the server-side cooldown window.
 *
 * @param {number} postId - Published article numeric ID.
 * @param {number} userId - Authenticated verified user ID.
 * @returns {Promise<{ allowed: boolean, remainingSeconds?: number }>}
 */
async function checkCommentCooldown(postId, userId) {
    const queryResult = await commentModel.getLastCommentTimeByUser(postId, userId);
    if (!Array.isArray(queryResult) || queryResult.length === 0) {
        return { allowed: true };
    }

    const elapsedSeconds = Number(queryResult[0].seconds_elapsed);
    if (Number.isFinite(elapsedSeconds) && elapsedSeconds < COMMENT_COOLDOWN_SECONDS) {
        const remainingSeconds = Math.max(1, COMMENT_COOLDOWN_SECONDS - elapsedSeconds);
        return { allowed: false, remainingSeconds };
    }

    return { allowed: true };
}

/**
 * Submits a new comment on a published article after verifying article
 * existence and enforcing the anti-spam cooldown window.
 *
 * @param {object} payload - Validated comment submission parameters.
 * @param {string} payload.categorySlug - Category URL slug.
 * @param {string} payload.articleSlug - Article URL slug.
 * @param {number} payload.userId - Authenticated verified user ID.
 * @param {string} payload.commentContent - Trimmed, length-validated comment content.
 * @returns {Promise<{ status: 'article_not_found' | 'cooldown' | 'created', remainingSeconds?: number, commentId?: number, postId?: number }>}
 */
async function submitComment({ categorySlug, articleSlug, userId, commentContent }) {
    const article = await articleModel.getArticleIdBySlugs(categorySlug, articleSlug);
    if (!article || !article.id) {
        return { status: 'article_not_found' };
    }

    const cooldown = await checkCommentCooldown(article.id, userId);
    if (!cooldown.allowed) {
        return {
            status: 'cooldown',
            remainingSeconds: cooldown.remainingSeconds,
            postId: article.id
        };
    }

    const commentId = await commentModel.createComment(article.id, userId, commentContent);
    return {
        status: 'created',
        commentId,
        postId: article.id
    };
}

module.exports = {
    COMMENT_COOLDOWN_SECONDS,
    checkCommentCooldown,
    submitComment
};
