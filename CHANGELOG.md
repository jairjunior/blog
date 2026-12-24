# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.21.0] - 2026-12-24

### Added
- **Home Knowledge Pillars Grid (`src/views/index.ejs`, `public/css/home-showcase.css`, `public/css/showcase.css`, `public/img/icons.svg`):**
  - Replaced the Home bottom popular-tags strip with the **Pilares do Acervo** semantic grid (`3×2` on desktop, `2×3` on tablet, `1` column on mobile) linking each editorial category (`/artigos/:slug`) plus the **Catálogo Completo** (`/artigos`) to strengthen internal linking and SEO topic clusters.
  - Added custom multicolored SVG symbols (`#icon-shield`, `#icon-cloud`, `#icon-brain`, `#icon-devsecops-obs`, `#icon-catalog-book`) alongside `#icon-code` in `public/img/icons.svg` while keeping monochrome UI sprite icons untouched.

### Changed
- **4-Column Editorial Footer (`src/views/partials/footer.ejs`, `public/css/main.css`):**
  - Redesigned the global site footer into a responsive 4-column layout (`outOfBounds` brand summary + contextual account links, **Categorias**, **Tags Populares** up to 10 clickable pills, and **Institucional**) paired with a dynamic-year copyright bar (`© <year> outOfBounds — Artigos Técnicos e Engenharia Aplicada.`) and a search shortcut (`/artigos/busca`).
  - Applied mobile-first breakpoints (`640px` / `1024px`), `@media (hover: hover)`, `prefers-reduced-motion`, and `forced-colors` safeguards.

## [1.20.0] - 2026-12-24

### Added
- **Comment Markdown Formatting Toolbar (`public/js/article/markdown-toolbar.js`, `src/views/partials/article-comments.ejs`, `public/js/article/comment-composer.js`, `public/js/article/comment-actions.js`, `public/img/icons.svg`, `public/css/comments.css`, `docs/components/comment-markdown-toolbar.md`):**
  - Replaced the static Markdown syntax hint below the comment box with a WAI-ARIA `role="toolbar"` formatting bar (`bold`, `italic`, `strikethrough`, `code`, `quote`, `list`) paired with the emoji picker across both the main comment composer and inline comment editing.
  - Added six matching vector SVG symbols (`#icon-bold` with reinforced `2.9` stroke weight, `#icon-italic`, `#icon-strikethrough`, `#icon-code`, `#icon-quote`, `#icon-list-bullet`) to `public/img/icons.svg`.
  - Implemented GitHub-style placeholder insertion without selection, smart unwrap toggling distinguishing `*italic*` from `**bold**`, line-by-line multi-line formatting, block quote/list prefixing, `maxLength` truncation guards, keyboard shortcuts (`Ctrl/Cmd+B`, `Ctrl/Cmd+I`, `Ctrl/Cmd+E`) documented in button `title` tooltips, async `setDisabled()` button locking during submission/save, `focusgroup="toolbar wrap"` with a roving-tabindex fallback, and portable component docs + JSDOM unit tests (`tests/unit/clientMarkdownToolbar.test.js`).

### Fixed
- **Inline Comment Editor Teardown & Color Emoji Rendering (`public/js/article/comment-actions.js`, `public/css/tokens.css`, `public/css/comments.css`, `public/js/article/emoji-picker.js`):**
  - Fixed `closeEditor()` invoking the `{ destroy }` toolbar handle as a function, restoring **Cancelar** and unchanged **Salvar** behavior in inline comment editing.
  - Appended system color emoji fonts to `--font-sans`, enforced `font-variant-emoji: emoji` on `.emoji-option`, and added `\uFE0F` variation selector to `❌️` so monochrome system fonts no longer override color emoji rendering.

## [1.19.1] - 2026-12-24

### Changed
- **Modern Web Standards, CSS Consistency & Comment Alignment (`public/css/*.css`, `public/content/ES-01-stack-e-heap/ES-01-animations.js`, `src/views/`):**
  - Standardized file headers, section numbering (`public/css/tokens.css`), and technical comments across CSS modules, EJS partials, and `ES-01-animations.js`.
  - Guarded `:hover` rules across 18 stylesheets and `ES-01-animations.js` behind `@media (hover: hover)` (keeping `:active` cascade precedence on `.top-signup-btn`), adopted progressive `100dvh`/`60dvh` viewport units, `scrollbar-gutter: stable` (`public/css/base.css`), explicit `forced-colors` focus outlines, and `overflow-wrap: break-word` across long-text containers.
  - Replaced legacy `role="search"` wrappers with native `<search>` landmarks in the global search modal, mobile drawer search, and `/artigos/busca`, preserved `<h1> -> <h2>` DOM heading hierarchy in `src/views/register.ejs` via CSS `order`, and added explicit avatar dimensions (`width`/`height`/`decoding="async"`) to eliminate CLS.
- **CSP-Safe Client DOM Updates & Lifecycle Guardrails (`public/js/ui/password-toggle.js`, `public/js/account/shared.js`, `public/js/account/avatar-manager.js`, `public/js/article/comment-composer.js`):**
  - Removed remaining client-side `innerHTML` usage in `password-toggle.js` (DOM SVG construction via `createElementNS` + `replaceChildren()`, idempotent `dataset.toggleBound`, `AbortController` cleanup restoring `toggleBound`, and `tests/unit/clientPasswordToggle.test.js`) and centralized avatar preview/header DOM updates via `renderAvatarElement()` (`replaceChildren()` with explicit dimensions).
  - Moved emoji picker initialization past the signed-out early return in `comment-composer.js`.

## [1.19.0] - 2026-12-22

### Added
- **Floating Back-to-Top Shortcut (`src/views/partials/back-to-top.ejs`, `public/js/ui/back-to-top.js`, `public/css/components.css`, `public/img/icons.svg`, `public/js/main.js`):**
  - Added an accessible circular `44×44px` `chevron-up` button in the bottom-right corner across Home (`/`), article reading (`/artigos/:categoria/:slug`), and category/all-articles listing (`/artigos`, `/artigos/:categoria`) views.
  - Revealed the control after `320px` of vertical scroll (`requestAnimationFrame` + `{ passive: true }`), dimming to `0.65` opacity when idle and boosting to `100%` during scroll (`1000ms` idle fade), `:hover`, and `:focus-visible`.
  - Added a one-shot `500ms` physical bottom-of-page bounce animation (`40px` overscroll hysteresis, deferring the `1000ms` idle fade countdown until the bounce completes), `prefers-reduced-motion: reduce` safeguards, and top-of-page keyboard focus restoration, backed by unit tests in `tests/unit/clientBackToTop.test.js`.

## [1.18.0] - 2026-12-20

### Added
- **Self-Hosted Display Font & CWV Guardrails (`public/fonts/outfit-latin-wght-normal.woff2`, `public/css/base.css`, `src/views/partials/head-base.ejs`, `app.js`, `docs/product/business-rules.md`):**
  - Replaced external Google Fonts requests with a preloaded self-hosted `Outfit` variable `.woff2` font and a metric-adjusted `Outfit Fallback` face (`size-adjust: 103%`), tightening Helmet CSP `style-src` and `font-src` directives to `'self'`.
  - Documented Core Web Vitals, `1200×675` WebP cover asset rules, and Go-Live bundle/compression requirements in `docs/product/business-rules.md` and `docs/roadmap.md`.
- **Speculative Navigation View Filtering (`src/controllers/publicViewsController.js`, `src/services/articleDiscoveryService.js`):**
  - Filtered speculative `prefetch` / `prerender` requests (`Sec-Purpose`, `Purpose`, `X-Moz`) from incrementing `articles.views`, backed by integration test coverage.
- **Article Metadata SVG Icons & Captioned Figures (`public/img/icons.svg`, `src/views/article.ejs`, `public/css/article.css`):**
  - Added `icon-calendar` to the SVG sprite and replaced date/author emojis in article headers with aligned vector icons matching the reading-time clock icon.

### Changed
- **Mobile Header, Home Cards, Section Spacing & Article TOC Layout (`public/css/header.css`, `public/css/showcase.css`, `public/css/article-cards.css`, `public/css/article.css`, `public/css/editorial-inline.css`):**
  - Scaled mobile (`< 576px`) header height, brand wordmark, and action controls proportionally, and shifted the guest search button visibility breakpoint to `440px`.
  - Adjusted Home showcase section spacing (`public/css/showcase.css`), hid `.article-summary` on stacked category-spotlight cards below `640px`, moved recommended-card rank numbers to the top-right corner with `+10px` card overlap, and expanded desktop `.article-toc` width dynamically up to the container edge.
  - Increased `<editorial-tip>` popover font weight to `500` for improved mobile legibility without altering font size.
- **Forms, Validation Reset & Transactional Emails (`src/views/`, `public/js/forgot-password.js`, `src/utils/validators.js`, `src/services/emailTemplates.js`):**
  - Removed redundant placeholders from labeled auth and contact inputs, switched `/recuperar-senha` post-submit clearing to `forgotForm.reset()` to clear `:user-invalid` styling cleanly, and normalized contact message line breaks (max 2 consecutive newlines) with `<br>` HTML rendering.
  - Updated the password-recovery email badge to `Recuperação de senha` and unified dynamic-year footers (`© <year> outOfBounds — Artigos Técnicos e Engenharia Aplicada`) across all email templates.
