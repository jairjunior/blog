# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
