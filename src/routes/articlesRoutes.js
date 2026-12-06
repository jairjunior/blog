/******************************************************************************
 * @fileoverview Articles API Routes (`/api/articles`)
 *
 * Mounts RBAC-protected article editorial endpoints and verified-user article
 * comment submission (`POST /api/articles/:categorySlug/:articleSlug/comments`).
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const articlesController = require('../controllers/articlesController');
const commentsController = require('../controllers/commentsController');
const { commentLimiter } = require('../middlewares/rateLimiters');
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

module.exports = router;