- **ES-01 Interactive Simulator & Inline SVGs (`public/content/ES-01-stack-e-heap/`, `drafts/stack-e-heap-memoria-ram.html`):**
  - Refactored `<mem-heap-fragmentacao>` into theme-aware `<mem-heap-fragmentation>` (`561 MB` total, `80/65/100 MB` gaps, semantic `warning`/`success` state pill, stacked mobile buttons, and async reset race-condition guard) and removed unused `<mem-stack-overflow>` and `<mem-calculadora-pedido>`.
  - Converted ES-01 diagrams (`figura-02`, `figura-03`) to token-driven inline SVGs with trimmed `viewBox` bounds and added captioned `<figure>` IDs (`#simulacao01`, `#codigo01`–`#codigo03`, `#tabela01`).

### Removed
- Deleted unused legacy placeholder and profile `.jpeg` assets from `public/img/`.

## [1.17.0] - 2026-12-20

### Changed
- **Native `<dialog>` Modals, Activity Drawer & Top-Layer Transitions (`public/js/ui/modal.js`, `public/css/components.css`, `public/css/search-modal.css`, `public/css/account-drawer.css`, `public/css/comments.css`, `public/css/contact.css`, `public/css/account.css`, `src/views/`):**
  - Migrated all 6 modal and slide-over drawer overlays (`#reauthModal`, `#deleteCommentModal`, `#searchModal`, `#accountActivityDrawer`, `#deleteAccountModal`, `#contactFeedbackModal`) to native `<dialog closedby="any">` driven by `HTMLDialogElement.showModal()`, removing manual `body.modal-open` scroll locking in favor of `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`.
  - Added progressive-enhancement fallbacks for `closedby="any"` (Safari pointer bounds) and discrete top-layer exit animations (`data-closing` + `getAnimations()` with CSP-safe CSSOM `style.setProperty` probing for Firefox/Safari).
- **Native Popover API (`popover="auto"`) & Anchor Positioning (`public/js/header/profile-dropdown.js`, `public/js/article/emoji-picker.js`, `public/js/article/comment-actions.js`, `public/css/header.css`, `public/css/comments.css`):**
  - Migrated `#profileDropdown`, `#emojiPickerPopover`, and inline `#editEmojiPopover-*` pickers to `popover="auto"` + `popovertarget`, pairing `@supports (position-area: ...)` with deterministic viewport-clamped fallbacks (`position-area: none`, `16px` mobile margins, and dynamic `--profile-arrow-x` avatar alignment).
- **Post-Interaction Form Validation & Minor Platform Modernizations (`public/js/ui/form-helpers.js`, `public/css/components.css`, `public/js/article/comment-reauth.js`, `public/js/ui/editorial-accordion.js`, `public/css/home-showcase.css`, `public/css/article-cards.css`):**
  - Added `initPostInteractionValidation()` synchronizing `aria-invalid` and `data-error` descriptions with CSS `:user-invalid` / `:user-valid` across authentication, contact, and reauthentication forms, and aligned `src/views/contact.ejs` HTML5 `minlength`/`maxlength` constraints with `INPUT_LIMITS`.
  - Adopted `Promise.withResolvers()` in `comment-reauth.js`, enabled native Find-in-Page (`hidden="until-found"` + `beforematch`) on Home recent-article accordions, and migrated `hero`/`horizontal` card layouts in `article-cards.css` to `@container` inline-size queries (`legacy-scan`: `0` findings).

## [1.16.1] - 2026-12-20

### Changed
- **Modern CSS Progressive Enhancements (`public/css/tokens.css`, `public/css/base.css`, `public/css/article.css`, `public/css/comments.css`, `public/css/home-showcase.css`, `public/css/components/code-ide.css`, `src/views/partials/head-base.ejs`):**
  - Declared `<meta name="color-scheme" content="light dark">` in `head-base.ejs`, added Light/Dark `--scrollbar-thumb` and `--scrollbar-track` design tokens, and applied native `scrollbar-color` and `accent-color` globally without animating `scrollbar-color`.
  - Enabled `text-wrap: balance` on single-article titles and section headings and `text-wrap: pretty` on article body paragraphs, lists, and blockquotes (`public/css/article.css`).
  - Deferred off-screen layout and paint below the fold with `content-visibility: auto` and `contain-intrinsic-size` on `.author-section`, `.comments-section`, `.home-engagement-section`, and `.home-tags-section`.
  - Converted `.code-ide` compact breakpoint rules from viewport `@media (max-width: 639px)` to self-contained `@container code-ide (max-width: 639px)` with tokenized `scrollbar-color` fallback.

## [1.16.0] - 2026-12-19

### Added
- **Portable VS Code-Style Code-IDE Component (`src/components/code-ide/`, `public/js/components/code-ide.js`, `public/css/components/code-ide.css` — [ADR-0007](docs/adr/0007-adopt-portable-zero-dependency-code-ide-and-zero-trust-ssr-locking.md)):**
  - Added zero-dependency, portable SSR syntax highlighting (`O(n)` single-pass, ReDoS-safe and CWE-79 HTML-escaped) supporting 16 languages and aliases with Light+ and Dark+ token palettes in `public/css/tokens.css`, plus standalone portability guide (`src/components/code-ide/README.md`).
  - Added single-block `<pre><code class="language-...">` and multi-tab `<code-tabs>` rendering with `data-tab-name`, horizontal overflow rail (`‹`/`›` arrows), bounded non-circular keyboard tab navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`), proportional tab-title truncation (`100%` / `50%` / `33.3%`, max `25ch` on mobile `< 640px`), status-bar language indicator, and Help (`?`) popover.
  - Added verified-only interactive controls (`Copiar` active-tab clipboard extraction without line numbers, `#` line-number toggle, and live `1–8` spaces `Recuo` `<input type="number">` normalized to `2` spaces by default on SSR), prompting guests and unverified readers via an upward personalized auth popover.
  - Implemented Zero-Trust SSR redaction for `data-tab-locked` tabs: real code is never transmitted to unauthenticated or unverified sessions (replaced on the server by blurred placeholder lines and a centered CTA card), while verified readers see an open-padlock tab badge and full source.
  - Stabilized workspace frame height across tabs (`1–20` lines for unlocked frames, `12–20` lines when a locked tab is present) without numbering blank overflow space.
- **Aspect-Ratio Sizing for Inline SVGs (`src/utils/editorialInlineSvg.js`, `public/css/article.css`):**
  - Added single-axis `width`/`height` dimension propagation for `<img data-inline-svg>` automatically preserving SVG `viewBox` aspect ratios, prioritized explicit HTML dimensions over the 30% float cap, and added `--illustration-accent` (`#2a6f7f` in Dark Mode) for large vector fills.
- Added unit and `jsdom` test suites (`tests/unit/codeIde.test.js`, `tests/unit/clientCodeIde.test.js`) and expanded `tests/unit/editorialInlineSvg.test.js` (**227 passing tests across 102 suites**).

### Changed
- **Repository & Asset Hygiene (`.gitignore`, `storage/avatars/presets/.gitkeep`, `tests/integration/account-and-media.test.js`):**
  - Stopped tracking the 24 preset avatar `.webp` binaries in Git while preserving `.gitkeep` and making the `/media/avatars/:filename` integration test self-provisioning in clean CI environments.
- Updated `src/data/editorial-glossary.json` entries and reduced `<underline-important>` stroke thickness to `1.2px` in `public/css/editorial-inline.css`.

## [1.15.0] - 2026-12-18

### Added
- **Centralized Editorial Glossary & SSR Hydration (`src/data/editorial-glossary.json`, `src/utils/editorialGlossary.js`):**
  - Added single-source-of-truth editorial glossary (strictly alphabetized, accent/case-insensitive key lookup with alias support) powering `<editorial-tip term="..." kind="acronym|concept">`, defaulting to `concept` when `kind` is omitted and enforcing a **330 visible-character ceiling** (ignoring inline `<em>`/`<strong>`/`<code>` tags) via automated tests.
  - Added `<editorial-tip>` kinds `explanation` (*Explicação*, verdant) and `author-note` (*Nota do autor*, neutral slate), plus batch-hydrated cross-article preview cards via `<editorial-tip article="slug">` (`articleModel.getArticlePreviewsBySlugs()`, opening published articles in a new tab).
  - Degraded unknown terms, unknown/unpublished article slugs, and invalid explicit `kind` values to plain prose with dev-only console warnings (`EDITORIAL_WARN_GLOSSARY_TERM_NOT_FOUND`, `EDITORIAL_WARN_ARTICLE_TIP_NOT_FOUND`, `EDITORIAL_WARN_TIP_INVALID_KIND`).
- **Theme-Adaptive Inline SVG Hydrator & Floating Editorial Figures (`src/utils/editorialInlineSvg.js`, `public/css/article.css`):**
  - Added CWE-22/CWE-79-safe SSR inlining for `<img src="/content/...svg" data-inline-svg>` so vector illustrations inherit Light/Dark CSS tokens with a transparent background.
  - Added borderless `.article-figure--float-right` / `.article-figure--float-left` editorial figure utilities and `.article-anchor-link` in-page reference chips.
