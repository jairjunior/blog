/******************************************************************************
 * @fileoverview EJS Route Context Middleware
 *
 * Populates request path helper variables (`currentPath`, `isHomePage`),
 * avatar helpers, and cached search-modal discovery locals (`popularTags`,
 * `trendingSearches`) on `res.locals` so EJS partials render consistently
 * across all SSR pages.
 *****************************************************************************/

const { resolveAvatarUrl } = require('../utils/avatarUtils');
const { isApiRequest } = require('../utils/httpResponses');
const articleDiscoveryService = require('../services/articleDiscoveryService');

/**
 * Determines whether a request targets a non-HTML utility endpoint that does
 * not render the global header search modal.
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {boolean} True when discovery hydration can be skipped.
 */
function shouldSkipDiscoveryHydration(req) {
    if (req.method !== 'GET') {
        return true;
    }
    if (isApiRequest(req)) {
        return true;
    }
    return req.path.startsWith('/media/') || req.path.startsWith('/.well-known/');
}

/**
 * Attaches current route metadata, shared view helpers, and cached search
 * modal discovery data to `res.locals` for EJS templates.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
async function routeContextMiddleware(req, res, next) {
    const currentPath = req.path;

    res.locals.currentPath = currentPath;
    res.locals.currentUrl = req.originalUrl;
    res.locals.isHomePage = currentPath === '/';
    res.locals.user = res.locals.currentUser || null;
    res.locals.resolveAvatarUrl = resolveAvatarUrl;

    if (!shouldSkipDiscoveryHydration(req)) {
        const discovery = await articleDiscoveryService.getSearchModalData();
        res.locals.popularTags = discovery.popularTags;
        res.locals.siteCategories = discovery.siteCategories;
        res.locals.trendingSearches = discovery.trendingSearches;
    } else {
        res.locals.popularTags = [];
        res.locals.siteCategories = articleDiscoveryService.DEFAULT_SITE_CATEGORIES;
        res.locals.trendingSearches = articleDiscoveryService.TRENDING_SEARCH_TERMS;
    }

    return next();
}

module.exports = routeContextMiddleware;
