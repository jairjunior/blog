# 2. Adopt Layered Backend Architecture, Zod Schema Validation, and HTTP Edge Hardening

## Status

Accepted

## Context

Following the Phase 2 full-backend security and architecture audit (`app.js` and 23 modules under `src/`), several systemic risks were identified:
- Controllers (`authController.js`, `viewsController.js`, `usersController.js`) mixed HTTP handling, business rules, cryptography, and direct SQL queries, duplicating token validation and redirect logic and preventing isolated unit testing.
- Untrusted inputs (`req.body`, `req.params`, `process.env`) lacked centralized type, length, and allowlist enforcement (CWE-20, CWE-400, CWE-915), while authentication flows suffered from account enumeration (CWE-204/CWE-208), Host Header Injection (CWE-640), and algorithm/purpose-agnostic JWT verification (CWE-347).
- The HTTP edge lacked security headers (`Content-Security-Policy`, `HSTS`, `Referrer-Policy`, `Permissions-Policy`), origin-based CSRF verification (CWE-352), declarative route-level RBAC/anti-IDOR guards (CWE-862/CWE-639), request correlation IDs, structured JSON logging (OWASP A09), and graceful shutdown.

## Decision

We adopt a strict layered backend architecture and defense-in-depth HTTP edge pipeline:
1. **Layered Separation (SOLID):** `Routes -> Middlewares -> Controllers -> Services -> Models`. Domain logic (`authService`, `commentService`, `userService`) is decoupled from Express `req`/`res`, models enforce explicit SQL projections (zero `SELECT *`) and bounded `LIMIT` clauses, and `app.js` exports `createApp()`/`app` separately from `startServer()` for Phase 3 integration testing.
2. **Centralized Zero-Trust Schema Validation (`zod`):** Adopt `zod` (zero subdependencies) in `src/config/env.js` (fail-fast boot validation) and `src/utils/validators.js` to enforce runtime types, normalization, bcrypt's 72-byte ceiling, and automatic stripping of undeclared properties (aligned with OWASP ASVS Section V5).
3. **HTTP Edge Hardening (`helmet` + Native Guards):** Adopt `helmet` (zero subdependencies) with a strict CSP (no `'unsafe-inline'`), `strict-origin-when-cross-origin` Referrer-Policy, and production-only HSTS; pair it with native `requestIdMiddleware`, `csrfOriginMiddleware`, `authorizeMiddleware` (RBAC/anti-IDOR), centralized `rateLimiters`, and a structured CWE-117-safe `logger.js` (removing `stacktrace-parser`).
4. **API/SSR Boundary:** All JSON mutations live under `/api/*` (migrating comment creation to `POST /api/articles/:categorySlug/:articleSlug/comments`), allowing hybrid 404/500 handlers to return consistent JSON for APIs and `error.ejs` for SSR views.

## Consequences

- **Positive:** Eliminates critical OWASP Top 10 / CWE vulnerabilities across authentication, email delivery, database access, and HTTP edge; enables isolated unit and `supertest` integration testing in Phase 3; keeps dependencies minimal (+2 zero-subdependency packages, -1 removed).
- **Trade-offs:** Strict CSP blocks inline `style="..."` attributes in legacy/test article HTML until authored with CSS classes in `article.css`; `zod` schemas and explicit SQL column lists require updating when new fields are introduced; rate limiters remain in-memory until horizontal scaling requires a shared Redis store (`REDIS_URL`).
