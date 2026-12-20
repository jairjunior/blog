# Portable Code-IDE Component (`code-ide`)

Self-contained, **zero-dependency** VS Code-inspired syntax highlighter and multi-tab code viewer for Node.js SSR + vanilla ES Modules.

## 1. Files to Copy to Another Project

Copy these 3 standalone paths into your target repository:

1. **Server / SSR module (CommonJS, zero dependencies):**
   - `src/components/code-ide/index.js`
   - `src/components/code-ide/languages.js`
   - `src/components/code-ide/lexer.js`
   - `src/components/code-ide/renderer.js`
2. **Browser controller (ES Module, zero dependencies):**
   - `public/js/components/code-ide.js`
3. **Component stylesheet:**
   - `public/css/components/code-ide.css`

> **CSP Compatibility:** The component never injects inline `<script>` or `style="..."` attributes and never uses `innerHTML`. It works out of the box with strict CSP (`script-src 'self'; style-src 'self'`).

---

## 2. Quick Integration

### Step 1 — Server-side SSR Hydration

Pass trusted article/page HTML through `hydrateCodeIdeHtml()` before rendering your view, injecting the current session authorization state from your backend:

```js
const { hydrateCodeIdeHtml } = require('./components/code-ide');

const html = hydrateCodeIdeHtml(rawHtml, {
    authState: currentUser
        ? currentUser.isVerified
            ? 'verified'
            : 'unverified'
        : 'guest',
    loginUrl: `/login?redirectTo=${encodeURIComponent(currentPath)}`,
    verifyUrl: '/informacoes-para-verificar-conta'
});
```

| Option | Values | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `authState` | `'guest' \| 'unverified' \| 'verified'` | `'guest'` | Controls whether gated tools (`Copiar`, line toggle, live `Recuo`, and `data-tab-locked` tabs) are active or redacted on the server. |
| `loginUrl` | Relative internal path (`/login...`) | `'/login'` | CTA target shown to guests (`//` and non-`/` URLs are automatically rejected — CWE-601). |
| `verifyUrl` | Relative internal path (`/verify...`) | `'/informacoes-para-verificar-conta'` | CTA target shown to logged-in unverified users. |

### Step 2 — Client CSS & ES Module

Load the stylesheet in `<head>` and initialize the ES module after `DOMContentLoaded`:

```html
<link rel="stylesheet" href="/css/components/code-ide.css">
```

```js
import { initCodeIdeComponents } from '/js/components/code-ide.js';

document.addEventListener('DOMContentLoaded', () => {
    initCodeIdeComponents();
});
```

`initCodeIdeComponents(root = document)` is **idempotent** (`data-code-ide-bound="true"`), so it can safely be called again after partial DOM updates.

### Step 3 — CSS Design Tokens

`code-ide.css` reads semantic CSS variables from your host theme (`tokens.css`). If your target project does not define them yet, add these variables to `:root` and `[data-theme="dark"]` (or `@media (prefers-color-scheme: dark)`):

