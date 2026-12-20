# 7. Adopt Portable Zero-Dependency Code-IDE Component and Zero-Trust SSR Tab Locking

## Status

Accepted

## Context

As **outOfBounds** expanded its technical articles with multi-language examples and step-by-step code walkthroughs, static `<pre><code>` blocks lacked syntax highlighting, consistent formatting, multi-file comparisons, and reader conversion incentives promised in `docs/product/product-vision.md` (verified-only quick copy and gated bonus code).

Key engineering constraints shaped the solution:

1. **Zero Dependencies & CSP Compliance:** Adding client-side syntax highlighters (such as `highlight.js` or `prismjs`) or inline CSS/script attributes increases bundle weight, impacts Core Web Vitals (`INP`/`CLS`), and conflicts with strict Content Security Policy (`script-src 'self'; style-src 'self'`).
2. **Real Protection vs. Dark Patterns:** Disabling manual selection or right-click (`contextmenu`/`Ctrl+C`) on visible text creates poor accessibility without offering real protection against DevTools inspection. Conversely, sensitive or bonus tabs require server-enforced confidentiality when a reader is unauthenticated or unverified.
3. **Portability Across Future Projects:** The code viewer must remain self-contained so it can be lifted cleanly into other Node.js applications without coupling to **outOfBounds** Express controllers, database models, or translation globals.
4. **Layout Stability & Multi-Tab Usability:** Switching tabs containing different line counts or long filenames should never cause vertical layout jumps or hide sibling tabs.

## Decision

1. **Self-Contained Portable Architecture (`src/components/code-ide/` + `public/js|css/components/code-ide.*`):**
   - Implement an `O(n)` single-pass, zero-dependency SSR lexical highlighter (`languages.js`, `lexer.js`, `renderer.js`, `index.js`) immune to catastrophic regex backtracking (ReDoS) and escaping every token for CWE-79 XSS safety.
   - Decouple session authorization from Express/MySQL by accepting `{ authState: 'guest' | 'unverified' | 'verified', loginUrl, verifyUrl }` as explicit arguments in `hydrateCodeIdeHtml()`.
   - Synchronize Light+ and Dark+ syntax and chrome palettes strictly through CSS variables defined in `public/css/tokens.css`, enforcing zero inline `<style>` attributes (CSP-safe) via `data-frame-lines` CSS selectors.
2. **Zero-Trust SSR Locking (`data-tab-locked`) vs. Frictionless Reading:**
   - Keep visible public code selectable for legitimate study, while restricting convenience actions (**Copy**, line-number toggle, and live `1–8` spaces `Recuo` adjustment) to logged-in **verified** accounts, surfacing an upward personalized auth popover for guests and unverified readers.
   - For tabs marked `data-tab-locked`, strip 100% of real source lines on the server when `authState !== 'verified'` and emit blurred dummy placeholder lines plus an accessible unlock card (`12–20` lines minimum height), while verified users receive the full source and an open-padlock tab indicator.
3. **Deterministic Formatting & Ergonomic Multi-Tab UX:**
   - Infer source indentation automatically (`gcd` across spaces/tabs) and normalize rendered indentation to **2 spaces** by default while keeping comment alignment intact and allowing verified users to resize indentation live (reflected in clipboard copy).
   - Stabilize workspace height across `<code-tabs>` (`1–20` lines unlocked, `12–20` lines locked), cap tab widths proportionally (`100%`, `50%`, `33.3%`, and `25ch` on `< 640px`), and provide horizontal rail arrows (`‹`/`›`), non-circular keyboard tab navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`), and a status-bar Help (`?`) popover.

## Consequences

### Positive
- Zero new runtime dependencies added to `package.json`, near-zero browser JS footprint (highlighting runs strictly once in SSR), and full adherence to strict CSP.
- Genuine server-side confidentiality for `data-tab-locked` snippets (`curl` and DevTools cannot recover redacted code), paired with clean UX for verified readers.
- Complete module portability documented in `src/components/code-ide/README.md`, verified by unit and `jsdom` suites (`tests/unit/codeIde.test.js`, `tests/unit/clientCodeIde.test.js`).

### Trade-offs & Future Evolution
- Maintaining a custom lexical tokenizer supports the 16 primary languages/aliases used in **outOfBounds** without covering complex grammar edge cases (such as nested template-literal interpolation inside arbitrary expressions). New languages or deeper grammar rules can be added incrementally in `languages.js` and `lexer.js` behind the same `highlightCodeLines()` contract.
- Small local helpers (`escapeHtml`, `sanitizeInternalUrl`) are intentionally kept inside `src/components/code-ide/` rather than imported from `src/utils/` so the folder stays drop-in portable across repositories.