- **Unified Editorial SSR Content Pipeline (`src/utils/editorialContentPipeline.js`):**
  - Extracted article HTML hydration passes (glossary tips, article preview cards, 200-WPM reading-time calculation, and inline SVGs) out of `articleDiscoveryService.js`, keeping the service below 950 lines and ready for upcoming editorial components.
- Added unit tests in `tests/unit/editorialGlossary.test.js` and `tests/unit/editorialInlineSvg.test.js` (**219 passing tests across 100 suites**).

### Changed
- Improved Light-Mode contrast for `<underline-important>` via dedicated `--editorial-underline-important` token (`#0e8a9c` Light / `var(--accent-primary)` Dark), justified `.article-body li` and `.editorial-tip-popover-text` (with viewport-safe vertical scroll), and disabled hyphenation (`hyphens: none`) on `editorial-tip`, `[lang='en']`, `code`, and `em`.
- Upgraded Table of Contents and in-page anchor navigation (`public/js/article/toc.js`) with agile `easeOutCubic` smooth scrolling (`180–340ms`, honoring `scroll-margin-top`, `prefers-reduced-motion: reduce`, and instant manual scroll cancellation).

### Fixed
- Fixed TOC scrollspy (`public/js/article/toc.js`) failing to highlight clicked headings immediately by aligning `IntersectionObserver` `rootMargin` (`-16px 0px -65% 0px`) with `scroll-margin-top: 1.5rem` and setting the active heading on click.

## [1.14.0] - 2026-12-17

### Added
- **Local Editorial Preview Mode & Draft Sync CLIs (`src/utils/editorialDrafts.js`, `scripts/editorial-draft.js`):**
  - Added dev-only `EDITORIAL_PREVIEW` mode (`npm run dev:editorial`, strictly locked to `NODE_ENV === 'development'`) that overrides `article.content` from gitignored `drafts/<slug>.html` without restarting the server, recalculates reading time live, and displays a discreet dev preview banner.
  - Added native `fs.watch` SSE live-reload endpoint (`GET /dev/editorial-reload`) and client module (`public/js/article/editorial-preview-reload.js`) with 120ms debounce and clean watcher teardown on disconnect.
  - Added parameterized CLI scripts `npm run article:pull -- <slug>` and `npm run article:push -- <slug>` (CWE-22 path checks + CWE-89 prepared statements) and quick-reference docs in `README.md` and `docs/notes/editorial-workflow.md`.
  - Added unit tests in `tests/unit/editorialDrafts.test.js` (**206 passing tests across 98 suites**).
- Displayed the estimated reading time (`200 WPM`, monospace with clock icon) next to the author name in the single-article header (`src/views/article.ejs`, `public/css/article.css`).

### Changed
- Justified article body paragraphs (`.article-body p`) with `text-align: justify`, `text-align-last: left`, and `hyphens: auto` for clean PT-BR margins across desktop and mobile.

### Fixed
- Fixed desktop sticky Table of Contents (`.article-toc`) sitting near the bottom of the viewport by adjusting `top` from `92px` to `1.5rem` (`max-height: calc(100vh - 3rem)`) and heading `scroll-margin-top` to `1.5rem` to match the non-sticky site header.

## [1.13.0] - 2026-12-17

### Added
- **Editorial Custom Inline Underline Tags (`public/css/editorial-inline.css`):**
  - Added zero-JS HTML5 custom underline tags scoped to `.article-body` (`<underline-important>`, `<underline-warning>`, `<underline-remember>`, `<underline-danger>`, `<underline-tip>`, `<underline-double>`) using semantic Light/Dark tokens from `tokens.css`, differentiated by both color and stroke style (`solid`, `wavy`, `dashed`, `dotted`, `double`) with `text-decoration-skip-ink: auto` and inherited prose weight.
- **Accessible Inline Editorial Tooltips (`public/js/article/editorial-tips.js`, `public/css/editorial-inline.css`):**
  - Added `<editorial-tip text="..." kind="concept|acronym|sarcasm">` progressive enhancement powered by a single shared viewport-clamped `role="tooltip"` popover in `document.body` (`Courier New` normal weight, semantic pill header, dynamic pointer arrow with top/bottom auto-flip).
  - Supports pointer hover (`@media (hover: hover)`), keyboard navigation (`Tab`, `Enter`, `Space`, `Escape` with focus restoration), and mobile touch toggling with outside-click and scroll dismissal.
  - Implemented strict attribute-free inline HTML allowlist rendering (`<em>`, `<strong>`, `<code>`) via `createElement`/`createTextNode` without `innerHTML` (CWE-79 XSS protection).
- Added unit and `jsdom` tests in `tests/unit/clientEditorialTips.test.js` (**204 passing tests across 97 suites**).

## [1.12.0] - 2026-12-17

### Added
- **Home Editorial Showcase Redesign (`src/views/index.ejs`, `public/css/home-showcase.css`, `public/css/article-cards.css`):**
  - Redesigned the Home Hero as a full-width Transformative Teal split card (`1fr` 16:9 cover on the left, `1.4fr` editorial copy on the right) with full-month date, understated monospace reading-time indicator, and 45-degree `arrow-up-right` action link.
  - Added a dynamic all-category horizontal card rail (`public/js/ui/horizontal-rail.js`) for *"Mais lidos por categoria"* with non-overlapping side-gutter navigation arrows (`>= 640px`), boundary disabled states, and mobile vertical stacking (`< 640px`).
  - Converted the Home ranked strip into an *"Artigos recomendados"* editorial curation fan (`01`–`04`, stacked left-to-right with `01` on top) featuring 16:9 covers, overlaid rank badges, clamped summaries, keyboard `:focus-within` elevation, and 2×2 tablet / 1-column mobile fallbacks.
  - Replaced the Home recent cards grid with a 10-item 3-column editorial accordion list (`src/views/partials/recent-article-row.ejs`, `public/js/ui/editorial-accordion.js`) featuring `/date`, `/title`, and `/actions` column labels, single-open expansion, `Escape` key collapse, and full-width summaries.
- **Canonical 200-WPM Technical Reading-Time Metric (`src/utils/readingTime.js`):**
  - Added reusable `estimateReadingMinutes()` (`TECHNICAL_READING_WPM = 200`, minimum `1 min`, stripping `<script>`, `<style>`, HTML tags, and entities) and batch-hydrated it across Home Hero, category spotlights, and recent accordion rows via `articleModel.getArticleContentsByIds()` (eliminating N+1 queries on `GET /`).
- **Accessibility & Rich Editorial Article Rendering (`public/css/article.css`, `public/js/article.js`):**
  - Styled rich HTML technical articles (figures, callouts, tables, `<pre>` code blocks, and dark-mode SVG diagram readability via `--surface-diagram-canvas`).
  - Made horizontally scrollable `<pre>` blocks and `.article-table-wrapper` containers keyboard-focusable (`tabindex="0"`, `role="region"`, descriptive `aria-label` — WCAG 2.1.1).
- Added unit and `jsdom` tests in `tests/unit/readingTime.test.js`, `tests/unit/clientHorizontalRail.test.js`, and `tests/unit/clientEditorialAccordion.test.js` (**203 passing tests across 96 suites**).

### Changed
- Standardized cover image framing to `16:9` (`1200×675`) across Hero, cards, and single-article views, and exposed canonical `buildArticleCoverPath()` via `app.locals` to support `/content/` and legacy `/img/` paths consistently.
- Standardized date formatting to full-month prose on the Home Hero and compact `DD/MM/AAAA` across all other cards and recent rows.
- Renamed Home engagement showcase identifiers and model query from `recommended` to `home-engagement-section`, `engagementHighlights`, and `articleModel.getTopEngagedArticles()` to match *"Destaques por engajamento"*.
- Extracted shared `src/views/partials/article-stats-badges.ejs`, split Home-only styles out of `public/css/showcase.css` (down to 677 lines), scoped new `:hover` rules under `@media (hover: hover)`, and added `--surface-diagram-canvas` and `--hero-banner-pill-bg-hover` to `public/css/tokens.css`.

### Fixed
- Fixed `/content/` cover path rendering in `src/views/article.ejs` and `src/views/partials/article-card.ejs` (previously prefixed with `/img/`).
- Fixed mobile sinusoidal category dock tab overlapping the Hero cover and article breadcrumb (`margin-bottom: 2.8rem` below `1032px`) while syncing `.main-content--with-banner` negative top margin to prevent white gaps on banner pages.

## [1.11.0] - 2026-12-16

