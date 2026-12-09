/******************************************************************************
 * @fileoverview Standardized HTTP JSON Response & Route Classification Helpers
 *
 * Eliminates repetitive `res.status(N).json({ success, ... })` and 500 error
 * catch-block boilerplate across Express controllers and edge middlewares while
 * keeping response contracts 100% consistent.
 *****************************************************************************/

const { printConsoleError } = require('./logger');

const DEFAULT_SERVER_ERROR = Object.freeze({
    messageEn: 'Internal server error. Contact the administrator.',
    messagePt: 'Erro interno do servidor. Entre em contato com o administrador.'
});

/**
 * Determines whether an incoming Express request targets the JSON API surface.
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {boolean} True when request URL starts with `/api/`.
 */
function isApiRequest(req) {
    return (req.originalUrl || req.url || '').startsWith('/api/');
}

/**
 * Sends a standardized JSON success envelope.
 *
 * @param {import('express').Response} res - Express response object.
 * @param {number} status - HTTP 2xx status code.
 * @param {Record<string, unknown>} [payload={}] - Extra fields (e.g. `messageEn`, `messagePt`, `data`).
 * @returns {import('express').Response}
 */
function sendSuccess(res, status, payload = {}) {
    return res.status(status).json({
        success: true,
        ...payload
    });
}

/**
 * Sends a standardized JSON error envelope.
 *
 * @param {import('express').Response} res - Express response object.
 * @param {number} status - HTTP 4xx/5xx status code.
 * @param {Record<string, unknown>} payload - Error fields (`messageEn`, `messagePt`, optional `code`).
 * @returns {import('express').Response}
 */
function sendError(res, status, payload) {
    return res.status(status).json({
        success: false,
        ...payload
    });
}

/**
 * Logs an unexpected server error with structured forensic context and sends a
 * safe HTTP 500 JSON response without leaking internal stack traces.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {string} eventTag - Official `*_ERROR_*` event tag (`docs/architecture/logger-events.md`).
 * @param {unknown} error - Caught exception.
 * @param {{ messageEn: string, messagePt: string }} [messages=DEFAULT_SERVER_ERROR] - Localized messages.
 * @returns {import('express').Response}
 */
function sendServerError(req, res, eventTag, error, messages = DEFAULT_SERVER_ERROR) {
    printConsoleError(eventTag, error, req);
    return sendError(res, 500, messages);
}

module.exports = {
    DEFAULT_SERVER_ERROR,
    isApiRequest,
    sendSuccess,
    sendError,
    sendServerError
};
