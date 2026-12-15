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
const { ARTICLE_NOT_FOUND_JSON } = require('../middlewares/validateMiddleware');
const { sendSuccess, sendError, sendServerError } = require('../utils/httpResponses');
const { respondFromOutcome } = require('../utils/outcomeTranslator');
const { printSecurityAudit } = require('../utils/logger');

const ARTICLE_ENGAGEMENT_OUTCOMES = Object.freeze({
    article_not_found: { httpStatus: 404, payload: ARTICLE_NOT_FOUND_JSON }
});

/**
 * Handles `POST /api/articles`.
 * Returns `501 Not Implemented` until the editorial publishing workflow is built.
 *
 * @param {import('express').Request} _req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
function createArticle(_req, res) {
    return sendError(res, 501, {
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
    const { categorySlug, articleSlug } = req.validatedSlugs;
    const { reactionType } = req.validatedBody;

    try {
        const userId = res.locals.currentUser.id;
        const result = await articleEngagementService.toggleArticleReaction({
            categorySlug,
            articleSlug,
            userId,
            reactionType
        });

        if (respondFromOutcome(req, res, result, ARTICLE_ENGAGEMENT_OUTCOMES)) {
            return;
        }

        printSecurityAudit(
            'ARTICLES_AUDIT_REACTION_UPDATED',
            `User ID: [${userId}] ${result.action} reaction [${reactionType}] on article ID: [${result.articleId}]`,
            req
        );

        return sendSuccess(res, 200, {
            action: result.action,
            userReaction: result.userReaction,
            counts: result.counts,
            totalReactions: result.totalReactions
        });
    } catch (error) {
        return sendServerError(req, res, 'ARTICLES_ERROR_REACTION', error, {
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
        const { categorySlug, articleSlug } = req.validatedSlugs;

        try {
            const userId = res.locals.currentUser.id;
            const result = await articleEngagementService.setArticleSavedState({
                categorySlug,
                articleSlug,
                userId,
                saved
            });

            if (result.status === 'article_not_found') {
                return sendError(res, 404, ARTICLE_NOT_FOUND_JSON);
            }

            printSecurityAudit(
                saved ? 'ARTICLES_AUDIT_SAVED' : 'ARTICLES_AUDIT_UNSAVED',
                `User ID: [${userId}] ${saved ? 'saved' : 'unsaved'} article ID: [${result.articleId}]`,
                req
            );

            return sendSuccess(res, 200, {
                saved: result.saved,
                messageEn: saved
                    ? 'Article saved to your list.'
                    : 'Article removed from your saved list.',
                messagePt: saved ? 'Artigo salvo na sua lista.' : 'Artigo removido dos seus salvos.'
            });
        } catch (error) {
            return sendServerError(req, res, 'ARTICLES_ERROR_SAVE', error, {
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
