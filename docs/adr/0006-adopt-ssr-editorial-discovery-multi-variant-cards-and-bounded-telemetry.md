# 6. Adopt SSR Editorial Discovery, Multi-Variant Cards, and Bounded In-Memory Telemetry

## Status

Accepted

## Context

As **outOfBounds** transitions from foundational security and account management toward public launch, the editorial surface requires a cohesive discovery experience across the Home page (`/`), full article catalog (`/artigos`), category pages (`/artigos/:categorySlug`), site-wide search (`/artigos/busca`), tag listings (`/artigos/tag/:tagSlug`), and single article pages (`/artigos/:categorySlug/:articleSlug`).

Key architectural, SEO, security, and maintainability constraints guided this design:

1. **SEO, Core Web Vitals, and Zero-Framework Simplicity:** Editorial discovery pages must remain fast, crawlable, and progressive without introducing a client-side SPA framework or breaking navigation when JavaScript is disabled.
2. **PT-BR Public Surface vs. US English Codebase:** All user-facing routes, query parameter names, and sort values visible in the browser address bar must stay in Portuguese (`autor`, `ordenar`, `pagina`, `mais-recentes`, `mais-antigos`, `mais-vistos`, `mais-reagidos`, `mais-comentados`) while internal models and SQL queries remain strictly in US English.
3. **Zero Trust Input & Query Hardening:** Dynamic sorting, filtering, pagination, and full-text search must prevent SQL injection (CWE-89), unbounded scans (CWE-400), layout-breaking garbage words (CWE-20), and XSS breakouts inside JSON-LD script blocks (CWE-79).
4. **Operational Simplicity on Single-Instance Launch:** Popular tags, canonical navigation categories, and article view deduplication should avoid hitting MySQL on every request or inflating counts on rapid reloads, while remaining bounded in memory and clearly documented for future horizontal scaling.

## Decision

1. **Server-Side Rendered Discovery & PT-BR Query Contracts:**
   - Centralize query normalization, out-of-range page clamping (`?pagina=999` re-fetches the last valid page), pagination URL construction, and showcase partitioning inside `src/services/articleDiscoveryService.js`.
   - Map PT-BR query parameters (`autor`, `ordenar`, `pagina`, `q`) at the service boundary onto strict internal allowlists (`SORT_ORDER_CLAUSES`) and parameterized MySQL queries with escaped `LIKE` wildcards (`\`, `%`, `_`) in `src/models/articleModel.js` and `src/models/tagModel.js`.
   - Automatically hide the Author selector when fewer than two authors have published articles in the current scope, while preserving the unfiltered catalog total in the hero banner independently of active filter results.
   - Register `/artigos/busca` (`noindex, follow`) and `/artigos/tag/:tagSlug` explicitly before `/artigos/:categorySlug` in `src/routes/viewsRoutes.js`, and enforce a 20-character continuous word ceiling on search terms across both client (`public/js/header/search-validation.js`) and server (`articleDiscoveryService.hasOversizedSearchWord`).
2. **Multi-Variant Reusable Card System & Split CSS Layers:**
   - Extend `src/views/partials/article-card.ejs` to render five intentional variants (`hero`, `compact`, `ranked`, `horizontal`, `full`) carrying author-beside-date metadata and reaction/comment count badges, backed by dedicated CSS sheets (`public/css/article-cards.css` and `public/css/showcase.css`) consuming semantic tokens (`--hero-banner-*`) with pointer-only `:hover` gating.
   - Inject XSS-safe `TechArticle` + `BreadcrumbList` JSON-LD (`<` escaped as `\u003c`) and LCP hero cover attributes (`width="1200" height="630" fetchpriority="high"`) on single article views alongside clickable `#Tag` pills.
3. **Bounded In-Memory Discovery Cache & View Deduplication:**
   - Hydrate `res.locals.popularTags` and `res.locals.siteCategories` in `routeContextMiddleware` via a 5-minute TTL cache (with 5-second negative-cache fail-open fallback) so navigation and `#searchModal` share a single source of truth without per-request DB overhead.
   - Increment `articles.views` on published article reads behind a bounded per-client deduplication window (30-minute TTL, capped at 5,000 entries with FIFO eviction), failing open so telemetry errors never disrupt reading.

## Consequences

### Positive
- Shareable, bookmarkable, SEO-clean URLs in PT-BR with full progressive enhancement (`<noscript>` fallback button in `article-filters.ejs` + clean auto-submit via `public/js/listings.js`).
- Visually diverse Home and Category layouts with zero layout shift (explicit image dimensions, equalized flex/grid columns) and WCAG 2.2 AA/AAA contrast across Light and Dark themes.
- Single source of truth for categories, tags, filter clamping, and search validation, backed by 153 automated unit and HTTP integration tests.

### Trade-offs & Future Evolution
- The 5-minute discovery cache (`popularTags`, `siteCategories`) and 30-minute view-deduplication map live in Node.js process memory. When **outOfBounds** scales horizontally across multiple instances, both structures should migrate to a shared distributed store (e.g., Redis) alongside rate-limiter stores.
- Site-wide search currently relies on parameterized `LIKE` matching over published rows. As the editorial catalog grows into hundreds of long-form articles, migrating to MySQL `FULLTEXT` indexes or a dedicated search engine (e.g., Elasticsearch/OpenSearch) can drop in transparently behind `articleModel.listFilteredArticles()`.