### Added
- **Site-Wide OS-First Light/Dark Mode (`public/js/theme-init.js`, `public/js/ui/theme.js`):**
  - Added CSP-safe pre-paint theme bootstrap (`public/js/theme-init.js`) in `partials/head-base.ejs` to eliminate light-to-dark flash (FOUC) across all pages while respecting `script-src 'self'`.
  - Added stateless theme controller (`public/js/ui/theme.js`) that follows OS `prefers-color-scheme` automatically on first visit (with live OS updates), switches Light ↔ Dark in 1 click with `localStorage` (`oob-theme`) persistence, and synchronizes open tabs via `storage` events.
  - Added `sun` and `moon` icons to `public/img/icons.svg`, rounded-square theme toggle buttons in the main header (`>= 576px`), inside the mobile burger drawer (`< 576px`, placed above "Criar Conta"), and in standalone auth/error headers (`partials/auth-header.ejs`), with compact `< 420px` spacing.
  - Added `color-scheme: light/dark` and `--status-warning-indicator` (`#d97706` Light / `#fcd34d` Dark) to `public/css/tokens.css` for crisp warning-bar contrast in Light Mode.
  - Added unit and `jsdom` tests in `tests/unit/clientTheme.test.js` (**197 passing tests across 93 suites**).

## [1.10.0] - 2026-12-15

### Added
- **6-Level Password Strength Meter & Live Confirmation Match (`public/js/ui/password-strength.js`):**
  - Added a reusable 6-level segmented password strength meter (`1–2` danger, `3–4` warning with dynamic missing-criteria guidance, `5` success when all minimum criteria are met, `6` success for `>12` chars with strong character variety) across `/cadastrar`, `/redefinir-senha`, and `/conta/informacoes` via `partials/password-field.ejs`.
  - Added live password confirmation match feedback (`As senhas coincidem.` / `As senhas não coincidem.`) with semantic border styling on the confirmation input across all three forms.
  - Added progressive-enhancement `storePasswordCredential()` using the native Credential Management API so Chromium password managers prompt to update credentials immediately after password reset or account password change.
  - Added unit and `jsdom` DOM tests in `tests/unit/clientPasswordStrength.test.js` (**195 passing tests across 92 suites**).

### Changed
- Aligned client-side `isStrongPassword()` in `public/js/core/validators.js` with backend rules (`src/utils/validators.js`): accepts any printable non-whitespace symbol (`/[^A-Za-z0-9\s]/`), enforces the 72-byte UTF-8 bcrypt ceiling, and rejects ASCII control characters.
- Polished `/redefinir-senha` post-submit UX: collapses strength/match indicators immediately when clearing fields, hides the "Voltar para o Login" footer link once authenticated, and shortens redirect countdown from 20s to 15s.

## [1.9.7] - 2026-12-15

### Added
- **Canonical Editorial URL & Cover Asset Helper (`src/utils/editorialUrls.js`):**
  - Centralized pure path and trusted absolute URL builders (`buildArticlePath`, `buildArticleUrl`, `buildCategoryPath`, `buildCategoryUrl`, `buildTagPath`, `buildTagUrl`, `buildArticleCoverPath`, `buildArticleCoverUrl`) supporting both legacy `/img/` filenames and structured `/content/` editorial asset paths, ready for upcoming `sitemap.xml` generation.
  - Added unit tests in `tests/unit/editorialUrls.test.js` and DI page-assembly tests in `tests/unit/articleDiscoveryService.test.js` (**191 passing tests across 91 suites**).

### Changed
- Unified single-article, category-by-slug, and tag-by-slug SSR page assembly inside `articleDiscoveryService` (`getSingleArticlePageData`, `getCategoryPageDataBySlug`, `getTagPageDataBySlug`) while preserving `Promise.all` concurrency for TTFB.
- Removed all direct `src/models/*`, `commentService`, and `articleEngagementService` imports from `src/controllers/publicViewsController.js`, keeping it strictly an HTTP view controller.
- Adopted `editorialUrls` across `commentService.js`, `accountService.js`, and `articleDiscoveryService.js`, removing duplicated URL and cover path assembly.

## [1.9.6] - 2026-12-15

### Added
- **Declarative Domain Outcome Translator (`src/utils/outcomeTranslator.js`):**
  - Added `respondFromOutcome(req, res, result, outcomeMap)` to translate domain service failure/block statuses into standardized HTTP JSON responses, forensic logs (`block`, `warn`, `audit`), and custom headers (`Retry-After`).
  - Added unit tests in `tests/unit/outcomeTranslator.test.js` and `ER_DUP_ENTRY` translation tests in `tests/unit/userService.test.js` (**187 passing tests across 89 suites**).

### Changed
- Moved MySQL `ER_DUP_ENTRY` translation into `authService.registerUser` and `userService.updateUserProfile` (`{ status: 'email_in_use' }`), removing raw database driver error handling from `authController.js` and `usersController.js`.
- Migrated error and block outcome chains in `accountController.js`, `commentsController.js`, `articlesController.js`, and `usersController.js` to `respondFromOutcome` while preserving all HTTP status codes, JSON payloads, headers, and forensic log tags.

## [1.9.5] - 2026-12-15

### Added
- **Dual-Adapter Editorial Persistence & Mock-Free Behavioral Tests:**
  - Exported injectable model factories (`createArticleModel(db)`, `createArticleEngagementModel(db)`, `createCommentModel(db)`) and backward-compatible DI service factories (`createArticleDiscoveryService(deps)`, `createArticleEngagementService(deps)`, `createCommentService(deps)`) with per-instance discovery/view caches.
  - Added `tests/helpers/inMemoryEditorialStore.js` (local-substitutable in-memory adapter) and `tests/unit/editorialInMemoryAdapters.test.js` exercising reactions/dislike ranking, progressive comment cooldowns, 3-comment cap, LGPD anonymization, and view deduplication without `mock.method()` or SQL regexes (**182 passing tests across 88 suites**).

### Changed
- Extracted `PUBLISHED_ARTICLE_FROM` in `src/models/articleModel.js` (removing 7 duplicated category/user/author `JOIN` blocks), centralized `NEGATIVE_REACTION_TYPE = 'dislike'` as a parameterized SQL argument across `articleModel.js` and `articleEngagementModel.js`, and moved the LGPD fallback label (`ANONYMIZED_AUTHOR_LABEL = 'Usuário removido'`) from raw SQL into `commentModel.formatCommentAuthorName`.

## [1.9.4] - 2026-12-14

### Added
- **Unified Credential & Session Identity Helpers:**
  - Added `src/utils/passwordUtils.js` as the single source of truth for canonical `bcrypt` cost (`12`), constant-time login verification (`verifyPasswordConstantTime`, CWE-208), and null-safe password verification ready for future SSO-only accounts.
  - Added `toSessionUser`, `buildVerificationUrl`, and `buildPasswordResetUrl` in `src/utils/authUtils.js` to normalize camelCase/snake_case session identities and centralize trusted `env.appUrl` action links (CWE-640).
  - Added 6 new unit and RBAC integration tests in `tests/unit/passwordUtils.test.js`, `tests/unit/userService.test.js`, and `tests/integration/api-rbac-and-limits.test.js` (**179 passing tests across 87 suites**).

### Changed
- Migrated `src/services/authService.js` and `src/services/accountService.js` to `passwordUtils` and `authUtils.buildVerificationUrl`, eliminating the silent `bcrypt` cost downgrade (`12` vs. `10`) on account password changes.

### Security
- Restricted `PUT /api/users/:id` to `requireRole('admin')` with explicit `validatePositiveIntParam`, closing the parallel reader email-change bypass and dispatching a fresh verification link whenever an admin updates a user's email address.

### Fixed
- Added visually hidden `autocomplete="username"` inputs (`sr-only`, `tabindex="-1"`, `aria-hidden="true"`) to `#accountPasswordForm` and `#deleteAccountForm` in `src/views/account.ejs` to resolve Chromium password-manager accessibility warnings.

## [1.9.3] - 2026-12-14

### Added
- **Selective GPG-Encrypted Untracked Backup CLI (`npm run backup-docs`):**
  - Added `scripts/backup-untracked.js` (zero external NPM dependencies) to discover git-ignored project files via `git ls-files -z`, exclude `node_modules/`, transient logs, and temp directories, and bundle everything into `YYYY-MM-DD-HH-MM-outofbounds-docs-backup.zip` under `BACKUP_DIR` (defaulting to `../backups/docs`).
  - Added individual symmetric GPG AES-256 (`SHA-512`) encryption via `stdin` passphrase and an isolated temporary GPG homedir for sensitive files (`.env`, `.env.*`, `*.sql`, `*.dump`, `*.bak`, keys/certificates, and `comment-blocklist*.txt`), while keeping non-sensitive docs and media directly browsable alongside an embedded `RESTORE-INSTRUCTIONS.txt`.
  - Added `BACKUP_DIR` documentation in `.env.example`, `scripts/**/*.js` coverage in `eslint.config.mjs`, and 5 new unit/roundtrip tests in `tests/unit/backupScript.test.js` (**173 passing tests across 85 suites**).

## [1.9.2] - 2026-12-14

