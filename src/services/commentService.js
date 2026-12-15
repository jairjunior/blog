/******************************************************************************
 * @fileoverview Comment Domain Service
 *
 * Encapsulates business rules for article comment submission (`docs/product/business-rules.md`):
 * - Pre-publication lexical blocklist filtering (before DB access or quota consumption)
 * - Ensures target articles exist and are published (`status = 'published'`)
 * - Enforces progressive cooldown (`2 min` after 1st comment, `5 min` after 2nd)
 *   and hard cap of `3` comments per user per article
 * - Dispatches best-effort admin email notifications (non-blocking on SMTP failure,
 *   structured as the single notification hook for the future Wave 2 Admin Panel)
 *****************************************************************************/

const env = require('../config/env');
const defaultArticleModel = require('../models/articleModel');
const defaultCommentModel = require('../models/commentModel');
const defaultEmailService = require('./emailService');
const defaultLexicalFilter = require('../utils/lexicalFilter');
const { renderSafeCommentMarkdown, formatCommentDatePt } = require('../utils/commentMarkdown');

const MAX_COMMENTS_PER_USER_PER_ARTICLE = 3;
const FIRST_COOLDOWN_SECONDS = 120; // 2 minutes after 1st comment
const SECOND_COOLDOWN_SECONDS = 300; // 5 minutes after 2nd comment

const PROGRESSIVE_COOLDOWN_SECONDS = Object.freeze({
    1: FIRST_COOLDOWN_SECONDS,
    2: SECOND_COOLDOWN_SECONDS
});

/**
 * Builds the canonical public URL for an article strictly from `env.appUrl`
 * (preventing Host Header Injection, CWE-640).
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @returns {string} Absolute article URL.
 */
function buildArticleUrl(categorySlug, articleSlug) {
    return `${env.appUrl}/artigos/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}`;
}

/**
 * Creates a comment domain service with injectable persistence, notification,
 * and lexical-filtering adapters (SOLID DIP), defaulting to production modules.
 *
 * @param {object} [deps]
 * @param {object} [deps.articleModel]
 * @param {object} [deps.commentModel]
 * @param {object} [deps.emailService]
 * @param {object} [deps.lexicalFilter]
 */
