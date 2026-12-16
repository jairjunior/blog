/**
 * @fileoverview Client-side input validation and redirect safety utilities.
 * Uses linear regular expressions (ReDoS-safe, CWE-1333) aligned with backend
 * rules and enforces Zero-Trust internal redirect validation (CWE-601).
 */

/* ==========================================================================
 * Validation Patterns
 * ========================================================================== */

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

const utf8Encoder = new TextEncoder();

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
 * Checks whether a string contains ASCII control characters (`0x00`–`0x1F` or `0x7F`).
 * Mirrors backend `hasControlChars()` in `src/utils/validators.js`.
 *
 * @param {string} value - Candidate string.
 * @returns {boolean} True when at least one control character is present.
 */
export function hasControlChars(value) {
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) {
            return true;
        }
    }
    return false;
}

/**
 * Returns the UTF-8 byte length of a string (used to enforce bcrypt's 72-byte ceiling).
 *
 * @param {string} value - Input string.
 * @returns {number} UTF-8 byte count.
 */
export function getUtf8ByteLength(value) {
    return utf8Encoder.encode(value).length;
}

/**
 * Checks whether a password satisfies the exact backend complexity and safety rules:
 * - At least 8 characters and at most 72 UTF-8 bytes (bcrypt ceiling)
 * - No ASCII control characters
 * - At least 1 lowercase, 1 uppercase, 1 digit, and 1 non-whitespace symbol
 *
 * @param {string} password - Raw password value from form input.
 * @returns {boolean} True when the password meets all complexity rules.
 */
export function isStrongPassword(password) {
    if (typeof password !== 'string') {
        return false;
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
        return false;
    }
    if (getUtf8ByteLength(password) > PASSWORD_MAX_BYTES) {
        return false;
    }
    if (hasControlChars(password)) {
        return false;
    }
    return (
        /[a-z]/.test(password) &&
        /[A-Z]/.test(password) &&
        /\d/.test(password) &&
        /[^A-Za-z0-9\s]/.test(password)
    );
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
