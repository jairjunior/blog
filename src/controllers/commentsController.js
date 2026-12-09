/******************************************************************************
 * @fileoverview Comments HTTP Controller
 *
 * Thin HTTP adapter for comment submission (`POST /api/articles/:categorySlug/:articleSlug/comments`),
 * author inline editing (`PATCH /api/comments/:id`), and author/admin deletion
 * (`DELETE /api/comments/:id`):
 * - Relies on route-level `commentLimiter`, `requireAuth`, `requireVerified`,
 *   and Zod param/body validation middlewares (`req.validatedSlugs`,
 *   `req.validatedParamId`, `req.validatedBody`)
 * - Delegates lexical filtering, published-article lookup, progressive cooldown,
 *   per-article cap (`3`), anti-IDOR/RBAC, and persistence to `commentService`
 * - Emits structured audit, warn, block, and error logs with forensic `req` context
 *****************************************************************************/

const commentService = require('../services/commentService');
const { ARTICLE_NOT_FOUND_JSON } = require('../middlewares/validateMiddleware');
const { formatRemainingDuration } = require('../utils/formatters');
const { sendSuccess, sendError, sendServerError } = require('../utils/httpResponses');
const {
    printConsoleError,
    printConsoleWarning,
    printRateLimitBlock,
    printSecurityAudit
} = require('../utils/logger');

const LEXICAL_BLOCKED_PAYLOAD = Object.freeze({
    code: 'LEXICAL_FILTER_BLOCKED',
    messageEn:
        'Your comment contains terms that violate our community guidelines. Please revise it and try again.',
    messagePt:
        'Seu comentário contém termos não permitidos pelas diretrizes da comunidade. Revise o texto e tente novamente.'
});

const COMMENT_SERVER_ERROR = Object.freeze({
    messageEn: 'Internal server error. Contact the administrator.',
    messagePt: 'Erro no servidor. Entre em contato com o administrador.'
});

/**
 * Logs a lexical blocklist rejection and sends HTTP 400 `LEXICAL_FILTER_BLOCKED`.
 */
function sendLexicalBlocked(req, res, logMessage) {
    printConsoleWarning('COMMENTS_WARN_BLOCKLIST_REJECTED', logMessage, req);
    return sendError(res, 400, LEXICAL_BLOCKED_PAYLOAD);
}

/**
 * Handles shared `not_found` (404) and `forbidden` (403 + IDOR warning log)
 * outcomes for comment edit/delete operations.
 *
 * @returns {import('express').Response | null} Response if handled, or null.
 */
function handleMissingOrForbidden(req, res, { result, actorId, commentId, verbEn, verbPt }) {
    if (result.status === 'not_found') {
        return sendError(res, 404, {
            messageEn: 'Comment not found.',
            messagePt: 'Comentário não encontrado.'
        });
    }

    if (result.status === 'forbidden') {
        printConsoleWarning(
            'USERS_WARN_IDOR_ATTEMPT',
            `User ID: [${actorId}] attempted to ${verbEn} comment ID: [${commentId}] owned by user ID: [${result.ownerId}]`,
            req
        );
        return sendError(res, 403, {
            messageEn: `You do not have permission to ${verbEn} this comment.`,
            messagePt: `Você não tem permissão para ${verbPt} este comentário.`
        });
    }

    return null;
}

