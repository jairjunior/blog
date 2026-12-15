/******************************************************************************
 * @fileoverview Declarative Domain Outcome to HTTP & Forensic Audit Translator
 *
 * Bridges domain service result objects (`{ status, ... }`) and Express JSON
 * controllers without coupling services to HTTP status codes or leaking
 * imperative `if (result.status === ...)` boilerplate across controllers.
 *
 * Supports static outcome descriptors or `(result) => descriptor` resolvers
 * with optional forensic security logs (`block` / `audit`) and response headers
 * (e.g., `Retry-After`).
 *****************************************************************************/

const { sendError } = require('./httpResponses');
const { printSecurityAudit, printRateLimitBlock, printConsoleWarning } = require('./logger');

/**
 * Translates a domain service outcome into a forensic log entry, optional HTTP
 * headers, and a standardized JSON error response when `result.status` matches
 * a key in `outcomeMap`.
 *
 * Returns `true` when an error/block response was sent (the caller should
 * `return` immediately), or `false` when `result.status` is not mapped (e.g.,
 * happy-path outcomes such as `'created'`, `'updated'`, or `'ok'`).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {{ status?: string } | null | undefined} result - Domain service outcome.
 * @param {Record<string, object | ((result: object) => object | null | undefined)>} outcomeMap
 *   Map of domain failure/block statuses to HTTP/log descriptors.
 * @returns {boolean} True if a response was emitted; false otherwise.
 */
function respondFromOutcome(req, res, result, outcomeMap) {
    if (!result || typeof result.status !== 'string' || !outcomeMap) {
        return false;
    }

    if (!Object.prototype.hasOwnProperty.call(outcomeMap, result.status)) {
        return false;
    }

    const entry = outcomeMap[result.status];
    const descriptor = typeof entry === 'function' ? entry(result) : entry;
    if (!descriptor) {
        return false;
    }

    if (descriptor.block) {
        printRateLimitBlock(descriptor.block.event, descriptor.block.message, req);
    }

    if (descriptor.warn) {
        printConsoleWarning(descriptor.warn.event, descriptor.warn.message, req);
    }

    if (descriptor.audit) {
        printSecurityAudit(descriptor.audit.event, descriptor.audit.message, req);
    }

    if (descriptor.headers) {
        for (const [headerName, headerValue] of Object.entries(descriptor.headers)) {
            res.setHeader(headerName, String(headerValue));
        }
    }

    sendError(res, descriptor.httpStatus, descriptor.payload);
    return true;
}

module.exports = {
    respondFromOutcome
};
