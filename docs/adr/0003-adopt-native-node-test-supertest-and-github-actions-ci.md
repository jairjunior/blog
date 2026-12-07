# 3. Adopt Native Node.js Test Runner, Supertest, and GitHub Actions CI

## Status

Accepted

## Context

After completing the Phase 2 layered backend architecture and security hardening (`v1.3.0`, ADR-0002), the codebase enforced critical security and domain invariants across validators, cryptographic tokens, logging, email delivery, domain services, and HTTP edge middlewares. Before building the new features planned for Phase 4 (`v1.5.0+`), we needed an automated regression safety net and continuous integration gate that:
- Executes fast, deterministic, offline unit and HTTP integration tests without requiring a live MySQL instance, SMTP server, or local `.env` file.
- Adheres to the project's anti-over-engineering principle by minimizing third-party dependencies and tooling complexity.
- Automatically enforces linting (`ESLint`), code formatting (`Prettier`), and the full test suite on every push and pull request targeting `main`.

## Decision

We adopt a lightweight, native-first testing and CI stack targeting Node.js 24:
1. **Native Test Runner & Assertions (`node:test` + `node:assert/strict`):** Use Node.js 24's built-in process-isolated test runner, native `mock.method()` test doubles, and built-in V8 coverage (`--experimental-test-coverage`) instead of heavy external frameworks such as Jest or Vitest.
2. **Deterministic Test Bootstrap (`tests/setup-env.js`):** Preload safe, offline environment defaults via `node --require ./tests/setup-env.js` so `src/config/env.js` passes fail-fast validation identically across local workstations and CI runners without depending on `.env`.
3. **In-Memory HTTP Integration Testing (`supertest`):** Add `supertest` as the sole new `devDependency` to execute real HTTP requests against `createApp()` (exported in `app.js`), validating headers, CSRF/CORS, error contracts, authentication anti-enumeration, RBAC/IDOR guards, and rate limiters end to end.
4. **Hardened GitHub Actions CI (`.github/workflows/ci.yml`):** Run `npm ci`, `npm run lint`, `npm run format:check`, and `npm test` on `push` and `pull_request` to `main` under Node.js 24, with least-privilege `permissions: contents: read`, ref-scoped `concurrency` cancellation, `timeout-minutes: 10`, and npm caching.

## Consequences

- **Positive:** 74 automated tests (54 unit + 20 HTTP integration) run in ~2 seconds with ~79% overall line coverage (95–100% across security middlewares, validators, auth utilities, email security, and domain services); minimal supply-chain footprint (+1 `devDependency`); zero manual GitHub configuration required to activate CI.
- **Trade-offs:** Mocking models keeps Phase 3 tests fast and offline, meaning live SQL queries, `UNIQUE` constraints, and database migrations in `src/models/` are not yet exercised against a real MySQL engine (planned for a future MySQL service container stage in CI); browser-level SSR/UI interactions remain deferred to future E2E tests (Playwright).