### Added
- **Editorial Content Directory & CSP-Safe Web Components:**
  - Established `public/content/` (with `.gitkeep` and `.gitignore` rules) to host per-article media (`AA-XX-article-slug/`) ignored by Git while versioning interactive `.js` and `.css` assets without colliding with SSR `/artigos` routes.
  - Added browser-script ESLint rules for `public/content/**/*.js` in `eslint.config.mjs`.
  - Added CSP-compliant `public/content/ES-01-stack-e-heap/ES-01-animations.js` (`<mem-stack-overflow>`, `<mem-heap-fragmentacao>`, `<mem-calculadora-pedido>`) using Constructable Stylesheets (`CSSStyleSheet` + `adoptedStyleSheets`) instead of inline `<style>` tags or `style="..."` attributes.
  - Added `tests/unit/clientEditorialComponents.test.js` to guard all `public/content/**/*.js` scripts against CSP violations and verify custom element registration and interaction in JSDOM (**168 passing tests across 84 suites**).

## [1.9.1] - 2026-12-14

### Added
- **Domain Glossary & Client ES Module Test Harness:**
  - Added canonical domain glossary (`GLOSSARY.md`) pairing US English codebase vocabulary with PT-BR UI labels.
  - Added `public/js/package.json` (`"type": "module"`), `jsdom` (`devDependency`), and `tests/helpers/jsdomEnv.js` to test client-side ES modules directly under `node:test`.
  - Added 13 new client unit tests (`tests/unit/clientArticleEngagement.test.js`, `tests/unit/clientDrawerSync.test.js`, `tests/unit/clientCommentComposer.test.js`), bringing the suite to **166 passing tests across 83 suites**.

### Changed
- **Client-Side Article Interaction & Drawer Sync Architecture:**
  - Consolidated bookmark and 7-reaction bar DOM/ARIA updates into canonical writers (`applyBookmarkState` and `applyReactionBarState`) in `public/js/article/engagement.js`.
  - Introduced `public/js/core/article-events.js` (`ARTICLE_EVENTS`, `dispatchArticleEvent`, `matchesArticleSlugs`) so `public/js/header/account-drawer.js` communicates unidirectionally with open article pages without touching article DOM markup or `CSS.escape` selectors.
  - Narrowed `public/js/article/comment-reauth.js` to a Promise-based credential prompt (`requestReauthentication`) and consolidated comment submission, HTTP 401 session-recovery retries, and HTTP 429 cooldown/limit handling inside `public/js/article/comment-composer.js`, eliminating circular callback wiring in `public/js/article.js`.

### Fixed
- Fixed missing `aria-label` updates on `.reaction-pill` buttons and stale inline feedback messages (`#articleSaveFeedback`, `#articleReactionsFeedback`) when removing bookmarks or reactions from `#accountActivityDrawer` while viewing the target article.
- Aligned drawer-initiated comment deletions on the currently open article with SSR full-page reload in `public/js/article/comment-actions.js`, preventing partial client-side DOM drift.

## [1.9.0] - 2026-12-11

### Added
- **Editorial Showcase, Multi-Variant Cards & Full-Bleed Banners ([ADR-0006](docs/adr/0006-adopt-ssr-editorial-discovery-multi-variant-cards-and-bounded-telemetry.md)):**
  - Redesigned the Home page (`/`) into four distinct editorial sections using five reusable card variants (`hero`, `compact`, `ranked`, `horizontal`, `full` in `src/views/partials/article-card.ejs` and `public/css/article-cards.css`) displaying author alongside date plus reaction and comment count badges (`tabular-nums`).
  - Added full-bleed Transformative Teal hero banners (semantic `--hero-banner-*` Light/Dark tokens in `public/css/tokens.css`, layout in `public/css/showcase.css`), Recommended + Popular highlight panels on category pages (`/artigos/:categorySlug`), and quick category navigation on `/artigos`.
- **Combined Filters, Pagination, Global Search & Tag Discovery:**
  - Implemented `GET /artigos/busca` (`src/views/search.ejs`, `noindex, follow`) and `GET /artigos/tag/:tagSlug` (`src/views/tag.ejs`) registered ahead of `:categorySlug` in `src/routes/viewsRoutes.js`, plus clickable `#Tag` pills in `src/views/article.ejs` and dynamic popular tags/categories hydrated in `src/middlewares/routeContextMiddleware.js` (`src/models/tagModel.js`, `src/models/categoryModel.js`).
  - Added combinable PT-BR query-string filters (`autor`, `ordenar`, `pagina`) via `src/views/partials/article-filters.ejs`, `src/views/partials/pagination.ejs`, `public/js/listings.js`, and `src/services/articleDiscoveryService.js` supporting `mais-recentes`, `mais-antigos`, `mais-vistos`, `mais-reagidos`, and `mais-comentados` (9 articles/page, automatic out-of-range page clamping, automatic hiding of the Author dropdown when fewer than 2 authors have published articles, and unfiltered catalog totals in the hero banner).
  - Added deduplicated article view counting (`articles.views`, 30-minute bounded per-client window), `TechArticle` + `BreadcrumbList` JSON-LD (`src/views/partials/head-base.ejs`), and hero cover LCP attributes (`width="1200" height="630" fetchpriority="high"`).
- **Automated Tests:** Added 16 new unit and HTTP integration tests in `tests/unit/articleDiscoveryService.test.js` and `tests/integration/showcase-search-tags.test.js`, bringing the suite to **153 passing tests across 80 suites**.

