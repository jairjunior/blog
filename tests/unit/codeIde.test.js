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
            '<pre><code class="language-java" data-tab-name="Stack.java">int x = 42;</code></pre>',
            '<pre><code>plain text block</code></pre>'
        ].join('\n');

        const output = hydrateCodeIdeHtml(html, { authState: 'verified' });

        assert.ok(output.includes('class="code-ide"'));
        assert.ok(output.includes('Stack.java'));
        assert.ok(output.includes('>Java<'));
        assert.ok(output.includes('code-ide-help-btn'));
        assert.ok(output.includes('<pre><code>plain text block</code></pre>'));
    });

    it('hydrates multi-tab <code-tabs> with Zero-Trust SSR locking, open padlock for verified users, and clamped frame height (12-20 lines)', () => {
        const secretSnippet = 'SECRET_TOP_TIER_ALGORITHM_TOKEN_9999';
        const html = [
            '<code-tabs>',
            '<pre><code class="language-java" data-tab-name="Main.java">int a = 1;</code></pre>',
            `<pre><code class="language-python" data-tab-name="Solution.py" data-tab-locked>def solve():\n    return "${secretSnippet}"</code></pre>`,
            '</code-tabs>'
        ].join('\n');

        const guestHtml = hydrateCodeIdeHtml(html, {
            authState: 'guest',
            loginUrl: '/login?redirectTo=%2Fartigos%2Fes%2Fstack'
        });

        // Zero Trust: secret code MUST NOT appear anywhere in guest HTML
        assert.ok(!guestHtml.includes(secretSnippet));
        assert.ok(guestHtml.includes('data-tab-count="2"'));
        assert.ok(guestHtml.includes('data-frame-lines="12"'));
        assert.ok(guestHtml.includes('Main.java'));
        assert.ok(guestHtml.includes('Solution.py'));
        assert.ok(guestHtml.includes('Código exclusivo para leitores verificados'));
        assert.ok(guestHtml.includes('/login?redirectTo=%2Fartigos%2Fes%2Fstack'));
        assert.ok(guestHtml.includes('readonly aria-disabled="true"'));

        // Verified users receive the real unlocked code + open padlock + active indent input (compact 2-line height)
        const verifiedHtml = hydrateCodeIdeHtml(html, { authState: 'verified' });
        assert.ok(verifiedHtml.includes(secretSnippet));
        assert.ok(verifiedHtml.includes('code-ide-tab-lock is-unlocked'));
        assert.ok(verifiedHtml.includes('data-frame-lines="2"'));
        assert.ok(!verifiedHtml.includes('Código exclusivo para leitores verificados'));
        assert.ok(!verifiedHtml.includes('readonly aria-disabled="true"'));

        // Multi-tab frame without locked tabs fixes height at max tab line count (e.g. 9 lines across 4, 9, 6)
        const nineLines = Array.from({ length: 9 }, (_, i) => `int x${i} = ${i};`).join('\n');
        const unlockedMulti = `<code-tabs><pre><code class="language-java">int a = 1;\nint b = 2;\nint c = 3;\nint d = 4;</code></pre><pre><code class="language-java">${nineLines}</code></pre></code-tabs>`;
        assert.ok(
            hydrateCodeIdeHtml(unlockedMulti, { authState: 'guest' }).includes(
                'data-frame-lines="9"'
            )
        );

        // Multi-tab frame with 25-line tab clamps fixed frame height to 20 lines
        const tallCode = Array.from({ length: 25 }, (_, i) => `int v${i} = ${i};`).join('\n');
        const tallHtml = `<code-tabs><pre><code class="language-java" data-tab-name="Tall.java">${tallCode}</code></pre><pre><code class="language-java" data-tab-name="Short.java">int x = 1;</code></pre></code-tabs>`;
        const tallOut = hydrateCodeIdeHtml(tallHtml, { authState: 'verified' });
        assert.ok(tallOut.includes('data-frame-lines="20"'));
    });

    it('standardizes rendered indentation to 2 spaces regardless of 4-space or tab source input', () => {
        const fourSpaceJava = [
            '<pre><code class="language-java">void main() {',
            '    if (true) {',
            '        int x = 1;',
            '    }',
            '}</code></pre>'
        ].join('\n');

        const output = hydrateCodeIdeHtml(fourSpaceJava, { authState: 'guest' });
        assert.ok(output.includes('data-indent-spaces="2"'));
        assert.ok(output.includes('value="2"'));
        assert.ok(output.includes('data-indent-units="1" data-indent-rem="0">  </span>'));
        assert.ok(output.includes('data-indent-units="2" data-indent-rem="0">    </span>'));
    });
});
