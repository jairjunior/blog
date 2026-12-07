# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