### Security
- Enforced strict allowlisted `ORDER BY` clauses, SQL `LIKE` wildcard escaping (`\`, `%`, `_`), XSS-safe JSON-LD `<` escaping (`\u003c`), and a 20-character continuous word ceiling on search terms across client (`public/js/header/search-validation.js`) and server (`articleDiscoveryService.hasOversizedSearchWord`) (CWE-20 / CWE-79 / CWE-89 / CWE-400).

## [1.8.1] - 2026-12-10

### Added
- Accessible "Skip to main content" link (`.skip-link`) in `src/views/partials/header.ejs` paired with `id="main-content"` across all 9 public page `<main>` landmarks (WCAG 2.4.1).
- Semantic `--border-control` token (`#64748b`, passing WCAG 1.4.11 `>= 3:1` in both Light and Dark themes) in `public/css/tokens.css` for form inputs and comment composers.
- Standard `.modal-close-btn` (`×`) close control on `#contactFeedbackModal` in `src/views/contact.ejs` and `public/js/contact.js`, plus `icon-key-reset` in `public/img/icons.svg` replacing the last inline UI `<svg>` in `src/views/reset-password.ejs`.

### Changed
- Updated global `:focus-visible` outline in `public/css/base.css` to use `var(--accent-primary)` (`7.64:1` Light / `9.31:1` Dark, WCAG 1.4.11) and forwarded keyboard focus from the visually hidden `#avatarFileInput` onto its visible `<label>` in `public/css/account.css`.
- Restored a single semantic `<h1>` per page across `index.ejs`, `category.ejs`, and all 7 standalone auth/error views (converting `src/views/partials/auth-header.ejs` wordmark to `<div class="blog-title">`).
- Standardized auth `#feedbackMessage` live regions (`role="status" aria-live="polite"`), replaced unimplemented composite ARIA menu/tab roles with native disclosure and `role="group"` + `aria-pressed` (`header-user-actions.ejs`, `header-account-drawer.ejs`), removed redundant `aria-disabled="true"` alongside native `disabled`, localized breadcrumb `aria-label` to PT-BR, disambiguated article card `.read-more` links, and added `autocomplete="name"`/`"email"` on `/contato`.
- Upgraded mobile drawer height (`100vh` → `100dvh`), added `overscroll-behavior: contain` across scrollable overlays (`header.css`, `account-drawer.css`, `search-modal.css`), migrated drawer/link hover transitions to GPU-composited `transform`, enabled `tabular-nums` on redirect countdowns (`auth.css`), and switched `.author-box` alignment to `text-align: start` (`article.css`).

### Removed
- Dead placeholder Newsletter navigation link (`href="#"` in `src/views/partials/header-nav.ejs`) and non-existent `/newsletter/subscribe` form in `src/views/about.ejs` until Newsletter ships in Wave 2.

### Fixed
- Reordered `createModalController().close()` in `public/js/ui/modal.js` to unlock background landmarks and move/blur focus *before* applying `inert` and `aria-hidden="true"`, and pointed `#accountActivityDrawer` `returnFocusEl` to `#profileToggleBtn` in `public/js/header/account-drawer.js`, eliminating the Chrome WAI-ARIA `aria-hidden` focus retention warning on `×` and `Escape`.

## [1.8.0] - 2026-12-10

### Added
- Dedicated reader account settings page (`/conta/informacoes`, with `GET /conta` redirecting canonically) and modular frontend controllers (`public/js/account/{shared,avatar-manager,profile-form,password-form,delete-modal}.js`, `public/css/account.css`, `src/views/account.ejs`), supporting avatar management, name/email updates, password changes, and the LGPD Danger Zone.
- Global left slide-over reader activity drawer (`#accountActivityDrawer` in `src/views/partials/header-account-drawer.ejs`, `public/css/account-drawer.css`, `public/js/header/account-drawer.js`) accessible from the authenticated profile dropdown across all public pages, featuring quick-switch tabs (`Salvos`, `Reações`, `Comentários`), configurable pagination (`5`, `10`, `20`), reaction filter pills (`Positivas`, `Todas` including `👎`, and all 7 individual reactions), inline comment delete confirmation, and live DOM synchronization with the currently open article.
- Private avatar storage pipeline outside `public/` (`storage/avatars/`, configurable via `AVATARS_DIR`) using `multer` (2 MB in-memory limit) and `sharp` (real binary decoding, EXIF/GPS stripping, `256×256` WebP re-encoding), paired with 24 curated WebP presets (`11` basic + `13` exclusive to verified accounts) and a hardened `GET /media/avatars/:filename` endpoint ([ADR-0005](docs/adr/0005-adopt-private-webp-avatar-pipeline-and-reader-activity-drawer.md)).
- Authenticated self-service account API (`/api/account/*` in `src/routes/accountRoutes.js`, `src/controllers/accountController.js`, `src/services/accountService.js`, `src/utils/avatarUtils.js`) with profile/email updates, password changes firing non-blocking security alert emails (`sendPasswordChangedEmail`), avatar upload/preset/removal endpoints, paginated activity feeds, and ACID LGPD account deletion (`DELETE /api/account`).
- Dedicated account rate limiters (`accountMutationLimiter`, `accountSecurityLimiter`), Zod schemas (`accountProfileUpdateSchema`, `accountPasswordChangeSchema`, `accountPresetAvatarSchema`, `accountDeleteSchema`, `accountActivityQuerySchema`), `getJson()`/`postFormData()`/payload-enabled `deleteJson()` helpers in `public/js/core/http.js`, and new SVG sprite icons (`alert-triangle`, `check`, `chevron-left`, `chevron-right`, `heart`, `lock`, `upload`).
- 16 new unit and HTTP integration tests across `tests/unit/avatarUtils.test.js`, `tests/unit/accountService.test.js`, and `tests/integration/account-and-media.test.js`, bringing the suite to **137 passing tests across 70 suites**.

### Changed
- Updated the authenticated profile dropdown (`src/views/partials/header-user-actions.ejs`) to expose 4 options (`Informações da conta`, `Artigos salvos`, `Minhas reações`, `Meus comentários`) plus logout, disabling the 3 activity triggers with an explanatory hint for unverified accounts.
- Standardized avatar fallback rendering across the header, `/conta/informacoes`, article comments (`src/views/partials/article-comments.ejs`), and author bios (`src/views/article.ejs`): active users without a photo render their consistent initial-letter circle, while LGPD-anonymized `"Usuário removido"` comments render a neutral user-icon badge.
- Updated role badges on `/conta/informacoes` to gender-inclusive Portuguese labels (`Administrador(a)`, `Editor(a)`, `Autor(a)`, `Leitor(a)`).

### Security
- Enforced server-side path-traversal containment (CWE-22), `nosniff`, `CSP: default-src 'none'`, and split caching (`immutable` for UUID uploads, revalidated 1-day cache for presets) on `GET /media/avatars/:filename`, plus decompression-bomb pixel ceilings and EXIF/GPS metadata stripping in `sharp` (CWE-434 / CWE-400).
- Enforced server-side email verification gating on the 13 exclusive preset avatars (`403 PRESET_REQUIRES_VERIFICATION`) and on all `/api/account/*` activity endpoints, current-password verification + concurrent `ER_DUP_ENTRY` handling (CWE-362) on email changes, anti-reuse checks on password changes, and explicit protection blocking self-deletion of `admin` and `authors` accounts (with `"OUT OF BOUNDS"` + password confirmation and ACID transaction cleanup for readers).

## [1.7.1] - 2026-12-09

### Added
- Backend shared utilities and edge middlewares: `src/utils/httpResponses.js`, `src/utils/pagination.js`, `src/utils/htmlUtils.js`, `src/utils/publicResponses.js`, `src/utils/formatters.js`, and `src/middlewares/validateMiddleware.js`.
- Shared frontend ES module primitives: `public/js/core/formatters.js`, `public/js/ui/form-helpers.js`, `public/js/ui/dismissable.js`, and generic `createCountdown()` in `public/js/ui/countdown.js`.
- CSP-safe SVG icon sprite (`public/img/icons.svg`, explicitly unignored in `.gitignore`) with `src/views/partials/icon.ejs`, plus unified `src/views/partials/breadcrumb.ejs`.
- Shared CSS component primitive layer (`public/css/components.css`) loaded via `src/views/partials/head-base.ejs`, alongside dedicated `public/css/search-modal.css` and `public/css/comments.css` stylesheets.
- Font-stack (`--font-*`), border-radius (`--radius-*`), and layering (`--z-*`) semantic tokens in `public/css/tokens.css`, plus zero-specificity `:focus-visible` focus rings and a global `prefers-reduced-motion` safeguard in `public/css/base.css`.
- Integration regression coverage in `tests/integration/edge-and-security.test.js` and `tests/integration/auth-flows.test.js` (121 passing tests across 63 suites).

### Changed
- Split `src/controllers/viewsController.js` into focused `src/controllers/publicViewsController.js` and `src/controllers/authViewsController.js`, parallelized independent single-article lookups with `Promise.all`, moved `user`/`currentUrl` locals to `routeContextMiddleware.js`, moved comment view hydration to `commentService.getArticleCommentsForView()`, and added `redirectIfAuthenticated` in `authorizeMiddleware.js`.
- Extracted pure HTML email builders into `src/services/emailTemplates.js` (with dynamic copyright year) and unified `REACTION_TYPES` and `ARTICLE_SUMMARY_COLUMNS` across models and services.
- Decomposed monolithic `public/js/article.js` (1,220 lines) into 6 focused ES modules under `public/js/article/` and `public/js/main.js` (521 lines) into 4 focused modules under `public/js/header/`.
- Split `src/views/partials/header.ejs` (676 lines) into 5 sub-partials and `src/views/article.ejs` (563 lines) into 3 sub-partials, replacing duplicated inline SVGs and breadcrumbs across all public views.
- Streamlined `public/css/header.css` (consolidating 26 media queries into 8 mobile-first breakpoints and fluid `clamp()` wordmark sizing) and `public/css/article.css` (100% mobile-first breakpoints and aligned `1180px` containers), removing resting `will-change` declarations and dead/duplicate CSS rules across all stylesheets.

### Fixed
- Cloned frozen `ARTICLE_NOT_FOUND_SSR` and `CATEGORY_NOT_FOUND_SSR` objects before passing them to Express 5 `res.render()`, preventing `TypeError: Cannot add property _locals, object is not extensible` on missing/invalid article and category routes.
- Added `canClose` guard, `focusTimerId` cleanup, and `destroy()` lifecycle method in `public/js/ui/modal.js` so in-flight comment deletions and reauthentications cannot be dismissed prematurely.
- Coordinated `#searchModal` opening with `navController.closeAll()` in `public/js/main.js` to prevent `inert` state conflicts with `#categoryDock` and the mobile drawer.
- Resolved status-specific titles/messages (`400`, `403`, `404`, `413`, `500`) in `src/views/error.ejs`, guarded nullable dates in `article.ejs`/`article-card.ejs`, derived article comment endpoints from `data-*` attributes instead of `window.location.pathname`, and handled `COMMENT_COOLDOWN` (`429`) in the post-reauth comment retry flow.
- Corrected log event tags for comment edit/delete errors (`COMMENTS_ERROR_EDIT`, `COMMENTS_ERROR_DELETE`), edge comment rate limiting (`COMMENTS_BLOCK_RATE_LIMIT`), and verification link rate limiting (`AUTH_BLOCK_VERIFY_ACCOUNT_LINK`).

### Security
- Replaced the unescaped `<%-` fallback on `comment.content` in `src/views/partials/article-comments.ejs` with strict `<%= %>` escaping when pre-sanitized HTML is absent (CWE-79 defense in depth).
- Centralized frozen anti-enumeration and honeypot response payloads in `src/utils/publicResponses.js` to eliminate message drift across auth and contact routes (CWE-204).

## [1.7.0] - 2026-12-09

### Added
- Legal and compliance pages (`/privacidade`, `/termos`, and `/seguranca`) styled with semantic design tokens (`public/css/legal.css`) and linked in the global footer (`src/views/partials/footer.ejs`), plus dynamic RFC 9116 metadata at `GET /.well-known/security.txt`.
- Verified-user article engagement API endpoints: single-reaction toggle/replace (`PUT /api/articles/:categorySlug/:articleSlug/reaction`) across 7 reaction options and idempotent article bookmarking (`PUT` and `DELETE /api/articles/:categorySlug/:articleSlug/save`), backed by `articleEngagementModel.js`, `articleEngagementService.js`, Zod enum validation (`articleReactionSchema`), `articleEngagementLimiter`, and structured audit logging.
- Article reading page enhancements in `src/views/article.ejs`, `public/css/article.css`, and `public/js/article.js`: dynamic sticky Table of Contents (`IntersectionObserver` scrollspy), top WhatsApp/Email sharing and Save Article button, and a highlighted 7-reaction bar at the end of articles with live counts and accessible feedback.
- Canonical link, OpenGraph (`og:*`, `article:*`), and Twitter Card SEO metadata support in `src/views/partials/head-base.ejs`.
- `putJson()` helper in `public/js/core/http.js`.
- Contact form subject options `Segurança / Vulnerabilidade` and `Privacidade / LGPD` in `src/views/contact.ejs` aligned with `/seguranca` and `/privacidade`.
- 7 new unit and HTTP integration tests (`tests/unit/articleEngagementService.test.js` and `tests/integration/legal-and-engagement.test.js`), bringing the suite to 120 passing tests across 63 suites.

### Changed
- Redesigned all 4 transactional and operational email templates in `src/services/emailService.js` (account verification, password reset, contact form, and admin comment notification) around a shared responsive table-based layout in the official Transformative Teal palette (`#1d5b68`) while preserving HTML escaping (CWE-79), header sanitization (CWE-93), and plain-text fallbacks.
- Improved per-article comment-limit UX in `src/views/article.ejs`, `public/css/article.css`, and `public/js/article.js`: when a user reaches the maximum comment limit (both on SSR load and dynamically via HTTP 429 `COMMENT_LIMIT_REACHED`), the comment composer (`<textarea>` and toolbar) is omitted/removed and `#commentFeedbackMessage` renders centered in the semantic warning theme (`--status-warning-*`).
- Added responsive wrapping (`flex-wrap: wrap`) to `.footer-links` in `public/css/main.css` for mobile viewports.

## [1.6.0] - 2026-12-08

### Added
- Unit test suite (`tests/unit/articleAndCommentModels.test.js`) verifying SQL schema contracts (`articles` naming, explicit column projections, published-only filters, bounded `LIMIT` clamping, and `LEFT JOIN` fallbacks) completely offline.
- Unit test coverage in `tests/unit/commentService.test.js` validating ownership and moderation permissions for LGPD-anonymized comments (`user_id: null`), bringing the suite to 113 passing tests across 59 suites.
- Architectural Decision Record [ADR-0004](docs/adr/0004-standardize-editorial-domain-model-and-lgpd-integrity-policies.md) documenting the high-level editorial domain standardization and LGPD/archive integrity policies.

### Changed
- Standardized editorial persistence queries, service return contracts (`articleId`), audit log messages, error messages, and test fixtures from legacy `posts`/`post_id` naming to `articles`/`article_id` across `src/models/articleModel.js`, `src/models/commentModel.js`, `src/services/commentService.js`, and `src/controllers/commentsController.js`. See [ADR-0004](docs/adr/0004-standardize-editorial-domain-model-and-lgpd-integrity-policies.md).
- Updated `commentModel.getComments()` to use `LEFT JOIN users` with an anonymized fallback label (`Usuário removido`) so comments from deleted accounts remain visible in compliance with LGPD.
- Updated `articleModel.getArticleBySlugs()` to use `LEFT JOIN authors` with a user-name fallback for defense-in-depth resilience, and projected article view counts in public article queries.
- Updated documentation cross-reference paths in backend and test comments to match the reorganized `docs/` structure.

### Removed
- Removed unused legacy helper `commentModel.getLastCommentTimeByUser()`.

### Security
- Added explicit null-owner guards (`user_id !== null`) in `src/services/commentService.js` and `src/controllers/viewsController.js` so anonymized comments can never match edit/delete ownership checks for regular users while remaining deletable by `admin` moderators (CWE-639 / CWE-862).

## [1.5.0] - 2026-12-07

### Added
- Native anti-bot honeypot protection across all 4 public forms (`/login`, `/cadastrar`, `/recuperar-senha`, `/contato`) via reusable off-screen partial (`src/views/partials/honeypot-field.ejs`), `.form-aux-field` CSS utility, and `src/middlewares/honeypotMiddleware.js` with silent anti-enumeration rejection and forensic warning logs.
- Private, ReDoS-safe lexical moderation filter (`src/utils/lexicalFilter.js`) loading a gitignored blocklist via `COMMENT_BLOCKLIST_PATH` (`config/comment-blocklist.txt`), supporting Unicode diacritic folding, basic leetspeak decoding, stretched-character detection, and whole-word/exact-phrase boundaries.
- Progressive comment cooldown (`120s` after 1st comment, `300s` after 2nd) and hard cap of `3` comments per user per article (`HTTP 429` with `Retry-After` and explicit `remainingSeconds`), backed by single-query `commentModel.getUserCommentActivityOnPost()` and SSR pre-check disabling the composer when the limit is reached.
- Non-blocking admin email notifications for newly published comments via `ADMIN_NOTIFICATION_EMAIL` (falling back to `CONTACT_RECIPIENT_EMAIL` / `EMAIL_USER`) with standardized `[outOfBounds] Comentário: <Article Title>` subject in `emailService.sendNewCommentNotificationEmail()`.
- Zero-dependency, XSS-safe Markdown comment renderer (`src/utils/commentMarkdown.js`) supporting `*italic*` / `_italic_`, `**bold**`, `~~strikethrough~~`, `` `inline code` ``, `> blockquotes`, `-`/`*` bullet lists, and native Unicode emojis (`utf8mb4`), paired with a framed comment composer, Markdown hints, and a native 36-emoji cursor-inserting popover.
- Author inline comment editing (`PATCH /api/comments/:id`) with emoji picker, gear-spinning Save feedback, lexical filtering, and mobile/desktop `"Editado"` badge tooltip, plus author/admin comment deletion (`DELETE /api/comments/:id`) with an accessible confirmation modal (circular close button, initial focus on Cancel, danger Delete button, blurred/inert background).
- Generic `requestJson()`, `patchJson()`, and `deleteJson()` helpers in `public/js/core/http.js`.
- 36 new unit and HTTP integration tests (totaling 110 passing tests across 56 suites) covering honeypot SSR/API interception, lexical filtering, progressive cooldown, 3-comment cap, admin email resilience, safe Markdown/dates, and edit/delete anti-IDOR/RBAC flows.

### Changed
- Configured `timezone: 'Z'` in `src/config/database.js` and added client-side `formatLocalCommentDates()` in `public/js/article.js` so posted comment dates and `"Editado"` tooltips render cleanly (`DD/MM/YYYY às HH:mm`) in each viewer's local timezone.
- Calibrated `commentLimiter` edge ceiling to `30` requests per `15` minutes per IP in `src/middlewares/rateLimiters.js` so per-article progressive cooldown and 3-comment cap take precedence for legitimate users.
- Updated `articleModel.getArticleIdBySlugs()` to project `p.title` alongside `p.id` and `commentModel.getComments()` to project `c.user_id` and `c.updated_at`.

### Fixed
- Fixed live comment cooldown countdown in `public/js/article.js` by consuming explicit numeric `remainingSeconds` and `data.code` (`COMMENT_COOLDOWN` vs. `COMMENT_LIMIT_REACHED`) instead of regex text parsing.
- Prevented Chrome Autofill and password managers from populating the honeypot field on `/login` by placing the partial after submit buttons, setting `autocomplete="username"`, using a neutral label/class (`.form-aux-field`), and adding password-manager ignore hints.

### Security
- Enforced strict author-only ownership on `PATCH /api/comments/:id` and author-or-admin authorization on `DELETE /api/comments/:id` (CWE-639 / CWE-862), emitting `USERS_WARN_IDOR_ATTEMPT`, `COMMENTS_AUDIT_EDITED`, and `COMMENTS_AUDIT_DELETED`.
- Escaped 100% of raw HTML before applying restricted Markdown rules in `commentMarkdown.js` (CWE-79) and kept the lexical blocklist strictly outside version control (`.gitignore`).

## [1.4.0] - 2026-12-07

### Added
- Native Node.js 24 test infrastructure (`node:test`, `node:assert/strict`, `mock.method()`) with `supertest` (`devDependency`), deterministic offline bootstrap (`tests/setup-env.js`), and `test`, `test:unit`, `test:integration`, and `test:coverage` scripts in `package.json`. See [ADR-0003](docs/adr/0003-adopt-native-node-test-supertest-and-github-actions-ci.md).
- Unit test suites under `tests/unit/` (54 tests across 7 files) covering `validators.js`, `authUtils.js`, `logger.js`, `emailService.js`, `authService.js`, `commentService.js`, and `userService.js` (input bounds, bcrypt 72-byte UTF-8 ceiling, JWT `HS256`/`purpose` pinning, CWE-79/93/117/601/640/915 defenses, anti-enumeration, idempotency, cooldowns, and email re-verification rules).
- HTTP integration test suites under `tests/integration/` (20 tests across 3 files) using `supertest` against `createApp()` to verify `/health`, security headers/CSP, anti-CSRF/CORS, `400`/`413`/hybrid `404` contracts, auth anti-enumeration and no-auto-login verification, RBAC/anti-IDOR on `/api/users/*` and `/api/articles`, comment auth/verification gates, and `contactLimiter` (`2` messages / `15` min `429` + `Retry-After`).
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) running `npm ci`, `npm run lint`, `npm run format:check`, and `npm test` on Node.js 24 for pushes and pull requests to `main`. See [ADR-0003](docs/adr/0003-adopt-native-node-test-supertest-and-github-actions-ci.md).

