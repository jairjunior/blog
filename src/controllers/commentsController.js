/******************************************************************************
 * @fileoverview Comments HTTP Controller
 *
 * Thin HTTP adapter for comment submission (`POST /api/articles/:categorySlug/:articleSlug/comments`):
 * - Relies on route-level `commentLimiter`, `requireAuth`, and `requireVerified`
 * - Validates slugs (`slugSchema`) and body (`commentSchema`) via Zod
 * - Delegates published-post lookup, cooldown, and persistence to `commentService`
 * - Emits structured audit, block, and error logs with forensic `req` context
 *****************************************************************************/

const commentService = require('../services/commentService');
const { slugSchema, commentSchema } = require('../utils/validators');
const { printConsoleError, printRateLimitBlock, printSecurityAudit } = require('../utils/logger');

/**
 * Handles `POST /api/articles/:categorySlug/:articleSlug/comments`.
 * Creates a comment on a published article for an authenticated, verified user.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function postComment(req, res) {
    const parsedCategory = slugSchema.safeParse(req.params.categorySlug);
    const parsedArticle = slugSchema.safeParse(req.params.articleSlug);
    if (!parsedCategory.success || !parsedArticle.success) {
        return res.status(404).json({
            success: false,
            messageEn: 'Post not found.',
            messagePt: 'Post não encontrado.'
        });
    }

    const parsedBody = commentSchema.safeParse(req.body);
    if (!parsedBody.success) {
        const isTooLong = parsedBody.error.issues.some((issue) => issue.code === 'too_big');
        return res.status(400).json({
            success: false,
            messageEn: isTooLong
                ? 'Comment exceeds the maximum allowed length.'
                : 'Comments cannot be empty.',
            messagePt: isTooLong
                ? 'O comentário excede o limite máximo de caracteres permitido.'
                : 'Comentários não podem estar vazios.'
        });
    }

    try {
        const userId = res.locals.currentUser.id;
        const result = await commentService.submitComment({
            categorySlug: parsedCategory.data,
            articleSlug: parsedArticle.data,
            userId,
            commentContent: parsedBody.data.commentContent
        });

        if (result.status === 'article_not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'Post not found.',
                messagePt: 'Post não encontrado.'
            });
        }

        if (result.status === 'cooldown') {
            printRateLimitBlock(
                'COMMENTS_BLOCK_COOLDOWN',
                `Comment cooldown active for user ID: [${userId}] on post ID: [${result.postId}]. Remaining: ${result.remainingSeconds}s`,
                req
            );
            return res.status(429).json({
                success: false,
                messageEn: `Wait ${result.remainingSeconds} seconds to comment again.`,
                messagePt: `Aguarde ${result.remainingSeconds} segundos para comentar novamente.`
            });
        }

        printSecurityAudit(
            'COMMENTS_AUDIT_CREATED',
            `Comment ID: [${result.commentId}] created by user ID: [${userId}] on post ID: [${result.postId}]`,
            req
        );

        return res.status(201).json({
            success: true,
            commentId: result.commentId,
            messageEn: 'Comment successfully added.',
            messagePt: 'Comentário adicionado com sucesso.'
        });
    } catch (error) {
        printConsoleError('COMMENTS_ERROR_CREATE', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro no servidor. Entre em contato com o administrador.'
        });
    }
}

module.exports = {
    postComment
};
