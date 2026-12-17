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
        it('partitions hero (1), all-category spotlights (skipping hero duplicate), curated picks (4), recent list (10), and engagement highlights (4)', async () => {
            const fakeArticles = Array.from({ length: 10 }, (_, idx) => ({
                id: idx + 1,
                title: `Artigo ${idx + 1}`,
                slug: `artigo-${idx + 1}`,
                category_slug: 'engenharia-de-software',
                category_name: 'Engenharia de Software'
            }));

            mock.method(articleModel, 'getLatestArticles', async () => fakeArticles);
            mock.method(articleModel, 'getPopularArticles', async ({ categorySlug } = {}) => {
                if (!categorySlug) {
                    return fakeArticles.slice(0, 4);
                }
                if (categorySlug === 'engenharia-de-software') {
                    // Simulate hero (id: 1) also being #1 in ES -> should pick #2 to avoid duplicate
                    return [fakeArticles[0], fakeArticles[1]];
                }
                return [
                    {
                        id: 100 + categorySlug.length,
                        title: `Top ${categorySlug}`,
                        slug: `top-${categorySlug}`,
                        category_slug: categorySlug,
                        category_name: categorySlug
                    }
                ];
            });
            mock.method(articleModel, 'getTopEngagedArticles', async () =>
                fakeArticles.slice(2, 6)
            );
            mock.method(articleModel, 'listFilteredArticles', async ({ categorySlug } = {}) => ({
                items: [
                    {
                        id: 200 + (categorySlug || '').length,
                        title: `Curated ${categorySlug}`,
                        slug: `curated-${categorySlug}`,
                        category_slug: categorySlug,
                        category_name: categorySlug
                    }
                ],
                total: 1
            }));
            mock.method(tagModel, 'getPopularTags', async () => [
                { id: 1, name: 'REST', slug: 'rest' }
            ]);

            const data = await articleDiscoveryService.getHomeShowcaseData();

            assert.equal(data.heroArticle.slug, 'artigo-1');
            assert.deepEqual(
                data.categorySpotlights.map((a) => a.slug),
                [
                    'artigo-2',
                    'top-ciberseguranca',
                    'top-infra-e-cloud',
                    'top-inteligencia-artificial',
                    'top-devsecops-e-observabilidade'
                ]
            );
            assert.deepEqual(
                data.recentArticles.map((a) => a.slug),
                [
                    'artigo-1',
                    'artigo-2',
                    'artigo-3',
                    'artigo-4',
                    'artigo-5',
                    'artigo-6',
                    'artigo-7',
                    'artigo-8',
                    'artigo-9',
                    'artigo-10'
                ]
            );
            assert.deepEqual(
                data.curatedArticles.map((a) => a.slug),
                [
                    'curated-engenharia-de-software',
                    'curated-ciberseguranca',
                    'curated-infra-e-cloud',
                    'curated-devsecops-e-observabilidade'
                ]
            );
            assert.equal(data.engagementHighlights.length, 4);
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

    describe('unified page assemblers (getCategoryPageDataBySlug, getTagPageDataBySlug, getSingleArticlePageData)', () => {
        it('assembles category and tag pages by slug and returns not_found cleanly when missing', async () => {
            const service = articleDiscoveryService.createArticleDiscoveryService({
                appUrl: 'https://outofbounds.com.br',
                categoryModel: {
                    getCategoryBySlug: async (slug) =>
                        slug === 'ciberseguranca'
                            ? {
                                  id: 2,
                                  slug: 'ciberseguranca',
                                  name: 'Cibersegurança',
                                  description: 'Defesa em profundidade'
                              }
                            : null
                },
                tagModel: {
                    getTagBySlug: async (slug) =>
                        slug === 'owasp' ? { id: 5, slug: 'owasp', name: 'OWASP' } : null,
                    getPopularTags: async () => [
                        { id: 5, slug: 'owasp', name: 'OWASP' },
                        { id: 6, slug: 'http', name: 'HTTP' }
                    ]
                },
                articleModel: {
                    getPublishedAuthors: async () => [{ slug: 'jair-jr', article_count: 2 }],
                    listFilteredArticles: async () => ({
                        items: [
                            { id: 1, slug: 'a1' },
                            { id: 2, slug: 'a2' }
                        ],
                        total: 2
                    }),
                    getTopEngagedArticles: async () => [{ id: 1, slug: 'a1' }],
                    getPopularArticles: async () => [
                        { id: 1, slug: 'a1' },
                        { id: 2, slug: 'a2' }
                    ]
                }
            });

            const missingCat = await service.getCategoryPageDataBySlug('nao-existe', {});
            assert.deepEqual(missingCat, { status: 'not_found' });

            const catResult = await service.getCategoryPageDataBySlug('ciberseguranca', {});
            assert.equal(catResult.status, 'ok');
            assert.equal(catResult.data.isAllArticles, false);
            assert.equal(catResult.data.categoryName, 'Cibersegurança');
            assert.equal(
                catResult.data.canonicalUrl,
                'https://outofbounds.com.br/artigos/ciberseguranca'
            );
            assert.equal(catResult.data.recommendedHighlight.slug, 'a1');
            assert.deepEqual(
                catResult.data.popularHighlights.map((item) => item.slug),
                ['a2']
            );

            const missingTag = await service.getTagPageDataBySlug('desconhecida', {});
            assert.deepEqual(missingTag, { status: 'not_found' });

            const tagResult = await service.getTagPageDataBySlug('owasp', {});
            assert.equal(tagResult.status, 'ok');
            assert.equal(
                tagResult.data.canonicalUrl,
                'https://outofbounds.com.br/artigos/tag/owasp'
            );
            assert.deepEqual(
                tagResult.data.relatedTags.map((t) => t.slug),
                ['http']
            );
        });

        it('assembles single-article view data concurrently, supporting both /img/ and /content/ covers and cooldown state', async () => {
            let cooldownCheckedForUser = null;
            let engagementCheckedForUser = 'unset';
            let incrementedArticleId = null;

            const service = articleDiscoveryService.createArticleDiscoveryService({
                appUrl: 'https://outofbounds.com.br',
                articleModel: {
                    getArticleBySlugs: async (cat, slug) =>
                        cat === 'engenharia-de-software' && slug === 'stack-e-heap'
                            ? {
                                  id: 42,
                                  title: 'Stack e Heap',
                                  summary: 'Memória em profundidade',
                                  slug: 'stack-e-heap',
                                  category_slug: 'engenharia-de-software',
                                  category_name: 'Engenharia de Software',
                                  author_name: 'Jair Jr',
                                  cover_image: '/content/ES-01-stack-e-heap/cover.webp',
                                  published_at: '2026-04-01T12:00:00.000Z'
                              }
                            : null,
                    incrementArticleViews: async (id) => {
                        incrementedArticleId = id;
                    }
                },
                tagModel: {
                    getTagsByArticleId: async () => [{ id: 1, name: 'Memória', slug: 'memoria' }]
                },
                commentService: {
                    MAX_COMMENTS_PER_USER_PER_ARTICLE: 3,
                    getArticleCommentsForView: async () => [{ id: 100, content: 'Excelente!' }],
                    checkCommentCooldown: async (_articleId, userId) => {
                        cooldownCheckedForUser = userId;
                        return { allowed: false, reason: 'limit_reached' };
                    }
                },
                articleEngagementService: {
                    REACTION_CATALOG: [{ type: 'like', label: 'Curtir' }],
                    getArticleEngagementState: async (_articleId, userId) => {
                        engagementCheckedForUser = userId;
                        return { saved: true, userReaction: 'like', totalReactions: 5 };
                    }
                }
            });

            const missing = await service.getSingleArticlePageData({
                categorySlug: 'engenharia-de-software',
                articleSlug: 'inexistente'
            });
            assert.deepEqual(missing, { status: 'not_found' });

            const verifiedResult = await service.getSingleArticlePageData({
                categorySlug: 'engenharia-de-software',
                articleSlug: 'stack-e-heap',
                currentUser: { id: 7, isVerified: true },
                clientIp: '198.51.100.20'
            });

            assert.equal(verifiedResult.status, 'ok');
            assert.equal(cooldownCheckedForUser, 7);
            assert.equal(engagementCheckedForUser, 7);
            assert.equal(incrementedArticleId, 42);
            assert.equal(verifiedResult.data.commentLimitReached, true);
            assert.equal(verifiedResult.data.maxCommentsPerArticle, 3);
            assert.equal(
                verifiedResult.data.canonicalUrl,
                'https://outofbounds.com.br/artigos/engenharia-de-software/stack-e-heap'
            );
            assert.equal(
                verifiedResult.data.ogImageUrl,
                'https://outofbounds.com.br/content/ES-01-stack-e-heap/cover.webp'
            );
            assert.equal(verifiedResult.data.tags.length, 1);
            assert.equal(verifiedResult.data.comments.length, 1);

            const parsedJsonLd = JSON.parse(verifiedResult.data.jsonLd);
            assert.equal(
                parsedJsonLd['@graph'][0].image[0],
                'https://outofbounds.com.br/content/ES-01-stack-e-heap/cover.webp'
            );

            // Anonymous visitor should bypass cooldown check and pass null userId to engagement
            cooldownCheckedForUser = null;
            const anonResult = await service.getSingleArticlePageData({
                categorySlug: 'engenharia-de-software',
                articleSlug: 'stack-e-heap',
                currentUser: null,
                clientIp: '198.51.100.21'
            });
            assert.equal(anonResult.status, 'ok');
            assert.equal(cooldownCheckedForUser, null);
            assert.equal(engagementCheckedForUser, null);
            assert.equal(anonResult.data.commentLimitReached, false);
        });
    });
});
