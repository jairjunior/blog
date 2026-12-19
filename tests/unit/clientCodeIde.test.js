/**
 * @file Client-side unit tests for the portable Code-IDE controller
 * (`public/js/components/code-ide.js`) running inside `jsdom`.
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setupJsdom } = require('../helpers/jsdomEnv');
const { hydrateCodeIdeHtml } = require('../../src/components/code-ide');

const MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/components/code-ide.js')
).href;

describe('client code-ide (public/js/components/code-ide.js)', () => {
    let cleanupDom = null;

    afterEach(() => {
        if (cleanupDom) {
            cleanupDom();
            cleanupDom = null;
        }
    });

    it('switches tabs, syncs top-bar language badge & status bar, copies clean code, and toggles line numbers for verified users', async () => {
        const rawHtml = [
            '<code-tabs>',
            '<pre><code class="language-java" data-tab="Main.java">int a = 1;\nint b = 2;</code></pre>',
            '<pre><code class="language-python" data-tab="app.py">def run():\n    return 42</code></pre>',
            '</code-tabs>'
        ].join('');

        const ssrHtml = hydrateCodeIdeHtml(rawHtml, { authState: 'verified' });
        const { dom, cleanup } = setupJsdom(
            `<!DOCTYPE html><html lang="pt-BR"><body>${ssrHtml}</body></html>`
        );
        cleanupDom = cleanup;

        let copiedPayload = '';
        Object.defineProperty(dom.window.navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText: async (text) => {
                    copiedPayload = text;
                }
            }
        });

        const { initCodeIdeComponents } = await import(MODULE_URL);
        initCodeIdeComponents(dom.window.document);

        const frame = dom.window.document.querySelector('.code-ide');
        const [javaTab, pyTab] = frame.querySelectorAll('.code-ide-tab');
        const langBadge = frame.querySelector('.code-ide-lang-badge');
        const linesBtn = frame.querySelector('.code-ide-btn-lines');
        const copyBtn = frame.querySelector('.code-ide-btn-copy');

        assert.equal(langBadge.textContent, 'JAVA');

        // Switch to Python tab
        pyTab.click();
        assert.equal(pyTab.getAttribute('aria-selected'), 'true');
        assert.equal(javaTab.getAttribute('aria-selected'), 'false');
        assert.equal(langBadge.textContent, 'PY');

        // Copy active Python tab (must exclude line numbers)
        copyBtn.click();
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(copiedPayload, 'def run():\n    return 42');
        assert.equal(copyBtn.classList.contains('is-copied'), true);

        // Toggle line numbers off and back on
        linesBtn.click();
        assert.equal(frame.classList.contains('is-lines-hidden'), true);
        assert.equal(linesBtn.getAttribute('aria-pressed'), 'false');

        linesBtn.click();
        assert.equal(frame.classList.contains('is-lines-hidden'), false);
        assert.equal(linesBtn.getAttribute('aria-pressed'), 'true');
    });

    it('shows upward personalized auth popover for guest/unverified users clicking Copy or Line Toggle', async () => {
        const ssrHtml = hydrateCodeIdeHtml(
            '<pre><code class="language-java">int x = 1;</code></pre>',
            {
                authState: 'guest',
                loginUrl: '/login?redirectTo=%2Fartigos%2Fes%2Fstack'
            }
        );

        const { dom, cleanup } = setupJsdom(
            `<!DOCTYPE html><html lang="pt-BR"><body>${ssrHtml}</body></html>`
        );
        cleanupDom = cleanup;

        const { initCodeIdeComponents } = await import(MODULE_URL);
        initCodeIdeComponents(dom.window.document);

        const copyBtn = dom.window.document.querySelector('.code-ide-btn-copy');
        const linesBtn = dom.window.document.querySelector('.code-ide-btn-lines');
        const popover = dom.window.document.getElementById('code-ide-auth-popover');

        copyBtn.click();
        assert.equal(popover.hasAttribute('hidden'), false);
        assert.ok(popover.textContent.includes('Faça login para copiar este código.'));
        assert.equal(
            popover.querySelector('a').getAttribute('href'),
            '/login?redirectTo=%2Fartigos%2Fes%2Fstack'
        );

        linesBtn.click();
        assert.ok(
            popover.textContent.includes(
                'Faça login para ocultar ou exibir a numeração das linhas.'
            )
        );
    });
});
