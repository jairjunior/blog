/******************************************************************************
 * @fileoverview Centralized JWT Signing/Verification & Auth Cookie Utilities
 *
 * Single source of truth for authentication cookies and purpose-bound JWTs:
 * - Pins `HS256` explicitly on sign and verify (mitigates algorithm confusion, CWE-347)
 * - Enforces explicit `purpose` claims (`session`, `email_verification`, `password_reset`)
 *   to prevent cross-flow token confusion
 * - Synchronizes session JWT TTL (`2h`) with `HttpOnly` cookie `maxAge` and ensures
 *   symmetric attributes (`httpOnly`, `secure`, `sameSite`, `path`) on set and clear
 *****************************************************************************/

const jwt = require('jsonwebtoken');
const env = require('../config/env');

const AUTH_COOKIE_NAME = 'authToken';
const VERIFY_CONTEXT_COOKIE_NAME = 'verifyContext';
const JWT_ALGORITHM = 'HS256';

const SESSION_TTL = '2h';
const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const VERIFICATION_TTL = '24h';
const PASSWORD_RESET_TTL = '15m';
const VERIFY_CONTEXT_MAX_AGE_MS = 2 * 60 * 1000;

/** Explicit token purposes preventing one flow's JWT from being accepted in another. */
const TOKEN_PURPOSE = Object.freeze({
    SESSION: 'session',
    EMAIL_VERIFICATION: 'email_verification',
    PASSWORD_RESET: 'password_reset',
    VERIFY_CONTEXT: 'verify_context'
});

/**
 * Returns base cookie attributes shared identically between `setAuthCookie`
 * and `clearAuthCookie` so browsers reliably clear the cookie on logout.
 *
 * @returns {import('express').CookieOptions} Base cookie options.
 */
function getAuthCookieBaseOptions() {
    return {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/'
    };
}

/**
 * Returns base cookie attributes for the short-lived post-registration context
 * cookie used on `/informacoes-para-verificar-conta`.
 *
 * @returns {import('express').CookieOptions} Base verify-context cookie options.
 */
function getVerifyContextCookieBaseOptions() {
    return {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'strict',
        path: '/'
    };
}

/**
 * Normalizes either a camelCase domain identity object or a snake_case MySQL
 * user row into the canonical camelCase session identity payload.
 *
 * @param {object} user - Domain user or DB row.
 * @returns {{ id: number, email: string, firstName: string, lastName: string, avatarUrl: string | null, role: string, isVerified: boolean }}
 */
function toSessionUser(user) {
    return {
        id: user.id,
        email: user.email,
        firstName: user.firstName ?? user.first_name,
        lastName: user.lastName ?? user.last_name,
        avatarUrl: user.avatarUrl ?? user.avatar_url ?? null,
        role: user.role,
        isVerified: Boolean(user.isVerified ?? user.is_verified)
    };
}

/**
 * Signs a session JWT bound to `TOKEN_PURPOSE.SESSION` with explicit `HS256`.
 *
 * @param {object} user - Canonical camelCase identity or snake_case DB user row.
 * @returns {string} Signed session JWT.
 */
function signSessionToken(user) {
    const identity = toSessionUser(user);
    return jwt.sign(
        {
            purpose: TOKEN_PURPOSE.SESSION,
            id: identity.id,
            email: identity.email,
            firstName: identity.firstName,
            lastName: identity.lastName,
            avatarUrl: identity.avatarUrl,
            role: identity.role,
            isVerified: identity.isVerified
        },
        env.jwtSecret,
        {
            algorithm: JWT_ALGORITHM,
            expiresIn: SESSION_TTL
        }
    );
}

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
 * Generates a session JWT and injects it into the Express response as an
 * `HttpOnly` cookie synchronized to the same 2-hour expiration.
 *
 * @param {import('express').Response} res - Express response object.
 * @param {object} user - Authenticated user record.
 */
