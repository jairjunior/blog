/******************************************************************************
 * @fileoverview Unit Tests for Auth Domain Service (`src/services/authService.js`)
 *
 * Uses native `mock.method()` to isolate `userModel` and `emailService` with
 * zero MySQL or SMTP connections. Verifies trusted `env.appUrl` links (CWE-640),
 * constant-time dummy bcrypt hashing (CWE-208), password reset validation,
 * SMTP fault tolerance on registration, idempotent verification, and safe
 * post-logout Referer validation (CWE-601).
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const env = require('../../src/config/env');
const userModel = require('../../src/models/userModel');
const emailService = require('../../src/services/emailService');
const authUtils = require('../../src/utils/authUtils');
const authService = require('../../src/services/authService');

describe('authService.js — Authentication & Account Lifecycle Domain Rules', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    describe('Trusted URL Builders & Safe Logout Redirect (CWE-640 / CWE-601)', () => {
        it('builds verification and reset URLs strictly from env.appUrl with URI encoding', () => {
            const verUrl = authService.buildVerificationUrl('tok+1/2');
            const rstUrl = authService.buildPasswordResetUrl('rst+3/4');

            assert.equal(verUrl, `${env.appUrl}/verificar-conta?verificationToken=tok%2B1%2F2`);
            assert.equal(rstUrl, `${env.appUrl}/alterar-senha?resetToken=rst%2B3%2F4`);
        });

        it('getSafeLogoutRedirect() allows same-origin Referer and blocks external or malformed URLs', () => {
            assert.equal(
                authService.getSafeLogoutRedirect(`${env.appOrigin}/artigos/ciberseguranca?p=2`),
                '/artigos/ciberseguranca?p=2'
            );
            assert.equal(authService.getSafeLogoutRedirect('https://evil.example/phish'), '/');
            assert.equal(authService.getSafeLogoutRedirect(`${'javascript'}:alert(1)`), '/');
            assert.equal(authService.getSafeLogoutRedirect('not-a-valid-url'), '/');
            assert.equal(authService.getSafeLogoutRedirect(undefined), '/');
        });
    });

    describe('registerUser()', () => {
        it('hashes password with bcrypt, persists user, and sends verification email using env.appUrl', async () => {
            // Arrange
            mock.method(bcrypt, 'hash', async () => '$2b$12$mockedhashvalue');
            const createMock = mock.method(userModel, 'createUser', async () => 101);
            const emailMock = mock.method(
                emailService,
                'sendNewUserVerificationEmail',
                async () => ({ messageId: 'ok' })
            );

            // Act
            const result = await authService.registerUser({
                email: 'ana@test.local',
                firstName: 'Ana',
                lastName: 'Silva',
                password: 'Strong+Password=2026'
            });

            // Assert
            assert.equal(createMock.mock.callCount(), 1);
            assert.equal(emailMock.mock.callCount(), 1);
            assert.ok(
                emailMock.mock.calls[0].arguments[2].startsWith(`${env.appUrl}/verificar-conta`)
            );
            assert.equal(result.emailFailed, false);
            assert.equal(result.user.id, 101);
            assert.equal(result.user.role, 'reader');
            assert.equal(result.user.is_verified, false);
        });

        it('preserves the created account and flags emailFailed=true when SMTP fails', async () => {
            mock.method(bcrypt, 'hash', async () => '$2b$12$mockedhashvalue');
            mock.method(userModel, 'createUser', async () => 102);
            mock.method(emailService, 'sendNewUserVerificationEmail', async () => {
                throw new Error('SMTP connection timeout');
            });

            const result = await authService.registerUser({
                email: 'bob@test.local',
                firstName: 'Bob',
                lastName: 'Lima',
                password: 'Strong+Password=2026'
            });

            assert.equal(result.user.id, 102);
            assert.equal(result.emailFailed, true);
            assert.match(result.emailError.message, /SMTP connection timeout/);
        });
    });

    describe('authenticateUser() (CWE-208 Timing Attack Guard)', () => {
        it('runs bcrypt.compare against DUMMY_BCRYPT_HASH when email is not found', async () => {
            mock.method(userModel, 'getUserByEmail', async () => null);
            const compareSpy = mock.method(bcrypt, 'compare', async () => false);

            const result = await authService.authenticateUser({
                email: 'missing@test.local',
                password: 'AnyPassword1!'
            });

            assert.equal(result.authenticated, false);
            assert.equal(result.reason, 'email_not_found');
            assert.equal(compareSpy.mock.callCount(), 1);
            assert.equal(compareSpy.mock.calls[0].arguments[1], authService.DUMMY_BCRYPT_HASH);
        });

        it('returns wrong_password when user exists but password does not match', async () => {
            const fakeUser = { id: 7, email: 'ana@test.local', password: '$2b$12$storedhash' };
            mock.method(userModel, 'getUserByEmail', async () => fakeUser);
            mock.method(bcrypt, 'compare', async () => false);

            const result = await authService.authenticateUser({
                email: 'ana@test.local',
                password: 'WrongPassword1!'
            });

            assert.equal(result.authenticated, false);
            assert.equal(result.reason, 'wrong_password');
            assert.equal(result.user.id, 7);
        });

        it('returns authenticated=true and user record when credentials match', async () => {
            const fakeUser = { id: 7, email: 'ana@test.local', password: '$2b$12$storedhash' };
            mock.method(userModel, 'getUserByEmail', async () => fakeUser);
            mock.method(bcrypt, 'compare', async () => true);

            const result = await authService.authenticateUser({
                email: 'ana@test.local',
                password: 'CorrectPassword1!'
            });

            assert.equal(result.authenticated, true);
            assert.equal(result.user.id, 7);
        });
    });

    describe('validatePasswordResetToken() & resetUserPassword()', () => {
        it('rejects malformed tokens, missing users, mismatched emails, and changed password hashes', async () => {
            // 1. Malformed token
            const malformed = await authService.validatePasswordResetToken('not-a-jwt');
            assert.equal(malformed.valid, false);
            assert.equal(malformed.reason, 'malformed');

            const token = authUtils.signPasswordResetToken(5, 'ana@test.local', 'hash_v1');

            // 2. Missing user
            mock.method(userModel, 'getUserById', async () => null);
            const missing = await authService.validatePasswordResetToken(token);
            assert.equal(missing.valid, false);
            assert.equal(missing.reason, 'user_not_found');
            mock.restoreAll();

            // 3. Email mismatch between token payload and DB
            mock.method(userModel, 'getUserById', async () => ({
                id: 5,
                email: 'other@test.local',
                password: 'hash_v1'
            }));
            const mismatch = await authService.validatePasswordResetToken(token);
            assert.equal(mismatch.valid, false);
            assert.equal(mismatch.reason, 'email_mismatch');
            mock.restoreAll();

            // 4. Password already changed (invalidates single-use token)
            mock.method(userModel, 'getUserById', async () => ({
                id: 5,
                email: 'ana@test.local',
                password: 'hash_v2_changed'
            }));
            const stale = await authService.validatePasswordResetToken(token);
            assert.equal(stale.valid, false);
            assert.equal(stale.reason, 'invalid_or_expired');
        });

        it('resets password and persists new hash when reset token is valid', async () => {
            const token = authUtils.signPasswordResetToken(5, 'ana@test.local', 'hash_v1');
            mock.method(userModel, 'getUserById', async () => ({
                id: 5,
                email: 'ana@test.local',
                password: 'hash_v1'
            }));
            mock.method(bcrypt, 'hash', async () => 'hash_v2_new');
            const updateMock = mock.method(userModel, 'updatePasswordById', async () => ({
                affectedRows: 1
            }));

            const result = await authService.resetUserPassword(token, 'NewStrong+Pass1');

            assert.equal(result.success, true);
            assert.equal(result.user.id, 5);
            assert.equal(updateMock.mock.callCount(), 1);
            assert.deepEqual(updateMock.mock.calls[0].arguments, [5, 'hash_v2_new']);
        });
    });

    describe('resendVerificationEmail()', () => {
        it('returns not_found or already_verified without sending email, and sends only for pending accounts', async () => {
            const emailMock = mock.method(
                emailService,
                'sendNewUserVerificationEmail',
                async () => ({})
            );

            mock.method(userModel, 'getUserByEmail', async () => null);
            assert.equal(
                (await authService.resendVerificationEmail('x@test.local')).status,
                'not_found'
            );
            assert.equal(emailMock.mock.callCount(), 0);
            mock.restoreAll();

            const emailMock2 = mock.method(
                emailService,
                'sendNewUserVerificationEmail',
                async () => ({})
            );
            mock.method(userModel, 'getUserByEmail', async () => ({
                id: 3,
                email: 'verified@test.local',
                is_verified: 1
            }));
            assert.equal(
                (await authService.resendVerificationEmail('verified@test.local')).status,
                'already_verified'
            );
            assert.equal(emailMock2.mock.callCount(), 0);
            mock.restoreAll();

            const emailMock3 = mock.method(
                emailService,
                'sendNewUserVerificationEmail',
                async () => ({})
            );
            mock.method(userModel, 'getUserByEmail', async () => ({
                id: 4,
                email: 'pending@test.local',
                first_name: 'Ana',
                last_name: 'Silva',
                is_verified: 0
            }));
            const sent = await authService.resendVerificationEmail('pending@test.local');
            assert.equal(sent.status, 'sent');
            assert.equal(emailMock3.mock.callCount(), 1);
        });
    });

    describe('verifyAccountByToken() (Idempotency & Error Stages)', () => {
        it('activates unverified accounts and treats already-verified accounts idempotently', async () => {
            const verToken = authUtils.signVerificationToken(8, 'ana@test.local');

            // First click: activates account
            mock.method(userModel, 'getUserById', async () => ({
                id: 8,
                email: 'ana@test.local',
                first_name: 'Ana',
                is_verified: 0
            }));
            const updateMock = mock.method(userModel, 'updateVerificationStatusById', async () => ({
                affectedRows: 1
            }));

            const first = await authService.verifyAccountByToken(verToken);
            assert.equal(first.status, 'verified');
            assert.equal(first.user.is_verified, true);
            assert.equal(updateMock.mock.callCount(), 1);
            mock.restoreAll();

            // Second click (e.g. email scanner prefetch): idempotent, zero DB UPDATE
            mock.method(userModel, 'getUserById', async () => ({
                id: 8,
                email: 'ana@test.local',
                first_name: 'Ana',
                is_verified: 1
            }));
            const updateMock2 = mock.method(
                userModel,
                'updateVerificationStatusById',
                async () => ({
                    affectedRows: 1
                })
            );

            const second = await authService.verifyAccountByToken(verToken);
            assert.equal(second.status, 'already_verified');
            assert.equal(updateMock2.mock.callCount(), 0);
        });

        it('rejects invalid tokens, mismatched emails, and tags DB errors with stage', async () => {
            const invalid = await authService.verifyAccountByToken('bad-token');
            assert.equal(invalid.status, 'invalid_token');

            const verToken = authUtils.signVerificationToken(8, 'ana@test.local');
            mock.method(userModel, 'getUserById', async () => ({
                id: 8,
                email: 'changed@test.local',
                is_verified: 0
            }));
            const mismatch = await authService.verifyAccountByToken(verToken);
            assert.equal(mismatch.status, 'user_mismatch');
            mock.restoreAll();

            // DB fetch error carries stage='db_fetch'
            mock.method(userModel, 'getUserById', async () => {
                throw new Error('DB read failed');
            });
            await assert.rejects(
                async () => authService.verifyAccountByToken(verToken),
                (err) => err.stage === 'db_fetch'
            );
            mock.restoreAll();

            // DB update error carries stage='db_update'
            mock.method(userModel, 'getUserById', async () => ({
                id: 8,
                email: 'ana@test.local',
                is_verified: 0
            }));
            mock.method(userModel, 'updateVerificationStatusById', async () => {
                throw new Error('DB write failed');
            });
            await assert.rejects(
                async () => authService.verifyAccountByToken(verToken),
                (err) => err.stage === 'db_update'
            );
        });
    });
});
