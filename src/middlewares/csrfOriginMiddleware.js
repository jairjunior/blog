/******************************************************************************
 * @fileoverview Origin-Based Anti-CSRF & Restrictive CORS Middleware
 *
 * Provides defense-in-depth at the HTTP edge (CWE-352 / OWASP A05):
 * - Enforces an explicit CORS origin allowlist from `env.corsOrigins`
 *   (never emits `*` with `credentials: true`)
 * - Validates `Origin` (falling back to `Referer`) on all state-changing
 *   methods (`POST`, `PUT`, `PATCH`, `DELETE`) alongside `SameSite` cookies
 * - Logs rejected cross-origin mutation attempts with forensic request context
 *****************************************************************************/

const env = require('../config/env');
const { printConsoleWarning } = require('../utils/logger');

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_ORIGINS = new Set([env.appOrigin, ...env.corsOrigins]);

/**
 * Extracts a normalized `origin` (`scheme://host[:port]`) from the `Origin`
 * header or, as fallback, from the `Referer` header.
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {string | null} Normalized origin string, or null if absent/malformed.
 */
function extractRequestOrigin(req) {
    const rawOrigin = typeof req.get === 'function' ? req.get('origin') : req.headers?.origin;
    if (typeof rawOrigin === 'string' && rawOrigin.trim() && rawOrigin !== 'null') {
        try {
            return new URL(rawOrigin).origin;
        } catch {
            return 'INVALID_ORIGIN';
        }
    }

    const rawReferer = typeof req.get === 'function' ? req.get('referer') : req.headers?.referer;
    if (typeof rawReferer === 'string' && rawReferer.trim()) {
        try {
            return new URL(rawReferer).origin;
        } catch {
            return 'INVALID_ORIGIN';
        }
    }

    return null;
}

/**
 * Applies restrictive CORS headers for allowlisted origins and enforces
 * same-origin / allowlisted-origin verification on state-changing HTTP methods.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function csrfOriginMiddleware(req, res, next) {
    const rawOrigin = typeof req.get === 'function' ? req.get('origin') : req.headers?.origin;

    // Apply explicit CORS headers only when the Origin header matches our allowlist
    if (typeof rawOrigin === 'string' && ALLOWED_ORIGINS.has(rawOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', rawOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-Id');
    }

    // Handle CORS preflight requests
    if (req.method === 'OPTIONS') {
        if (rawOrigin && !ALLOWED_ORIGINS.has(rawOrigin)) {
            return res.status(403).end();
        }
        return res.status(204).end();
    }

    // Read-only methods do not mutate state
    if (SAFE_HTTP_METHODS.has(req.method)) {
        return next();
    }

    const requestOrigin = extractRequestOrigin(req);

    // In non-production environments, permit non-browser tools (e.g. curl) without Origin/Referer
    if (requestOrigin === null && !env.isProduction) {
        return next();
    }

    if (!requestOrigin || !ALLOWED_ORIGINS.has(requestOrigin)) {
        printConsoleWarning(
            'AUTH_WARN_UNAUTHORIZED_OR_FORBIDDEN',
            `CSRF/Origin validation failed. Origin: [${requestOrigin || 'missing'}]`,
            req
        );

        const isApi = (req.originalUrl || req.url || '').startsWith('/api/');
        if (isApi) {
            return res.status(403).json({
                success: false,
                messageEn: 'Forbidden: invalid request origin.',
                messagePt: 'Acesso negado: origem da requisição não autorizada.'
            });
        }

        return res.status(403).render('error', { statusCode: 403 });
    }

    return next();
}

module.exports = csrfOriginMiddleware;
