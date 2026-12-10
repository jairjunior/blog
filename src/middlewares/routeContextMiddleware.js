/******************************************************************************
 * @fileoverview EJS Route Context Middleware
 *
 * Populates request path helper variables (`currentPath`, `isHomePage`) on
 * `res.locals` so EJS partials and views can highlight active navigation links
 * consistently across all routes.
 *****************************************************************************/

const { resolveAvatarUrl } = require('../utils/avatarUtils');

/**
 * Attaches current route metadata and shared view helpers to `res.locals`
 * for EJS templates.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function routeContextMiddleware(req, res, next) {
    const currentPath = req.path;

    res.locals.currentPath = currentPath;
    res.locals.currentUrl = req.originalUrl;
    res.locals.isHomePage = currentPath === '/';
    res.locals.user = res.locals.currentUser || null;
    res.locals.resolveAvatarUrl = resolveAvatarUrl;

    return next();
}

module.exports = routeContextMiddleware;