### Changed
- Extended `eslint.config.mjs` to lint `tests/**/*.js` with Node globals under the same quality rules as production code.
- Updated `.prettierignore` to ignore `package.json`, `CHANGELOG.md`, `README.md`, and `coverage/` so `npm run format:check` passes cleanly in CI.

### Security
- Enforced least-privilege `GITHUB_TOKEN` permissions (`contents: read`), per-ref `concurrency` cancellation, `10`-minute job timeout, and lockfile-strict `npm ci` execution in `.github/workflows/ci.yml`.

## [1.3.0] - 2026-12-06

### Added
- Fail-fast environment validation via `zod` in `src/config/env.js` (`NODE_ENV`, `JWT_SECRET`, `APP_URL`, `CORS_ORIGIN`, `DB_*`, `EMAIL_*`, `LOG_*`). See [ADR-0002](docs/adr/0002-adopt-layered-backend-zod-validation-and-edge-hardening.md).
- Centralized Zero-Trust `zod` payload/parameter schemas and ReDoS-safe helpers in `src/utils/validators.js` (including bcrypt 72-byte ceiling, strict positive integer IDs, internal redirect checks, and LGPD email masking).
- Domain service layer (`src/services/authService.js`, `commentService.js`, `userService.js`) decoupled from Express `req`/`res` for SOLID separation and Phase 3 testability. See [ADR-0002](docs/adr/0002-adopt-layered-backend-zod-validation-and-edge-hardening.md).
- Security and observability middlewares: `requestIdMiddleware.js` (`X-Request-Id`), `csrfOriginMiddleware.js` (CORS allowlist + `Origin`/`Referer` anti-CSRF), `authorizeMiddleware.js` (`requireAuth`, `requireVerified`, `requireRole`, `requireSelfOrAdmin`), and DRY `rateLimiters.js` factory.
- Structured `LOG_FORMAT=json|pretty`, `LOG_LEVEL` filtering, forensic `req` context extraction, recursive secret redaction, and `printInfo()` in `src/utils/logger.js`.
- Lightweight `GET /health` endpoint, `SIGTERM`/`SIGINT` graceful shutdown (draining HTTP server, Nodemailer, and MySQL pool), global `unhandledRejection`/`uncaughtException` handlers, and testable `createApp()` export in `app.js`.

