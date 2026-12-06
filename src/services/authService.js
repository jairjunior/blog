/******************************************************************************
 * @fileoverview Authentication & Account Lifecycle Domain Service
 *
 * Centralizes authentication business logic decoupled from Express `req`/`res`
 * (SOLID SRP/DIP) so both API and SSR controllers share a single source of
 * truth and Phase 3 unit tests can validate invariants directly:
 * - Constant-time login comparison using a precomputed dummy bcrypt hash (CWE-208)
 * - Trusted URL construction exclusively from `env.appUrl` (anti-Host Header Injection, CWE-640)
 * - Single-point validation for single-use password reset and email verification tokens
 * - Idempotent account activation resilient to email-scanner prefetching
 *****************************************************************************/

const bcrypt = require('bcryptjs');
const env = require('../config/env');
const userModel = require('../models/userModel');
const emailService = require('./emailService');
const {
    signVerificationToken,
    verifyVerificationToken,
    signPasswordResetToken,
    verifyPasswordResetToken,
    decodeTokenUnsafe
} = require('../utils/authUtils');
const { getSafeRedirectTarget } = require('../utils/validators');

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Valid 60-character bcrypt hash (cost 12) used when a login email is not found,
 * equalizing response latency to mitigate timing-based account enumeration (CWE-208).
 */
const DUMMY_BCRYPT_HASH = '$2b$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';

/**
 * Builds an absolute account-verification URL from trusted `env.appUrl` (CWE-640).
 *
 * @param {string} verificationToken - Signed 24h verification JWT.
 * @returns {string} Trusted verification URL.
 */
function buildVerificationUrl(verificationToken) {
    return `${env.appUrl}/verificar-conta?verificationToken=${encodeURIComponent(verificationToken)}`;
}

/**
 * Builds an absolute password-reset URL from trusted `env.appUrl` (CWE-640).
 *
 * @param {string} resetToken - Signed 15m single-use reset JWT.
 * @returns {string} Trusted password reset URL.
 */
function buildPasswordResetUrl(resetToken) {
    return `${env.appUrl}/alterar-senha?resetToken=${encodeURIComponent(resetToken)}`;
}

/**
 * Registers a new reader account, persists the bcrypt hash, and dispatches the
 * 24-hour verification email. SMTP delivery failures are captured gracefully
 * so the created account is preserved and the controller can flag `emailFailed`.
 *
 * @param {object} payload - Validated registration fields.
 * @param {string} payload.email - Normalized lowercase email.
 * @param {string} payload.firstName - Trimmed first name.
 * @param {string} payload.lastName - Trimmed last name.
 * @param {string} payload.password - Validated raw password.
 * @returns {Promise<{ user: object, emailFailed: boolean, emailError?: Error }>}
 */
async function registerUser({ email, firstName, lastName, password }) {
    const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const newUserId = await userModel.createUser(email, firstName, lastName, hashedPassword);

    const verificationToken = signVerificationToken(newUserId, email);
    const verificationUrl = buildVerificationUrl(verificationToken);
    const fullName = `${firstName} ${lastName}`;

    let emailFailed = false;
    let emailError;

    try {
        await emailService.sendNewUserVerificationEmail(email, fullName, verificationUrl);
    } catch (err) {
        emailFailed = true;
        emailError = err;
    }

    const user = {
        id: newUserId,
        email,
        first_name: firstName,
        last_name: lastName,
        avatar_url: null,
        role: 'reader',
        is_verified: false
    };

    return { user, emailFailed, emailError };
}

/**
 * Authenticates a user by email and password with constant-time dummy hashing
 * when the email does not exist (mitigates timing enumeration, CWE-208).
 *
 * @param {object} credentials - Validated login credentials.
 * @param {string} credentials.email - Normalized lowercase email.
 * @param {string} credentials.password - Candidate raw password.
 * @returns {Promise<{ authenticated: boolean, reason?: string, user?: object }>}
 */
async function authenticateUser({ email, password }) {
    const user = await userModel.getUserByEmail(email);

    if (!user) {
        await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
        return { authenticated: false, reason: 'email_not_found' };
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
        return { authenticated: false, reason: 'wrong_password', user };
    }

    return { authenticated: true, user };
}

/**
 * Initiates a password recovery request if the email belongs to an existing user.
 *
 * @param {string} email - Normalized lowercase email.
 * @returns {Promise<{ found: boolean, user?: object }>}
 */
async function requestPasswordReset(email) {
    const user = await userModel.getUserByEmail(email);
    if (!user) {
        return { found: false };
    }

    const resetToken = signPasswordResetToken(user.id, user.email, user.password);
    const resetUrl = buildPasswordResetUrl(resetToken);
    const fullName = `${user.first_name} ${user.last_name}`;

    await emailService.sendResetPasswordEmail(user.email, fullName, resetUrl);
    return { found: true, user };
}

