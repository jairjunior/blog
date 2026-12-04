/**
 * @fileoverview Client-side input validation and redirect safety utilities.
 * Uses linear regular expressions (ReDoS-safe, CWE-1333) aligned with backend
 * rules and enforces Zero-Trust internal redirect validation (CWE-601).
 */

/* ==========================================================================
 * Validation Patterns
 * ========================================================================== */

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Requires at least 8 chars: 1 lowercase, 1 uppercase, 1 digit, and 1 special char
export const PASSWORD_REGEX =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#.\-_])[A-Za-z\d@$!%*?&#.\-_]{8,}$/;

/* ==========================================================================
 * Validation Functions
 * ========================================================================== */

/**
 * Checks whether a normalized email string matches the expected format.
 *
 * @param {string} email - Trimmed email address string.
 * @returns {boolean} True when the email format is valid.
 */
export function isValidEmail(email) {
    return typeof email === 'string' && EMAIL_REGEX.test(email);
}

/**
 * Checks whether a password satisfies the minimum complexity requirements.
 *
 * @param {string} password - Raw password value from form input.
 * @returns {boolean} True when the password meets complexity rules.
 */
export function isStrongPassword(password) {
    return typeof password === 'string' && PASSWORD_REGEX.test(password);
}

/**
 * Validates that a redirect target is a safe internal relative path, blocking
 * external origins, protocol-relative URLs (//), and backslashes (\) (CWE-601).
 *
 * @param {unknown} url - Redirect destination from API response or query parameter.
 * @returns {boolean} True only for safe relative internal paths.
 */
export function isSafeInternalRedirect(url) {
    return (
        typeof url === 'string' &&
        url.startsWith('/') &&
        !url.startsWith('//') &&
        !url.includes('\\')
    );
}
