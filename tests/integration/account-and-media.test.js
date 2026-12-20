/******************************************************************************
 * @fileoverview HTTP Integration Tests — Reader Account Area & Private Media
 *
 * Tests Phase 4.4 end-to-end through Express (`createApp()` + `supertest`):
 * - `/conta` redirect & `/conta/informacoes` SSR (guest redirect, unverified
 *   inert dropdown buttons, protected admin/author Danger Zone)
 * - Hardened `/media/avatars/:filename` delivery (`nosniff`, `CSP: default-src 'none'`,
 *   path traversal blocking)
 * - `/api/account/*` Zero-Trust gates (`requireAuth` / `requireVerified`),
 *   avatar preset & custom upload validation, profile/password updates, and
 *   LGPD account deletion
 *****************************************************************************/

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const sharp = require('sharp');

const { createApp } = require('../../app');
const databasePool = require('../../src/config/database');
const accountService = require('../../src/services/accountService');
const emailService = require('../../src/services/emailService');
const { signSessionToken } = require('../../src/utils/authUtils');
const { deleteCustomAvatarFile, isCustomAvatar } = require('../../src/utils/avatarUtils');

const app = createApp();
const ORIGIN = 'http://localhost:3000';

function makeAuthCookie(overrides = {}) {
    const token = signSessionToken({
        id: 10,
        email: 'reader@example.com',
        first_name: 'Ana',
        last_name: 'Silva',
        avatar_url: null,
        role: 'reader',
        is_verified: 1,
        ...overrides
    });
    return `authToken=${token}`;
}

