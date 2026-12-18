/******************************************************************************
 * @fileoverview Article Discovery, Showcase, Filtering & SEO Metadata Service
 *
 * Centralizes editorial discovery rules, pagination math with out-of-range page
 * clamping, search/filter query normalization, Home/Category showcase
 * partitioning, bounded view-counter deduplication, cached navigation/search
 * discovery data (`popularTags`, `siteCategories`), and JSON-LD generation.
 *
 * Note on horizontal scaling: the short-lived discovery cache and the per-IP
 * view deduplication window live in process memory for single-instance
 * deployments and should move to a shared store (e.g. Redis) when scaling out.
 *****************************************************************************/

const env = require('../config/env');
const defaultArticleModel = require('../models/articleModel');
const defaultCategoryModel = require('../models/categoryModel');
const defaultTagModel = require('../models/tagModel');
const defaultArticleEngagementService = require('./articleEngagementService');
const defaultCommentService = require('./commentService');
const { slugSchema } = require('../utils/validators');
const {
    buildArticleUrl,
    buildArticleCoverUrl,
    buildCategoryPath,
    buildTagPath,
    buildCategoryUrl,
    buildTagUrl
} = require('../utils/editorialUrls');
const { estimateReadingMinutes } = require('../utils/readingTime');
const { readEditorialDraft } = require('../utils/editorialDrafts');
const {
    loadEditorialGlossary,
    hydrateEditorialTipsHtml,
    extractEditorialTipArticleSlugs,
    hydrateEditorialTipArticlesHtml
} = require('../utils/editorialGlossary');
const { printConsoleWarning } = require('../utils/logger');

const ARTICLES_PER_PAGE = 9;
const HOME_RECENT_ARTICLES_LIMIT = 10;
const MAX_SEARCH_QUERY_LENGTH = 120;
const MAX_SEARCH_WORD_LENGTH = 20;
const OVERSIZED_SEARCH_WORD_ERROR =
    'Cada palavra da busca deve ter no máximo 20 caracteres contínuos sem espaço.';
const POPULAR_TAGS_LIMIT = 10;
const DISCOVERY_CACHE_TTL_MS = 5 * 60 * 1000;
const DISCOVERY_ERROR_TTL_MS = 5 * 1000;
const VIEW_DEDUP_TTL_MS = 30 * 60 * 1000;
const MAX_VIEW_CACHE_ENTRIES = 5000;

const SORT_OPTIONS = Object.freeze([
    Object.freeze({ value: 'mais-recentes', internalKey: 'newest', label: 'Mais recentes' }),
    Object.freeze({ value: 'mais-antigos', internalKey: 'oldest', label: 'Mais antigos' }),
    Object.freeze({ value: 'mais-vistos', internalKey: 'views', label: 'Mais vistos' }),
    Object.freeze({ value: 'mais-reagidos', internalKey: 'reactions', label: 'Mais reagidos' }),
    Object.freeze({ value: 'mais-comentados', internalKey: 'comments', label: 'Mais comentados' })
]);

const DEFAULT_SORT_VALUE = 'mais-recentes';
const SORT_TO_MODEL_KEY = Object.freeze(
    Object.fromEntries(SORT_OPTIONS.map((opt) => [opt.value, opt.internalKey]))
);

const DEFAULT_SITE_CATEGORIES = Object.freeze([
    Object.freeze({ slug: 'engenharia-de-software', name: 'Engenharia de Software' }),
    Object.freeze({ slug: 'ciberseguranca', name: 'Cibersegurança' }),
    Object.freeze({ slug: 'infra-e-cloud', name: 'Infra & Cloud' }),
    Object.freeze({ slug: 'inteligencia-artificial', name: 'Inteligência Artificial' }),
    Object.freeze({ slug: 'devsecops-e-observabilidade', name: 'DevSecOps e Observabilidade' })
]);

/**
 * Interim Editor-in-Chief curated categories for the Home "Artigos Recomendados"
 * strip (01–04). Selects the oldest foundational article from each of these 4
 * pillars until the editorial admin curation panel is built.
 */
const CURATED_CATEGORY_SLUGS = Object.freeze([
    'engenharia-de-software',
    'ciberseguranca',
    'infra-e-cloud',
    'devsecops-e-observabilidade'
]);

