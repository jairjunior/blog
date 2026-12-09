/******************************************************************************
 * @fileoverview Shared HTML Escaping Primitive (CWE-79)
 *
 * Single source of truth for escaping untrusted text before HTML interpolation
 * across transactional emails and safe Markdown rendering.
 *****************************************************************************/

/**
 * Escapes HTML special characters (`&`, `<`, `>`, `"`, `'`) to neutralize
 * HTML Injection / XSS (CWE-79).
 *
 * @param {unknown} value - Untrusted text to escape.
 * @returns {string} HTML-escaped string.
 */
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

module.exports = {
    escapeHtml
};
