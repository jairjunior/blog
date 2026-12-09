/******************************************************************************
 * @fileoverview Pagination Bounds Helpers (CWE-400)
 *
 * Centralizes safe integer limit/offset clamping across persistence models so
 * invalid or negative query parameters consistently fall back to safe defaults.
 *****************************************************************************/

const DEFAULT_MAX_LIMIT = 100;

/**
 * Clamps a requested row limit into a safe positive integer range (`1..maxLimit`).
 * Falls back to `defaultLimit` when the input is non-numeric or `< 1`.
 *
 * @param {unknown} rawLimit - Requested row limit.
 * @param {number} defaultLimit - Fallback limit when input is invalid or `< 1`.
 * @param {number} [maxLimit=100] - Upper cap preventing unbounded queries (CWE-400).
 * @returns {number} Safe bounded integer limit.
 */
function clampLimit(rawLimit, defaultLimit, maxLimit = DEFAULT_MAX_LIMIT) {
    const parsed = Number.parseInt(rawLimit, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
        return defaultLimit;
    }
    return Math.min(parsed, maxLimit);
}

/**
 * Clamps a requested pagination offset to a non-negative integer (`>= 0`).
 *
 * @param {unknown} rawOffset - Requested offset.
 * @returns {number} Safe non-negative integer offset.
 */
function clampOffset(rawOffset) {
    const parsed = Number.parseInt(rawOffset, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
        return 0;
    }
    return parsed;
}

module.exports = {
    DEFAULT_MAX_LIMIT,
    clampLimit,
    clampOffset
};
