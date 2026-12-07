/******************************************************************************
 * @fileoverview Unit Tests for JWT & Cookie Utilities (`src/utils/authUtils.js`)
 *
 * Verifies HS256 algorithm pinning (CWE-347), cross-flow token-purpose
 * separation, single-use password reset invalidation, symmetric set/clear
 * auth cookies, and signed ephemeral `verifyContext` cookies.
 *****************************************************************************/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const authUtils = require('../../src/utils/authUtils');

const SAMPLE_USER = Object.freeze({
    id: 42,
    email: 'reader@test.local',
    first_name: 'Ana',
    last_name: 'Silva',
    avatar_url: null,
    role: 'reader',
    is_verified: 1
});

describe('authUtils.js — JWT Purpose Isolation & Cookie Symmetry', () => {
    describe('Session vs. Verification Token Isolation', () => {
        it('signs and verifies a valid session token with HS256 and purpose=session', () => {
            const token = authUtils.signSessionToken(SAMPLE_USER);
            const decoded = authUtils.verifySessionToken(token);

            assert.equal(decoded.purpose, authUtils.TOKEN_PURPOSE.SESSION);
            assert.equal(decoded.id, 42);
            assert.equal(decoded.isVerified, true);
        });

        it('rejects a verification token when presented as a session token (Token Confusion)', () => {
            const verificationToken = authUtils.signVerificationToken(42, 'reader@test.local');

            assert.throws(
                () => authUtils.verifySessionToken(verificationToken),
                /Invalid session token purpose/
            );
        });

        it('rejects a session token when presented to verifyVerificationToken()', () => {
            const sessionToken = authUtils.signSessionToken(SAMPLE_USER);

            assert.throws(
                () => authUtils.verifyVerificationToken(sessionToken),
                /Invalid or malformed verification token/
            );
        });

        it('rejects forged unsigned alg:none JWTs (CWE-347)', () => {
            const forgedNoneToken = jwt.sign(
                { purpose: authUtils.TOKEN_PURPOSE.SESSION, id: 1, role: 'admin' },
                '',
                { algorithm: 'none' }
            );

            assert.throws(() => authUtils.verifySessionToken(forgedNoneToken));
        });
    });

    describe('Single-Use Password Reset Tokens', () => {
        it('verifies with the current password hash and invalidates immediately after hash change', () => {
            const resetToken = authUtils.signPasswordResetToken(
                42,
                'reader@test.local',
                'bcrypt_hash_v1'
            );

            const decoded = authUtils.verifyPasswordResetToken(resetToken, 'bcrypt_hash_v1');
            assert.equal(decoded.userId, 42);
            assert.equal(decoded.purpose, authUtils.TOKEN_PURPOSE.PASSWORD_RESET);

            // Once password changes, the derived secret changes and old token fails
            assert.throws(() => authUtils.verifyPasswordResetToken(resetToken, 'bcrypt_hash_v2'));
        });

        it('decodeTokenUnsafe() returns payload object or null for malformed strings', () => {
            const resetToken = authUtils.signPasswordResetToken(42, 'reader@test.local', 'hash');
            const unsafe = authUtils.decodeTokenUnsafe(resetToken);

            assert.equal(unsafe.userId, 42);
            assert.equal(authUtils.decodeTokenUnsafe('not.a.jwt'), null);
            assert.equal(authUtils.decodeTokenUnsafe(null), null);
        });
    });

    describe('Cookie Symmetry & Signed verifyContext', () => {
        it('uses identical httpOnly, secure, sameSite, and path flags on setAuthCookie and clearAuthCookie', () => {
            let setCall;
            let clearCall;
            const fakeRes = {
                cookie: (name, value, options) => {
                    setCall = { name, value, options };
                },
                clearCookie: (name, options) => {
                    clearCall = { name, options };
                }
            };

            authUtils.setAuthCookie(fakeRes, SAMPLE_USER);
            authUtils.clearAuthCookie(fakeRes);

            assert.equal(setCall.name, authUtils.AUTH_COOKIE_NAME);
            assert.equal(clearCall.name, authUtils.AUTH_COOKIE_NAME);
            assert.equal(setCall.options.httpOnly, true);
            assert.equal(setCall.options.maxAge, authUtils.SESSION_MAX_AGE_MS);
            assert.equal(setCall.options.httpOnly, clearCall.options.httpOnly);
            assert.equal(setCall.options.secure, clearCall.options.secure);
            assert.equal(setCall.options.sameSite, clearCall.options.sameSite);
            assert.equal(setCall.options.path, clearCall.options.path);
            assert.equal(setCall.options.path, '/');
        });

        it('signs and verifies verifyContext cookie and rejects tampered or wrong-purpose tokens', () => {
            let savedCookie;
            const fakeRes = {
                cookie: (name, value, options) => {
                    savedCookie = { name, value, options };
                }
            };

            authUtils.setVerifyContextCookie(fakeRes, {
                firstName: 'Ana',
                email: 'ana@test.local'
            });

            assert.equal(savedCookie.name, authUtils.VERIFY_CONTEXT_COOKIE_NAME);
            assert.equal(savedCookie.options.sameSite, 'strict');
            assert.equal(savedCookie.options.httpOnly, true);

            const ctx = authUtils.readVerifyContextCookie({
                cookies: { [authUtils.VERIFY_CONTEXT_COOKIE_NAME]: savedCookie.value }
            });
            assert.deepEqual(ctx, { firstName: 'Ana', email: 'ana@test.local' });

            // Tampered token returns null
            assert.equal(
                authUtils.readVerifyContextCookie({
                    cookies: { [authUtils.VERIFY_CONTEXT_COOKIE_NAME]: `${savedCookie.value}x` }
                }),
                null
            );

            // Session token presented as verifyContext returns null
            const sessionToken = authUtils.signSessionToken(SAMPLE_USER);
            assert.equal(
                authUtils.readVerifyContextCookie({
                    cookies: { [authUtils.VERIFY_CONTEXT_COOKIE_NAME]: sessionToken }
                }),
                null
            );
        });
    });
});