/**
 * Handles `POST /api/articles/:categorySlug/:articleSlug/comments`.
 * Creates a comment on a published article for an authenticated, verified user.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function postComment(req, res) {
    const { categorySlug, articleSlug } = req.validatedSlugs;
    const { commentContent } = req.validatedBody;

    try {
        const currentUser = res.locals.currentUser;
        const userId = currentUser.id;
        const authorName =
            [currentUser.firstName, currentUser.lastName].filter(Boolean).join(' ').trim() ||
            'Leitor(a)';
        const authorEmail = currentUser.email || '';

        const result = await commentService.submitComment({
            categorySlug,
            articleSlug,
            userId,
            authorName,
            authorEmail,
            commentContent
        });

        if (result.status === 'blocked_lexical') {
            return sendLexicalBlocked(
                req,
                res,
                `Comment rejected by lexical filter for user ID: [${userId}] on [${categorySlug}/${articleSlug}]`
            );
        }

        if (result.status === 'article_not_found') {
            return sendError(res, 404, ARTICLE_NOT_FOUND_JSON);
        }

        if (result.status === 'limit_reached') {
            printRateLimitBlock(
                'COMMENTS_BLOCK_LIMIT_REACHED',
                `Per-article comment cap (${result.maxComments}) reached by user ID: [${userId}] on article ID: [${result.articleId}]`,
                req
            );
            return sendError(res, 429, {
                code: 'COMMENT_LIMIT_REACHED',
                messageEn: `You have reached the maximum limit of ${result.maxComments} comments on this article.`,
                messagePt: `Você atingiu o limite máximo de ${result.maxComments} comentários neste artigo.`
            });
        }

        if (result.status === 'cooldown') {
            const wait = formatRemainingDuration(result.remainingSeconds);
            printRateLimitBlock(
                'COMMENTS_BLOCK_COOLDOWN',
                `Comment cooldown active for user ID: [${userId}] on article ID: [${result.articleId}]. Remaining: ${result.remainingSeconds}s`,
                req
            );
            res.set('Retry-After', String(result.remainingSeconds));
            return sendError(res, 429, {
                code: 'COMMENT_COOLDOWN',
                remainingSeconds: result.remainingSeconds,
                messageEn: `Wait ${wait.en} to comment again on this article.`,
                messagePt: `Aguarde ${wait.pt} para comentar novamente neste artigo.`
            });
        }

        if (result.notificationFailed && result.notificationError) {
            printConsoleError('COMMENTS_ERROR_NOTIFY_EMAIL', result.notificationError, req);
        }

        printSecurityAudit(
            'COMMENTS_AUDIT_CREATED',
            `Comment ID: [${result.commentId}] created by user ID: [${userId}] on article ID: [${result.articleId}]`,
            req
        );

        return sendSuccess(res, 201, {
            commentId: result.commentId,
            messageEn: 'Comment successfully added.',
            messagePt: 'Comentário adicionado com sucesso.'
        });
    } catch (error) {
        return sendServerError(req, res, 'COMMENTS_ERROR_CREATE', error, COMMENT_SERVER_ERROR);
    }
}

/**
 * Handles `PATCH /api/comments/:id`.
 * Allows the verified author of a comment to update its content after passing
 * Zod validation and lexical moderation (anti-IDOR, CWE-639).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function updateComment(req, res) {
    const commentId = req.validatedParamId;
    const { commentContent } = req.validatedBody;

    try {
        const userId = res.locals.currentUser.id;
        const result = await commentService.editComment({
            commentId,
            userId,
            commentContent
        });

        if (result.status === 'blocked_lexical') {
            return sendLexicalBlocked(
                req,
                res,
                `Comment edit rejected by lexical filter for user ID: [${userId}] on comment ID: [${commentId}]`
            );
        }

        const handled = handleMissingOrForbidden(req, res, {
            result,
            actorId: userId,
            commentId,
            verbEn: 'edit',
            verbPt: 'editar'
        });
        if (handled) return handled;

        printSecurityAudit(
            'COMMENTS_AUDIT_EDITED',
            `Comment ID: [${result.commentId}] edited by author user ID: [${userId}] on article ID: [${result.articleId}]`,
            req
        );

        return sendSuccess(res, 200, {
            commentId: result.commentId,
            messageEn: 'Comment updated successfully.',
            messagePt: 'Comentário atualizado com sucesso.'
        });
    } catch (error) {
        return sendServerError(req, res, 'COMMENTS_ERROR_EDIT', error, COMMENT_SERVER_ERROR);
    }
}

/**
 * Handles `DELETE /api/comments/:id`.
 * Allows the verified author of a comment or an `admin` to delete it permanently
 * (anti-IDOR / RBAC, CWE-639 / CWE-862).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function deleteComment(req, res) {
    const commentId = req.validatedParamId;

    try {
        const currentUser = res.locals.currentUser;
        const result = await commentService.deleteComment({
            commentId,
            userId: currentUser.id,
            userRole: currentUser.role
        });

        const handled = handleMissingOrForbidden(req, res, {
            result,
            actorId: currentUser.id,
            commentId,
            verbEn: 'delete',
            verbPt: 'excluir'
        });
        if (handled) return handled;

        const actorLabel = result.deletedByAdmin ? 'admin' : 'author';
        printSecurityAudit(
            'COMMENTS_AUDIT_DELETED',
            `Comment ID: [${result.commentId}] deleted by ${actorLabel} user ID: [${currentUser.id}] on article ID: [${result.articleId}]`,
            req
        );

        return sendSuccess(res, 200, {
            commentId: result.commentId,
            messageEn: 'Comment deleted successfully.',
            messagePt: 'Comentário excluído com sucesso.'
        });
    } catch (error) {
        return sendServerError(req, res, 'COMMENTS_ERROR_DELETE', error, COMMENT_SERVER_ERROR);
    }
}

module.exports = {
    postComment,
    updateComment,
    deleteComment
};
