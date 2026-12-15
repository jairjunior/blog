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
const { sendSuccess, sendServerError } = require('../utils/httpResponses');
const { respondFromOutcome } = require('../utils/outcomeTranslator');
const { printConsoleError, printSecurityAudit } = require('../utils/logger');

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
 * Builds the `blocked_lexical` outcome descriptor with forensic warning metadata.
 */
function buildLexicalBlockedOutcome(logMessage) {
    return {
        httpStatus: 400,
        warn: { event: 'COMMENTS_WARN_BLOCKLIST_REJECTED', message: logMessage },
        payload: LEXICAL_BLOCKED_PAYLOAD
    };
}

/**
 * Handles shared `not_found` (404) and `forbidden` (403 + IDOR warning log)
 * outcomes for comment edit/delete operations via `respondFromOutcome`.
 *
 * @returns {boolean} True when an error response was emitted.
 */
function handleMissingOrForbidden(req, res, { result, actorId, commentId, verbEn, verbPt }) {
    return respondFromOutcome(req, res, result, {
        not_found: {
            httpStatus: 404,
            payload: {
                messageEn: 'Comment not found.',
                messagePt: 'Comentário não encontrado.'
            }
        },
        forbidden: (r) => ({
            httpStatus: 403,
            warn: {
                event: 'USERS_WARN_IDOR_ATTEMPT',
                message: `User ID: [${actorId}] attempted to ${verbEn} comment ID: [${commentId}] owned by user ID: [${r.ownerId}]`
            },
            payload: {
                messageEn: `You do not have permission to ${verbEn} this comment.`,
                messagePt: `Você não tem permissão para ${verbPt} este comentário.`
            }
        })
    });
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

        const handled = respondFromOutcome(req, res, result, {
            blocked_lexical: buildLexicalBlockedOutcome(
                `Comment rejected by lexical filter for user ID: [${userId}] on [${categorySlug}/${articleSlug}]`
            ),
            article_not_found: { httpStatus: 404, payload: ARTICLE_NOT_FOUND_JSON },
            limit_reached: (r) => ({
                httpStatus: 429,
                block: {
                    event: 'COMMENTS_BLOCK_LIMIT_REACHED',
                    message: `Per-article comment cap (${r.maxComments}) reached by user ID: [${userId}] on article ID: [${r.articleId}]`
                },
                payload: {
                    code: 'COMMENT_LIMIT_REACHED',
                    messageEn: `You have reached the maximum limit of ${r.maxComments} comments on this article.`,
                    messagePt: `Você atingiu o limite máximo de ${r.maxComments} comentários neste artigo.`
                }
            }),
            cooldown: (r) => {
                const wait = formatRemainingDuration(r.remainingSeconds);
                return {
                    httpStatus: 429,
                    headers: { 'Retry-After': String(r.remainingSeconds) },
                    block: {
                        event: 'COMMENTS_BLOCK_COOLDOWN',
                        message: `Comment cooldown active for user ID: [${userId}] on article ID: [${r.articleId}]. Remaining: ${r.remainingSeconds}s`
                    },
                    payload: {
                        code: 'COMMENT_COOLDOWN',
                        remainingSeconds: r.remainingSeconds,
                        messageEn: `Wait ${wait.en} to comment again on this article.`,
                        messagePt: `Aguarde ${wait.pt} para comentar novamente neste artigo.`
                    }
                };
            }
        });
        if (handled) return;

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

        if (
            respondFromOutcome(req, res, result, {
                blocked_lexical: buildLexicalBlockedOutcome(
                    `Comment edit rejected by lexical filter for user ID: [${userId}] on comment ID: [${commentId}]`
                )
            })
        ) {
            return;
        }

        if (
            handleMissingOrForbidden(req, res, {
                result,
                actorId: userId,
                commentId,
                verbEn: 'edit',
                verbPt: 'editar'
            })
        ) {
            return;
        }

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

        if (
            handleMissingOrForbidden(req, res, {
                result,
                actorId: currentUser.id,
                commentId,
                verbEn: 'delete',
                verbPt: 'excluir'
            })
        ) {
            return;
        }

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