describe('Integration: Reader Account Area (/conta/*), /api/account/* & /media/avatars/*', () => {
    after(async () => {
        await databasePool.end();
    });

    describe('SSR /conta & /conta/informacoes', () => {
        it('redirects /conta to /conta/informacoes and redirects guests to login', async () => {
            const redirectRoot = await request(app).get('/conta');
            assert.equal(redirectRoot.status, 302);
            assert.equal(redirectRoot.headers.location, '/conta/informacoes');

            const guestRes = await request(app).get('/conta/informacoes');
            assert.equal(guestRes.status, 302);
            assert.equal(guestRes.headers.location, '/login?redirectTo=/conta/informacoes');
        });

        it('renders /conta/informacoes with disabled drawer items for unverified users and protected Danger Zone for admins', async (t) => {
            t.mock.method(accountService, 'getAccountSettingsData', async (userId) => ({
                user: {
                    id: userId,
                    email: userId === 1 ? 'admin@example.com' : 'unverified@example.com',
                    first_name: userId === 1 ? 'Jair' : 'Lucas',
                    last_name: 'Junior',
                    avatar_url: 'preset-default.webp',
                    role: userId === 1 ? 'admin' : 'reader',
                    is_verified: userId === 1 ? 1 : 0,
                    created_at: '2026-01-01T00:00:00Z'
                },
                avatarResolvedUrl: '/media/avatars/preset-default.webp',
                isAdmin: userId === 1,
                isAuthor: false,
                canSelfDelete: userId !== 1,
                presetAvatars: [
                    {
                        id: 'default',
                        filename: 'preset-default.webp',
                        label: 'Padrão',
                        url: '/media/avatars/preset-default.webp',
                        isSelected: true
                    }
                ]
            }));

            const unverifiedRes = await request(app)
                .get('/conta/informacoes')
                .set('Cookie', makeAuthCookie({ id: 20, is_verified: 0 }));
            assert.equal(unverifiedRes.status, 200);
            assert.ok(unverifiedRes.text.includes('Leitor(a)'));
            assert.ok(unverifiedRes.text.includes('Minhas reações'));
            assert.ok(unverifiedRes.text.includes('disabled title="Confirme seu e-mail'));
            assert.ok(unverifiedRes.text.includes('id="deleteAccountModal"'));

            const adminRes = await request(app)
                .get('/conta/informacoes')
                .set('Cookie', makeAuthCookie({ id: 1, role: 'admin', is_verified: 1 }));
            assert.equal(adminRes.status, 200);
            assert.ok(adminRes.text.includes('Administrador(a)'));
            assert.ok(adminRes.text.includes('Conta protegida (Administrador(a))'));
            assert.ok(adminRes.text.includes('href="/contato"'));
            assert.equal(adminRes.text.includes('id="deleteAccountModal"'), false);
        });
    });

    describe('Hardened Private Media Endpoint (/media/avatars/:filename)', () => {
        it('serves allowlisted WebP preset with strict security headers and blocks path traversal', async () => {
            const presetPath = path.resolve(
                __dirname,
                '../../storage/avatars/presets/preset-default.webp'
            );
            let createdTempFixture = false;
            if (!fs.existsSync(presetPath)) {
                fs.mkdirSync(path.dirname(presetPath), { recursive: true });
                // Minimal valid 1x1 WebP binary fixture for CI environments where media assets are untracked
                fs.writeFileSync(
                    presetPath,
                    Buffer.from(
                        '524946461a000000574542505650384c0d0000002f00000010071011118888fe0700',
                        'hex'
                    )
                );
                createdTempFixture = true;
            }

            try {
                const okRes = await request(app).get('/media/avatars/preset-default.webp');
                assert.equal(okRes.status, 200);
                assert.equal(okRes.headers['content-type'], 'image/webp');
                assert.equal(okRes.headers['x-content-type-options'], 'nosniff');
                assert.equal(okRes.headers['content-security-policy'], "default-src 'none'");

                const traversalRes = await request(app).get(
                    '/media/avatars/..%2F..%2Fpackage.json'
                );
                assert.equal(traversalRes.status, 404);

                const unknownRes = await request(app).get('/media/avatars/not-allowed.jpg');
                assert.equal(unknownRes.status, 404);
            } finally {
                if (createdTempFixture) {
                    fs.rmSync(presetPath, { force: true });
                }
            }
        });
    });

    describe('Reader Activity Drawer APIs (/api/account/saved-articles|reactions|comments)', () => {
        it('enforces requireAuth + requireVerified and validates query params', async (t) => {
            t.mock.method(accountService, 'getSavedArticles', async () => ({
                items: [],
                pagination: { page: 1, limit: 5, total: 0, totalPages: 1 }
            }));
            t.mock.method(accountService, 'getReactedArticles', async (_id, q) => ({
                filter: q.filter,
                items: [],
                pagination: { page: q.page, limit: q.limit, total: 0, totalPages: 1 }
            }));

            const guestRes = await request(app).get('/api/account/saved-articles');
            assert.equal(guestRes.status, 401);

            const unverifiedRes = await request(app)
                .get('/api/account/saved-articles')
                .set('Cookie', makeAuthCookie({ is_verified: 0 }));
            assert.equal(unverifiedRes.status, 403);

            const badLimitRes = await request(app)
                .get('/api/account/saved-articles?limit=99')
                .set('Cookie', makeAuthCookie());
            assert.equal(badLimitRes.status, 400);

            const okReactionsRes = await request(app)
                .get('/api/account/reactions?filter=all&limit=10&page=1')
                .set('Cookie', makeAuthCookie());
            assert.equal(okReactionsRes.status, 200);
            assert.equal(okReactionsRes.body.filter, 'all');
            assert.equal(okReactionsRes.body.pagination.limit, 10);
        });
    });

    describe('Account Mutations (Avatar Upload, Password Change, LGPD Delete)', () => {
        it('rejects non-image uploads with 400 and processes valid PNG uploads via multer + sharp', async (t) => {
            const savedFilenames = [];
            t.mock.method(accountService, 'uploadCustomAvatar', async (_userId, buffer) => {
                // Delegate directly to real sharp processor to verify end-to-end binary pipeline
                const {
                    processAndSaveCustomAvatar,
                    resolveAvatarUrl
                } = require('../../src/utils/avatarUtils');
                try {
                    const saved = await processAndSaveCustomAvatar(buffer);
                    savedFilenames.push(saved.filename);
                    return {
                        status: 'updated',
                        user: {
                            id: 10,
                            email: 'reader@example.com',
                            first_name: 'Ana',
                            last_name: 'Silva',
                            avatar_url: saved.filename,
                            role: 'reader',
                            is_verified: 1
                        },
                        avatarUrl: resolveAvatarUrl(saved.filename)
                    };
                } catch (err) {
                    if (err.code === 'INVALID_IMAGE') return { status: 'invalid_image' };
                    throw err;
                }
            });

            // Spoofed MIME with fake non-image bytes must be rejected by sharp
            const spoofedRes = await request(app)
                .post('/api/account/avatar')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie())
                .attach('avatar', Buffer.from('not-an-image'), {
                    filename: 'evil.png',
                    contentType: 'image/png'
                });
            assert.equal(spoofedRes.status, 400);

            // Real PNG image succeeds and returns /media/avatars/<uuid>.webp
            const realPng = await sharp({
                create: {
                    width: 40,
                    height: 40,
                    channels: 3,
                    background: { r: 29, g: 91, b: 104 }
                }
            })
                .png()
                .toBuffer();

            const okUploadRes = await request(app)
                .post('/api/account/avatar')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie())
                .attach('avatar', realPng, {
                    filename: 'avatar.png',
                    contentType: 'image/png'
                });
            assert.equal(okUploadRes.status, 200);
            assert.equal(isCustomAvatar(okUploadRes.body.avatarFilename), true);
            assert.match(okUploadRes.body.avatarUrl, /^\/media\/avatars\/[a-f0-9-]+\.webp$/i);

            for (const fname of savedFilenames) {
                await deleteCustomAvatarFile(fname);
            }
        });

        it('changes password and fires non-blocking security alert email, and blocks admin self-deletion', async (t) => {
            const alertSpy = t.mock.method(emailService, 'sendPasswordChangedEmail', async () => ({
                accepted: ['reader@example.com']
            }));
            t.mock.method(accountService, 'changeAccountPassword', async () => ({
                status: 'changed',
                user: {
                    id: 10,
                    email: 'reader@example.com',
                    first_name: 'Ana',
                    last_name: 'Silva',
                    avatar_url: null,
                    role: 'reader',
                    is_verified: 1
                }
            }));
            t.mock.method(accountService, 'deleteAccount', async (userId) => {
                if (userId === 1) return { status: 'protected_account', reason: 'admin' };
                return {
                    status: 'deleted',
                    deletedUser: { id: userId, email: 'reader@example.com' }
                };
            });

            const pwdRes = await request(app)
                .put('/api/account/password')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie())
                .send({
                    currentPassword: 'OldPassword1!',
                    newPassword: 'NewPassword2!',
                    confirmPassword: 'NewPassword2!'
                });
            assert.equal(pwdRes.status, 200);
            assert.equal(alertSpy.mock.callCount(), 1);

            const adminDelRes = await request(app)
                .delete('/api/account')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie({ id: 1, role: 'admin' }))
                .send({
                    currentPassword: 'AdminPassword1!',
                    confirmationText: 'OUT OF BOUNDS'
                });
            assert.equal(adminDelRes.status, 403);
            assert.equal(adminDelRes.body.code, 'PROTECTED_ACCOUNT');

            const readerDelRes = await request(app)
                .delete('/api/account')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie({ id: 10, role: 'reader' }))
                .send({
                    currentPassword: 'ReaderPassword1!',
                    confirmationText: 'OUT OF BOUNDS'
                });
            assert.equal(readerDelRes.status, 200);
            assert.ok(
                (readerDelRes.headers['set-cookie'] || []).some((c) => c.includes('authToken=;'))
            );
        });

        it('blocks unverified users from verified-only presets (403) and returns clean JSON 500 on unexpected service errors', async (t) => {
            t.mock.method(accountService, 'selectPresetAvatar', async () => ({
                status: 'verification_required'
            }));
            t.mock.method(accountService, 'getSavedArticles', async () => {
                throw new Error('Simulated DB outage');
            });

            const lockedRes = await request(app)
                .put('/api/account/avatar/preset')
                .set('Origin', ORIGIN)
                .set('Cookie', makeAuthCookie({ id: 20, is_verified: 0 }))
                .send({ presetFilename: 'preset-astronaut.webp' });
            assert.equal(lockedRes.status, 403);
            assert.equal(lockedRes.body.code, 'PRESET_REQUIRES_VERIFICATION');

            const errRes = await request(app)
                .get('/api/account/saved-articles')
                .set('Cookie', makeAuthCookie({ id: 10, is_verified: 1 }));
            assert.equal(errRes.status, 500);
            assert.equal(errRes.body.success, false);
            assert.ok(errRes.body.messagePt);
        });
    });
});
