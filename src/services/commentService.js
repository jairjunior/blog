/******************************************************************************
 * @fileoverview Comment Domain Service
 *
 * Encapsulates business rules for article comment submission (`docs/business-rules.md`):
 * - Pre-publication lexical blocklist filtering (before DB access or quota consumption)
 * - Ensures target articles exist and are published (`status = 'published'`)
 * - Enforces progressive cooldown (`2 min` after 1st comment, `5 min` after 2nd)
 *   and hard cap of `3` comments per user per article
 *****************************************************************************/

const articleModel = require('../models/articleModel');
const commentModel = require('../models/commentModel');
const lexicalFilter = require('../utils/lexicalFilter');

const MAX_COMMENTS_PER_USER_PER_ARTICLE = 3;
const FIRST_COOLDOWN_SECONDS = 120; // 2 minutes after 1st comment
const SECOND_COOLDOWN_SECONDS = 300; // 5 minutes after 2nd comment

const PROGRESSIVE_COOLDOWN_SECONDS = Object.freeze({
    1: FIRST_COOLDOWN_SECONDS,
    2: SECOND_COOLDOWN_SECONDS
});

/**
 * Evaluates whether a user is allowed to post a new comment on the specified
 * article according to the progressive cooldown and per-article cap:
 * - 0 comments: allowed immediately
 * - 1 comment: must wait 120 seconds (2 min)
 * - 2 comments: must wait 300 seconds (5 min)
 * - 3+ comments: permanently blocked on this article (`limit_reached`)
 *
 * @param {number} postId - Published article numeric ID.
 * @param {number} userId - Authenticated verified user ID.
 * @returns {Promise<
 *   | { allowed: true }
 *   | { allowed: false, reason: 'limit_reached', maxComments: number }
 *   | { allowed: false, reason: 'cooldown', remainingSeconds: number, requiredSeconds: number }
 * >}
 */
async function checkCommentCooldown(postId, userId) {
    const activity = await commentModel.getUserCommentActivityOnPost(postId, userId);
    const commentCount = Number(activity?.commentCount) || 0;

    if (commentCount >= MAX_COMMENTS_PER_USER_PER_ARTICLE) {
        return {
            allowed: false,
            reason: 'limit_reached',
            maxComments: MAX_COMMENTS_PER_USER_PER_ARTICLE
        };
    }

    if (commentCount > 0) {
        const requiredSeconds =
            PROGRESSIVE_COOLDOWN_SECONDS[commentCount] || SECOND_COOLDOWN_SECONDS;
        const elapsedSeconds = activity?.secondsElapsed;

        if (
            typeof elapsedSeconds === 'number' &&
            Number.isFinite(elapsedSeconds) &&
            elapsedSeconds < requiredSeconds
        ) {
            const remainingSeconds = Math.max(1, requiredSeconds - elapsedSeconds);
            return {
                allowed: false,
                reason: 'cooldown',
                remainingSeconds,
                requiredSeconds
            };
        }
    }

    return { allowed: true };
}

/**
 * Submits a new comment on a published article after verifying lexical
 * compliance, article existence, progressive cooldown, and per-article cap.
 *
 * @param {object} payload - Validated comment submission parameters.
 * @param {string} payload.categorySlug - Category URL slug.
 * @param {string} payload.articleSlug - Article URL slug.
 * @param {number} payload.userId - Authenticated verified user ID.
 * @param {string} payload.commentContent - Trimmed, length-validated comment content.
 * @returns {Promise<
 *   | { status: 'blocked_lexical' }
 *   | { status: 'article_not_found' }
 *   | { status: 'limit_reached', maxComments: number, postId: number }
 *   | { status: 'cooldown', remainingSeconds: number, requiredSeconds: number, postId: number }
 *   | { status: 'created', commentId: number, postId: number }
 * >}
 */
async function submitComment({ categorySlug, articleSlug, userId, commentContent }) {
    // Run lexical filter before touching the database or counting against quotas
    if (lexicalFilter.containsBlockedTerms(commentContent)) {
        return { status: 'blocked_lexical' };
    }

    const article = await articleModel.getArticleIdBySlugs(categorySlug, articleSlug);
    if (!article || !article.id) {
        return { status: 'article_not_found' };
    }

    const policy = await checkCommentCooldown(article.id, userId);
    if (!policy.allowed) {
        if (policy.reason === 'limit_reached') {
            return {
                status: 'limit_reached',
                maxComments: policy.maxComments,
                postId: article.id
            };
        }

        return {
            status: 'cooldown',
            remainingSeconds: policy.remainingSeconds,
            requiredSeconds: policy.requiredSeconds,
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
    MAX_COMMENTS_PER_USER_PER_ARTICLE,
    FIRST_COOLDOWN_SECONDS,
    SECOND_COOLDOWN_SECONDS,
    PROGRESSIVE_COOLDOWN_SECONDS,
    checkCommentCooldown,
    submitComment
};
