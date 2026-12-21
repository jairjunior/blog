/******************************************************************************
 * @fileoverview HTTP Integration Tests — Showcase, Filters, Search & Tags
 *
 * Uses `supertest` against `createApp()` to verify Phase 4.5 SSR endpoints:
 * - Home showcase (`GET /`) with 4 distinct card variants & author/badge metadata
 * - All-articles catalog (`GET /artigos`) with combined Author + Sort filters
 * - Category showcase (`GET /artigos/:categorySlug`) with full-bleed banner
 * - Site-wide search (`GET /artigos/busca?q=...`) with `noindex, follow`
 * - Tag listing (`GET /artigos/tag/:tagSlug`) without `:categorySlug` collision
 * - Single article (`GET /artigos/:cat/:slug`) with clickable tags, LCP & JSON-LD
 *****************************************************************************/

const { describe, it, afterEach, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const databasePool = require('../../src/config/database');
const articleModel = require('../../src/models/articleModel');
const categoryModel = require('../../src/models/categoryModel');
const tagModel = require('../../src/models/tagModel');
const articleDiscoveryService = require('../../src/services/articleDiscoveryService');
const articleEngagementService = require('../../src/services/articleEngagementService');
const commentService = require('../../src/services/commentService');

function buildSampleArticle(overrides = {}) {
    return {
        id: 10,
        title: 'APIs RESTful: Guia Completo',
        slug: 'apis-restful-guia-completo',
        summary: 'Entenda verbos HTTP, status codes e idempotência em produção.',
        content: '<h2>1. Por que importa</h2><p>Conteúdo técnico.</p>',
        cover_image: 'placeholder.jpg',
        published_at: '2026-12-01T12:00:00.000Z',
        updated_at: '2026-12-02T12:00:00.000Z',
        views: 320,
        category_name: 'Engenharia de Software',
        category_slug: 'engenharia-de-software',
        author_name: 'Jair Junior',
        author_slug: 'jair-junior',
        reaction_count: 14,
        comment_count: 5,
        ...overrides
    };
}

describe('Integration: Phase 4.5 Showcase, Filters, Search & Tags', () => {
    const app = createApp();

    afterEach(() => {
        mock.restoreAll();
        articleDiscoveryService.resetDiscoveryCaches();
    });

    after(async () => {
        await databasePool.end();
    });

    it('renders GET / with hero, compact, ranked, recent accordion rows, and horizontal card variants plus author/engagement badges', async () => {
        const sample = buildSampleArticle();
        mock.method(tagModel, 'getPopularTags', async () => [
            { id: 1, name: 'REST', slug: 'rest', article_count: 4 }
        ]);
        mock.method(articleModel, 'getLatestArticles', async () => [
            sample,
            buildSampleArticle({ id: 11, title: 'Cliente-Servidor', slug: 'cliente-servidor' }),
            buildSampleArticle({ id: 12, title: 'Modelagem ACID', slug: 'modelagem-acid' }),
            buildSampleArticle({ id: 13, title: 'Web Services', slug: 'web-services' }),
            buildSampleArticle({ id: 14, title: 'SOLID na Prática', slug: 'solid-na-pratica' })
        ]);
        mock.method(articleModel, 'getPopularArticles', async () => [sample]);
        mock.method(articleModel, 'getTopEngagedArticles', async () => [sample]);
        mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [sample],
            total: 1
        }));

        const res = await request(app).get('/');

        assert.equal(res.status, 200);
        assert.match(res.text, /Artigos recomendados/);
        assert.match(res.text, /Destaques por engajamento/);
        assert.match(res.text, /article-card--hero/);
        assert.match(res.text, /article-card--compact/);
        assert.match(res.text, /article-card--ranked/);
        assert.match(res.text, /home-engagement-section/);
        assert.match(res.text, /recent-articles-columns/);
        assert.match(res.text, /\/date/);
        assert.match(res.text, /\/title/);
        assert.match(res.text, /\/actions/);
        assert.match(res.text, /recent-articles-list/);
        assert.match(res.text, /data-editorial-accordion/);
        assert.match(res.text, /recent-article-row/);
        assert.match(res.text, /article-card--horizontal/);
        assert.match(res.text, /Por <strong>Jair Junior<\/strong>/);
        assert.match(res.text, /14 reações/);
        assert.match(res.text, /5 comentários/);
        assert.match(res.text, /\/artigos\/tag\/rest/);
    });

    it('renders GET /artigos showing Author filter for 2+ authors, hiding it for 1 author, and keeping banner total unfiltered', async () => {
        const sample = buildSampleArticle();
        mock.method(tagModel, 'getPopularTags', async () => []);
        mock.method(articleModel, 'getPublishedAuthors', async () => [
            { slug: 'jair-junior', display_name: 'Jair Junior', article_count: 15 },
            { slug: 'ana-silva', display_name: 'Ana Silva', article_count: 5 }
        ]);
        const listSpy = mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [sample],
            total: 1
        }));

        const multiAuthorRes = await request(app).get(
            '/artigos?autor=jair-junior&ordenar=mais-comentados'
        );

        assert.equal(multiAuthorRes.status, 200);
        assert.match(multiAuthorRes.text, /page-hero-banner/);
        assert.match(multiAuthorRes.text, /Todos os Artigos/);
        assert.match(multiAuthorRes.text, /filterAuthorSelect/);
        assert.match(multiAuthorRes.text, /filterSortSelect/);
        assert.match(multiAuthorRes.text, /<noscript>[\s\S]*Aplicar[\s\S]*<\/noscript>/);
        assert.match(multiAuthorRes.text, /Limpar filtros/);
        // Banner keeps total published catalog count (20), while filter bar shows filtered count (1)
        assert.match(multiAuthorRes.text, /<strong>20<\/strong>\s*artigos publicados/);
        assert.match(multiAuthorRes.text, /<strong>1<\/strong>\s*artigo encontrado/);
        assert.equal(listSpy.mock.calls[0].arguments[0].authorSlug, 'jair-junior');
        assert.equal(listSpy.mock.calls[0].arguments[0].sort, 'comments');

        // Single published author -> Author dropdown is omitted automatically
        mock.restoreAll();
        articleDiscoveryService.resetDiscoveryCaches();
        mock.method(tagModel, 'getPopularTags', async () => []);
        mock.method(articleModel, 'getPublishedAuthors', async () => [
            { slug: 'jair-junior', display_name: 'Jair Junior', article_count: 20 }
        ]);
        mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [sample],
            total: 20
        }));

        const singleAuthorRes = await request(app).get('/artigos');
        assert.equal(singleAuthorRes.status, 200);
        assert.doesNotMatch(singleAuthorRes.text, /filterAuthorSelect/);
        assert.match(singleAuthorRes.text, /filterSortSelect/);
    });

    it('renders GET /artigos/:categorySlug with full-bleed banner, Recommended/Popular highlights, and filters', async () => {
        const first = buildSampleArticle();
        const second = buildSampleArticle({ id: 15, title: 'SOLID', slug: 'solid' });
        mock.method(tagModel, 'getPopularTags', async () => []);
        mock.method(categoryModel, 'getCategoryBySlug', async () => ({
            id: 1,
            name: 'Engenharia de Software',
            slug: 'engenharia-de-software',
            description: 'Arquitetura, modelagem e engenharia.'
        }));
        mock.method(articleModel, 'getPublishedAuthors', async () => [
            { slug: 'jair-junior', display_name: 'Jair Junior', article_count: 5 }
        ]);
        mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [first, second],
            total: 2
        }));
        mock.method(articleModel, 'getTopEngagedArticles', async () => [first]);
        mock.method(articleModel, 'getPopularArticles', async () => [first, second]);

        const res = await request(app).get('/artigos/engenharia-de-software');

        assert.equal(res.status, 200);
        assert.match(res.text, /page-hero-banner/);
        assert.match(res.text, /Engenharia de Software/);
        assert.match(res.text, /Recomendado na categoria/);
        assert.match(res.text, /Populares/);
    });

    it('routes GET /artigos/busca without colliding with :categorySlug and sets noindex, follow', async () => {
        const sample = buildSampleArticle();
        mock.method(tagModel, 'getPopularTags', async () => [
            { id: 1, name: 'REST', slug: 'rest', article_count: 3 }
        ]);
        const listSpy = mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [sample],
            total: 1
        }));

        const res = await request(app).get('/artigos/busca?q=REST');

        assert.equal(res.status, 200);
        assert.match(res.text, /<meta name="robots" content="noindex, follow">/);
        assert.match(res.text, /Resultados para (&#34;|&quot;)REST(&#34;|&quot;)/);
        assert.match(res.text, /APIs RESTful: Guia Completo/);
        assert.equal(listSpy.mock.calls[0].arguments[0].searchQuery, 'REST');

        // Rejects words longer than 20 continuous characters without querying DB
        const oversizedRes = await request(app).get(`/artigos/busca?q=${'a'.repeat(21)}`);
        assert.equal(oversizedRes.status, 200);
        assert.match(oversizedRes.text, /role="alert"/);
        assert.match(oversizedRes.text, /20 caracteres contínuos sem espaço/);
        assert.match(oversizedRes.text, /aria-invalid="true"/);
        assert.equal(listSpy.mock.callCount(), 1);
    });

    it('routes GET /artigos/tag/:tagSlug cleanly and returns 404 when tag does not exist', async () => {
        const sample = buildSampleArticle();
        mock.method(tagModel, 'getPopularTags', async () => [
            { id: 1, name: 'REST', slug: 'rest', article_count: 3 },
            { id: 2, name: 'HTTP', slug: 'http', article_count: 5 }
        ]);
        mock.method(tagModel, 'getTagBySlug', async (slug) =>
            slug === 'rest' ? { id: 1, name: 'REST', slug: 'rest' } : null
        );
        mock.method(articleModel, 'listFilteredArticles', async () => ({
            items: [sample],
            total: 1
        }));

        const okRes = await request(app).get('/artigos/tag/rest');
        assert.equal(okRes.status, 200);
        assert.match(okRes.text, /#REST/);
        assert.match(okRes.text, /APIs RESTful: Guia Completo/);
        assert.match(okRes.text, /#HTTP/);

        const notFoundRes = await request(app).get('/artigos/tag/tag-inexistente');
        assert.equal(notFoundRes.status, 404);
    });

    it('renders clickable tag pills, LCP cover attributes, and JSON-LD TechArticle on single article view', async () => {
        const sample = buildSampleArticle();
        mock.method(tagModel, 'getPopularTags', async () => []);
        mock.method(articleModel, 'getArticleBySlugs', async () => sample);
        mock.method(commentService, 'getArticleCommentsForView', async () => []);
        mock.method(articleEngagementService, 'getArticleEngagementState', async () => ({
            counts: {},
            totalReactions: 0,
            userReaction: null,
            isSaved: false
        }));
        mock.method(tagModel, 'getTagsByArticleId', async () => [
            { id: 1, name: 'REST', slug: 'rest' },
            { id: 2, name: 'APIs', slug: 'apis' }
        ]);
        const viewSpy = mock.method(articleModel, 'incrementArticleViews', async () => 1);

        const res = await request(app).get(
            '/artigos/engenharia-de-software/apis-restful-guia-completo'
        );

        assert.equal(res.status, 200);
        assert.match(res.text, /fetchpriority="high"/);
        assert.match(res.text, /width="1200"/);
        assert.match(res.text, /height="675"/);
        assert.match(res.text, /application\/ld\+json/);
        assert.match(res.text, /"TechArticle"/);
        assert.match(res.text, /href="\/artigos\/tag\/rest"/);
        assert.match(res.text, /#REST/);
        assert.match(res.text, /href="\/artigos\/tag\/apis"/);
        assert.match(res.text, /\/fonts\/outfit-latin-wght-normal\.woff2/);
        assert.equal(viewSpy.mock.callCount(), 1);

        // Speculative prefetch/prerender requests must not increment article views
        const speculativeRes = await request(app)
            .get('/artigos/engenharia-de-software/apis-restful-guia-completo')
            .set('Sec-Purpose', 'prefetch;prerender')
            .set('X-Forwarded-For', '203.0.113.77');

        assert.equal(speculativeRes.status, 200);
        assert.equal(viewSpy.mock.callCount(), 1);
    });
});
