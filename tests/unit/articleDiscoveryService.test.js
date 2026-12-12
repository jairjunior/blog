/******************************************************************************
 * @fileoverview Unit Tests for Article Discovery Service & Filtered Queries
 *
 * Verifies Phase 4.5 domain logic and persistence contracts offline:
 * - Query filter normalization (`author`, `sort`, `page`, `q`) and bounds
 * - Pagination link generation preserving combined query parameters
 * - Home showcase partitioning without hero/recent duplication
 * - Per-client view-counter deduplication and fail-open behavior
 * - XSS-safe JSON-LD (`TechArticle` + `BreadcrumbList`) serialization
 * - SQL LIKE wildcard escaping and allowlisted `ORDER BY` in `listFilteredArticles`
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const databasePool = require('../../src/config/database');
const articleModel = require('../../src/models/articleModel');
const categoryModel = require('../../src/models/categoryModel');
const tagModel = require('../../src/models/tagModel');
const articleDiscoveryService = require('../../src/services/articleDiscoveryService');

describe('articleDiscoveryService.js — Phase 4.5 Discovery & SEO Contracts', () => {
    afterEach(() => {
        mock.restoreAll();
        articleDiscoveryService.resetDiscoveryCaches();
    });

    describe('normalizeListingFilters()', () => {
        it('accepts valid PT-BR author slug, sort option, page, and trimmed search term', () => {
            const result = articleDiscoveryService.normalizeListingFilters({
                autor: '  jair-junior ',
                ordenar: 'MAIS-REAGIDOS',
                pagina: '3',
                q: '   APIs   RESTful  '
            });

            assert.deepEqual(result, {
                author: 'jair-junior',
                sort: 'mais-reagidos',
                modelSort: 'reactions',
                page: 3,
                q: 'APIs RESTful'
            });
        });

        it('rejects invalid slugs/sorts, clamps extreme pages, and caps search length at 120 chars', () => {
            const longQuery = 'a'.repeat(200);
            const result = articleDiscoveryService.normalizeListingFilters({
                autor: 'DROP TABLE users;--',
                ordenar: 'views; DELETE FROM articles',
                pagina: '-10',
                q: longQuery
            });

            assert.equal(result.author, '');
            assert.equal(result.sort, 'mais-recentes');
            assert.equal(result.modelSort, 'newest');
            assert.equal(result.page, 1);
            assert.equal(result.q.length, 120);
        });
    });

    describe('hasOversizedSearchWord()', () => {
        it('allows words up to 20 continuous characters and flags any word with 21+ characters', () => {
            assert.equal(articleDiscoveryService.hasOversizedSearchWord(''), false);
            assert.equal(
                articleDiscoveryService.hasOversizedSearchWord('arquitetura cliente servidor'),
                false
            );
            assert.equal(articleDiscoveryService.hasOversizedSearchWord('a'.repeat(20)), false);
            assert.equal(articleDiscoveryService.hasOversizedSearchWord('a'.repeat(21)), true);
            assert.equal(
                articleDiscoveryService.hasOversizedSearchWord(`rest ${'x'.repeat(21)} http`),
                true
            );
        });
    });

    describe('buildPaginationState()', () => {
        it('preserves active PT-BR author and sort filters while omitting default sort and page=1', () => {
            const state = articleDiscoveryService.buildPaginationState({
                page: 2,
                pageSize: 9,
                total: 20,
                basePath: '/artigos/ciberseguranca',
                filters: { author: 'jair-junior', sort: 'mais-vistos' }
            });

            assert.equal(state.currentPage, 2);
            assert.equal(state.totalPages, 3);
            assert.equal(state.hasPrev, true);
            assert.equal(state.hasNext, true);
            assert.equal(
                state.prevHref,
                '/artigos/ciberseguranca?autor=jair-junior&ordenar=mais-vistos'
            );
            assert.equal(
                state.nextHref,
                '/artigos/ciberseguranca?autor=jair-junior&ordenar=mais-vistos&pagina=3'
            );
            assert.equal(state.pages[1].isCurrent, true);
        });
    });

    describe('out-of-range pagination clamping & siteCategories hydration', () => {
        it('re-fetches the last valid page when requested page exceeds totalPages (?pagina=999)', async () => {
            mock.method(articleModel, 'getPublishedAuthors', async () => [
                { slug: 'jair-junior', display_name: 'Jair Junior', article_count: 20 }
            ]);
            const listSpy = mock.method(
                articleModel,
                'listFilteredArticles',
                async ({ offset }) => {
                    if (offset >= 20) {
                        return { items: [], total: 20 };
                    }
                    return {
                        items: [{ id: 19, title: 'Artigo 19', slug: 'artigo-19' }],
                        total: 20
                    };
                }
            );

            const data = await articleDiscoveryService.getAllArticlesPageData({ pagina: '999' });

            assert.equal(listSpy.mock.callCount(), 2);
            assert.equal(listSpy.mock.calls[1].arguments[0].offset, 18);
            assert.equal(data.pagination.currentPage, 3);
            assert.equal(data.articles.length, 1);
            assert.equal(data.articles[0].slug, 'artigo-19');
        });

        it('hydrates cached siteCategories from categoryModel and falls back cleanly on error', async () => {
            mock.method(tagModel, 'getPopularTags', async () => [
                { id: 1, name: 'REST', slug: 'rest', article_count: 4 }
            ]);
            mock.method(categoryModel, 'getAllCategories', async () => [
                { id: 1, name: 'Engenharia de Software', slug: 'engenharia-de-software' }
            ]);

            const data = await articleDiscoveryService.getSearchModalData();
            assert.equal(data.siteCategories.length, 1);
            assert.equal(data.siteCategories[0].slug, 'engenharia-de-software');

            articleDiscoveryService.resetDiscoveryCaches();
            mock.restoreAll();
            mock.method(tagModel, 'getPopularTags', async () => {
                throw new Error('DB down');
            });

            const fallback = await articleDiscoveryService.getSearchModalData();
            assert.equal(fallback.popularTags.length, 0);
            assert.equal(
                fallback.siteCategories.length,
                articleDiscoveryService.DEFAULT_SITE_CATEGORIES.length
            );
        });
    });

    describe('getHomeShowcaseData()', () => {
        it('partitions latest articles into hero (1), sidebar (4), and non-overlapping recent cards (6)', async () => {
            const fakeArticles = Array.from({ length: 11 }, (_, idx) => ({
                id: idx + 1,
                title: `Artigo ${idx + 1}`,
                slug: `artigo-${idx + 1}`,
                category_slug: 'engenharia-de-software',
                category_name: 'Engenharia de Software'
            }));

            mock.method(articleModel, 'getLatestArticles', async () => fakeArticles);
            mock.method(articleModel, 'getPopularArticles', async () => fakeArticles.slice(0, 4));
            mock.method(articleModel, 'getRecommendedArticles', async () =>
                fakeArticles.slice(4, 8)
            );
            mock.method(tagModel, 'getPopularTags', async () => [
                { id: 1, name: 'REST', slug: 'rest' }
            ]);

            const data = await articleDiscoveryService.getHomeShowcaseData();

            assert.equal(data.heroArticle.slug, 'artigo-1');
            assert.deepEqual(
                data.heroSidebarArticles.map((a) => a.slug),
                ['artigo-2', 'artigo-3', 'artigo-4', 'artigo-5']
            );
            assert.deepEqual(
                data.recentArticles.map((a) => a.slug),
                ['artigo-6', 'artigo-7', 'artigo-8', 'artigo-9', 'artigo-10', 'artigo-11']
            );
            assert.equal(data.mostReadArticles.length, 4);
            assert.equal(data.recommendedArticles.length, 4);
        });
    });

    describe('recordArticleView()', () => {
        it('deduplicates rapid refreshes from the same IP while counting distinct IPs', async () => {
            const incSpy = mock.method(articleModel, 'incrementArticleViews', async () => 1);

            const first = await articleDiscoveryService.recordArticleView(42, '127.0.0.1');
            const secondSameIp = await articleDiscoveryService.recordArticleView(42, '127.0.0.1');
            const thirdOtherIp = await articleDiscoveryService.recordArticleView(42, '192.168.1.5');

            assert.equal(first, true);
            assert.equal(secondSameIp, false);
            assert.equal(thirdOtherIp, true);
            assert.equal(incSpy.mock.callCount(), 2);
        });
    });

    describe('buildArticleJsonLd()', () => {
        it('serializes TechArticle + BreadcrumbList JSON-LD and escapes `<` against script breakout', () => {
            const rawJsonLd = articleDiscoveryService.buildArticleJsonLd({
                article: {
                    title: 'Segurança </script><script>alert(1)</script>',
                    summary: 'Resumo técnico seguro.',
                    category_name: 'Cibersegurança',
                    category_slug: 'ciberseguranca',
                    author_name: 'Jair Junior',
                    published_at: '2026-12-01T12:00:00.000Z'
                },
                canonicalUrl: 'https://outofbounds.com.br/artigos/ciberseguranca/seguranca',
                ogImageUrl: 'https://outofbounds.com.br/img/cover.webp',
                tags: [{ name: 'OWASP' }, { name: 'Segurança' }],
                appUrl: 'https://outofbounds.com.br'
            });

            assert.doesNotMatch(rawJsonLd, /<\/script>/i);
            assert.match(rawJsonLd, /\\u003c\/script>/);

            const parsed = JSON.parse(rawJsonLd);
            assert.equal(parsed['@context'], 'https://schema.org');
            assert.equal(parsed['@graph'][0]['@type'], 'TechArticle');
            assert.equal(parsed['@graph'][0].keywords, 'OWASP, Segurança');
            assert.equal(parsed['@graph'][1]['@type'], 'BreadcrumbList');
            assert.equal(parsed['@graph'][1].itemListElement.length, 4);
        });
    });

    describe('articleModel.listFilteredArticles() & escapeSqlLikePattern()', () => {
        it('escapes SQL LIKE wildcards and enforces allowlisted ORDER BY + parameterized filters', async () => {
            assert.equal(articleModel.escapeSqlLikePattern('100%_test\\x'), '100\\%\\_test\\\\x');

            const querySpy = mock.method(databasePool, 'query', async (sql) => {
                if (sql.includes('COUNT(*) AS total')) {
                    return [[{ total: 1 }]];
                }
                return [[{ id: 1, title: 'APIs RESTful', slug: 'apis-restful' }]];
            });

            const res = await articleModel.listFilteredArticles({
                categorySlug: 'engenharia-de-software',
                authorSlug: 'jair-junior',
                searchQuery: '100% REST',
                sort: 'comments',
                limit: 9,
                offset: 9
            });

            assert.equal(res.total, 1);
            assert.equal(res.items.length, 1);
            assert.equal(querySpy.mock.callCount(), 2);

            const listSql = querySpy.mock.calls[1].arguments[0];
            const listParams = querySpy.mock.calls[1].arguments[1];
            assert.match(listSql, /a\.status = 'published'/);
            assert.match(listSql, /ORDER BY comment_count DESC/);
            assert.doesNotMatch(listSql, /SELECT \*/i);
            assert.equal(listParams[0], 'engenharia-de-software');
            assert.equal(listParams[1], 'jair-junior');
            assert.equal(listParams[2], '%100\\% REST%');
            assert.deepEqual(listParams.slice(-2), [9, 9]);
        });
    });
});
