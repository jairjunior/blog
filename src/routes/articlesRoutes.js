/******************************************************************************
 * @fileoverview Articles API Routes (`/api/articles`)
 *
 * Mounts RBAC-protected article editorial endpoints and verified-user article
 * interaction endpoints (comments, reactions, and bookmarks).
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const articlesController = require('../controllers/articlesController');
const commentsController = require('../controllers/commentsController');
const { commentLimiter, articleEngagementLimiter } = require('../middlewares/rateLimiters');
const { requireAuth, requireVerified, requireRole } = require('../middlewares/authorizeMiddleware');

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
    commentsController.postComment
);

// Verified-user single reaction toggle/replace on published articles
router.put(
    '/:categorySlug/:articleSlug/reaction',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    articlesController.toggleReaction
);

// Verified-user idempotent article bookmarking (save / unsave)
router.put(
    '/:categorySlug/:articleSlug/save',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    articlesController.saveArticle
);
router.delete(
    '/:categorySlug/:articleSlug/save',
    articleEngagementLimiter,
    requireAuth,
    requireVerified,
    articlesController.unsaveArticle
);

module.exports = router;
