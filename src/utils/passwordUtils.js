/******************************************************************************
 * @fileoverview Centralized Password Hashing & Verification Utilities
 *
 * Single source of truth for bcrypt password credentials across registration,
 * login, password reset, and account password changes:
 * - Pins a single `BCRYPT_SALT_ROUNDS = 12` cost across the entire platform
 *   (prevents silent cost downgrade between auth and account flows)
 * - Provides constant-time verification via a precomputed cost-12 dummy hash
 *   to mitigate timing-based account enumeration (CWE-208)
 * - Safely handles null/absent password hashes (ready for SSO-only accounts)
 *****************************************************************************/

const bcrypt = require('bcryptjs');

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Valid 60-character bcrypt hash (cost 12) used when a login email does not
 * exist or an account has no local password, equalizing response latency
 * to mitigate timing-based account enumeration (CWE-208).
 */
const DUMMY_BCRYPT_HASH = '$2b$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';

/**
 * Hashes a validated plaintext password using the canonical bcrypt cost (12).
 *
 * @param {string} rawPassword - Validated plaintext password.
 * @returns {Promise<string>} Salted bcrypt hash.
 */
async function hashPassword(rawPassword) {
    return bcrypt.hash(rawPassword, BCRYPT_SALT_ROUNDS);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 * Safely returns `false` when `storedHash` is null/empty (e.g., SSO accounts).
 *
 * @param {string} rawPassword - Candidate plaintext password.
 * @param {string | null | undefined} storedHash - Stored bcrypt hash from DB.
 * @returns {Promise<boolean>} True if password matches the stored hash.
 */
async function verifyPassword(rawPassword, storedHash) {
    if (typeof rawPassword !== 'string' || typeof storedHash !== 'string' || !storedHash) {
        return false;
    }
    return bcrypt.compare(rawPassword, storedHash);
}

/**
 * Performs a constant-time bcrypt comparison even when `storedHash` is absent,
 * preventing timing side-channels from leaking account existence (CWE-208).
 *
 * @param {string} rawPassword - Candidate plaintext password.
 * @param {string | null | undefined} storedHash - Stored bcrypt hash or null.
 * @returns {Promise<boolean>} True only when `storedHash` exists and matches.
 */
async function verifyPasswordConstantTime(rawPassword, storedHash) {
    const hasHash = typeof storedHash === 'string' && storedHash.length > 0;
    const targetHash = hasHash ? storedHash : DUMMY_BCRYPT_HASH;
    const candidate = typeof rawPassword === 'string' ? rawPassword : '';
    const isMatch = await bcrypt.compare(candidate, targetHash);
    return hasHash && isMatch;
}

module.exports = {
    BCRYPT_SALT_ROUNDS,
    DUMMY_BCRYPT_HASH,
    hashPassword,
    verifyPassword,
    verifyPasswordConstantTime
};
