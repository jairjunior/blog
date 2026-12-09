/******************************************************************************
 * @fileoverview Comments HTTP Controller
 *
 * Thin HTTP adapter for comment submission (`POST /api/articles/:categorySlug/:articleSlug/comments`),
 * author inline editing (`PATCH /api/comments/:id`), and author/admin deletion
 * (`DELETE /api/comments/:id`):
 * - Relies on route-level `commentLimiter`, `requireAuth`, and `requireVerified`
 * - Validates slugs (`slugSchema`) and body (`commentSchema`) via Zod
 * - Delegates lexical filtering, published-article lookup, progressive cooldown,
 *   per-article cap (`3`), and persistence to `commentService`
 * - Emits structured audit, warn, block, and error logs with forensic `req` context
 *****************************************************************************/

const commentService = require('../services/commentService');
const { slugSchema, positiveIntIdSchema, commentSchema } = require('../utils/validators');
const {
    printConsoleError,
    printConsoleWarning,
    printRateLimitBlock,
    printSecurityAudit
} = require('../utils/logger');

/**
 * Formats a remaining cooldown duration in seconds into clear PT-BR and EN
 * human-readable messages (e.g., `2 minutos`, `4 minutos e 30 segundos`, `45 segundos`).
 *
 * @param {number} totalSeconds - Positive number of seconds remaining.
 * @returns {{ pt: string, en: string }} Localized wait-time phrases.
 */
function formatRemainingDuration(totalSeconds) {
    const safeSeconds = Math.max(1, Math.ceil(totalSeconds));
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;

    if (minutes === 0) {
        return {
            pt: `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`,
            en: `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
        };
    }

    const minPt = `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    const minEn = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

    if (seconds === 0) {
        return { pt: minPt, en: minEn };
    }

    const secPt = `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
    const secEn = `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
    return {
        pt: `${minPt} e ${secPt}`,
        en: `${minEn} and ${secEn}`
    };
}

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
            messageEn: 'Article not found.',
            messagePt: 'Artigo não encontrado.'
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
        const currentUser = res.locals.currentUser;
        const userId = currentUser.id;
        const authorName =
            [currentUser.firstName, currentUser.lastName].filter(Boolean).join(' ').trim() ||
            'Leitor(a)';
        const authorEmail = currentUser.email || '';

        const result = await commentService.submitComment({
            categorySlug: parsedCategory.data,
            articleSlug: parsedArticle.data,
            userId,
            authorName,
            authorEmail,
            commentContent: parsedBody.data.commentContent
        });

        if (result.status === 'blocked_lexical') {
            printConsoleWarning(
                'COMMENTS_WARN_BLOCKLIST_REJECTED',
                `Comment rejected by lexical filter for user ID: [${userId}] on [${parsedCategory.data}/${parsedArticle.data}]`,
                req
            );
            return res.status(400).json({
                success: false,
                code: 'LEXICAL_FILTER_BLOCKED',
                messageEn:
                    'Your comment contains terms that violate our community guidelines. Please revise it and try again.',
                messagePt:
                    'Seu comentário contém termos não permitidos pelas diretrizes da comunidade. Revise o texto e tente novamente.'
            });
        }

        if (result.status === 'article_not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'Article not found.',
                messagePt: 'Artigo não encontrado.'
            });
        }

        if (result.status === 'limit_reached') {
            printRateLimitBlock(
                'COMMENTS_BLOCK_LIMIT_REACHED',
                `Per-article comment cap (${result.maxComments}) reached by user ID: [${userId}] on article ID: [${result.articleId}]`,
                req
            );
            return res.status(429).json({
                success: false,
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
            return res.status(429).json({
                success: false,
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

/**
 * Handles `PATCH /api/comments/:id`.
 * Allows the verified author of a comment to update its content after passing
 * Zod validation and lexical moderation (anti-IDOR, CWE-639).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function updateComment(req, res) {
    const parsedId = positiveIntIdSchema.safeParse(req.params.id);
    if (!parsedId.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Invalid comment ID.',
            messagePt: 'ID de comentário inválido.'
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
        const result = await commentService.editComment({
            commentId: parsedId.data,
            userId,
            commentContent: parsedBody.data.commentContent
        });

        if (result.status === 'blocked_lexical') {
            printConsoleWarning(
                'COMMENTS_WARN_BLOCKLIST_REJECTED',
                `Comment edit rejected by lexical filter for user ID: [${userId}] on comment ID: [${parsedId.data}]`,
                req
            );
            return res.status(400).json({
                success: false,
                code: 'LEXICAL_FILTER_BLOCKED',
                messageEn:
                    'Your comment contains terms that violate our community guidelines. Please revise it and try again.',
                messagePt:
                    'Seu comentário contém termos não permitidos pelas diretrizes da comunidade. Revise o texto e tente novamente.'
            });
        }

        if (result.status === 'not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'Comment not found.',
                messagePt: 'Comentário não encontrado.'
            });
        }

        if (result.status === 'forbidden') {
            printConsoleWarning(
                'USERS_WARN_IDOR_ATTEMPT',
                `User ID: [${userId}] attempted to edit comment ID: [${parsedId.data}] owned by user ID: [${result.ownerId}]`,
                req
            );
            return res.status(403).json({
                success: false,
                messageEn: 'You do not have permission to edit this comment.',
                messagePt: 'Você não tem permissão para editar este comentário.'
            });
        }

        printSecurityAudit(
            'COMMENTS_AUDIT_EDITED',
            `Comment ID: [${result.commentId}] edited by author user ID: [${userId}] on article ID: [${result.articleId}]`,
            req
        );

        return res.status(200).json({
            success: true,
            commentId: result.commentId,
            messageEn: 'Comment updated successfully.',
            messagePt: 'Comentário atualizado com sucesso.'
        });
    } catch (error) {
        printConsoleError('COMMENTS_ERROR_EDIT', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro no servidor. Entre em contato com o administrador.'
        });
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
    const parsedId = positiveIntIdSchema.safeParse(req.params.id);
    if (!parsedId.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Invalid comment ID.',
            messagePt: 'ID de comentário inválido.'
        });
    }

    try {
        const currentUser = res.locals.currentUser;
        const result = await commentService.deleteComment({
            commentId: parsedId.data,
            userId: currentUser.id,
            userRole: currentUser.role
        });

        if (result.status === 'not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'Comment not found.',
                messagePt: 'Comentário não encontrado.'
            });
        }

        if (result.status === 'forbidden') {
            printConsoleWarning(
                'USERS_WARN_IDOR_ATTEMPT',
                `User ID: [${currentUser.id}] attempted to delete comment ID: [${parsedId.data}] owned by user ID: [${result.ownerId}]`,
                req
            );
            return res.status(403).json({
                success: false,
                messageEn: 'You do not have permission to delete this comment.',
                messagePt: 'Você não tem permissão para excluir este comentário.'
            });
        }

        const actorLabel = result.deletedByAdmin ? 'admin' : 'author';
        printSecurityAudit(
            'COMMENTS_AUDIT_DELETED',
            `Comment ID: [${result.commentId}] deleted by ${actorLabel} user ID: [${currentUser.id}] on article ID: [${result.articleId}]`,
            req
        );

        return res.status(200).json({
            success: true,
            commentId: result.commentId,
            messageEn: 'Comment deleted successfully.',
            messagePt: 'Comentário excluído com sucesso.'
        });
    } catch (error) {
        printConsoleError('COMMENTS_ERROR_DELETE', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro no servidor. Entre em contato com o administrador.'
        });
    }
}

module.exports = {
    postComment,
    updateComment,
    deleteComment
};
