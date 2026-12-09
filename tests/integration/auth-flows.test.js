/******************************************************************************
 * @fileoverview HTTP Integration Tests — Authentication & Anti-Enumeration Flows
 *
 * Uses `supertest` against `createApp()` with `authService` mocked to verify:
 * - Uniform anti-enumeration on register (with signed `verifyContext` and zero
 *   `authToken` on duplicates), resend-verification, and password reset (CWE-204)
 * - Login cookie issuance, Open Redirect protection (CWE-601), and safe logout
 * - OWASP/NIST-aligned `/verificar-conta` (no auto-login for unauthenticated clicks;
 *   cookie renewal strictly for already-authenticated same-user sessions)
 *****************************************************************************/

const { describe, it, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const databasePool = require('../../src/config/database');
const authService = require('../../src/services/authService');
const authUtils = require('../../src/utils/authUtils');

const app = createApp();

/**
 * Extracts a named cookie string (`name=value`) from a `Set-Cookie` header array.
 *
 * @param {string[] | undefined} setCookieHeaders - Response `set-cookie` headers.
 * @param {string} cookieName - Target cookie name.
 * @returns {string | null} Raw `Set-Cookie` entry or null.
 */
function findSetCookie(setCookieHeaders, cookieName) {
    if (!Array.isArray(setCookieHeaders)) {
        return null;
    }
    return setCookieHeaders.find((c) => c.startsWith(`${cookieName}=`)) || null;
}

describe('Integration: Authentication, Anti-Enumeration & Account Verification Flows', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    after(async () => {
        await databasePool.end();
    });

    describe('POST /api/auth/register & GET /informacoes-para-verificar-conta (CWE-204)', () => {
        it('returns identical HTTP 201 JSON for new vs. duplicate email, issuing authToken ONLY for new accounts', async () => {
            // 1. New user registration
            mock.method(authService, 'registerUser', async () => ({
                user: {
                    id: 50,
                    email: 'new@test.local',
                    first_name: 'Ana',
                    last_name: 'Silva',
                    avatar_url: null,
                    role: 'reader',
                    is_verified: false
                },
                emailFailed: false
            }));

            const resNew = await request(app)
                .post('/api/auth/register')
                .set('Origin', 'http://localhost:3000')
                .send({
                    email: 'new@test.local',
                    firstName: 'Ana',
                    lastName: 'Silva',
                    password: 'Strong+Password=2026'
                });

            assert.equal(resNew.status, 201);
            assert.ok(findSetCookie(resNew.headers['set-cookie'], 'authToken'));
            assert.ok(findSetCookie(resNew.headers['set-cookie'], 'verifyContext'));
            mock.restoreAll();

            // 2. Duplicate email registration (ER_DUP_ENTRY)
            mock.method(authService, 'registerUser', async () => {
                const dupErr = new Error('Duplicate entry');
                dupErr.code = 'ER_DUP_ENTRY';
                throw dupErr;
            });

            const resDup = await request(app)
                .post('/api/auth/register')
                .set('Origin', 'http://localhost:3000')
                .send({
                    email: 'existing@test.local',
                    firstName: 'Ana',
                    lastName: 'Silva',
                    password: 'Strong+Password=2026'
                });

            // Identical status & JSON body, ZERO authToken cookie, valid verifyContext cookie
            assert.equal(resDup.status, 201);
            assert.deepEqual(resDup.body, resNew.body);
            assert.equal(findSetCookie(resDup.headers['set-cookie'], 'authToken'), null);
            const dupVerifyCookie = findSetCookie(resDup.headers['set-cookie'], 'verifyContext');
            assert.ok(dupVerifyCookie);

            // 3. Following redirectUrl with ONLY verifyContext renders the same 200 page (no /login bounce)
            const cookiePair = dupVerifyCookie.split(';')[0];
            const infoPage = await request(app)
                .get('/informacoes-para-verificar-conta')
                .set('Cookie', cookiePair);

            assert.equal(infoPage.status, 200);
            assert.ok(infoPage.text.includes('existing@test.local'));
        });
    });

    describe('POST /api/auth/login & POST /api/auth/logout', () => {
        it('rejects invalid payloads (400), rejects wrong credentials (401), and sets HttpOnly cookie + safe redirect (200)', async () => {
            // Invalid body (Type Confusion)
            const resBad = await request(app)
                .post('/api/auth/login')
                .set('Origin', 'http://localhost:3000')
                .send({ email: ['not-a-string'], password: 'abc' });
            assert.equal(resBad.status, 400);

            // Wrong credentials (verify controller passes { email, password } object contract)
            const badAuthSpy = mock.method(authService, 'authenticateUser', async () => ({
                authenticated: false,
                reason: 'email_not_found'
            }));
            const res401 = await request(app)
                .post('/api/auth/login')
                .set('Origin', 'http://localhost:3000')
                .send({ email: 'nobody@test.local', password: 'WrongPassword1!' });
            assert.equal(res401.status, 401);
            assert.deepEqual(badAuthSpy.mock.calls[0].arguments, [
                { email: 'nobody@test.local', password: 'WrongPassword1!' }
            ]);
            mock.restoreAll();

            // Valid credentials + Open Redirect attack in redirectTo
            mock.method(authService, 'authenticateUser', async () => ({
                authenticated: true,
                user: {
                    id: 10,
                    email: 'ana@test.local',
                    first_name: 'Ana',
                    last_name: 'Silva',
                    avatar_url: null,
                    role: 'reader',
                    is_verified: 1
                }
            }));
            const resOk = await request(app)
                .post('/api/auth/login')
                .set('Origin', 'http://localhost:3000')
                .send({
                    email: 'ana@test.local',
                    password: 'CorrectPassword1!',
                    redirectTo: '//evil.example/phish'
                });

            assert.equal(resOk.status, 200);
            assert.equal(resOk.body.redirectUrl, '/');
            const authCookie = findSetCookie(resOk.headers['set-cookie'], 'authToken');
            assert.ok(authCookie);
            assert.match(authCookie, /HttpOnly/i);
            assert.match(authCookie, /SameSite=Lax/i);
            assert.match(authCookie, /Path=\//i);
        });

        it('POST /api/auth/logout clears authToken and ignores external Referer (CWE-601)', async () => {
            const res = await request(app)
                .post('/api/auth/logout')
                .set('Origin', 'http://localhost:3000')
                .set('Referer', 'https://evil.example/steal');

            assert.equal(res.status, 302);
            assert.equal(res.headers.location, '/');
            const cleared = findSetCookie(res.headers['set-cookie'], 'authToken');
            assert.ok(cleared);
            assert.match(cleared, /Expires=Thu, 01 Jan 1970/i);
        });
    });

    describe('Anti-Enumeration on resend-verification & reset-password (CWE-204)', () => {
        it('returns identical HTTP 200 payload for not_found, already_verified, and sent on resend-verification', async () => {
            const bodies = [];
            for (const status of ['not_found', 'already_verified', 'sent']) {
                mock.method(authService, 'resendVerificationEmail', async () => ({
                    status,
                    user: { id: 1, email: 'u@test.local' }
                }));

                const res = await request(app)
                    .post('/api/auth/resend-verification-email')
                    .set('Origin', 'http://localhost:3000')
                    .send({ email: 'u@test.local' });

                assert.equal(res.status, 200);
                bodies.push(res.body);
                mock.restoreAll();
            }

            assert.deepEqual(bodies[0], bodies[1]);
            assert.deepEqual(bodies[1], bodies[2]);
        });

        it('returns identical HTTP 400 payload for user_not_found and invalid_or_expired on reset-password', async () => {
            mock.method(authService, 'resetUserPassword', async () => ({
                success: false,
                reason: 'user_not_found'
            }));
            const r1 = await request(app)
                .post('/api/auth/reset-password')
                .set('Origin', 'http://localhost:3000')
                .send({ resetToken: 'tok1', password: 'Strong+Password=2026' });
            mock.restoreAll();

            mock.method(authService, 'resetUserPassword', async () => ({
                success: false,
                reason: 'invalid_or_expired'
            }));
            const r2 = await request(app)
                .post('/api/auth/reset-password')
                .set('Origin', 'http://localhost:3000')
                .send({ resetToken: 'tok2', password: 'Strong+Password=2026' });

            assert.equal(r1.status, 400);
            assert.equal(r2.status, 400);
            assert.deepEqual(r1.body, r2.body);
        });
    });

    describe('GET /verificar-conta — No Email-Link Auto-Login (OWASP ASVS / NIST 800-63B)', () => {
        it('does NOT issue authToken for unauthenticated visitors and links CTA to /login', async () => {
            mock.method(authService, 'verifyAccountByToken', async () => ({
                status: 'verified',
                user: {
                    id: 10,
                    email: 'ana@test.local',
                    first_name: 'Ana',
                    last_name: 'Silva',
                    role: 'reader',
                    is_verified: true
                }
            }));

            const res = await request(app).get('/verificar-conta?verificationToken=valid-tok');

            assert.equal(res.status, 200);
            assert.equal(findSetCookie(res.headers['set-cookie'], 'authToken'), null);
            assert.ok(res.text.includes('href="/login"'));
        });

        it('renews authToken ONLY when the visitor is already logged into the exact same account', async () => {
            const existingSession = authUtils.signSessionToken({
                id: 10,
                email: 'ana@test.local',
                first_name: 'Ana',
                last_name: 'Silva',
                role: 'reader',
                is_verified: 0
            });

            mock.method(authService, 'verifyAccountByToken', async () => ({
                status: 'verified',
                user: {
                    id: 10,
                    email: 'ana@test.local',
                    first_name: 'Ana',
                    last_name: 'Silva',
                    role: 'reader',
                    is_verified: true
                }
            }));

            const res = await request(app)
                .get('/verificar-conta?verificationToken=valid-tok')
                .set('Cookie', `authToken=${existingSession}`);

            assert.equal(res.status, 200);
            assert.ok(findSetCookie(res.headers['set-cookie'], 'authToken'));
            assert.ok(res.text.includes('href="/"'));
        });
    });
});
