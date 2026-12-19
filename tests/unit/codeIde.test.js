/**
 * @file Unit tests for the portable Code-IDE SSR component
 * (`src/components/code-ide/`).
 *
 * Verifies language resolution, XSS-safe single-pass lexical highlighting
 * (CWE-79), single-tab and multi-tab `<code-tabs>` rendering, and Zero-Trust
 * server-side redaction for `data-locked` tabs.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    hydrateCodeIdeHtml,
    highlightCodeLines,
    resolveLanguageSpec
} = require('../../src/components/code-ide');

describe('code-ide — Portable SSR Component', () => {
    it('resolves language aliases and falls back safely for unknown languages', () => {
        assert.equal(resolveLanguageSpec('java').badge, 'JAVA');
        assert.equal(resolveLanguageSpec('js').id, 'javascript');
        assert.equal(resolveLanguageSpec('py').badge, 'PY');
        assert.equal(resolveLanguageSpec('sh').id, 'bash');
        assert.equal(resolveLanguageSpec('elixir').badge, 'ELIXIR');
    });

    it('highlights Java syntax into per-line spans and escapes HTML safely (CWE-79)', () => {
        const lines = highlightCodeLines(
            'public static void main(int n) {\n    // <script>alert(1)</script>\n    String s = "ok";\n}',
            resolveLanguageSpec('java')
        );

        assert.equal(lines.length, 4);
        assert.ok(lines[0].includes('<span class="code-ide-tok-kw">public</span>'));
        assert.ok(lines[0].includes('<span class="code-ide-tok-fn">main</span>'));
        assert.ok(lines[0].includes('<span class="code-ide-tok-type">int</span>'));
        assert.ok(lines[1].includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
        assert.ok(!lines[1].includes('<script>'));
        assert.ok(lines[2].includes('<span class="code-ide-tok-str">&quot;ok&quot;</span>'));
    });

    it('hydrates standalone <pre><code class="language-java"> while leaving plain <pre><code> untouched', () => {
        const html = [
            '<pre><code class="language-java" data-tab="Stack.java">int x = 42;</code></pre>',
            '<pre><code>plain text block</code></pre>'
        ].join('\n');

        const output = hydrateCodeIdeHtml(html, { authState: 'verified' });

        assert.ok(output.includes('class="code-ide"'));
        assert.ok(output.includes('Stack.java'));
        assert.ok(output.includes('>JAVA<'));
        assert.ok(output.includes('<pre><code>plain text block</code></pre>'));
    });

    it('hydrates multi-tab <code-tabs> with synchronized tab/panel IDs and Zero-Trust SSR locking', () => {
        const secretSnippet = 'SECRET_TOP_TIER_ALGORITHM_TOKEN_9999';
        const html = [
            '<code-tabs>',
            '<pre><code class="language-java" data-tab="Main.java">int a = 1;</code></pre>',
            `<pre><code class="language-python" data-tab="Solution.py" data-locked>def solve():\n    return "${secretSnippet}"</code></pre>`,
            '</code-tabs>'
        ].join('\n');

        const guestHtml = hydrateCodeIdeHtml(html, {
            authState: 'guest',
            loginUrl: '/login?redirectTo=%2Fartigos%2Fes%2Fstack'
        });

        // Zero Trust: secret code MUST NOT appear anywhere in guest HTML
        assert.ok(!guestHtml.includes(secretSnippet));
        assert.ok(guestHtml.includes('data-tab-count="2"'));
        assert.ok(guestHtml.includes('Main.java'));
        assert.ok(guestHtml.includes('Solution.py'));
        assert.ok(guestHtml.includes('Código exclusivo para leitores verificados'));
        assert.ok(guestHtml.includes('/login?redirectTo=%2Fartigos%2Fes%2Fstack'));

        // Verified users receive the real unlocked code
        const verifiedHtml = hydrateCodeIdeHtml(html, { authState: 'verified' });
        assert.ok(verifiedHtml.includes(secretSnippet));
        assert.ok(!verifiedHtml.includes('Código exclusivo para leitores verificados'));
    });
});
