/******************************************************************************
 * @fileoverview Public & Editorial SSR Views Controller
 *
 * Renders server-side EJS views for the public blog surface:
 * - Home (`/`), article index (`/artigos`), category listing (`/artigos/:categorySlug`),
 *   and single article reading view (`/artigos/:categorySlug/:articleSlug`)
 * - Institutional and legal static views (`/sobre`, `/contato`, `/privacidade`,
 *   `/termos`, `/seguranca`) via `createStaticPageRenderer`
 * - Dynamic RFC 9116 disclosure metadata (`/.well-known/security.txt`)
 *
 * Relies on `routeContextMiddleware` for `res.locals.user` and `res.locals.currentUrl`.
 *****************************************************************************/

const env = require('../config/env');
const articleModel = require('../models/articleModel');
const categoryModel = require('../models/categoryModel');
const articleEngagementService = require('../services/articleEngagementService');
const commentService = require('../services/commentService');
const { ARTICLE_NOT_FOUND_SSR } = require('../middlewares/validateMiddleware');
const { slugSchema } = require('../utils/validators');
const { printConsoleError } = require('../utils/logger');

const HOME_LATEST_ARTICLES_LIMIT = 3;
const ALL_ARTICLES_PAGE_LIMIT = 18;

const CATEGORY_NOT_FOUND_SSR = Object.freeze({
    statusCode: 404,
    errorTitle: '404: Categoria Fora de Órbita!',
    errorMessage:
        'Não encontramos essa categoria no nosso catálogo. Talvez ela tenha sido renomeada ou nunca tenha existido neste universo.'
});

/**
 * Factory creating thin Express GET renderers for static institutional/legal views.
 *
 * @param {string} viewName - EJS view name under `src/views/`.
 * @returns {import('express').RequestHandler}
 */
function createStaticPageRenderer(viewName) {
    return function renderStaticPage(_req, res) {
        return res.render(viewName);
    };
}

/**
 * Renders the home page (`GET /`) with the latest published articles.
 */
async function renderHomePage(req, res) {
    try {
        const latestArticles = await articleModel.getLatestArticles(HOME_LATEST_ARTICLES_LIMIT);
        return res.render('index', { latestArticles });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_HOME_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders the general articles index (`GET /artigos`) reusing the category view.
 */
async function renderArticlesPage(req, res) {
    try {
        const articles = await articleModel.getLatestArticles(ALL_ARTICLES_PAGE_LIMIT);
        return res.render('category', {
            articles,
            categoryName: 'Artigos',
            categoryDescription:
                'Todos os artigos do site outOfBounds estarão listados nesta página.'
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_ARTICLES_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders a category listing page (`GET /artigos/:categorySlug`).
 */
async function renderCategoryPage(req, res) {
    const parsedSlug = slugSchema.safeParse(req.params.categorySlug);
    if (!parsedSlug.success) {
        return res.status(404).render('error', { ...CATEGORY_NOT_FOUND_SSR });
    }

    try {
        const categorySlug = parsedSlug.data;
        const category = await categoryModel.getCategoryBySlug(categorySlug);
        if (!category) {
            return res.status(404).render('error', { ...CATEGORY_NOT_FOUND_SSR });
        }

        const articles = await articleModel.getArticlesByCategory(categorySlug);
        return res.render('category', {
            articles,
            categoryName: category.name,
            categoryDescription: category.description
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_CATEGORY_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders a single published article page (`GET /artigos/:categorySlug/:articleSlug`).
 * Executes independent post-article lookups (hydrated comments, comment cooldown,
 * and reactions/bookmark state) concurrently with `Promise.all` to minimize TTFB.
 */
async function renderArticleBySlugs(req, res) {
    const { categorySlug, articleSlug } = req.validatedSlugs;

    try {
        const article = await articleModel.getArticleBySlugs(categorySlug, articleSlug);
        if (!article) {
            return res.status(404).render('error', { ...ARTICLE_NOT_FOUND_SSR });
        }

        const currentUser = res.locals.currentUser;
        const isVerifiedUser = Boolean(currentUser && currentUser.isVerified === true);

        const [comments, commentPolicy, engagement] = await Promise.all([
            commentService.getArticleCommentsForView(article.id, currentUser),
            isVerifiedUser
                ? commentService.checkCommentCooldown(article.id, currentUser.id)
                : Promise.resolve({ allowed: true }),
            articleEngagementService.getArticleEngagementState(
                article.id,
                isVerifiedUser ? currentUser.id : null
            )
        ]);

        const commentLimitReached =
            commentPolicy.allowed === false && commentPolicy.reason === 'limit_reached';
        const canonicalUrl = commentService.buildArticleUrl(article.category_slug, article.slug);
        const ogImageUrl = article.cover_image
            ? `${env.appUrl}/img/${encodeURIComponent(article.cover_image)}`
            : '';

        return res.render('article', {
            article,
            comments,
            engagement,
            reactionCatalog: articleEngagementService.REACTION_CATALOG,
            canonicalUrl,
            ogImageUrl,
            commentLimitReached,
            maxCommentsPerArticle: commentService.MAX_COMMENTS_PER_USER_PER_ARTICLE
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_SINGLE_ARTICLE_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Serves the RFC 9116 security disclosure metadata (`GET /.well-known/security.txt`).
 */
function renderSecurityTxt(_req, res) {
    const body = [
        `Contact: ${env.appUrl}/contato`,
        'Expires: 2027-12-31T23:59:59.000Z',
        'Preferred-Languages: pt-BR, en',
        `Canonical: ${env.appUrl}/.well-known/security.txt`,
        `Policy: ${env.appUrl}/seguranca`
    ].join('\n');

    res.type('text/plain; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(`${body}\n`);
}

module.exports = {
    createStaticPageRenderer,
    renderHomePage,
    renderArticlesPage,
    renderCategoryPage,
    renderArticleBySlugs,
    renderSecurityTxt
};