function setAuthCookie(res, user) {
    const authToken = signSessionToken(user);
    res.cookie(AUTH_COOKIE_NAME, authToken, {
        ...getAuthCookieBaseOptions(),
        maxAge: SESSION_MAX_AGE_MS
    });
}

/**
 * Clears the authentication cookie using identical attributes to `setAuthCookie`.
 *
 * @param {import('express').Response} res - Express response object.
 */
function clearAuthCookie(res) {
    res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieBaseOptions());
}

/**
 * Sets a signed, ephemeral post-registration cookie (`2m`, `HttpOnly`, `SameSite=Strict`)
 * carrying display context (`firstName`, `email`) so `/informacoes-para-verificar-conta`
 * renders identically for both new accounts and duplicate-email anti-enumeration flows
 * without issuing an `authToken` session cookie.
 *
 * @param {import('express').Response} res - Express response object.
 * @param {{ firstName?: string, email?: string }} [context={}] - Display context.
 */
function setVerifyContextCookie(res, context = {}) {
    const token = jwt.sign(
        {
            purpose: TOKEN_PURPOSE.VERIFY_CONTEXT,
            firstName: context.firstName || '',
            email: context.email || ''
        },
        env.jwtSecret,
        {
            algorithm: JWT_ALGORITHM,
            expiresIn: '2m'
        }
    );

    res.cookie(VERIFY_CONTEXT_COOKIE_NAME, token, {
        ...getVerifyContextCookieBaseOptions(),
        maxAge: VERIFY_CONTEXT_MAX_AGE_MS
    });
}

/**
 * Verifies and extracts the signed post-registration cookie payload, or returns
 * null if absent, expired, tampered, or wrong purpose.
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {{ firstName: string, email: string } | null} Verified context or null.
 */
function readVerifyContextCookie(req) {
    const rawToken = req.cookies?.[VERIFY_CONTEXT_COOKIE_NAME];
    if (typeof rawToken !== 'string' || !rawToken) {
        return null;
    }

    try {
        const decoded = jwt.verify(rawToken, env.jwtSecret, {
            algorithms: [JWT_ALGORITHM]
        });
        if (
            !decoded ||
            typeof decoded !== 'object' ||
            decoded.purpose !== TOKEN_PURPOSE.VERIFY_CONTEXT
        ) {
            return null;
        }
        return {
            firstName: typeof decoded.firstName === 'string' ? decoded.firstName : '',
            email: typeof decoded.email === 'string' ? decoded.email : ''
        };
    } catch {
        return null;
    }
}

/**
 * Clears the ephemeral post-registration cookie immediately after consumption.
 *
 * @param {import('express').Response} res - Express response object.
 */
function clearVerifyContextCookie(res) {
    res.clearCookie(VERIFY_CONTEXT_COOKIE_NAME, getVerifyContextCookieBaseOptions());
}

/**
 * Verifies a session JWT, enforcing `HS256` and `purpose === 'session'`.
 * Throws if signature, algorithm, expiration, or purpose is invalid.
 *
 * @param {string} token - Raw `authToken` cookie value.
 * @returns {object} Decoded session payload.
 */
function verifySessionToken(token) {
    const decoded = jwt.verify(token, env.jwtSecret, {
        algorithms: [JWT_ALGORITHM]
    });

    if (!decoded || typeof decoded !== 'object' || decoded.purpose !== TOKEN_PURPOSE.SESSION) {
        throw new Error('Invalid session token purpose.');
    }

    return decoded;
}

/**
 * Signs a 24-hour email verification JWT bound to `TOKEN_PURPOSE.EMAIL_VERIFICATION`.
 *
 * @param {number} userId - Account numeric ID.
 * @param {string} userEmail - Normalized account email.
 * @returns {string} Signed verification JWT.
 */
function signVerificationToken(userId, userEmail) {
    return jwt.sign(
        {
            purpose: TOKEN_PURPOSE.EMAIL_VERIFICATION,
            userId,
            userEmail
        },
        env.jwtSecret,
        {
            algorithm: JWT_ALGORITHM,
            expiresIn: VERIFICATION_TTL
        }
    );
}

