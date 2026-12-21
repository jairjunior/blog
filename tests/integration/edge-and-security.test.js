/******************************************************************************
 * @fileoverview HTTP Integration Tests — Edge Security, Helmet, CSRF & Error Contracts
 *
 * Uses `supertest` against `createApp()` to verify real HTTP pipeline behavior:
 * - Helmet headers (strict CSP without `unsafe-inline`, Referrer-Policy, nosniff,
 *   Permissions-Policy, disabled `X-Powered-By`, and `X-Request-Id`)
 * - Hybrid 404/400/413 contracts (JSON for `/api/*`, EJS `error.ejs` for SSR)
 * - Origin-based anti-CSRF protection and restrictive CORS preflight handling
 *****************************************************************************/

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const databasePool = require('../../src/config/database');
const articleModel = require('../../src/models/articleModel');
const categoryModel = require('../../src/models/categoryModel');

const app = createApp();

describe('Integration: HTTP Edge Pipeline, Helmet, CSRF & Error Contracts', () => {
    after(async () => {
        await databasePool.end();
    });

    describe('GET /health & Security Headers (OWASP A05)', () => {
        it('returns 200 OK with strict CSP, Referrer-Policy, Permissions-Policy, X-Request-Id, and no X-Powered-By', async () => {
            const res = await request(app).get('/health');

            assert.equal(res.status, 200);
            assert.deepEqual(res.body, { status: 'ok' });

            // Fingerprinting & correlation
            assert.equal(res.headers['x-powered-by'], undefined);
            assert.ok(
                typeof res.headers['x-request-id'] === 'string' &&
                    res.headers['x-request-id'].length >= 32
            );

            // Helmet & custom security headers
            assert.equal(res.headers['x-content-type-options'], 'nosniff');
            assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
            assert.ok(res.headers['permissions-policy'].includes('camera=()'));
            assert.ok(res.headers['permissions-policy'].includes('geolocation=()'));

            // Strict CSP without unsafe-inline
            const csp = res.headers['content-security-policy'];
            assert.ok(csp.includes("script-src 'self' https://cdn.jsdelivr.net"));
            assert.ok(csp.includes("style-src 'self'"));
            assert.ok(csp.includes("font-src 'self'"));
            assert.equal(csp.includes('fonts.googleapis.com'), false);
            assert.ok(csp.includes("frame-ancestors 'none'"));
            assert.ok(csp.includes("object-src 'none'"));
            assert.equal(csp.includes('unsafe-inline'), false);
        });
    });

    describe('Hybrid Error Contracts (API JSON vs. SSR HTML & 4xx Payload Limits)', () => {
        it('returns structured JSON 404 for unknown /api/* routes', async () => {
            const res = await request(app).get('/api/non-existent-endpoint');

            assert.equal(res.status, 404);
            assert.match(res.headers['content-type'], /application\/json/);
            assert.equal(res.body.success, false);
        });

        it('returns rendered EJS HTML 404 page for unknown SSR routes', async () => {
            const res = await request(app).get('/pagina-que-nao-existe');

            assert.equal(res.status, 404);
            assert.match(res.headers['content-type'], /text\/html/);
            assert.ok(res.text.includes('HTTP 404'));
            assert.equal(res.text.includes('<!--'), false);
        });

        it('renders custom SSR 404 pages for invalid/missing categories and articles without mutating frozen payloads', async (t) => {
            t.mock.method(categoryModel, 'getCategoryBySlug', async () => null);
            t.mock.method(articleModel, 'getArticleBySlugs', async () => null);

            const invalidArticleSlugRes = await request(app).get('/artigos/INVALID_CAT/bad_slug!');
            assert.equal(invalidArticleSlugRes.status, 404);
            assert.match(invalidArticleSlugRes.headers['content-type'], /text\/html/);
            assert.ok(invalidArticleSlugRes.text.includes('404: Artigo Perdido no Espaço!'));

            const missingArticleRes = await request(app).get(
                '/artigos/inteligencia-artificial/artigo-inexistente'
            );
            assert.equal(missingArticleRes.status, 404);
            assert.ok(missingArticleRes.text.includes('404: Artigo Perdido no Espaço!'));

            const missingCategoryRes = await request(app).get('/artigos/categoria-inexistente');
            assert.equal(missingCategoryRes.status, 404);
            assert.ok(missingCategoryRes.text.includes('404: Categoria Fora de Órbita!'));
        });

        it('maps malformed JSON bodies to HTTP 400 JSON instead of HTTP 500', async () => {
            const res = await request(app)
                .post('/api/contact')
                .set('Content-Type', 'application/json')
                .send('{invalid-json');

            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
            assert.match(res.body.messageEn, /Malformed JSON/i);
        });

        it('rejects payloads larger than 16kb with HTTP 413 JSON (CWE-400)', async () => {
            const res = await request(app)
                .post('/api/contact')
                .set('Content-Type', 'application/json')
                .send(JSON.stringify({ message: 'x'.repeat(20_000) }));

            assert.equal(res.status, 413);
            assert.equal(res.body.success, false);
        });
    });

    describe('Anti-CSRF Origin Guard & Restrictive CORS (CWE-352)', () => {
        it('blocks cross-origin POST requests with HTTP 403 JSON', async () => {
            const res = await request(app)
                .post('/api/contact')
                .set('Origin', 'https://evil.example')
                .send({ name: 'Attacker' });

            assert.equal(res.status, 403);
            assert.equal(res.body.success, false);
        });

        it('allows CORS preflight OPTIONS for allowlisted origin and blocks unknown origins', async () => {
            const okPreflight = await request(app)
                .options('/api/contact')
                .set('Origin', 'http://localhost:3000');

            assert.equal(okPreflight.status, 204);
            assert.equal(
                okPreflight.headers['access-control-allow-origin'],
                'http://localhost:3000'
            );
            assert.equal(okPreflight.headers['access-control-allow-credentials'], 'true');

            const blockedPreflight = await request(app)
                .options('/api/contact')
                .set('Origin', 'https://evil.example');

            assert.equal(blockedPreflight.status, 403);
            assert.equal(blockedPreflight.headers['access-control-allow-origin'], undefined);
        });
    });
});
