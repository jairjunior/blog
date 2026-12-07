/******************************************************************************
 * @fileoverview Anti-Bot Honeypot Middleware
 *
 * Inspects incoming request bodies for the hidden honeypot field (`companyFax`).
 * Legitimate human users leave this off-screen field empty; automated bots that
 * populate all HTML form inputs are intercepted before hitting controllers,
 * database queries, or outbound SMTP calls, while preserving anti-enumeration
 * response contracts (CWE-204).
 *****************************************************************************/

const logger = require('../utils/logger');

const HONEYPOT_FIELD_NAME = 'companyFax';

/**
 * Determines whether a request body tripped the anti-bot honeypot trap.
 * Treats missing fields, empty strings, and whitespace-only strings as clean.
 * Any non-empty string or unexpected non-string value (e.g., array/object/number)
 * is flagged as suspicious bot input (Zero Trust).
 *
 * @param {unknown} body - Express `req.body` payload.
 * @returns {boolean} True if the honeypot field was populated.
 */
function isHoneypotTriggered(body) {
    if (!body || typeof body !== 'object') {
        return false;
    }

    const rawValue = body[HONEYPOT_FIELD_NAME];
    if (rawValue === undefined || rawValue === null) {
        return false;
    }

    if (typeof rawValue === 'string') {
        return rawValue.trim().length > 0;
    }

    return true;
}

/**
 * Factory creating an Express middleware that silently discards or generically
 * rejects requests that populate the honeypot field, emitting a forensic log.
 *
 * @param {object} options - Guard configuration.
 * @param {string} options.eventName - Catalogued logger event code (e.g. `AUTH_WARN_ANTIBOT_TRIGGERED`).
 * @param {number} options.status - HTTP status code returned to the caller.
 * @param {object} options.body - JSON response body matching the route's normal contract.
 * @returns {import('express').RequestHandler} Express middleware handler.
 */
function createHoneypotGuard({ eventName, status, body }) {
    return (req, res, next) => {
        if (!isHoneypotTriggered(req.body)) {
            return next();
        }

        logger.printConsoleWarning(
            eventName,
            `Anti-bot honeypot triggered on [${req.originalUrl || req.url}]`,
            req
        );

        return res.status(status).json(body);
    };
}

module.exports = {
    HONEYPOT_FIELD_NAME,
    isHoneypotTriggered,
    createHoneypotGuard
};
