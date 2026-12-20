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

    it('switches tabs, syncs status-bar language, updates indentation live, copies clean code, toggles line numbers, and opens Help popover', async () => {
        const rawHtml = [
            '<code-tabs>',
            '<pre><code class="language-java" data-tab-name="Main.java">int a = 1;\nint b = 2;</code></pre>',
            '<pre><code class="language-python" data-tab-name="app.py" data-tab-locked>def run():\n    return 42</code></pre>',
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
        const indentInput = frame.querySelector('.code-ide-indent-input');
        const helpBtn = frame.querySelector('.code-ide-help-btn');
        const linesBtn = frame.querySelector('.code-ide-btn-lines');
        const copyBtn = frame.querySelector('.code-ide-btn-copy');
        const popover = dom.window.document.getElementById('code-ide-auth-popover');

        assert.equal(langBadge.textContent, 'Java');

        // Bounded (non-circular) keyboard navigation: Left on first tab stays on first tab
        javaTab.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
        );
        assert.equal(javaTab.getAttribute('aria-selected'), 'true');

        // Right moves to second tab; Right again on last tab stays on last tab (no wrap)
        javaTab.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
        );
        assert.equal(pyTab.getAttribute('aria-selected'), 'true');
        pyTab.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
        );
        assert.equal(pyTab.getAttribute('aria-selected'), 'true');
        assert.equal(javaTab.getAttribute('aria-selected'), 'false');
        assert.equal(langBadge.textContent, 'Python');

        // Default standardized indentation is 2 spaces; verified user can adjust live (2 -> 4 spaces)
        assert.equal(indentInput.value, '2');
        indentInput.value = '4';
        indentInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));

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

        // Help button opens upward help popover
        helpBtn.click();
        assert.equal(popover.hasAttribute('hidden'), false);
        assert.ok(popover.textContent.includes('Como usar este visualizador de código'));
    });

    it('shows upward personalized auth popover for guest/unverified users clicking Copy, Line Toggle, or Indent Input', async () => {
        const ssrHtml = hydrateCodeIdeHtml(
            [
                '<code-tabs>',
                '<pre><code class="language-java" data-tab-name="Public.java">int x = 1;</code></pre>',
                '<pre><code class="language-python" data-tab-name="Locked.py" data-tab-locked>secret = 1</code></pre>',
                '</code-tabs>'
            ].join(''),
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

        const lockedTab = dom.window.document.querySelectorAll('.code-ide-tab')[1];
        const copyBtn = dom.window.document.querySelector('.code-ide-btn-copy');
        const linesBtn = dom.window.document.querySelector('.code-ide-btn-lines');
        const indentInput = dom.window.document.querySelector('.code-ide-indent-input');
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

        indentInput.click();
        assert.ok(
            popover.textContent.includes('Faça login para ajustar os espaços de recuo do código.')
        );

        lockedTab.click();
        assert.equal(
            dom.window.document.querySelector('.code-ide-lang-badge').textContent,
            'Python'
        );
        copyBtn.click();
        assert.ok(
            popover.textContent.includes('Faça login para desbloquear e copiar este código.')
        );
    });
});
