/**
 * @file Unit tests for the inline editorial tooltip controller (`public/js/article/editorial-tips.js`).
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { setupJsdom } = require('../helpers/jsdomEnv');

const MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/article/editorial-tips.js')
).href;

describe('client editorial tips (public/js/article/editorial-tips.js)', () => {
    let cleanupDom = null;

    afterEach(() => {
        if (cleanupDom) {
            cleanupDom();
            cleanupDom = null;
        }
    });

    it('enhances valid <editorial-tip> elements idempotently, ignores empty text, and escapes HTML safely', async () => {
        const { dom, cleanup } = setupJsdom(`<!DOCTYPE html><html lang="pt-BR"><body>
            <div class="article-body">
                <p>
                    Use <editorial-tip kind="acronym" text="Significa <em>Application</em> <strong>Programming</strong> <code>Interface</code>">API</editorial-tip>,
                    evite <editorial-tip kind="sarcasm" text="<img src=x onerror=alert(1)> <em onclick=alert(1)>sexta</em>">deploy</editorial-tip>,
                    entenda <editorial-tip kind="unknown" text="Regra padrão">conceito</editorial-tip>
                    e ignore <editorial-tip text="   ">vazio</editorial-tip>.
                </p>
            </div>
        </body></html>`);
        cleanupDom = cleanup;

        const { initEditorialTips } = await import(MODULE_URL);
        // Call twice to verify idempotency
        initEditorialTips(dom.window.document);
        initEditorialTips(dom.window.document);

        const [apiTip, sarcasmTip, fallbackTip, emptyTip] =
            dom.window.document.querySelectorAll('editorial-tip');
        const popover = dom.window.document.getElementById('editorial-tip-popover');

        assert.ok(popover, 'shared tooltip popover should be mounted');
        assert.equal(popover.getAttribute('role'), 'tooltip');
        assert.equal(popover.hasAttribute('hidden'), true);

        assert.equal(apiTip.dataset.tipKind, 'acronym');
        assert.equal(apiTip.getAttribute('tabindex'), '0');
        assert.equal(apiTip.getAttribute('role'), 'button');
        assert.equal(sarcasmTip.dataset.tipKind, 'sarcasm');
        assert.equal(fallbackTip.dataset.tipKind, 'concept');
        assert.equal(emptyTip.dataset.tipBound, undefined);
        assert.equal(emptyTip.hasAttribute('tabindex'), false);

        // Click opens acronym tooltip
        apiTip.click();
        assert.equal(apiTip.getAttribute('aria-expanded'), 'true');
        assert.equal(apiTip.getAttribute('aria-describedby'), 'editorial-tip-popover');
        assert.equal(popover.hasAttribute('hidden'), false);
        assert.equal(popover.dataset.tipKind, 'acronym');
        assert.equal(popover.querySelector('.editorial-tip-popover-kind').textContent, 'Sigla');
        assert.equal(
            popover.querySelector('.editorial-tip-popover-text').textContent,
            'Significa Application Programming Interface'
        );
        assert.equal(
            popover.querySelector('.editorial-tip-popover-text em')?.textContent,
            'Application'
        );
        assert.equal(
            popover.querySelector('.editorial-tip-popover-text strong')?.textContent,
            'Programming'
        );
        assert.equal(
            popover.querySelector('.editorial-tip-popover-text code')?.textContent,
            'Interface'
        );

        // Clicking sarcasm tip switches active tooltip (single-open) and blocks unsafe/attributed tags (CWE-79)
        sarcasmTip.click();
        assert.equal(apiTip.getAttribute('aria-expanded'), 'false');
        assert.equal(sarcasmTip.getAttribute('aria-expanded'), 'true');
        assert.equal(
            popover.querySelector('.editorial-tip-popover-kind').textContent,
            'Nota irônica'
        );
        assert.equal(
            popover.querySelector('.editorial-tip-popover-text').textContent,
            '<img src=x onerror=alert(1)> <em onclick=alert(1)>sexta</em>'
        );
        assert.equal(popover.querySelector('img'), null);
        assert.equal(popover.querySelector('.editorial-tip-popover-text em'), null);

        // Pressing Escape closes tooltip and restores focus to active trigger
        dom.window.document.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );
        assert.equal(sarcasmTip.getAttribute('aria-expanded'), 'false');
        assert.equal(popover.hasAttribute('hidden'), true);
        assert.equal(dom.window.document.activeElement, sarcasmTip);

        // Keyboard Enter toggles open and outside click closes it
        fallbackTip.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        assert.equal(fallbackTip.getAttribute('aria-expanded'), 'true');
        assert.equal(popover.hasAttribute('hidden'), false);

        dom.window.document.body.click();
        assert.equal(fallbackTip.getAttribute('aria-expanded'), 'false');
        assert.equal(popover.hasAttribute('hidden'), true);
    });
});
