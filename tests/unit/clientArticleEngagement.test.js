/* ************************************************************************** */
/*                   CLIENT ARTICLE ENGAGEMENT UNIT TESTS                     */
/* ************************************************************************** */
/* Tests public/js/article/engagement.js through its public interface using   */
/* jsdom to verify bookmark and reaction DOM + ARIA state consolidation.      */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupJsdom, createJsonResponse, flushAsync } = require('../helpers/jsdomEnv');

const ARTICLE_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <article class="single-article"
    data-category-slug="engenharia-de-software"
    data-article-slug="fundamentos-arquitetura"
    data-auth-state="verified"
    data-login-url="/login?redirectTo=%2Fartigos%2Fengenharia-de-software%2Ffundamentos-arquitetura">
    <button id="saveArticleBtn" data-saved="false" aria-pressed="false" aria-label="Salvar artigo para ler depois" title="Salvar artigo">
      <svg fill="none"></svg>
      <span class="article-save-label">Salvar</span>
    </button>
    <p id="articleSaveFeedback"></p>

    <div id="articleReactionsBar">
      <button class="reaction-pill" data-reaction-type="like" aria-pressed="false" aria-label="Curtir (2)">
        <span class="reaction-label">Curtir</span>
        <span class="reaction-count">2</span>
      </button>
      <button class="reaction-pill is-active" data-reaction-type="rocket" aria-pressed="true" aria-label="Foguete (1)">
        <span class="reaction-label">Foguete</span>
        <span class="reaction-count">1</span>
      </button>
    </div>
    <span id="articleTotalReactions">3</span>
    <span id="articleTotalReactionsLabel">reações</span>
    <p id="articleReactionsFeedback"></p>
  </article>
</body>
</html>
`;

describe('client article engagement (public/js/article/engagement.js)', () => {
    let dom;
    let cleanupDom;
    let originalFetch;
    let engagementModule;

    beforeEach(async () => {
        const env = setupJsdom(ARTICLE_HTML, {
            url: 'http://localhost:3000/artigos/engenharia-de-software/fundamentos-arquitetura'
        });
        dom = env.dom;
        cleanupDom = env.cleanup;
        originalFetch = globalThis.fetch;
        engagementModule = await import('../../public/js/article/engagement.js');
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        cleanupDom();
    });

    it('applyBookmarkState updates dataset, ARIA attributes, SVG fill, and label consistently', () => {
        const saveBtn = dom.window.document.getElementById('saveArticleBtn');

        engagementModule.applyBookmarkState(saveBtn, true);
        assert.equal(saveBtn.dataset.saved, 'true');
        assert.equal(saveBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(saveBtn.getAttribute('aria-label'), 'Remover artigo dos salvos');
        assert.equal(saveBtn.title, 'Artigo salvo');
        assert.equal(saveBtn.classList.contains('is-saved'), true);
        assert.equal(saveBtn.querySelector('svg').getAttribute('fill'), 'currentColor');
        assert.equal(saveBtn.querySelector('.article-save-label').textContent, 'Salvo');

        engagementModule.applyBookmarkState(saveBtn, false);
        assert.equal(saveBtn.dataset.saved, 'false');
        assert.equal(saveBtn.getAttribute('aria-pressed'), 'false');
        assert.equal(saveBtn.getAttribute('aria-label'), 'Salvar artigo para ler depois');
        assert.equal(saveBtn.title, 'Salvar artigo');
        assert.equal(saveBtn.classList.contains('is-saved'), false);
        assert.equal(saveBtn.querySelector('svg').getAttribute('fill'), 'none');
        assert.equal(saveBtn.querySelector('.article-save-label').textContent, 'Salvar');
    });

    it('applyReactionBarState updates counts, active pill, aria-label, and singular/plural total', () => {
        const reactionsBar = dom.window.document.getElementById('articleReactionsBar');
        const totalEl = dom.window.document.getElementById('articleTotalReactions');
        const totalLabelEl = dom.window.document.getElementById('articleTotalReactionsLabel');

        engagementModule.applyReactionBarState(
            { reactionsBar, totalEl, totalLabelEl },
            {
                counts: { like: 1, rocket: 0 },
                userReaction: 'like',
                totalReactions: 1
            }
        );

        const likePill = reactionsBar.querySelector('[data-reaction-type="like"]');
        const rocketPill = reactionsBar.querySelector('[data-reaction-type="rocket"]');

        assert.equal(likePill.classList.contains('is-active'), true);
        assert.equal(likePill.getAttribute('aria-pressed'), 'true');
        assert.equal(likePill.querySelector('.reaction-count').textContent, '1');
        assert.equal(likePill.getAttribute('aria-label'), 'Curtir (1)');

        assert.equal(rocketPill.classList.contains('is-active'), false);
        assert.equal(rocketPill.getAttribute('aria-pressed'), 'false');
        assert.equal(rocketPill.querySelector('.reaction-count').textContent, '0');
        assert.equal(rocketPill.getAttribute('aria-label'), 'Foguete (0)');

        assert.equal(totalEl.textContent, '1');
        assert.equal(totalLabelEl.textContent, 'reação');
    });

    it('initArticleSaveButton toggles saved state via PUT/DELETE and updates DOM', async () => {
        const calls = [];
        globalThis.fetch = async (url, options) => {
            calls.push({ url, method: options.method });
            return createJsonResponse(200, { saved: options.method === 'PUT' });
        };

        engagementModule.initArticleSaveButton({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            authState: 'verified',
            loginUrl: '/login'
        });

        const saveBtn = dom.window.document.getElementById('saveArticleBtn');
        const feedbackEl = dom.window.document.getElementById('articleSaveFeedback');

        saveBtn.click();
        await flushAsync();

        assert.equal(calls.length, 1);
        assert.equal(calls[0].method, 'PUT');
        assert.equal(saveBtn.dataset.saved, 'true');
        assert.equal(feedbackEl.textContent, 'Artigo salvo na sua lista.');

        saveBtn.click();
        await flushAsync();

        assert.equal(calls.length, 2);
        assert.equal(calls[1].method, 'DELETE');
        assert.equal(saveBtn.dataset.saved, 'false');
        assert.equal(feedbackEl.textContent, 'Artigo removido dos seus salvos.');
    });

    it('initArticleReactions sends PUT and updates pills + accessible aria-label', async () => {
        globalThis.fetch = async () =>
            createJsonResponse(200, {
                action: 'updated',
                counts: { like: 3, rocket: 0 },
                userReaction: 'like',
                totalReactions: 3
            });

        engagementModule.initArticleReactions({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            authState: 'verified',
            loginUrl: '/login'
        });

        const likePill = dom.window.document.querySelector('[data-reaction-type="like"]');
        likePill.click();
        await flushAsync();

        assert.equal(likePill.classList.contains('is-active'), true);
        assert.equal(likePill.getAttribute('aria-label'), 'Curtir (3)');
        assert.equal(dom.window.document.getElementById('articleTotalReactions').textContent, '3');
        assert.equal(
            dom.window.document.getElementById('articleTotalReactionsLabel').textContent,
            'reações'
        );
    });
});