const TRENDING_SEARCH_TERMS = Object.freeze([
    'REST',
    'OWASP',
    'HTTPS',
    'TCP/IP',
    'LLM',
    'CI/CD',
    'ACID',
    'Linux'
]);

/**
 * Checks whether a normalized search string contains any continuous word
 * longer than `MAX_SEARCH_WORD_LENGTH` characters (prevents layout breaking
 * and abusive garbage queries — CWE-20).
 *
 * @param {string} searchQuery - Trimmed search query string.
 * @returns {boolean} True when any whitespace-delimited token exceeds 20 chars.
 */
function hasOversizedSearchWord(searchQuery) {
    if (typeof searchQuery !== 'string') {
        return false;
    }
    const trimmed = searchQuery.trim();
    if (!trimmed) {
        return false;
    }
    return trimmed.split(/\s+/).some((word) => word.length > MAX_SEARCH_WORD_LENGTH);
}

/**
 * Normalizes and validates SSR listing/search query parameters (`autor`, `ordenar`,
 * `pagina`, `q`) against strict allowlists and bounds.
 *
 * @param {Record<string, unknown>} [rawQuery={}] - Express `req.query` object.
 * @returns {{ author: string, sort: string, modelSort: string, page: number, q: string }}
 */
function normalizeListingFilters(rawQuery = {}) {
    const rawAuthor = typeof rawQuery.autor === 'string' ? rawQuery.autor.trim() : '';
    const parsedAuthor = rawAuthor ? slugSchema.safeParse(rawAuthor) : { success: false };
    const author = parsedAuthor.success ? parsedAuthor.data : '';

    const rawSort =
        typeof rawQuery.ordenar === 'string' ? rawQuery.ordenar.trim().toLowerCase() : '';
    const sort = Object.prototype.hasOwnProperty.call(SORT_TO_MODEL_KEY, rawSort)
        ? rawSort
        : DEFAULT_SORT_VALUE;
    const modelSort = SORT_TO_MODEL_KEY[sort];

    const parsedPage = Number.parseInt(rawQuery.pagina, 10);
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.min(parsedPage, 1000) : 1;

    const rawSearch = typeof rawQuery.q === 'string' ? rawQuery.q : '';
    const q = rawSearch.replace(/\s+/g, ' ').trim().slice(0, MAX_SEARCH_QUERY_LENGTH);

    return { author, sort, modelSort, page, q };
}

/**
 * Builds a relative URL preserving active listing filters and target page number
 * using PT-BR user-facing query parameter names (`autor`, `ordenar`, `pagina`, `q`).
 *
 * @param {string} basePath - Canonical route path (e.g. `/artigos/ciberseguranca`).
 * @param {{ author?: string, sort?: string, q?: string }} filters - Active filters.
 * @param {number} pageNumber - Target 1-based page number.
 * @returns {string} Encoded relative URL.
 */
function buildListingUrl(basePath, filters = {}, pageNumber = 1) {
    const params = new URLSearchParams();

    if (filters.q) {
        params.set('q', filters.q);
    }
    if (filters.author) {
        params.set('autor', filters.author);
    }
    if (filters.sort && filters.sort !== DEFAULT_SORT_VALUE) {
        params.set('ordenar', filters.sort);
    }
    if (pageNumber > 1) {
        params.set('pagina', String(pageNumber));
    }

    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Computes pagination metadata and pre-rendered page link objects for EJS templates.
 *
 * @param {{ page: number, pageSize?: number, total: number, basePath: string, filters?: object }} options
 * @returns {object} Pagination state consumable by `partials/pagination.ejs`.
 */
function buildPaginationState({
    page,
    pageSize = ARTICLES_PER_PAGE,
    total,
    basePath,
    filters = {}
}) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const pages = [];

    for (let p = 1; p <= totalPages; p += 1) {
        pages.push({
            number: p,
            isCurrent: p === currentPage,
            href: buildListingUrl(basePath, filters, p)
        });
    }

    return {
        currentPage,
        pageSize,
        total,
        totalPages,
        hasPrev: currentPage > 1,
        hasNext: currentPage < totalPages,
        prevHref: currentPage > 1 ? buildListingUrl(basePath, filters, currentPage - 1) : null,
        nextHref:
            currentPage < totalPages ? buildListingUrl(basePath, filters, currentPage + 1) : null,
        pages
    };
}

