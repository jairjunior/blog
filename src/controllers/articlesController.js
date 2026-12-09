/******************************************************************************
 * @fileoverview Articles API HTTP Controller (`/api/articles`)
 *
 * Thin HTTP adapter for article endpoints:
 * - `POST /api/articles` — RBAC-protected placeholder (501 until Wave 2)
 * - `PUT /api/articles/:categorySlug/:articleSlug/reaction` — toggle/replace
 *   a verified user's single reaction on a published article
 * - `PUT /api/articles/:categorySlug/:articleSlug/save` — bookmark article
 * - `DELETE /api/articles/:categorySlug/:articleSlug/save` — remove bookmark
 *****************************************************************************/

const articleEngagementService = require('../services/articleEngagementService');
const { slugSchema, articleReactionSchema } = require('../utils/validators');
const { printConsoleError, printSecurityAudit } = require('../utils/logger');

/**
 * Handles `POST /api/articles`.
 * Returns `501 Not Implemented` until the editorial publishing workflow is built.
 *
 * @param {import('express').Request} _req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function createArticle(_req, res) {
    return res.status(501).json({
        success: false,
        messageEn: 'Article publishing API is not implemented yet.',
        messagePt: 'A API de publicação de artigos ainda não foi implementada.'
    });
}

/**
 * Handles `PUT /api/articles/:categorySlug/:articleSlug/reaction`.
 * Toggles or replaces the verified user's single reaction on a published article.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function toggleReaction(req, res) {
    const parsedCategory = slugSchema.safeParse(req.params.categorySlug);
    const parsedArticle = slugSchema.safeParse(req.params.articleSlug);
    if (!parsedCategory.success || !parsedArticle.success) {
        return res.status(404).json({
            success: false,
            messageEn: 'Article not found.',
            messagePt: 'Artigo não encontrado.'
        });
    }

    const parsedBody = articleReactionSchema.safeParse(req.body);
    if (!parsedBody.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Invalid reaction type.',
            messagePt: 'Tipo de reação inválido.'
        });
    }

    try {
        const userId = res.locals.currentUser.id;
        const result = await articleEngagementService.toggleArticleReaction({
            categorySlug: parsedCategory.data,
            articleSlug: parsedArticle.data,
            userId,
            reactionType: parsedBody.data.reactionType
        });

        if (result.status === 'article_not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'Article not found.',
                messagePt: 'Artigo não encontrado.'
            });
        }

        printSecurityAudit(
            'ARTICLES_AUDIT_REACTION_UPDATED',
            `User ID: [${userId}] ${result.action} reaction [${parsedBody.data.reactionType}] on article ID: [${result.articleId}]`,
            req
        );

        return res.status(200).json({
            success: true,
            action: result.action,
            userReaction: result.userReaction,
            counts: result.counts,
            totalReactions: result.totalReactions
        });
    } catch (error) {
        printConsoleError('ARTICLES_ERROR_REACTION', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro interno do servidor. Tente novamente em instantes.'
        });
    }
}

/**
 * Shared handler for saving (`PUT`) or unsaving (`DELETE`) a published article.
 *
 * @param {boolean} saved - Desired bookmark state.
 * @returns {import('express').RequestHandler}
 */
function createSaveArticleHandler(saved) {
    return async function handleSaveArticle(req, res) {
        const parsedCategory = slugSchema.safeParse(req.params.categorySlug);
        const parsedArticle = slugSchema.safeParse(req.params.articleSlug);
        if (!parsedCategory.success || !parsedArticle.success) {
            return res.status(404).json({
                success: false,
                messageEn: 'Article not found.',
                messagePt: 'Artigo não encontrado.'
            });
        }

        try {
            const userId = res.locals.currentUser.id;
            const result = await articleEngagementService.setArticleSavedState({
                categorySlug: parsedCategory.data,
                articleSlug: parsedArticle.data,
                userId,
                saved
            });

            if (result.status === 'article_not_found') {
                return res.status(404).json({
                    success: false,
                    messageEn: 'Article not found.',
                    messagePt: 'Artigo não encontrado.'
                });
            }

            printSecurityAudit(
                saved ? 'ARTICLES_AUDIT_SAVED' : 'ARTICLES_AUDIT_UNSAVED',
                `User ID: [${userId}] ${saved ? 'saved' : 'unsaved'} article ID: [${result.articleId}]`,
                req
            );

            return res.status(200).json({
                success: true,
                saved: result.saved,
                messageEn: saved
                    ? 'Article saved to your list.'
                    : 'Article removed from your saved list.',
                messagePt: saved ? 'Artigo salvo na sua lista.' : 'Artigo removido dos seus salvos.'
            });
        } catch (error) {
            printConsoleError('ARTICLES_ERROR_SAVE', error, req);
            return res.status(500).json({
                success: false,
                messageEn: 'Internal server error. Contact the administrator.',
                messagePt: 'Erro interno do servidor. Tente novamente em instantes.'
            });
        }
    };
}

const saveArticle = createSaveArticleHandler(true);
const unsaveArticle = createSaveArticleHandler(false);

module.exports = {
    createArticle,
    toggleReaction,
    saveArticle,
    unsaveArticle
};