/**
 * Verifies an email verification JWT, enforcing `HS256` and expected purpose/fields.
 *
 * @param {string} token - Raw verification token from query string.
 * @returns {{ purpose: string, userId: number, userEmail: string }} Validated payload.
 */
function verifyVerificationToken(token) {
    const decoded = jwt.verify(token, env.jwtSecret, {
        algorithms: [JWT_ALGORITHM]
    });

    if (
        !decoded ||
        typeof decoded !== 'object' ||
        decoded.purpose !== TOKEN_PURPOSE.EMAIL_VERIFICATION ||
        !decoded.userId ||
        !decoded.userEmail
    ) {
        throw new Error('Invalid or malformed verification token.');
    }

    return decoded;
}

/**
 * Signs a single-use 15-minute password reset JWT using a secret derived from
 * `env.jwtSecret + currentPasswordHash`, automatically invalidating the token
 * as soon as the user's password changes.
 *
 * @param {number} userId - Account numeric ID.
 * @param {string} userEmail - Normalized account email.
 * @param {string} currentPasswordHash - Current bcrypt hash stored in DB.
 * @returns {string} Signed password reset JWT.
 */
function signPasswordResetToken(userId, userEmail, currentPasswordHash) {
    const uniqueSecret = env.jwtSecret + currentPasswordHash;
    return jwt.sign(
        {
            purpose: TOKEN_PURPOSE.PASSWORD_RESET,
            userId,
            userEmail
        },
        uniqueSecret,
        {
            algorithm: JWT_ALGORITHM,
            expiresIn: PASSWORD_RESET_TTL
        }
    );
}

/**
 * Verifies a password reset JWT against the user's current password hash,
 * enforcing `HS256` and `purpose === 'password_reset'`.
 *
 * @param {string} token - Raw reset token.
 * @param {string} currentPasswordHash - User's current bcrypt hash from DB.
 * @returns {{ purpose: string, userId: number, userEmail: string }} Validated payload.
 */
function verifyPasswordResetToken(token, currentPasswordHash) {
    const uniqueSecret = env.jwtSecret + currentPasswordHash;
    const decoded = jwt.verify(token, uniqueSecret, {
        algorithms: [JWT_ALGORITHM]
    });

    if (
        !decoded ||
        typeof decoded !== 'object' ||
        decoded.purpose !== TOKEN_PURPOSE.PASSWORD_RESET ||
        !decoded.userId ||
        !decoded.userEmail
    ) {
        throw new Error('Invalid or malformed password reset token.');
    }

    return decoded;
}

/**
 * Decodes a JWT payload WITHOUT verifying its signature.
 * Must ONLY be used to extract `userId` prior to fetching the user's current
 * password hash for `verifyPasswordResetToken()`.
 *
 * @param {string} token - Candidate JWT string.
 * @returns {object | null} Decoded payload object or null if malformed.
 */
function decodeTokenUnsafe(token) {
    if (typeof token !== 'string' || !token) {
        return null;
    }
    const decoded = jwt.decode(token);
    return decoded && typeof decoded === 'object' ? decoded : null;
}

module.exports = {
    AUTH_COOKIE_NAME,
    VERIFY_CONTEXT_COOKIE_NAME,
    JWT_ALGORITHM,
    TOKEN_PURPOSE,
    SESSION_TTL,
    SESSION_MAX_AGE_MS,
    VERIFICATION_TTL,
    PASSWORD_RESET_TTL,
    toSessionUser,
    buildVerificationUrl,
    buildPasswordResetUrl,
    signSessionToken,
    setAuthCookie,
    clearAuthCookie,
    setVerifyContextCookie,
    readVerifyContextCookie,
    clearVerifyContextCookie,
    verifySessionToken,
    signVerificationToken,
    verifyVerificationToken,
    signPasswordResetToken,
    verifyPasswordResetToken,
    decodeTokenUnsafe
};
