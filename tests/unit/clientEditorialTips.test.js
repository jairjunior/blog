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
                    leia <editorial-tip kind="explanation" text="Resumo rápido em <em>contexto</em>.">explicação</editorial-tip>,
                    note <editorial-tip kind="author-note" text="Uso <em>o heap</em> como opção estilística.">o heap</editorial-tip>,
                    evite <editorial-tip kind="sarcasm" text="<img src=x onerror=alert(1)> <em onclick=alert(1)>sexta</em>">deploy</editorial-tip>,
                    entenda <editorial-tip text="Regra padrão">conceito</editorial-tip>,
                    degrade <editorial-tip kind="unknown" text="Ignorado">inválido</editorial-tip>
                    e ignore <editorial-tip text="   ">vazio</editorial-tip>.
                </p>
            </div>
        </body></html>`);
        cleanupDom = cleanup;

        const { initEditorialTips } = await import(MODULE_URL);
        // Call twice to verify idempotency
        initEditorialTips(dom.window.document);
        initEditorialTips(dom.window.document);

        const [
            apiTip,
            explanationTip,
            authorNoteTip,
            sarcasmTip,
            defaultConceptTip,
            invalidKindTip,
            emptyTip
        ] = dom.window.document.querySelectorAll('editorial-tip');
        const popover = dom.window.document.getElementById('editorial-tip-popover');

        assert.ok(popover, 'shared tooltip popover should be mounted');
        assert.equal(popover.getAttribute('role'), 'tooltip');
        assert.equal(popover.hasAttribute('hidden'), true);

        assert.equal(apiTip.dataset.tipKind, 'acronym');
        assert.equal(explanationTip.dataset.tipKind, 'explanation');
        assert.equal(authorNoteTip.dataset.tipKind, 'author-note');
        assert.equal(apiTip.getAttribute('tabindex'), '0');
        assert.equal(apiTip.getAttribute('role'), 'button');
        assert.equal(sarcasmTip.dataset.tipKind, 'sarcasm');
        assert.equal(defaultConceptTip.dataset.tipKind, 'concept');
        assert.equal(invalidKindTip.dataset.tipBound, undefined);
        assert.equal(invalidKindTip.hasAttribute('tabindex'), false);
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

        explanationTip.click();
        assert.equal(
            popover.querySelector('.editorial-tip-popover-kind').textContent,
            'Explicação'
        );
        assert.equal(popover.dataset.tipKind, 'explanation');

        authorNoteTip.click();
        assert.equal(
            popover.querySelector('.editorial-tip-popover-kind').textContent,
            'Nota do autor'
        );
        assert.equal(popover.dataset.tipKind, 'author-note');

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
        assert.equal(popover.querySelector('.editorial-tip-popover-text img'), null);
        assert.equal(popover.querySelector('.editorial-tip-popover-text em'), null);

        // Pressing Escape closes tooltip and restores focus to active trigger
        dom.window.document.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        );
        assert.equal(sarcasmTip.getAttribute('aria-expanded'), 'false');
        assert.equal(popover.hasAttribute('hidden'), true);
        assert.equal(dom.window.document.activeElement, sarcasmTip);

        // Keyboard Enter toggles open and outside click closes it
        defaultConceptTip.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        assert.equal(defaultConceptTip.getAttribute('aria-expanded'), 'true');
        assert.equal(popover.hasAttribute('hidden'), false);

        dom.window.document.body.click();
        assert.equal(defaultConceptTip.getAttribute('aria-expanded'), 'false');
        assert.equal(popover.hasAttribute('hidden'), true);
    });

    it('renders clickable article mini-card preview opening in a new tab and rejects unsafe hrefs', async () => {
        const { dom, cleanup } = setupJsdom(`<!DOCTYPE html><html lang="pt-BR"><body>
            <div class="article-body">
                <p>
                    Veja <editorial-tip
                        article="cliente-servidor"
                        data-article-href="/artigos/engenharia-de-software/cliente-servidor"
                        data-article-title="Arquitetura Cliente-Servidor"
                        data-article-category="Engenharia de Software"
                        data-article-cover="/content/ES-02/cover.webp"
                    >cliente-servidor</editorial-tip>
                    e ignore <editorial-tip
                        article="xss"
                        data-article-href="javascript:alert(1)"
                        data-article-title="Malicioso"
                    >xss</editorial-tip>.
                </p>
            </div>
        </body></html>`);
        cleanupDom = cleanup;

        const { initEditorialTips } = await import(MODULE_URL);
        initEditorialTips(dom.window.document);

        const [validTip, unsafeTip] = dom.window.document.querySelectorAll('editorial-tip');
        const popover = dom.window.document.getElementById('editorial-tip-popover');
        const card = popover.querySelector('.editorial-tip-article-card');

        assert.equal(validTip.dataset.tipKind, 'article');
        assert.equal(unsafeTip.dataset.tipBound, undefined);

        validTip.click();
        assert.equal(popover.hasAttribute('hidden'), false);
        assert.equal(popover.dataset.tipKind, 'article');
        assert.equal(
            popover.querySelector('.editorial-tip-popover-kind').textContent,
            'Mais detalhes sobre esse tema em:'
        );
        assert.equal(card.hasAttribute('hidden'), false);
        assert.equal(card.getAttribute('href'), '/artigos/engenharia-de-software/cliente-servidor');
        assert.equal(card.getAttribute('target'), '_blank');
        assert.equal(card.getAttribute('rel'), 'noopener noreferrer');
        assert.equal(
            card.querySelector('.editorial-tip-article-title').textContent,
            'Arquitetura Cliente-Servidor'
        );
        assert.equal(
            card.querySelector('.editorial-tip-article-category').textContent,
            'Engenharia de Software'
        );
        assert.equal(
            card.querySelector('.editorial-tip-article-cover').getAttribute('src'),
            '/content/ES-02/cover.webp'
        );
    });
});