### Changed
- Migrated comment creation from `POST /artigos/:categorySlug/:articleSlug/comments` to `POST /api/articles/:categorySlug/:articleSlug/comments` (updating `public/js/article.js`) so `viewsRoutes.js` serves strictly SSR `GET` pages.
- Standardized MySQL pool configuration in `src/config/database.js` (`DB_NAME` replacing `DB_name`, `DB_PORT`, `DB_CONNECTION_LIMIT`, finite `queueLimit: 50`, `connectTimeout: 10s`, `charset: 'utf8mb4'`) and cleaned `.env.example`.
- Refactored all models (`userModel`, `articleModel`, `categoryModel`, `commentModel`) to use explicit SQL projections (zero `SELECT *`), bounded `LIMIT` clauses, `p.status = 'published'` filtering on comment lookups, and consistent return contracts.
- Refactored `emailService.js` with explicit SMTP timeouts (`10–15s`), dynamic port-based TLS (`465`/`587`), `EMAIL_FROM`/`CONTACT_RECIPIENT_EMAIL` decoupling, plain-text fallbacks, and `APP_URL` links.
- Refactored all controllers and routes to thin HTTP adapters using `zod`, domain services, declarative RBAC/anti-IDOR guards, and standardized US English JSDoc.
- Upgraded `app.js` 404/500 handlers to return JSON for `/api/*` and `error.ejs` for SSR, mapping malformed/oversized JSON bodies to HTTP `400`/`413`.
- Aligned `contactLimiter` to 2 messages per 15 minutes per IP (`docs/business-rules.md`).

### Removed
- `stacktrace-parser` dependency (replaced by crash-safe native stack parsing in `pretty` mode).
- Public placeholder stub endpoint at `GET /api/comments` and transitional `DB_name` key in `.env.example`.

### Security
- Added `helmet` with strict CSP (no `'unsafe-inline'`), `strict-origin-when-cross-origin` Referrer-Policy, production-only HSTS, `Permissions-Policy`, and disabled `X-Powered-By` (OWASP A05). See [ADR-0002](docs/adr/0002-adopt-layered-backend-zod-validation-and-edge-hardening.md).
- Eliminated Host Header Injection (CWE-640) by building verification/reset URLs strictly from `env.appUrl`.
- Enforced uniform anti-enumeration across register (via signed ephemeral `verifyContext` cookie without issuing `authToken`), login (constant-time dummy bcrypt hash, CWE-208), forgot-password, reset-password, and resend-verification (CWE-204).
- Pinned JWT `HS256` algorithm and explicit `purpose` claims (`session`, `email_verification`, `password_reset`, `verify_context`) across sign/verify (CWE-347), synchronized `setAuthCookie`/`clearAuthCookie` flags, and restricted `/verificar-conta` cookie renewal strictly to already-authenticated same-user sessions (no email-link auto-login).
- Mitigated HTML Injection (CWE-79) and SMTP Header Injection (CWE-93) in `emailService.js`, full CWE-117 Log Injection (ANSI + control chars) in `logger.js`, and password hash exposure / IDOR in `usersController.js` (CWE-200, CWE-639, CWE-862).
- Added dual IP + IP/email rate limiters on login and password recovery against password spraying and SMTP flooding (CWE-307), plus `16kb` body limits (CWE-400).

## [1.2.0] - 2026-12-04

### Added
- ESLint flat configuration (`eslint.config.mjs`) and Prettier rules (`.prettierrc`, `.prettierignore`) with `lint`, `lint:fix`, `format`, and `format:check` scripts in `package.json`.
- Password visibility toggle (`partials/password-field.ejs`) inside the article comment reauthentication modal (`src/views/article.ejs`).

### Changed
- Standardized `novalidate` on all JS-controlled forms across `src/views/` (`login.ejs`, `register.ejs`, `forgot-password.ejs`, `reset-password.ejs`, `contact.ejs`, and `article.ejs`).
- Replaced remaining hardcoded color literals in `src/views/error.ejs` and `public/css/header.css` with centralized CSS tokens from `public/css/tokens.css`.
- Standardized file headers, section dividers, and JSDoc blocks in `public/js/` and `public/css/` to US English conventions, and converted all HTML comments (`<!-- ... -->`) in `src/views/` to server-side EJS comments (`<%# ... %>`).

### Removed
- Residual backup files (`src/views/partials/header1-bkp.ejs`, `public/css/main-bkp.css`, `public/css/error-bkp.css`).

### Security
- Standardized `maxlength` input constraints across public authentication, contact, and comment forms to mitigate oversized payload abuse and ReDoS vectors (CWE-400).

## [1.1.0] - 2026-12-03

### Added
- Native browser ES Modules under `public/js/core/` (`http.js`, `validators.js`) and `public/js/ui/` (`feedback.js`, `password-toggle.js`, `modal.js`, `countdown.js`) for shared `fetch` timeout handling, validation, accessible modals, password toggles, countdowns, and button loading states. See [ADR-0001](docs/adr/0001-adopt-native-frontend-es-modules-and-shared-css.md).
- Shared base and authentication stylesheets (`public/css/base.css`, `public/css/auth.css`) to centralize CSS resets, typography, accessibility utilities, loading spinners, and auth form layouts.
- Reusable EJS partials (`head-base.ejs`, `auth-header.ejs`, `article-card.ejs`, `password-field.ejs`) and `.spinner-icon` styles for article comment submissions.
- `.gitignore` rules to keep local `.agents/` private while allowing versioned ADRs under `docs/adr/`.

### Changed
- Migrated all client-side page scripts to `<script type="module">` and decoupled header navigation, profile dropdown, and search modal controllers in `public/js/main.js`.
- Refactored page stylesheets and all EJS views to consume the shared CSS layers and partials, eliminating over 3,000 lines of duplicated code.
- Moved `#searchModal` outside `<header class="site-header">` in `src/views/partials/header.ejs` to prevent stacking-context clipping (`z-index: 100`) and simplify background `inert` locking.
- Refined desktop navbar spacing and chevron alignment in `public/css/header.css`, and unified search modal heading copy in `src/views/partials/header.ejs`.

### Fixed
- Removed duplicated helper functions (`postJsonSafe`, `clearFeedbackState`, `setFeedbackState`) in `public/js/reset-password.js` and duplicated global search modal CSS rules in `public/css/header.css`.
- Fixed missing `.spinner-icon` sizing and `@keyframes gear-spin` animation on article comment and reauthentication buttons.
- Fixed UI loading states, XSS-safe DOM rendering (`textContent`), `.trim()` normalization, accessible `inert`/focus restoration, and screen-reader spacing in the verification email cooldown button.

### Security
- Hardened all `fetch` POST requests with `AbortController` timeouts, `credentials: 'same-origin'`, `cache: 'no-store'`, defensive `Content-Type` JSON parsing, and client-side Open Redirect checks (CWE-601).
- Changed `/api/auth/logout` from `GET` to `POST` with a styled form button in `src/views/partials/header.ejs` to mitigate Logout CSRF.
- Added SHA-384 Subresource Integrity (`integrity` and `crossorigin="anonymous"`) to the `canvas-confetti` CDN script in `src/views/account-verify.ejs` (OWASP A08).
