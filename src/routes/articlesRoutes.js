/******************************************************************************
 * @fileoverview Articles API Routes (`/api/articles`)
 *
 * Mounts RBAC-protected article editorial endpoints and verified-user article
 * interaction endpoints (comments, reactions, and bookmarks) with declarative
 * Zod parameter and body validation at the route edge.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const articlesController = require('../controllers/articlesController');
const commentsController = require('../controllers/commentsController');
const { commentLimiter, articleEngagementLimiter } = require('../middlewares/rateLimiters');
const { requireAuth, requireVerified, requireRole } = require('../middlewares/authorizeMiddleware');
const { validateArticleSlugsParam, validateBody } = require('../middlewares/validateMiddleware');
const { articleReactionSchema, commentSchema } = require('../utils/validators');

const validateArticleSlugsJson = validateArticleSlugsParam({ mode: 'json' });

const validateCommentBody = validateBody(commentSchema, (issues) => {
    const isTooLong = issues.some((issue) => issue.code === 'too_big');
    return {
        messageEn: isTooLong
            ? 'Comment exceeds the maximum allowed length.'
            : 'Comments cannot be empty.',
        messagePt: isTooLong
            ? 'O comentário excede o limite máximo de caracteres permitido.'
            : 'Comentários não podem estar vazios.'
    };
});

const validateReactionBody = validateBody(articleReactionSchema, {
    messageEn: 'Invalid reaction type.',
    messagePt: 'Tipo de reação inválido.'
});

// Editorial article creation (reserved for admin, editor, and author roles)
router.post(
    '/',
    requireAuth,
    requireVerified,
    requireRole('admin', 'editor', 'author'),
    articlesController.createArticle
);

// Verified-user comment submission on published articles
router.post(
    '/:categorySlug/:articleSlug/comments',
    commentLimiter,
    requireAuth,
    requireVerified,
    validateArticleSlugsJson,
    validateCommentBody,
    commentsController.postComment
);

// Verified-user single reaction toggle/replace on published articles
router.put(
    '/:categorySlug/:articleSlug/reaction',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    validateArticleSlugsJson,
    validateReactionBody,
    articlesController.toggleReaction
);

// Verified-user idempotent article bookmarking (save / unsave)
router.put(
    '/:categorySlug/:articleSlug/save',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    validateArticleSlugsJson,
    articlesController.saveArticle
);
router.delete(
    '/:categorySlug/:articleSlug/save',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    validateArticleSlugsJson,
    articlesController.unsaveArticle
);

module.exports = router;
