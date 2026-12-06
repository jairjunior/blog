/******************************************************************************
 * @fileoverview Passive Session Authentication Middleware
 *
 * Extracts and verifies the `authToken` HttpOnly cookie on incoming requests
 * using `verifySessionToken()` (`HS256` + `purpose: 'session'`, CWE-347).
 * Populates `res.locals.currentUser` and `res.locals.tokenFailure` for views
 * and downstream route guards, clearing invalid/expired cookies on safe GET
 * requests to prevent repeated warning spam.
 *****************************************************************************/

const { AUTH_COOKIE_NAME, verifySessionToken, clearAuthCookie } = require('../utils/authUtils');
const { printConsoleWarning } = require('../utils/logger');

/**
 * Decodes the session cookie when present and populates `res.locals`.
 * Always calls `next()`; route-level access control is enforced declaratively
 * by `authorizeMiddleware.js`.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function authMiddleware(req, res, next) {
    const authToken = req.cookies?.[AUTH_COOKIE_NAME] || null;

    if (!authToken) {
        res.locals.currentUser = null;
        res.locals.tokenFailure = null;
        return next();
    }

    try {
        const decoded = verifySessionToken(authToken);
        res.locals.currentUser = decoded;
        res.locals.tokenFailure = false;
    } catch (error) {
        printConsoleWarning(
            'AUTH_WARN_TOKEN_TAMPERED_OR_EXPIRED',
            `Failed to verify authToken cookie. Reason: ${error.message}`,
            req
        );
        res.locals.currentUser = null;
        res.locals.tokenFailure = true;

        // Clear stale/corrupt cookies on safe navigation requests so subsequent page
        // loads stop re-triggering warnings, while preserving `tokenFailure` on POSTs
        // for inline reauthentication flows.
        if (req.method === 'GET' || req.method === 'HEAD') {
            clearAuthCookie(res);
        }
    }

    return next();
}

module.exports = authMiddleware;