```css
:root {
    --surface-elevated: #ffffff;
    --surface-overlay: #ffffff;
    --surface-interactive-hover: #f1f5f9;
    --text-primary: #111827;
    --text-secondary: #334155;
    --text-muted: #4b5563;
    --text-on-accent: #ffffff;
    --text-link: #1d5b68;
    --accent-primary: #1d5b68;
    --accent-primary-hover: #15454f;
    --accent-soft: #eef7f9;
    --border-subtle: #e2e8f0;
    --border-default: #cbd5e1;
    --border-control: #64748b;
    --status-success-bg: #eff8f1;
    --status-success-text: #276738;
    --status-success-border: #b9dfc2;
    --status-warning-indicator: #d97706;
    --font-sans: system-ui, -apple-system, sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --radius-xs: 4px;
    --radius-sm: 6px;
    --radius-md: 8px;
    --radius-lg: 12px;
    --radius-pill: 9999px;
    --shadow-sm: 0 1px 2px rgb(15 23 42 / 0.06);
    --shadow-md: 0 4px 12px rgb(15 23 42 / 0.08);
    --shadow-lg: 0 12px 28px rgb(15 23 42 / 0.14);
    --z-popover: 50;

    --code-ide-surface: #f8fafc;
    --code-ide-chrome: #eef2f6;
    --code-ide-tab-active: #ffffff;
    --code-ide-tab-hover: #e2e8f0;
    --code-ide-gutter: #64748b;
    --code-ide-lock-scrim: rgb(248 250 252 / 0.72);
    --code-ide-tok-kw: #7c3aed;
    --code-ide-tok-type: #0f766e;
    --code-ide-tok-str: #15803d;
    --code-ide-tok-num: #c2410c;
    --code-ide-tok-cmt: #64748b;
    --code-ide-tok-fn: #1d4ed8;
    --code-ide-tok-ann: #b45309;
    --code-ide-tok-prop: #0369a1;
    --code-ide-tok-tag: #be123c;
    --code-ide-tok-attr: #6d28d9;
}

[data-theme='dark'] {
    --code-ide-surface: #0f1720;
    --code-ide-chrome: #16202b;
    --code-ide-tab-active: #0f1720;
    --code-ide-tab-hover: #1e2a38;
    --code-ide-gutter: #64748b;
    --code-ide-lock-scrim: rgb(11 17 22 / 0.72);
    --code-ide-tok-kw: #c084fc;
    --code-ide-tok-type: #5cc4d3;
    --code-ide-tok-str: #86efac;
    --code-ide-tok-num: #fdba74;
    --code-ide-tok-cmt: #7c8fa6;
    --code-ide-tok-fn: #7dd3fc;
    --code-ide-tok-ann: #fcd34d;
    --code-ide-tok-prop: #93c5fd;
    --code-ide-tok-tag: #fda4af;
    --code-ide-tok-attr: #d8b4fe;
}
```

---

## 3. HTML Authoring Reference

### Single Code Block

```html
<pre><code class="language-java" data-tab-name="StackOverflow.java">
public static void main(String[] args) {
    System.out.println("outOfBounds");
}
</code></pre>
```

> Any `<pre><code>` **without** a `language-*` class is left completely untouched.

### Multi-Tab Group & Zero-Trust Locked Tab

```html
<code-tabs>
<pre><code class="language-java" data-tab-name="Solution.java">
int total = items.size();
</code></pre>
<pre><code class="language-python" data-tab-name="solution.py" data-tab-locked>
def solve(items):
    return len(items)
</code></pre>
</code-tabs>
```

### Supported Attributes on `<code>`

| Attribute | Description |
| :--- | :--- |
| `class="language-<id>"` | Required. Triggers IDE rendering and syntax highlighting. |
| `data-tab-name="..."` | Optional tab label (defaults to the language name, e.g., `Java`). Also accepts `data-filename`. |
| `data-tab-locked` | Enables **Zero-Trust SSR locking**: guests and unverified readers receive deterministic blurred dummy lines + CTA overlay instead of real code. Verified readers see an open green padlock and full code. |
| `data-indent="2"` | Optional override hinting the source snippet's input indentation step when auto-detection cannot infer it. Initial rendered indentation is normalized to **2 spaces** automatically. |

---

## 4. Behavioral Invariants

- **Single-pass `O(n)` lexer:** No regex backtracking (ReDoS-safe) and strict HTML escaping per token (CWE-79).
- **Standardized 2-space rendering:** Automatically detects source indentation (`gcd` across 2-space, 4-space, or tab files) and normalizes initial display to `2` spaces while preserving comment alignment remainders.
- **Stable workspace height (`1–20` lines / `12–20` when locked):** Prevents layout jumps when switching between short and tall tabs, scrolling internally past `20` lines without numbering blank filler space.
- **Tab title limits:** Capped at `100%` (1 tab), `50%` (2 tabs), or `33.3%` (3+ tabs), plus `max-width: 25ch` on mobile (`< 640px`), paired with horizontal rail overflow arrows (`‹`/`›`) and non-circular keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
- **Supported languages (`languages.js`):** `java`, `javascript` (`js`, `jsx`, `mjs`, `cjs`), `typescript` (`ts`, `tsx`), `c` (`h`), `cpp` (`c++`, `cc`, `cxx`, `hpp`), `csharp` (`cs`, `c#`), `python` (`py`), `go` (`golang`), `rust` (`rs`), `sql`, `bash` (`sh`, `shell`, `zsh`), `json`, `yaml` (`yml`), `html` (`xml`, `svg`, `ejs`), `css` (`scss`), and `plaintext` (`txt`, `plain`). Unknown `language-*` tokens degrade gracefully to labeled plain text.
