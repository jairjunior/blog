/******************************************************************************
 * @fileoverview Request / Correlation ID Middleware (OWASP A09)
 *
 * Assigns a unique correlation ID (`req.id`) to every incoming HTTP request
 * using Node.js native `crypto.randomUUID()` and exposes it in the
 * `X-Request-Id` response header for end-to-end forensic log tracing.
 *****************************************************************************/

const crypto = require('crypto');
const env = require('../config/env');

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Populates `req.id` and sets the `X-Request-Id` response header.
 * Reuses an incoming `X-Request-Id` only when running behind a trusted reverse
 * proxy and the value satisfies strict allowlist characters/length.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function requestIdMiddleware(req, res, next) {
    const incomingId = typeof req.get === 'function' ? req.get('x-request-id') : undefined;
    const canReuseIncoming =
        Boolean(env.trustProxy) &&
        typeof incomingId === 'string' &&
        SAFE_REQUEST_ID_REGEX.test(incomingId);

    const requestId = canReuseIncoming ? incomingId : crypto.randomUUID();
    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);

    return next();
}

module.exports = requestIdMiddleware;