function createCommentService({
    articleModel = defaultArticleModel,
    commentModel = defaultCommentModel,
    emailService = defaultEmailService,
    lexicalFilter = defaultLexicalFilter
} = {}) {
    /**
     * Dispatches an admin notification for a newly published comment.
     * Designed as a best-effort, non-blocking hook (SMTP failures are returned to
     * the caller for logging without failing the user's `201 Created` response) and
     * as the future integration point for Wave 2 admin panel notifications.
     */
    async function notifyNewComment({
        articleTitle,
        categorySlug,
        articleSlug,
        authorName,
        authorEmail,
        commentContent,
        commentId
    }) {
        if (!env.email.adminNotification) {
            return { sent: false };
        }

        try {
            await emailService.sendNewCommentNotificationEmail({
                articleTitle: articleTitle || articleSlug,
                articleUrl: buildArticleUrl(categorySlug, articleSlug),
                authorName,
                authorEmail,
                commentContent,
                commentId
            });
            return { sent: true };
        } catch (error) {
            return { sent: false, error };
        }
    }

    /**
     * Evaluates whether a user is allowed to post a new comment on the specified
     * article according to the progressive cooldown and per-article cap:
     * - 0 comments: allowed immediately
     * - 1 comment: must wait 120 seconds (2 min)
     * - 2 comments: must wait 300 seconds (5 min)
     * - 3+ comments: permanently blocked on this article (`limit_reached`)
     *
     * @param {number} articleId - Published article numeric ID.
     * @param {number} userId - Authenticated verified user ID.
     * @returns {Promise<
     *   | { allowed: true }
     *   | { allowed: false, reason: 'limit_reached', maxComments: number }
     *   | { allowed: false, reason: 'cooldown', remainingSeconds: number, requiredSeconds: number }
     * >}
     */
    async function checkCommentCooldown(articleId, userId) {
        const activity = await commentModel.getUserCommentActivityOnArticle(articleId, userId);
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
     * compliance, article existence, progressive cooldown, and per-article cap,
     * then dispatches a best-effort admin notification email.
     *
     * @param {object} payload - Validated comment submission parameters.
     * @param {string} payload.categorySlug - Category URL slug.
     * @param {string} payload.articleSlug - Article URL slug.
     * @param {number} payload.userId - Authenticated verified user ID.
     * @param {string} [payload.authorName] - Comment author's display name.
     * @param {string} [payload.authorEmail] - Comment author's email address.
     * @param {string} payload.commentContent - Trimmed, length-validated comment content.
     * @returns {Promise<
     *   | { status: 'blocked_lexical' }
     *   | { status: 'article_not_found' }
     *   | { status: 'limit_reached', maxComments: number, articleId: number }
     *   | { status: 'cooldown', remainingSeconds: number, requiredSeconds: number, articleId: number }
     *   | { status: 'created', commentId: number, articleId: number, notificationFailed: boolean, notificationError: Error | null }
     * >}
     */
    async function submitComment({
        categorySlug,
        articleSlug,
        userId,
        authorName,
        authorEmail,
        commentContent
    }) {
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
                    articleId: article.id
                };
            }

            return {
                status: 'cooldown',
                remainingSeconds: policy.remainingSeconds,
                requiredSeconds: policy.requiredSeconds,
                articleId: article.id
            };
        }

        const commentId = await commentModel.createComment(article.id, userId, commentContent);

        const notifyResult = await notifyNewComment({
            articleTitle: article.title,
            categorySlug,
            articleSlug,
            authorName,
            authorEmail,
            commentContent,
            commentId
        });

        return {
            status: 'created',
            commentId,
            articleId: article.id,
            notificationFailed: Boolean(notifyResult.error),
            notificationError: notifyResult.error || null
        };
    }

    /**
     * Edits an existing comment's content after enforcing lexical filtering and
     * strict author ownership (anti-IDOR, CWE-639). Even admins cannot rewrite
     * another user's comment text. Does not send email notifications (reserved for
     * future Wave 2 admin panel notifications).
     *
     * @param {object} payload - Edit request parameters.
     * @param {number} payload.commentId - Target comment numeric ID.
     * @param {number} payload.userId - Authenticated verified user ID.
     * @param {string} payload.commentContent - Trimmed, length-validated new content.
     * @returns {Promise<
     *   | { status: 'blocked_lexical' }
     *   | { status: 'not_found' }
     *   | { status: 'forbidden', articleId: number, ownerId: number | null }
     *   | { status: 'updated', commentId: number, articleId: number }
     * >}
     */
    async function editComment({ commentId, userId, commentContent }) {
        if (lexicalFilter.containsBlockedTerms(commentContent)) {
            return { status: 'blocked_lexical' };
        }

        const existing = await commentModel.getCommentById(commentId);
        if (!existing) {
            return { status: 'not_found' };
        }

        const isOwner = existing.user_id !== null && Number(existing.user_id) === Number(userId);
        if (!isOwner) {
            return {
                status: 'forbidden',
                articleId: existing.article_id,
                ownerId: existing.user_id
            };
        }

        await commentModel.updateCommentContent(commentId, commentContent);

        // Future hook (Wave 2): record edit notification in Admin Panel (no email sent)
        return {
            status: 'updated',
            commentId,
            articleId: existing.article_id
        };
    }

    /**
     * Permanently deletes an existing comment if the caller is either the comment
     * author or an `admin` (anti-IDOR / RBAC, CWE-639 / CWE-862). Does not send
     * email notifications (reserved for future Wave 2 admin panel notifications).
     *
     * @param {object} payload - Deletion request parameters.
     * @param {number} payload.commentId - Target comment numeric ID.
     * @param {number} payload.userId - Authenticated verified user ID.
     * @param {string} payload.userRole - Authenticated user role (`admin`, `reader`, etc.).
     * @returns {Promise<
     *   | { status: 'not_found' }
     *   | { status: 'forbidden', articleId: number, ownerId: number | null }
     *   | { status: 'deleted', commentId: number, articleId: number, deletedByAdmin: boolean }
     * >}
     */
    async function deleteComment({ commentId, userId, userRole }) {
        const existing = await commentModel.getCommentById(commentId);
        if (!existing) {
            return { status: 'not_found' };
        }

        const isOwner = existing.user_id !== null && Number(existing.user_id) === Number(userId);
        const isAdmin = userRole === 'admin';
        if (!isOwner && !isAdmin) {
            return {
                status: 'forbidden',
                articleId: existing.article_id,
                ownerId: existing.user_id
            };
        }

        await commentModel.deleteCommentById(commentId);

        // Future hook (Wave 2): record deletion notification in Admin Panel (no email sent)
        return {
            status: 'deleted',
            commentId,
            articleId: existing.article_id,
            deletedByAdmin: isAdmin && !isOwner
        };
    }

    /**
     * Retrieves published comments for an article and hydrates SSR view-model
     * fields (sanitized Markdown, localized date metadata, `is_edited` badge flag,
     * and author/admin permission flags with null-owner safety for LGPD records).
     *
     * @param {number} articleId - Published article numeric ID.
     * @param {object | null} [currentUser=null] - Authenticated session user or null.
     * @returns {Promise<object[]>} Hydrated comment view-model records.
     */
    async function getArticleCommentsForView(articleId, currentUser = null) {
        const isVerifiedUser = Boolean(currentUser && currentUser.isVerified === true);
        const isAdmin = isVerifiedUser && currentUser.role === 'admin';
        const rawComments = await commentModel.getComments(articleId);

        return rawComments.map((comment) => {
            const createdInfo = formatCommentDatePt(comment.created_at);
            const updatedInfo = comment.updated_at ? formatCommentDatePt(comment.updated_at) : null;

            const createdMs = new Date(comment.created_at).getTime();
            const updatedMs = comment.updated_at ? new Date(comment.updated_at).getTime() : NaN;
            const isEdited =
                Number.isFinite(createdMs) &&
                Number.isFinite(updatedMs) &&
                updatedMs - createdMs >= 1000;

            const isAuthor =
                isVerifiedUser &&
                comment.user_id !== null &&
                Number(currentUser.id) === Number(comment.user_id);

            return {
                ...comment,
                formatted_content: renderSafeCommentMarkdown(comment.content),
                created_at_formatted: createdInfo.formatted,
                created_at_full: createdInfo.full,
                created_at_iso: createdInfo.iso,
                is_edited: isEdited,
                updated_at_formatted: isEdited && updatedInfo ? updatedInfo.formatted : '',
                updated_at_full: isEdited && updatedInfo ? updatedInfo.full : '',
                updated_at_iso: isEdited && updatedInfo ? updatedInfo.iso : '',
                can_edit: isAuthor,
                can_delete: isAuthor || isAdmin
            };
        });
    }

    return {
        notifyNewComment,
        checkCommentCooldown,
        getArticleCommentsForView,
        submitComment,
        editComment,
        deleteComment
    };
}

const defaultCommentService = createCommentService();

module.exports = {
    MAX_COMMENTS_PER_USER_PER_ARTICLE,
    FIRST_COOLDOWN_SECONDS,
    SECOND_COOLDOWN_SECONDS,
    PROGRESSIVE_COOLDOWN_SECONDS,
    buildArticleUrl,
    createCommentService,
    ...defaultCommentService
};
