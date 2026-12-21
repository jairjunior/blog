/******************************************************************************
 * @fileoverview Public & Editorial SSR Views Controller
 *
 * Renders server-side EJS views for the public blog surface:
 * - Home showcase (`/`), filterable article catalog (`/artigos`),
 *   category showcase & filtered listings (`/artigos/:categorySlug`),
 *   site-wide search (`/artigos/busca`), tag listings (`/artigos/tag/:tagSlug`),
 *   and single article reading view (`/artigos/:categorySlug/:articleSlug`)
 * - Institutional and legal static views (`/sobre`, `/contato`, `/privacidade`,
 *   `/termos`, `/seguranca`) via `createStaticPageRenderer`
 * - Dynamic RFC 9116 disclosure metadata (`/.well-known/security.txt`)
 *
 * Relies on `routeContextMiddleware` for `res.locals.user`, `res.locals.currentUrl`,
 * `res.locals.popularTags`, and `res.locals.trendingSearches`.
 *****************************************************************************/

const env = require('../config/env');
const articleDiscoveryService = require('../services/articleDiscoveryService');
const { ARTICLE_NOT_FOUND_SSR } = require('../middlewares/validateMiddleware');
const { slugSchema } = require('../utils/validators');
const { printConsoleError } = require('../utils/logger');

const CATEGORY_NOT_FOUND_SSR = Object.freeze({
    statusCode: 404,
    errorTitle: '404: Categoria Fora de Órbita!',
    errorMessage:
        'Não encontramos essa categoria no nosso catálogo. Talvez ela tenha sido renomeada ou nunca tenha existido neste universo.'
});

const TAG_NOT_FOUND_SSR = Object.freeze({
    statusCode: 404,
    errorTitle: '404: Tag Não Encontrada!',
    errorMessage:
        'Não encontramos essa tag no catálogo do outOfBounds. Explore nossas tags populares ou use a busca para encontrar artigos relacionados.'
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
 * Renders the Home showcase (`GET /`) with hero highlight, category rail,
 * editorial curation fan, 10 recent accordion rows, and engagement highlights.
 */
async function renderHomePage(req, res) {
    try {
        const showcase = await articleDiscoveryService.getHomeShowcaseData();
        return res.render('index', {
            ...showcase,
            canonicalUrl: `${env.appUrl}/`
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_HOME_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders the general filterable articles catalog (`GET /artigos`).
 */
async function renderArticlesPage(req, res) {
    try {
        const pageData = await articleDiscoveryService.getAllArticlesPageData(req.query);
        return res.render('category', {
            ...pageData,
            isAllArticles: true,
            categorySlug: null,
            categoryName: 'Artigos',
            categoryDescription:
                'Explore todo o acervo técnico do outOfBounds com filtros por autor e critérios de ordenamento.',
            recommendedHighlight: null,
            popularHighlights: [],
            canonicalUrl: `${env.appUrl}/artigos`
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_ARTICLES_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders a category showcase and filterable listing (`GET /artigos/:categorySlug`).
 */
async function renderCategoryPage(req, res) {
    const parsedSlug = slugSchema.safeParse(req.params.categorySlug);
    if (!parsedSlug.success) {
        return res.status(404).render('error', { ...CATEGORY_NOT_FOUND_SSR });
    }

    try {
        const result = await articleDiscoveryService.getCategoryPageDataBySlug(
            parsedSlug.data,
            req.query
        );
        if (result.status === 'not_found') {
            return res.status(404).render('error', { ...CATEGORY_NOT_FOUND_SSR });
        }

        return res.render('category', result.data);
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_CATEGORY_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders site-wide search results (`GET /artigos/busca?q=...`) with `noindex, follow`
 * to prevent internal search-result spam indexing while keeping links crawlable.
 */
async function renderSearchPage(req, res) {
    try {
        const pageData = await articleDiscoveryService.getSearchPageData(req.query);
        return res.render('search', {
            ...pageData,
            robotsContent: 'noindex, follow'
        });
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_SEARCH_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders all published articles linked to a specific tag (`GET /artigos/tag/:tagSlug`).
 */
async function renderTagPage(req, res) {
    const parsedSlug = slugSchema.safeParse(req.params.tagSlug);
    if (!parsedSlug.success) {
        return res.status(404).render('error', { ...TAG_NOT_FOUND_SSR });
    }

    try {
        const result = await articleDiscoveryService.getTagPageDataBySlug(
            parsedSlug.data,
            req.query
        );
        if (result.status === 'not_found') {
            return res.status(404).render('error', { ...TAG_NOT_FOUND_SSR });
        }

        return res.render('tag', result.data);
    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_TAG_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Detects speculative browser prefetch/prerender requests (`Sec-Purpose`,
 * `Purpose`, `X-Moz`) so background speculation never inflates article views.
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {boolean} True when the request is speculative.
 */
function isSpeculativeNavigation(req) {
    const secPurpose = (req.get('sec-purpose') || '').toLowerCase();
    const purpose = (req.get('purpose') || '').toLowerCase();
    const xMoz = (req.get('x-moz') || '').toLowerCase();
    return (
        secPurpose.includes('prefetch') ||
        secPurpose.includes('prerender') ||
        purpose === 'prefetch' ||
        xMoz === 'prefetch'
    );
}

/**
 * Renders a single published article page (`GET /artigos/:categorySlug/:articleSlug`),
 * delegating concurrent lookup and SEO assembly to `articleDiscoveryService`.
 */
async function renderArticleBySlugs(req, res) {
    const { categorySlug, articleSlug } = req.validatedSlugs;

    try {
        const result = await articleDiscoveryService.getSingleArticlePageData({
            categorySlug,
            articleSlug,
            currentUser: res.locals.currentUser,
            clientIp: req.ip,
            skipViewCount: isSpeculativeNavigation(req)
        });
        if (result.status === 'not_found') {
            return res.status(404).render('error', { ...ARTICLE_NOT_FOUND_SSR });
        }

        return res.render('article', result.data);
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
        `Policy: ${env.appUrl}/seguranca`,
        ''
    ].join('\n');

    return res.type('text/plain; charset=utf-8').send(body);
}

module.exports = {
    createStaticPageRenderer,
    renderHomePage,
    renderArticlesPage,
    renderCategoryPage,
    renderSearchPage,
    renderTagPage,
    renderArticleBySlugs,
    renderSecurityTxt
};
