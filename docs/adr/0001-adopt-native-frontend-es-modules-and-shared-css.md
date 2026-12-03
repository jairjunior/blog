# 1. Adopt Native Frontend ES Modules and Shared CSS/EJS Layers Without a Bundler

## Status
Accepted

## Context
The outOfBounds blog is a server-rendered Node.js/Express + EJS application whose client-side scripts (`public/js/*.js`) and standalone stylesheets (`public/css/*.css`) accumulated significant duplication across pages (such as `fetch` timeout wrappers, regex validators, loading spinners, password visibility toggles, modal focus/inert locking, CSS resets, and auth card styling). Additionally, keeping `fetch` calls and DOM feedback safe against XSS (CWE-79), Open Redirect (CWE-601), ReDoS (CWE-1333), and stuck UI states required a single maintainable source of truth.

We needed to modularize the frontend while preserving the project's simplicity-first principle (avoiding unnecessary external build tools or runtime dependencies).

## Decision
We adopted native browser ES Modules (`<script type="module">`) organized into focused, dependency-free modules under `public/js/core/` (`http.js`, `validators.js`) and `public/js/ui/` (`feedback.js`, `password-toggle.js`, `modal.js`, `countdown.js`), paired with shared CSS layers (`public/css/base.css` and `public/css/auth.css`) and reusable EJS partials (`head-base.ejs`, `auth-header.ejs`, `article-card.ejs`, `password-field.ejs`), instead of introducing a frontend bundler (such as Vite or Webpack).

## Consequences
- **Positive:** Zero build step or bundler dependencies; isolated module scope without polluting `window`; single source of truth for HTTP timeout/error handling, validation, accessible modals, and CSS tokens/utilities; eliminates over 3,000 lines of duplicated frontend code.
- **Negative:** Requires modern browsers supporting `<script type="module">` and increases individual HTTP requests on initial load compared to a single bundled file (mitigated by HTTP/2 multiplexing and Express static caching).
- **Future Considerations:** If the client application grows to require TypeScript compilation, tree-shaking, or asset hashing, a lightweight build pipeline can be introduced later without rewriting the modular boundaries already established.
