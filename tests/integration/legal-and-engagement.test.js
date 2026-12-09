/******************************************************************************
 * @fileoverview HTTP Integration Tests — Legal Pages, security.txt & Engagement API
 *
 * Uses `supertest` against `createApp()` to verify Phase 4.3 endpoints:
 * - Legal & compliance views (`/privacidade`, `/termos`, `/seguranca`)
 * - RFC 9116 `/.well-known/security.txt`
 * - Article reactions (`PUT /api/articles/:cat/:slug/reaction`)
 * - Article bookmarks (`PUT` & `DELETE /api/articles/:cat/:slug/save`)
 *****************************************************************************/

const { describe, it, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const env = require('../../src/config/env');
const databasePool = require('../../src/config/database');
const authUtils = require('../../src/utils/authUtils');
const articleEngagementService = require('../../src/services/articleEngagementService');

function makeAuthCookieHeader(user) {
    const token = authUtils.signSessionToken({
        id: user.id,
        first_name: 'Ana',
        last_name: 'Silva',
        email: 'ana@test.local',
        role: user.role || 'reader',
        is_verified: user.isVerified ? 1 : 0
    });
    return `authToken=${token}`;
}

describe('Integration: Legal Pages, RFC 9116 security.txt & Article Engagement API', () => {
    const app = createApp();

    afterEach(() => {
        mock.restoreAll();
    });

    after(async () => {
        await databasePool.end();
    });

    describe('Legal Pages & /.well-known/security.txt', () => {
        it('renders /privacidade, /termos, and /seguranca with HTTP 200 and outOfBounds branding', async () => {
            const [privacy, terms, security] = await Promise.all([
                request(app).get('/privacidade'),
                request(app).get('/termos'),
                request(app).get('/seguranca')
            ]);

            assert.equal(privacy.status, 200);
            assert.match(privacy.text, /Política de Privacidade/);
            assert.match(privacy.text, /LGPD/);

            assert.equal(terms.status, 200);
            assert.match(terms.text, /Termos de Uso/);

            assert.equal(security.status, 200);
            assert.match(security.text, /Política de Segurança/);
            assert.match(security.text, /\/\.well-known\/security\.txt/);
        });

        it('serves RFC 9116 metadata at /.well-known/security.txt as text/plain', async () => {
            const res = await request(app).get('/.well-known/security.txt');

            assert.equal(res.status, 200);
            assert.match(res.headers['content-type'], /text\/plain/);
            assert.ok(res.text.includes(`Contact: ${env.appUrl}/contato`));
            assert.ok(res.text.includes('Expires:'));
            assert.ok(res.text.includes(`Canonical: ${env.appUrl}/.well-known/security.txt`));
            assert.ok(res.text.includes(`Policy: ${env.appUrl}/seguranca`));
            assert.ok(res.text.includes('Preferred-Languages: pt-BR, en'));
        });
    });

    describe('Article Reactions & Save API (/api/articles/:cat/:slug/*)', () => {
        const reactionEndpoint = '/api/articles/ciberseguranca/csp-level-3/reaction';
        const saveEndpoint = '/api/articles/ciberseguranca/csp-level-3/save';

        it('enforces auth, email verification, enum validation, and valid toggle on PUT .../reaction', async () => {
            const unverifiedCookie = makeAuthCookieHeader({ id: 10, isVerified: false });
            const verifiedCookie = makeAuthCookieHeader({ id: 10, isVerified: true });

            const unauth = await request(app)
                .put(reactionEndpoint)
                .set('Origin', 'http://localhost:3000')
                .send({ reactionType: 'like' });
            assert.equal(unauth.status, 401);

            const unverified = await request(app)
                .put(reactionEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', unverifiedCookie)
                .send({ reactionType: 'like' });
            assert.equal(unverified.status, 403);

            const invalidEnum = await request(app)
                .put(reactionEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ reactionType: 'invalid_emoji' });
            assert.equal(invalidEnum.status, 400);

            mock.method(articleEngagementService, 'toggleArticleReaction', async () => ({
                status: 'ok',
                articleId: 12,
                action: 'added',
                userReaction: 'mindblown',
                counts: {
                    like: 0,
                    dislike: 0,
                    love: 0,
                    rocket: 0,
                    insightful: 0,
                    fire: 0,
                    mindblown: 1
                },
                totalReactions: 1
            }));

            const ok = await request(app)
                .put(reactionEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie)
                .send({ reactionType: 'mindblown' });
            assert.equal(ok.status, 200);
            assert.equal(ok.body.success, true);
            assert.equal(ok.body.action, 'added');
            assert.equal(ok.body.userReaction, 'mindblown');
            assert.equal(ok.body.totalReactions, 1);
        });

        it('enforces auth, verification, and idempotent save/unsave on PUT & DELETE .../save', async () => {
            const unverifiedCookie = makeAuthCookieHeader({ id: 10, isVerified: false });
            const verifiedCookie = makeAuthCookieHeader({ id: 10, isVerified: true });

            const unauth = await request(app)
                .put(saveEndpoint)
                .set('Origin', 'http://localhost:3000');
            assert.equal(unauth.status, 401);

            const unverified = await request(app)
                .put(saveEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', unverifiedCookie);
            assert.equal(unverified.status, 403);

            mock.method(articleEngagementService, 'setArticleSavedState', async ({ saved }) => ({
                status: 'ok',
                articleId: 12,
                saved
            }));

            const savedRes = await request(app)
                .put(saveEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie);
            assert.equal(savedRes.status, 200);
            assert.equal(savedRes.body.saved, true);

            const unsavedRes = await request(app)
                .delete(saveEndpoint)
                .set('Origin', 'http://localhost:3000')
                .set('Cookie', verifiedCookie);
            assert.equal(unsavedRes.status, 200);
            assert.equal(unsavedRes.body.saved, false);
        });
    });
});
