/******************************************************************************
 * @fileoverview HTTP Integration Tests — RBAC, Anti-IDOR, Comments & Rate Limits
 *
 * Uses `supertest` against `createApp()` to verify authorization and abuse
 * protection across protected API routes:
 * - RBAC & anti-IDOR on `/api/users/*` and `/api/articles` (CWE-862 / CWE-639)
 * - Comment creation at `POST /api/articles/:categorySlug/:articleSlug/comments`
 *   (expired token -> 401 TOKEN_EXPIRED, unverified -> 403, verified -> 201)
 * - Contact form rate limit strictly enforcing `docs/product/business-rules.md`
 *   (max 2 messages per 15 minutes per IP -> 3rd request blocked with 429)
 *****************************************************************************/

const { describe, it, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const databasePool = require('../../src/config/database');
const authUtils = require('../../src/utils/authUtils');
const userService = require('../../src/services/userService');
const commentService = require('../../src/services/commentService');
const emailService = require('../../src/services/emailService');

const app = createApp();

/**
 * Helper to mint a valid `authToken=<jwt>` Cookie header for test roles.
 */
function makeAuthCookieHeader({ id = 10, role = 'reader', isVerified = true } = {}) {
    const token = authUtils.signSessionToken({
        id,
        email: `${role}${id}@test.local`,
        first_name: 'Test',
        last_name: 'User',
        avatar_url: null,
        role,
        is_verified: isVerified ? 1 : 0
    });
    return `authToken=${token}`;
}

describe('Integration: RBAC, Anti-IDOR, Comment API & Contact Rate Limit', () => {
    afterEach(() => {
        mock.restoreAll();
        emailService.closeTransporter();
    });

    after(async () => {
        await databasePool.end();
    });

    describe('RBAC & Anti-IDOR on /api/users/* and /api/articles (OWASP A01)', () => {
        it('blocks unauthenticated callers on /api/users with 401 and non-admin readers with 403', async () => {
            const unauth = await request(app).get('/api/users');
            assert.equal(unauth.status, 401);

            const readerRes = await request(app)
                .get('/api/users')
                .set('Cookie', makeAuthCookieHeader({ id: 10, role: 'reader' }));
            assert.equal(readerRes.status, 403);
        });

        it('allows admin on GET /api/users and returns safe records without password hashes', async () => {
            mock.method(userService, 'listUsers', async () => [
                { id: 1, email: 'admin@test.local', role: 'admin', is_verified: 1 }
            ]);

            const res = await request(app)
                .get('/api/users')
                .set('Cookie', makeAuthCookieHeader({ id: 1, role: 'admin' }));

            assert.equal(res.status, 200);
            assert.equal(res.body.data.length, 1);
            assert.equal('password' in res.body.data[0], false);
        });

        it('blocks IDOR (reader 10 accessing user 99 -> 403), invalid ID "1abc" (-> 400), and allows self (-> 200)', async () => {
            const readerCookie = makeAuthCookieHeader({ id: 10, role: 'reader' });

            // IDOR attempt
            const idorRes = await request(app).get('/api/users/99').set('Cookie', readerCookie);
            assert.equal(idorRes.status, 403);

            // Invalid numeric ID
            const badIdRes = await request(app).get('/api/users/1abc').set('Cookie', readerCookie);
            assert.equal(badIdRes.status, 400);

            // Own profile lookup
            mock.method(userService, 'getUserProfile', async (id) => ({
                id,
                email: 'reader10@test.local',
                first_name: 'Test',
                last_name: 'User',
                role: 'reader',
                is_verified: 1
            }));
            const selfRes = await request(app).get('/api/users/10').set('Cookie', readerCookie);
            assert.equal(selfRes.status, 200);
            assert.equal(selfRes.body.data.id, 10);
        });

        it('restricts PUT /api/users/:id to admins (blocking reader self-update bypass -> 403)', async () => {
            const readerCookie = makeAuthCookieHeader({ id: 10, role: 'reader', isVerified: true });

            const readerPutRes = await request(app)
                .put('/api/users/10')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', readerCookie)
                .send({
                    first_name: 'Reader',
                    last_name: 'Bypass',
                    email: 'bypass@test.local'
                });
            assert.equal(readerPutRes.status, 403);

            const adminCookie = makeAuthCookieHeader({ id: 1, role: 'admin', isVerified: true });
            const badIdRes = await request(app)
                .put('/api/users/1abc')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', adminCookie)
                .send({
                    first_name: 'Admin',
                    last_name: 'Edit',
                    email: 'admin@test.local'
                });
            assert.equal(badIdRes.status, 400);

            // Admin updating a reader's email succeeds (200) and dispatches verification email
            mock.method(userService, 'updateUserProfile', async () => ({
                status: 'updated',
                emailChanged: true,
                verificationUrl:
                    'http://localhost:3000/verificar-conta?verificationToken=signed-tok',
                user: {
                    id: 10,
                    first_name: 'Reader',
                    last_name: 'Updated',
                    email: 'novo-email@test.local',
                    role: 'reader',
                    is_verified: 0
                }
            }));
            const sendVerifySpy = mock.method(
                emailService,
                'sendNewUserVerificationEmail',
                async () => ({})
            );

            const adminPutRes = await request(app)
                .put('/api/users/10')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', adminCookie)
                .send({
                    first_name: 'Reader',
                    last_name: 'Updated',
                    email: 'novo-email@test.local'
                });

            assert.equal(adminPutRes.status, 200);
            assert.equal(adminPutRes.body.emailChanged, true);
            assert.equal(adminPutRes.body.data.email, 'novo-email@test.local');
            assert.equal(sendVerifySpy.mock.callCount(), 1);
            assert.equal(sendVerifySpy.mock.calls[0].arguments[0], 'novo-email@test.local');
            assert.match(
                sendVerifySpy.mock.calls[0].arguments[2],
                /\/verificar-conta\?verificationToken=signed-tok$/
            );
        });

        it('protects POST /api/articles with RBAC (reader -> 403, verified admin -> 501)', async () => {
            const readerRes = await request(app)
                .post('/api/articles')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', makeAuthCookieHeader({ id: 10, role: 'reader', isVerified: true }))
                .send({});
            assert.equal(readerRes.status, 403);

            const adminRes = await request(app)
                .post('/api/articles')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', makeAuthCookieHeader({ id: 1, role: 'admin', isVerified: true }))
                .send({});
            assert.equal(adminRes.status, 501);
        });
    });

    describe('POST /api/articles/:categorySlug/:articleSlug/comments', () => {
        const endpoint = '/api/articles/ciberseguranca/csp-level-3/comments';

        it('returns 401 TOKEN_EXPIRED for invalid/expired cookies, 403 for unverified users, and 201 for verified users', async () => {
            // 1. Corrupt/expired session token -> 401 TOKEN_EXPIRED (triggers frontend reauth modal)
            const expiredRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', 'authToken=tampered.jwt.value')
                .send({ commentContent: 'Meu comentário' });
            assert.equal(expiredRes.status, 401);
            assert.equal(expiredRes.body.code, 'TOKEN_EXPIRED');

            // 2. Logged in but unverified email -> 403 Forbidden
            const unverifiedRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', makeAuthCookieHeader({ id: 10, role: 'reader', isVerified: false }))
                .send({ commentContent: 'Meu comentário' });
            assert.equal(unverifiedRes.status, 403);

            // 3. Verified user -> 201 Created
            mock.method(commentService, 'submitComment', async () => ({
                status: 'created',
                commentId: 321,
                articleId: 12
            }));
            const okRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', makeAuthCookieHeader({ id: 10, role: 'reader', isVerified: true }))
                .send({ commentContent: 'Excelente artigo técnico!' });
            assert.equal(okRes.status, 201);
            assert.equal(okRes.body.commentId, 321);
        });

        it('returns 400 on lexical block, 429 + Retry-After on cooldown, and 429 on 3-comment cap', async () => {
            const verifiedCookie = makeAuthCookieHeader({
                id: 11,
                role: 'reader',
                isVerified: true
            });

            // 1. Lexical filter block -> 400 Bad Request
            mock.method(commentService, 'submitComment', async () => ({
                status: 'blocked_lexical'
            }));
            const lexicalRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Conteúdo bloqueado pelo filtro' });
            assert.equal(lexicalRes.status, 400);
            assert.equal(lexicalRes.body.code, 'LEXICAL_FILTER_BLOCKED');
            mock.restoreAll();

            // 2. Progressive cooldown active -> 429 Too Many Requests + Retry-After
            mock.method(commentService, 'submitComment', async () => ({
                status: 'cooldown',
                remainingSeconds: 185,
                requiredSeconds: 300,
                articleId: 12
            }));
            const cooldownRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Comentário durante cooldown' });
            assert.equal(cooldownRes.status, 429);
            assert.equal(cooldownRes.body.code, 'COMMENT_COOLDOWN');
            assert.equal(cooldownRes.body.remainingSeconds, 185);
            assert.equal(cooldownRes.headers['retry-after'], '185');
            assert.ok(cooldownRes.body.messagePt.includes('3 minutos e 5 segundos'));
            mock.restoreAll();

            // 3. Per-article 3-comment limit reached -> 429 Too Many Requests
            mock.method(commentService, 'submitComment', async () => ({
                status: 'limit_reached',
                maxComments: 3,
                articleId: 12
            }));
            const limitRes = await request(app)
                .post(endpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Quarto comentário no artigo' });
            assert.equal(limitRes.status, 429);
            assert.equal(limitRes.body.code, 'COMMENT_LIMIT_REACHED');
            assert.ok(limitRes.body.messagePt.includes('limite máximo de 3 comentários'));
        });
    });

    describe('PATCH & DELETE /api/comments/:id (Author Edit & Author/Admin Delete)', () => {
        it('enforces auth, ID validation, lexical filter, anti-IDOR, and success on PATCH /api/comments/:id', async () => {
            const verifiedCookie = makeAuthCookieHeader({
                id: 10,
                role: 'reader',
                isVerified: true
            });

            // 1. Unauthenticated -> 401
            const unauthRes = await request(app)
                .patch('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .send({ commentContent: 'Editado' });
            assert.equal(unauthRes.status, 401);

            // 2. Invalid ID -> 400
            const badIdRes = await request(app)
                .patch('/api/comments/1abc')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Editado' });
            assert.equal(badIdRes.status, 400);

            // 3. Lexical block -> 400 LEXICAL_FILTER_BLOCKED
            mock.method(commentService, 'editComment', async () => ({
                status: 'blocked_lexical'
            }));
            const lexicalRes = await request(app)
                .patch('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Texto bloqueado' });
            assert.equal(lexicalRes.status, 400);
            assert.equal(lexicalRes.body.code, 'LEXICAL_FILTER_BLOCKED');
            mock.restoreAll();

            // 4. IDOR forbidden -> 403
            mock.method(commentService, 'editComment', async () => ({
                status: 'forbidden',
                articleId: 12,
                ownerId: 99
            }));
            const idorRes = await request(app)
                .patch('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Tentativa IDOR' });
            assert.equal(idorRes.status, 403);
            mock.restoreAll();

            // 5. Author valid edit -> 200
            mock.method(commentService, 'editComment', async () => ({
                status: 'updated',
                commentId: 50,
                articleId: 12
            }));
            const okRes = await request(app)
                .patch('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ commentContent: 'Comentário atualizado com sucesso!' });
            assert.equal(okRes.status, 200);
            assert.equal(okRes.body.success, true);
            assert.equal(okRes.body.commentId, 50);
        });

        it('enforces auth, ID validation, anti-IDOR, not_found, and author/admin deletion on DELETE /api/comments/:id', async () => {
            const readerCookie = makeAuthCookieHeader({ id: 10, role: 'reader', isVerified: true });
            const adminCookie = makeAuthCookieHeader({ id: 1, role: 'admin', isVerified: true });

            // 1. Unauthenticated -> 401
            const unauthRes = await request(app)
                .delete('/api/comments/50')
                .set('Origin', 'http://localhost:3000');
            assert.equal(unauthRes.status, 401);

            // 2. Invalid ID -> 400
            const badIdRes = await request(app)
                .delete('/api/comments/0')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', readerCookie);
            assert.equal(badIdRes.status, 400);

            // 3. IDOR forbidden -> 403
            mock.method(commentService, 'deleteComment', async () => ({
                status: 'forbidden',
                articleId: 12,
                ownerId: 99
            }));
            const idorRes = await request(app)
                .delete('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', readerCookie);
            assert.equal(idorRes.status, 403);
            mock.restoreAll();

            // 4. Not found -> 404
            mock.method(commentService, 'deleteComment', async () => ({
                status: 'not_found'
            }));
            const notFoundRes = await request(app)
                .delete('/api/comments/999')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', adminCookie);
            assert.equal(notFoundRes.status, 404);
            mock.restoreAll();

            // 5. Valid deletion by admin -> 200
            mock.method(commentService, 'deleteComment', async () => ({
                status: 'deleted',
                commentId: 50,
                articleId: 12,
                deletedByAdmin: true
            }));
            const okRes = await request(app)
                .delete('/api/comments/50')
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', adminCookie);
            assert.equal(okRes.status, 200);
            assert.equal(okRes.body.success, true);
            assert.equal(okRes.body.commentId, 50);
        });
    });

    describe('POST /api/contact — Business Rule Rate Limit (2 messages / 15 min per IP)', () => {
        it('allows 2 valid contact submissions and blocks the 3rd with HTTP 429 + Retry-After', async () => {
            emailService.setTransporter({
                sendMail: async () => ({ messageId: 'ok' }),
                close: () => {}
            });

            const payload = {
                name: 'Ana Silva',
                email: 'ana@test.local',
                subject: 'Contato técnico',
                message: 'Olá, gostaria de tirar uma dúvida sobre arquitetura Node.js.'
            };

            const r1 = await request(app)
                .post('/api/contact')
                .set('Origin', 'http://localhost:3000')
                .send(payload);
            assert.equal(r1.status, 200);

            const r2 = await request(app)
                .post('/api/contact')
                .set('Origin', 'http://localhost:3000')
                .send(payload);
            assert.equal(r2.status, 200);

            const r3 = await request(app)
                .post('/api/contact')
                .set('Origin', 'http://localhost:3000')
                .send(payload);
            assert.equal(r3.status, 429);
            assert.equal(r3.body.success, false);
            assert.ok(Number(r3.headers['retry-after']) >= 1);
        });
    });
});
