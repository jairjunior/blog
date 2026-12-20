/**
 * @file Unit tests for the client-side single-open editorial accordion (`public/js/ui/editorial-accordion.js`).
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { setupJsdom } = require('../helpers/jsdomEnv');

const MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/ui/editorial-accordion.js')
).href;

describe('client editorial accordion (public/js/ui/editorial-accordion.js)', () => {
    let cleanupDom = null;

    afterEach(() => {
        if (cleanupDom) {
            cleanupDom();
            cleanupDom = null;
        }
    });

    it('expands one item at a time, collapses siblings, toggles closed, and closes on Escape', async () => {
        const { dom, cleanup } = setupJsdom(`<!DOCTYPE html><html lang="pt-BR"><body>
            <ul class="recent-articles-list" data-editorial-accordion>
                <li class="recent-article-item" data-accordion-item>
                    <button
                        type="button"
                        data-accordion-trigger
                        data-article-title="Artigo Um"
                        aria-expanded="false"
                        aria-controls="panel-1"
                        title="Ver detalhes"
                    >+</button>
                    <div id="panel-1" data-accordion-panel hidden>Resumo Um</div>
                </li>
                <li class="recent-article-item" data-accordion-item>
                    <button
                        type="button"
                        data-accordion-trigger
                        data-article-title="Artigo Dois"
                        aria-expanded="false"
                        aria-controls="panel-2"
                        title="Ver detalhes"
                    >+</button>
                    <div id="panel-2" data-accordion-panel hidden>Resumo Dois</div>
                </li>
            </ul>
        </body></html>`);
        cleanupDom = cleanup;

        const { initEditorialAccordions } = await import(MODULE_URL);
        // Calling twice verifies idempotency (no duplicate click listeners)
        initEditorialAccordions(dom.window.document);
        initEditorialAccordions(dom.window.document);

        const [item1, item2] = dom.window.document.querySelectorAll('[data-accordion-item]');
        const btn1 = item1.querySelector('[data-accordion-trigger]');
        const panel1 = item1.querySelector('[data-accordion-panel]');
        const btn2 = item2.querySelector('[data-accordion-trigger]');
        const panel2 = item2.querySelector('[data-accordion-panel]');

        // Open first item
        btn1.click();
        assert.equal(btn1.getAttribute('aria-expanded'), 'true');
        assert.equal(btn1.getAttribute('title'), 'Ocultar detalhes');
        assert.equal(btn1.getAttribute('aria-label'), 'Ocultar detalhes do artigo: Artigo Um');
        assert.equal(item1.classList.contains('is-open'), true);
        assert.equal(panel1.hasAttribute('hidden'), false);

        // Opening second item automatically collapses first item
        btn2.click();
        assert.equal(btn1.getAttribute('aria-expanded'), 'false');
        assert.equal(btn1.getAttribute('title'), 'Ver detalhes');
        assert.equal(item1.classList.contains('is-open'), false);
        assert.equal(panel1.hasAttribute('hidden'), true);

        assert.equal(btn2.getAttribute('aria-expanded'), 'true');
        assert.equal(item2.classList.contains('is-open'), true);
        assert.equal(panel2.hasAttribute('hidden'), false);

        // Pressing Escape inside open item collapses it and restores focus to trigger
        item2.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );
        assert.equal(btn2.getAttribute('aria-expanded'), 'false');
        assert.equal(item2.classList.contains('is-open'), false);
        assert.equal(panel2.hasAttribute('hidden'), true);
        assert.equal(dom.window.document.activeElement, btn2);

        // Clicking open item again collapses it with hidden="until-found"
        btn1.click();
        assert.equal(btn1.getAttribute('aria-expanded'), 'true');
        btn1.click();
        assert.equal(btn1.getAttribute('aria-expanded'), 'false');
        assert.equal(panel1.getAttribute('hidden'), 'until-found');

        // Native Find-in-Page `beforematch` reveals the matched panel and collapses siblings
        btn1.click();
        assert.equal(btn1.getAttribute('aria-expanded'), 'true');
        panel2.dispatchEvent(new dom.window.Event('beforematch'));
        assert.equal(btn1.getAttribute('aria-expanded'), 'false');
        assert.equal(panel1.getAttribute('hidden'), 'until-found');
        assert.equal(btn2.getAttribute('aria-expanded'), 'true');
        assert.equal(item2.classList.contains('is-open'), true);
        assert.equal(panel2.hasAttribute('hidden'), false);
    });
});
