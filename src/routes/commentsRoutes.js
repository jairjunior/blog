/******************************************************************************
 * @fileoverview Comments Management API Routes (`/api/comments`)
 *
 * Exposes authenticated, verified-user endpoints for comment editing (`PATCH /:id`)
 * and deletion (`DELETE /:id`), guarded by edge rate limiting (`commentLimiter`),
 * `requireAuth`, `requireVerified`, and service-layer anti-IDOR / RBAC checks.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const commentsController = require('../controllers/commentsController');
const { requireAuth, requireVerified } = require('../middlewares/authorizeMiddleware');
const { commentLimiter } = require('../middlewares/rateLimiters');

router.patch(
    '/:id',
    commentLimiter,
    requireAuth,
    requireVerified,
    commentsController.updateComment
);
router.delete(
    '/:id',
    commentLimiter,
    requireAuth,
    requireVerified,
    commentsController.deleteComment
);

module.exports = router;