/**
 * Creates an article discovery service with injectable persistence adapters
 * and isolated per-instance discovery/view caches (SOLID DIP).
 *
 * @param {object} [deps]
 * @param {object} [deps.articleModel]
 * @param {object} [deps.categoryModel]
 * @param {object} [deps.tagModel]
 * @param {object} [deps.commentService]
 * @param {object} [deps.articleEngagementService]
 * @param {string} [deps.appUrl]
 */
function createArticleDiscoveryService({
    articleModel = defaultArticleModel,
    categoryModel = defaultCategoryModel,
    tagModel = defaultTagModel,
    commentService = defaultCommentService,
    articleEngagementService = defaultArticleEngagementService,
    appUrl = env.appUrl
} = {}) {
    // Bounded in-memory caches scoped per service instance
    let globalDiscoveryCache = {
        tags: [],
        categories: DEFAULT_SITE_CATEGORIES,
        expiresAt: 0
    };
    const recentViewsMap = new Map();

    /**
     * Fetches a paginated article listing and transparently clamps out-of-range
     * page numbers (`?pagina=999`) to the last valid page so `items` always match
     * `pagination.currentPage`.
     */
    async function fetchClampedListing(queryArgs, requestedPage) {
        const listing = await articleModel.listFilteredArticles({
            ...queryArgs,
            limit: ARTICLES_PER_PAGE,
            offset: (requestedPage - 1) * ARTICLES_PER_PAGE
        });

        const totalPages = Math.max(1, Math.ceil(listing.total / ARTICLES_PER_PAGE));
        if (listing.total > 0 && listing.items.length === 0 && requestedPage > totalPages) {
            const clampedListing = await articleModel.listFilteredArticles({
                ...queryArgs,
                limit: ARTICLES_PER_PAGE,
                offset: (totalPages - 1) * ARTICLES_PER_PAGE
            });
            return {
                items: clampedListing.items,
                total: clampedListing.total,
                effectivePage: totalPages
            };
        }

        return {
            items: listing.items,
            total: listing.total,
            effectivePage: Math.min(requestedPage, totalPages)
        };
    }

    /**
     * Shared loader for filterable catalog views (`/artigos` and `/artigos/:categorySlug`),
     * returning consistent author lists, filtered/unfiltered totals, and clamped pagination.
     *
     * @param {{ categorySlug?: string | null, basePath: string, rawQuery: Record<string, unknown> }} params
     * @returns {Promise<object>} Base catalog view model.
     */
    async function loadFilteredCatalogListing({ categorySlug = null, basePath, rawQuery }) {
        const filters = normalizeListingFilters(rawQuery);
        const hasActiveFilters = Boolean(filters.author || filters.sort !== DEFAULT_SORT_VALUE);

        const [authors, listing] = await Promise.all([
            articleModel.getPublishedAuthors({ categorySlug }),
            fetchClampedListing(
                {
                    categorySlug,
                    authorSlug: filters.author || null,
                    sort: filters.modelSort
                },
                filters.page
            )
        ]);

        const pagination = buildPaginationState({
            page: listing.effectivePage,
            pageSize: ARTICLES_PER_PAGE,
            total: listing.total,
            basePath,
            filters
        });

        const authorsTotalCount = authors.reduce(
            (sum, authorItem) => sum + Number(authorItem.article_count || 0),
            0
        );
        const catalogTotalArticles = hasActiveFilters
            ? authorsTotalCount || listing.total
            : listing.total;

        return {
            articles: listing.items,
            totalArticles: listing.total,
            catalogTotalArticles,
            authors,
            showAuthorFilter: authors.length > 1,
            filters,
            hasActiveFilters,
            sortOptions: SORT_OPTIONS,
            basePath,
            pagination
        };
    }

    /**
     * Builds the canonical empty-result payload for `/artigos/busca` (blank query or
     * rejected oversized word) without hitting the article search query.
     *
     * @param {{ query: string, searchError: string, basePath: string, popularTags: object[] }} params
     * @returns {object} Search view model with discovery suggestions.
     */
    function buildEmptySearchState({ query, searchError, basePath, popularTags }) {
        return {
            query,
            searchError,
            articles: [],
            totalArticles: 0,
            pagination: buildPaginationState({
                page: 1,
                pageSize: ARTICLES_PER_PAGE,
                total: 0,
                basePath,
                filters: {}
            }),
            popularTags,
            trendingSearches: TRENDING_SEARCH_TERMS
        };
    }

    /**
     * Fetches and partitions editorial showcase data for the Home page (`/`),
     * pairing the Hero highlight with a dynamic per-category most-read rail
     * (`categorySpotlights`, covering all active categories) and recent cards.
     *
     * @returns {Promise<object>} Structured Home page view model.
     */
    async function getHomeShowcaseData() {
        const [latestPool, engagementHighlights, popularTags, dbCategories, ...curatedListings] =
            await Promise.all([
                articleModel.getLatestArticles(HOME_RECENT_ARTICLES_LIMIT),
                articleModel.getTopEngagedArticles({ limit: 4 }),
                tagModel.getPopularTags(POPULAR_TAGS_LIMIT),
                typeof categoryModel.getAllCategories === 'function'
                    ? categoryModel.getAllCategories().catch(() => [])
                    : Promise.resolve([]),
                // TODO(editorial-admin): replace with explicit Editor-in-Chief picks once admin panel exists
                ...CURATED_CATEGORY_SLUGS.map((categorySlug) =>
                    articleModel
                        .listFilteredArticles({ categorySlug, sort: 'oldest', limit: 1, offset: 0 })
                        .catch(() => ({ items: [], total: 0 }))
                )
            ]);

        const curatedArticles = curatedListings
            .map((listing) => (listing && Array.isArray(listing.items) ? listing.items[0] : null))
            .filter(Boolean);

        const spotlightCategories =
            Array.isArray(dbCategories) && dbCategories.length > 0
                ? dbCategories
                : DEFAULT_SITE_CATEGORIES;

        const spotlightPools = await Promise.all(
            spotlightCategories.map((cat) =>
                articleModel.getPopularArticles({ categorySlug: cat.slug, limit: 2 })
            )
        );

        const rawHeroArticle = latestPool[0] || null;
        // Prefer the top most-read per category, skipping the Hero when a 2nd article exists
        const rawCategorySpotlights = spotlightPools
            .map((pool) => {
                if (!Array.isArray(pool) || pool.length === 0) return null;
                if (rawHeroArticle && pool.length > 1 && pool[0].id === rawHeroArticle.id) {
                    return pool[1];
                }
                return pool[0];
            })
            .filter(Boolean);
        const rawRecentArticles = latestPool.slice(0, HOME_RECENT_ARTICLES_LIMIT);

        // Batch-hydrate reading-time metrics in a single query across all unique Home articles
        const articlesNeedingContent = [
            rawHeroArticle,
            ...rawCategorySpotlights,
            ...rawRecentArticles
        ].filter((art) => art && !art.reading_time_minutes && !art.content);

        const missingIds = Array.from(new Set(articlesNeedingContent.map((art) => art.id)));
        const contentsById =
            missingIds.length > 0 && typeof articleModel.getArticleContentsByIds === 'function'
                ? await articleModel.getArticleContentsByIds(missingIds).catch(() => new Map())
                : new Map();

        /**
         * Synchronously attaches `reading_time_minutes` from inline or batch-fetched HTML.
         *
         * @param {object|null} article
         * @returns {object|null}
         */
        const withReadingTime = (article) => {
            if (!article || article.reading_time_minutes) return article;
            const htmlContent = article.content || contentsById.get(article.id) || null;
            const readingMinutes = estimateReadingMinutes(htmlContent);
            return readingMinutes ? { ...article, reading_time_minutes: readingMinutes } : article;
        };

        const heroArticle = withReadingTime(rawHeroArticle);
        const categorySpotlights = rawCategorySpotlights.map(withReadingTime);
        const recentArticles = rawRecentArticles.map(withReadingTime);

        return {
            heroArticle,
            categorySpotlights,
            curatedArticles,
            recentArticles,
            engagementHighlights,
            popularTags
        };
    }

    /**
     * Fetches category showcase highlights (Recommended + Popular) and the
     * filterable/paginated general article listing for `/artigos/:categorySlug`.
     *
     * @param {{ id: number, name: string, slug: string, description: string }} category
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<object>} Category page view model.
     */
    async function getCategoryPageData(category, rawQuery) {
        const previewFilters = normalizeListingFilters(rawQuery);
        const basePath = buildCategoryPath(category.slug);
        const showHighlights =
            !previewFilters.author &&
            previewFilters.sort === DEFAULT_SORT_VALUE &&
            previewFilters.page === 1;

        const [catalog, recommendedList, popularList] = await Promise.all([
            loadFilteredCatalogListing({
                categorySlug: category.slug,
                basePath,
                rawQuery
            }),
            showHighlights
                ? articleModel.getTopEngagedArticles({ categorySlug: category.slug, limit: 1 })
                : Promise.resolve([]),
            showHighlights
                ? articleModel.getPopularArticles({ categorySlug: category.slug, limit: 4 })
                : Promise.resolve([])
        ]);

        const recommendedHighlight = recommendedList[0] || null;
        // Avoid repeating the exact recommended highlight inside the compact popular list
        const popularHighlights = recommendedHighlight
            ? popularList.filter((item) => item.slug !== recommendedHighlight.slug).slice(0, 3)
            : popularList.slice(0, 3);

        return {
            ...catalog,
            recommendedHighlight: catalog.catalogTotalArticles >= 2 ? recommendedHighlight : null,
            popularHighlights: catalog.catalogTotalArticles >= 2 ? popularHighlights : []
        };
    }

    /**
     * Resolves a category by slug and assembles the full category SSR view model,
     * including canonical URL and showcase highlights.
     *
     * @param {string} categorySlug - Validated category slug.
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<{ status: 'not_found' } | { status: 'ok', data: object }>}
     */
    async function getCategoryPageDataBySlug(categorySlug, rawQuery) {
        const category = await categoryModel.getCategoryBySlug(categorySlug);
        if (!category) {
            return { status: 'not_found' };
        }

        const pageData = await getCategoryPageData(category, rawQuery);
        return {
            status: 'ok',
            data: {
                ...pageData,
                isAllArticles: false,
                categorySlug: category.slug,
                categoryName: category.name,
                categoryDescription: category.description,
                canonicalUrl: buildCategoryUrl(category.slug, appUrl)
            }
        };
    }

    /**
     * Fetches the filterable/paginated master article catalog for `/artigos`.
     *
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<object>} All-articles page view model.
     */
    async function getAllArticlesPageData(rawQuery) {
        return loadFilteredCatalogListing({
            categorySlug: null,
            basePath: '/artigos',
            rawQuery
        });
    }

    /**
     * Executes a paginated site-wide article search for `/artigos/busca?q=...`.
     *
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<object>} Search page view model.
     */
    async function getSearchPageData(rawQuery) {
        const filters = normalizeListingFilters(rawQuery);
        const basePath = '/artigos/busca';

        if (!filters.q || hasOversizedSearchWord(filters.q)) {
            const popularTags = await tagModel.getPopularTags(POPULAR_TAGS_LIMIT);
            return buildEmptySearchState({
                query: filters.q,
                searchError: filters.q ? OVERSIZED_SEARCH_WORD_ERROR : '',
                basePath,
                popularTags
            });
        }

        const [listing, popularTags] = await Promise.all([
            fetchClampedListing(
                {
                    searchQuery: filters.q,
                    sort: 'newest'
                },
                filters.page
            ),
            tagModel.getPopularTags(POPULAR_TAGS_LIMIT)
        ]);

        const pagination = buildPaginationState({
            page: listing.effectivePage,
            pageSize: ARTICLES_PER_PAGE,
            total: listing.total,
            basePath,
            filters
        });

        return {
            query: filters.q,
            searchError: '',
            articles: listing.items,
            totalArticles: listing.total,
            pagination,
            popularTags,
            trendingSearches: TRENDING_SEARCH_TERMS
        };
    }

    /**
     * Fetches paginated published articles associated with a specific tag for
     * `/artigos/tag/:tagSlug`.
     *
     * @param {{ id: number, name: string, slug: string }} tag - Resolved tag record.
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<object>} Tag listing page view model.
     */
    async function getTagPageData(tag, rawQuery) {
        const filters = normalizeListingFilters(rawQuery);
        const basePath = buildTagPath(tag.slug);

        const [listing, popularTags] = await Promise.all([
            fetchClampedListing(
                {
                    tagSlug: tag.slug,
                    sort: 'newest'
                },
                filters.page
            ),
            tagModel.getPopularTags(POPULAR_TAGS_LIMIT)
        ]);

        const pagination = buildPaginationState({
            page: listing.effectivePage,
            pageSize: ARTICLES_PER_PAGE,
            total: listing.total,
            basePath,
            filters: {}
        });

        return {
            tag,
            articles: listing.items,
            totalArticles: listing.total,
            pagination,
            relatedTags: popularTags.filter((item) => item.slug !== tag.slug)
        };
    }

    /**
     * Resolves a tag by slug and assembles the full tag SSR view model, including
     * its canonical URL.
     *
     * @param {string} tagSlug - Validated tag slug.
     * @param {Record<string, unknown>} rawQuery - Express `req.query`.
     * @returns {Promise<{ status: 'not_found' } | { status: 'ok', data: object }>}
     */
    async function getTagPageDataBySlug(tagSlug, rawQuery) {
        const tag = await tagModel.getTagBySlug(tagSlug);
        if (!tag) {
            return { status: 'not_found' };
        }

        const pageData = await getTagPageData(tag, rawQuery);
        return {
            status: 'ok',
            data: {
                ...pageData,
                canonicalUrl: buildTagUrl(tag.slug, appUrl)
            }
        };
    }

    /**
     * Resolves a single published article by category + article slugs and
     * concurrently assembles all independent reading-page data (hydrated comments,
     * comment cooldown policy, reactions/bookmark state, tags, view counter,
     * canonical/OpenGraph URLs, and JSON-LD) via `Promise.all` to minimize TTFB.
     *
     * @param {object} params
     * @param {string} params.categorySlug - Validated category slug.
     * @param {string} params.articleSlug - Validated article slug.
     * @param {object | null} [params.currentUser=null] - Authenticated user from `res.locals.currentUser`.
     * @param {string} [params.clientIp='anonymous'] - Client IP for view deduplication.
     * @returns {Promise<{ status: 'not_found' } | { status: 'ok', data: object }>}
     */
    async function getSingleArticlePageData({
        categorySlug,
        articleSlug,
        currentUser = null,
        clientIp = 'anonymous'
    }) {
        const article = await articleModel.getArticleBySlugs(categorySlug, articleSlug);
        if (!article) {
            return { status: 'not_found' };
        }

        const isVerifiedUser = Boolean(currentUser && currentUser.isVerified === true);

        const [comments, commentPolicy, engagement, tags] = await Promise.all([
            commentService.getArticleCommentsForView(article.id, currentUser),
            isVerifiedUser
                ? commentService.checkCommentCooldown(article.id, currentUser.id)
                : Promise.resolve({ allowed: true }),
            articleEngagementService.getArticleEngagementState(
                article.id,
                isVerifiedUser ? currentUser.id : null
            ),
            tagModel.getTagsByArticleId(article.id),
            recordArticleView(article.id, clientIp)
        ]);

        const commentLimitReached =
            commentPolicy.allowed === false && commentPolicy.reason === 'limit_reached';
        const canonicalUrl = buildArticleUrl(article.category_slug, article.slug, appUrl);
        const ogImageUrl = buildArticleCoverUrl(article.cover_image, appUrl);
        const jsonLd = buildArticleJsonLd({
            article,
            canonicalUrl,
            ogImageUrl,
            tags,
            appUrl
        });

        let effectiveArticle = article;
        let editorialPreview = null;

        if (env.editorialPreview) {
            const localDraft = await readEditorialDraft(article.slug).catch(() => null);
            if (localDraft) {
                effectiveArticle = { ...article, content: localDraft.content };
                editorialPreview = {
                    active: true,
                    slug: article.slug,
                    relativePath: localDraft.relativePath
                };
            } else {
                editorialPreview = {
                    active: false,
                    slug: article.slug,
                    relativePath: `drafts/${article.slug}.html`
                };
            }
        }

        if (typeof effectiveArticle.content === 'string') {
            let hydratedContent = hydrateEditorialTipsHtml(
                effectiveArticle.content,
                loadEditorialGlossary(),
                {
                    onMissingTerm: !env.isProduction
                        ? (missingTerm) => {
                              printConsoleWarning(
                                  'EDITORIAL_WARN_GLOSSARY_TERM_NOT_FOUND',
                                  `Unknown <editorial-tip term="${missingTerm}"> in article "${article.slug}".`
                              );
                          }
                        : undefined
                }
            );

            const referencedSlugs = extractEditorialTipArticleSlugs(hydratedContent);
            if (referencedSlugs.length > 0) {
                const previewsBySlug =
                    typeof articleModel.getArticlePreviewsBySlugs === 'function'
                        ? await articleModel
                              .getArticlePreviewsBySlugs(referencedSlugs)
                              .catch(() => new Map())
                        : new Map();
                hydratedContent = hydrateEditorialTipArticlesHtml(hydratedContent, previewsBySlug, {
                    onMissingArticle: !env.isProduction
                        ? (missingSlug) => {
                              printConsoleWarning(
                                  'EDITORIAL_WARN_ARTICLE_TIP_NOT_FOUND',
                                  `Unknown or unpublished <editorial-tip article="${missingSlug}"> in article "${article.slug}".`
                              );
                          }
                        : undefined
                });
            }

            if (hydratedContent !== effectiveArticle.content) {
                effectiveArticle = { ...effectiveArticle, content: hydratedContent };
            }
        }

        const readingMinutes = estimateReadingMinutes(effectiveArticle.content);
        const enrichedArticle = readingMinutes
            ? { ...effectiveArticle, reading_time_minutes: readingMinutes }
            : effectiveArticle;

        return {
            status: 'ok',
            data: {
                article: enrichedArticle,
                editorialPreview,
                tags,
                comments,
                engagement,
                reactionCatalog: articleEngagementService.REACTION_CATALOG,
                canonicalUrl,
                ogImageUrl,
                jsonLd,
                commentLimitReached,
                maxCommentsPerArticle: commentService.MAX_COMMENTS_PER_USER_PER_ARTICLE
            }
        };
    }

    /**
     * Returns cached popular tags, canonical site categories, and curated trending
     * search terms to hydrate global navigation and `#searchModal` without querying
     * MySQL on every SSR request. Fails open if the database is temporarily unavailable.
     *
     * @returns {Promise<{ popularTags: object[], siteCategories: readonly object[], trendingSearches: readonly string[] }>}
     */
    async function getSearchModalData() {
        const now = Date.now();
        if (now < globalDiscoveryCache.expiresAt) {
            return {
                popularTags: globalDiscoveryCache.tags,
                siteCategories: globalDiscoveryCache.categories,
                trendingSearches: TRENDING_SEARCH_TERMS
            };
        }

        try {
            const [tags, dbCategories] = await Promise.all([
                tagModel.getPopularTags(POPULAR_TAGS_LIMIT),
                categoryModel.getAllCategories().catch(() => [])
            ]);
            const siteCategories =
                Array.isArray(dbCategories) && dbCategories.length > 0
                    ? dbCategories
                    : DEFAULT_SITE_CATEGORIES;

            globalDiscoveryCache = {
                tags,
                categories: siteCategories,
                expiresAt: now + DISCOVERY_CACHE_TTL_MS
            };
        } catch {
            globalDiscoveryCache = {
                tags: [],
                categories: DEFAULT_SITE_CATEGORIES,
                expiresAt: now + DISCOVERY_ERROR_TTL_MS
            };
        }

        return {
            popularTags: globalDiscoveryCache.tags,
            siteCategories: globalDiscoveryCache.categories,
            trendingSearches: TRENDING_SEARCH_TERMS
        };
    }

    /**
     * Resets internal discovery caches (used by unit/integration tests for determinism).
     */
    function resetDiscoveryCaches() {
        globalDiscoveryCache = {
            tags: [],
            categories: DEFAULT_SITE_CATEGORIES,
            expiresAt: 0
        };
        recentViewsMap.clear();
    }

    /**
     * Records an article view with short-window per-client deduplication so rapid
     * page refreshes do not artificially inflate popularity rankings.
     *
     * @param {number} articleId - Published article ID.
     * @param {string} [clientKey='anonymous'] - Client IP or anonymous key.
     * @returns {Promise<boolean>} True if a database increment was dispatched.
     */
    async function recordArticleView(articleId, clientKey = 'anonymous') {
        const now = Date.now();
        const dedupKey = `${articleId}:${clientKey || 'anonymous'}`;
        const expiresAt = recentViewsMap.get(dedupKey);

        if (expiresAt && now < expiresAt) {
            return false;
        }

        // Evict oldest entry if the bounded deduplication map reaches capacity
        if (recentViewsMap.size >= MAX_VIEW_CACHE_ENTRIES) {
            const oldestKey = recentViewsMap.keys().next().value;
            if (oldestKey !== undefined) {
                recentViewsMap.delete(oldestKey);
            }
        }

        recentViewsMap.set(dedupKey, now + VIEW_DEDUP_TTL_MS);

        try {
            await articleModel.incrementArticleViews(articleId);
            return true;
        } catch {
            // Non-critical telemetry counter must never fail article rendering
            return false;
        }
    }

    return {
        getHomeShowcaseData,
        getCategoryPageData,
        getCategoryPageDataBySlug,
        getAllArticlesPageData,
        getSearchPageData,
        getTagPageData,
        getTagPageDataBySlug,
        getSingleArticlePageData,
        getSearchModalData,
        resetDiscoveryCaches,
        recordArticleView
    };
}

