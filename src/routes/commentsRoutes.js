/******************************************************************************
 * @fileoverview Comments Management API Routes (`/api/comments`)
 *
 * Exposes authenticated, verified-user endpoints for comment editing (`PATCH /:id`)
 * and deletion (`DELETE /:id`), guarded by edge rate limiting (`commentLimiter`),
 * `requireAuth`, `requireVerified`, declarative param/body validation, and
 * service-layer anti-IDOR / RBAC checks.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const commentsController = require('../controllers/commentsController');
const { requireAuth, requireVerified } = require('../middlewares/authorizeMiddleware');
const { commentLimiter } = require('../middlewares/rateLimiters');
const { validatePositiveIntParam, validateBody } = require('../middlewares/validateMiddleware');
const { commentSchema } = require('../utils/validators');

const validateCommentIdParam = validatePositiveIntParam('id', {
    messageEn: 'Invalid comment ID.',
    messagePt: 'ID de comentário inválido.'
});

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

router.patch(
    '/:id',
    commentLimiter,
    requireAuth,
    requireVerified,
    validateCommentIdParam,
    validateCommentBody,
    commentsController.updateComment
);
router.delete(
    '/:id',
    commentLimiter,
    requireAuth,
    requireVerified,
    validateCommentIdParam,
    commentsController.deleteComment
);

module.exports = router;