/**
 * Validates a single-use password reset token against the user's current
 * database record and password hash (shared by both API and SSR reset flows).
 *
 * @param {string} resetToken - Candidate password reset JWT.
 * @returns {Promise<{ valid: boolean, reason?: string, user?: object, tokenEmail?: string, error?: Error }>}
 */
async function validatePasswordResetToken(resetToken) {
    const decoded = decodeTokenUnsafe(resetToken);
    if (!decoded || !decoded.userId || !decoded.userEmail) {
        return { valid: false, reason: 'malformed' };
    }

    const user = await userModel.getUserById(decoded.userId);
    if (!user) {
        return { valid: false, reason: 'user_not_found' };
    }

    if (decoded.userEmail !== user.email) {
        return {
            valid: false,
            reason: 'email_mismatch',
            user,
            tokenEmail: decoded.userEmail
        };
    }

    try {
        verifyPasswordResetToken(resetToken, user.password);
    } catch (error) {
        return { valid: false, reason: 'invalid_or_expired', user, error };
    }

    return { valid: true, user };
}

/**
 * Validates a reset token and updates the user's password hash (which
 * automatically invalidates the single-use reset token).
 *
 * @param {string} resetToken - Candidate password reset JWT.
 * @param {string} newPassword - Validated new raw password.
 * @returns {Promise<{ success: boolean, reason?: string, user?: object, tokenEmail?: string, error?: Error }>}
 */
async function resetUserPassword(resetToken, newPassword) {
    const validation = await validatePasswordResetToken(resetToken);
    if (!validation.valid) {
        return { success: false, ...validation };
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    await userModel.updatePasswordById(validation.user.id, hashedPassword);

    return { success: true, user: validation.user };
}

/**
 * Re-dispatches a 24-hour verification email only when the account exists and
 * is still unverified. Returns internal status so the controller can emit a
 * uniform anti-enumeration response (CWE-204).
 *
 * @param {string} email - Normalized lowercase email.
 * @returns {Promise<{ status: 'not_found' | 'already_verified' | 'sent', user?: object }>}
 */
async function resendVerificationEmail(email) {
    const user = await userModel.getUserByEmail(email);
    if (!user) {
        return { status: 'not_found' };
    }

    if (user.is_verified) {
        return { status: 'already_verified', user };
    }

    const verificationToken = signVerificationToken(user.id, user.email);
    const verificationUrl = buildVerificationUrl(verificationToken);
    const fullName = `${user.first_name} ${user.last_name}`;

    await emailService.sendNewUserVerificationEmail(user.email, fullName, verificationUrl);
    return { status: 'sent', user };
}

/**
 * Verifies an email activation JWT and idempotently activates the user's account.
 * Tags unexpected DB errors with `error.stage` (`'db_fetch'` or `'db_update'`)
 * for accurate forensic event logging.
 *
 * @param {string} verificationToken - Candidate verification JWT from URL query.
 * @returns {Promise<{ status: 'invalid_token' | 'user_mismatch' | 'verified' | 'already_verified', user?: object, decoded?: object, error?: Error }>}
 */
async function verifyAccountByToken(verificationToken) {
    let decoded;
    try {
        decoded = verifyVerificationToken(verificationToken);
    } catch (error) {
        return { status: 'invalid_token', error };
    }

    let user;
    try {
        user = await userModel.getUserById(decoded.userId);
    } catch (dbFetchError) {
        dbFetchError.stage = 'db_fetch';
        throw dbFetchError;
    }

    if (!user || user.email !== decoded.userEmail) {
        return { status: 'user_mismatch', decoded, user };
    }

    if (user.is_verified) {
        return { status: 'already_verified', user };
    }

    try {
        await userModel.updateVerificationStatusById(user.id, true);
    } catch (dbUpdateError) {
        dbUpdateError.stage = 'db_update';
        throw dbUpdateError;
    }

    return {
        status: 'verified',
        user: { ...user, is_verified: true }
    };
}

/**
 * Validates a `Referer` header against trusted `env.appOrigin` to compute a
 * safe internal post-logout redirect path (CWE-601).
 *
 * @param {unknown} refererHeader - Raw `Referer` HTTP header value.
 * @returns {string} Safe relative internal redirect path (defaults to `'/'`).
 */
function getSafeLogoutRedirect(refererHeader) {
    if (typeof refererHeader !== 'string' || !refererHeader.trim()) {
        return '/';
    }

    try {
        const parsedUrl = new URL(refererHeader);
        if (
            parsedUrl.origin === env.appOrigin &&
            (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:')
        ) {
            return getSafeRedirectTarget(`${parsedUrl.pathname}${parsedUrl.search}`, '/');
        }
    } catch {
        return '/';
    }

    return '/';
}

module.exports = {
    BCRYPT_SALT_ROUNDS,
    DUMMY_BCRYPT_HASH,
    buildVerificationUrl,
    buildPasswordResetUrl,
    registerUser,
    authenticateUser,
    requestPasswordReset,
    validatePasswordResetToken,
    resetUserPassword,
    resendVerificationEmail,
    verifyAccountByToken,
    getSafeLogoutRedirect
};