const defaultDiscoveryService = createArticleDiscoveryService();

/**
 * Generates an XSS-safe JSON-LD graph (`TechArticle` + `BreadcrumbList`) for
 * single article pages to improve Search Engine structured-data understanding.
 *
 * @param {object} params
 * @param {object} params.article - Full published article record.
 * @param {string} params.canonicalUrl - Canonical article URL.
 * @param {string} params.ogImageUrl - Absolute OpenGraph cover URL (optional).
 * @param {Array<{ name: string }>} [params.tags=[]] - Article tags.
 * @param {string} params.appUrl - Base site URL (`env.appUrl`).
 * @returns {string} Serialized JSON-LD safe for `<script type="application/ld+json">`.
 */
function buildArticleJsonLd({ article, canonicalUrl, ogImageUrl, tags = [], appUrl }) {
    const publishedIso = article.published_at ? new Date(article.published_at).toISOString() : '';
    const modifiedIso = article.updated_at
        ? new Date(article.updated_at).toISOString()
        : publishedIso;

    const techArticle = {
        '@type': 'TechArticle',
        headline: article.title,
        description: article.summary || '',
        inLanguage: 'pt-BR',
        mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': canonicalUrl
        },
        author: {
            '@type': 'Person',
            name: article.author_name || 'outOfBounds'
        },
        publisher: {
            '@type': 'Organization',
            name: 'outOfBounds',
            url: appUrl
        },
        articleSection: article.category_name
    };

    if (ogImageUrl) {
        techArticle.image = [ogImageUrl];
    }
    if (publishedIso) {
        techArticle.datePublished = publishedIso;
    }
    if (modifiedIso) {
        techArticle.dateModified = modifiedIso;
    }
    if (tags.length > 0) {
        techArticle.keywords = tags.map((tag) => tag.name).join(', ');
    }

    const breadcrumbList = {
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Início', item: `${appUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Artigos', item: `${appUrl}/artigos` },
            {
                '@type': 'ListItem',
                position: 3,
                name: article.category_name,
                item: buildCategoryUrl(article.category_slug, appUrl)
            },
            { '@type': 'ListItem', position: 4, name: article.title, item: canonicalUrl }
        ]
    };

    const payload = {
        '@context': 'https://schema.org',
        '@graph': [techArticle, breadcrumbList]
    };

    // Escape `<` to prevent premature `</script>` breakout (CWE-79 defense in depth)
    return JSON.stringify(payload).replace(/</g, '\\u003c');
}

module.exports = {
    ARTICLES_PER_PAGE,
    MAX_SEARCH_QUERY_LENGTH,
    MAX_SEARCH_WORD_LENGTH,
    OVERSIZED_SEARCH_WORD_ERROR,
    DEFAULT_SITE_CATEGORIES,
    CURATED_CATEGORY_SLUGS,
    SORT_OPTIONS,
    TRENDING_SEARCH_TERMS,
    hasOversizedSearchWord,
    normalizeListingFilters,
    buildListingUrl,
    buildPaginationState,
    createArticleDiscoveryService,
    ...defaultDiscoveryService,
    buildArticleJsonLd
};
