/* ************************************************************************** */
/*                   CLIENT DRAWER <-> ARTICLE SYNC TESTS                     */
/* ************************************************************************** */
/* Tests the unidirectional CustomEvent seam between                          */
/* public/js/header/account-drawer.js, public/js/article/engagement.js, and   */
/* public/js/article/comment-actions.js using jsdom.                          */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupJsdom, createJsonResponse, flushAsync } = require('../helpers/jsdomEnv');

const PAGE_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <button type="button" data-account-drawer="saved">Artigos salvos</button>
  <button type="button" data-account-drawer="reactions">Minhas reações</button>
  <button type="button" data-account-drawer="comments">Meus comentários</button>

  <div id="accountActivityDrawer" class="account-drawer-overlay" aria-hidden="true" inert>
    <div id="accountDrawerPanel">
      <h2 id="accountDrawerTitle"></h2>
      <button id="accountDrawerCloseBtn" type="button">Fechar</button>
      <div id="accountDrawerReactionsFilters" class="hidden">
        <button id="drawerIncludeDislikeBtn" type="button" aria-pressed="false"></button>
        <div id="drawerReactionPills"></div>
      </div>
      <div id="accountDrawerStatus" class="hidden"></div>
      <div id="accountDrawerList"></div>
      <div id="accountDrawerPagination" class="hidden">
        <span id="drawerPageInfo"></span>
        <button id="drawerPrevBtn" type="button"></button>
        <button id="drawerNextBtn" type="button"></button>
        <select id="drawerLimitSelect"><option value="10">10</option></select>
      </div>
    </div>
  </div>

  <article class="single-article"
    data-category-slug="engenharia-de-software"
    data-article-slug="fundamentos-arquitetura"
    data-auth-state="verified"
    data-login-url="/login">
    <button id="saveArticleBtn" class="is-saved" data-saved="true" aria-pressed="true" aria-label="Remover artigo dos salvos" title="Artigo salvo">
      <svg fill="currentColor"></svg>
      <span class="article-save-label">Salvo</span>
    </button>
    <p id="articleSaveFeedback"></p>

    <div id="articleReactionsBar">
      <button class="reaction-pill is-active" data-reaction-type="like" aria-pressed="true" aria-label="Curtir (2)">
        <span class="reaction-label">Curtir</span>
        <span class="reaction-count">2</span>
      </button>
      <button class="reaction-pill" data-reaction-type="rocket" aria-pressed="false" aria-label="Foguete (0)">
        <span class="reaction-label">Foguete</span>
        <span class="reaction-count">0</span>
      </button>
    </div>
    <span id="articleTotalReactions">2</span>
    <span id="articleTotalReactionsLabel">reações</span>
    <p id="articleReactionsFeedback"></p>
  </article>
</body>
</html>
`;

describe('client drawer -> open article CustomEvent sync', () => {
    let dom;
    let cleanupDom;
    let originalFetch;
    let drawerModule;
    let engagementModule;
    let commentActionsModule;
    let articleEventsModule;

    beforeEach(async () => {
        const env = setupJsdom(PAGE_HTML, {
            url: 'http://localhost:3000/artigos/engenharia-de-software/fundamentos-arquitetura'
        });
        dom = env.dom;
        cleanupDom = env.cleanup;
        originalFetch = globalThis.fetch;

        drawerModule = await import('../../public/js/header/account-drawer.js');
        engagementModule = await import('../../public/js/article/engagement.js');
        commentActionsModule = await import('../../public/js/article/comment-actions.js');
        articleEventsModule = await import('../../public/js/core/article-events.js');
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        cleanupDom();
    });

    it('unsaving the active article in the drawer updates #saveArticleBtn via CustomEvent', async () => {
        globalThis.fetch = async (url, options = {}) => {
            if (url.startsWith('/api/account/saved')) {
                return createJsonResponse(200, {
                    items: [
                        {
                            title: 'Fundamentos de Arquitetura',
                            slug: 'fundamentos-arquitetura',
                            categorySlug: 'engenharia-de-software',
                            url: '/artigos/engenharia-de-software/fundamentos-arquitetura',
                            excerpt: 'Resumo do artigo.',
                            savedAt: '2026-12-10T10:00:00Z'
                        }
                    ],
                    pagination: { page: 1, totalPages: 1, totalItems: 1 }
                });
            }
            if (options.method === 'DELETE' && url.endsWith('/save')) {
                return createJsonResponse(200, { saved: false });
            }
            return createJsonResponse(404, {});
        };

        const context = {
            categorySlug: 'engenharia-de-software',
            articleSlug: 'fundamentos-arquitetura',
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            authState: 'verified',
            loginUrl: '/login'
        };

        drawerModule.initAccountDrawer();
        engagementModule.initArticleSaveButton(context);

        // Simulate stale feedback left from an earlier save click on the article page
        const saveFeedbackEl = dom.window.document.getElementById('articleSaveFeedback');
        saveFeedbackEl.textContent = 'Artigo salvo na sua lista.';
        saveFeedbackEl.classList.add('is-success');

        dom.window.document.querySelector('[data-account-drawer="saved"]').click();
        await flushAsync();

        const removeBtn = dom.window.document.querySelector('.drawer-card-action-btn.is-bookmark');
        assert.ok(removeBtn, 'Expected bookmark remove button inside drawer');

        removeBtn.click();
        await flushAsync();

        const saveBtn = dom.window.document.getElementById('saveArticleBtn');
        assert.equal(saveBtn.dataset.saved, 'false');
        assert.equal(saveBtn.getAttribute('aria-pressed'), 'false');
        assert.equal(saveBtn.getAttribute('aria-label'), 'Salvar artigo para ler depois');
        assert.equal(saveBtn.classList.contains('is-saved'), false);
        assert.equal(saveBtn.querySelector('.article-save-label').textContent, 'Salvar');
        assert.equal(saveFeedbackEl.textContent, '');
        assert.equal(saveFeedbackEl.classList.contains('is-success'), false);
    });

    it('removing a reaction in the drawer updates reaction counts AND aria-label on the open article', async () => {
        globalThis.fetch = async (url, options = {}) => {
            if (url.startsWith('/api/account/reactions')) {
                return createJsonResponse(200, {
                    items: [
                        {
                            title: 'Fundamentos de Arquitetura',
                            slug: 'fundamentos-arquitetura',
                            categorySlug: 'engenharia-de-software',
                            url: '/artigos/engenharia-de-software/fundamentos-arquitetura',
                            excerpt: 'Resumo do artigo.',
                            reactionType: 'like',
                            reactedAt: '2026-12-10T10:00:00Z'
                        }
                    ],
                    pagination: { page: 1, totalPages: 1, totalItems: 1 }
                });
            }
            if (options.method === 'PUT' && url.endsWith('/reaction')) {
                return createJsonResponse(200, {
                    action: 'removed',
                    counts: { like: 1, rocket: 0 },
                    userReaction: null,
                    totalReactions: 1
                });
            }
            return createJsonResponse(404, {});
        };

        const context = {
            categorySlug: 'engenharia-de-software',
            articleSlug: 'fundamentos-arquitetura',
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            authState: 'verified',
            loginUrl: '/login'
        };

        drawerModule.initAccountDrawer();
        engagementModule.initArticleReactions(context);

        // Simulate stale feedback left from an earlier reaction click on the article page
        const reactionFeedbackEl = dom.window.document.getElementById('articleReactionsFeedback');
        reactionFeedbackEl.textContent = 'Reação registrada! Obrigado pelo feedback.';
        reactionFeedbackEl.classList.add('is-success');

        dom.window.document.querySelector('[data-account-drawer="reactions"]').click();
        await flushAsync();

        const removeBtn = dom.window.document.querySelector('.drawer-card-action-btn');
        assert.ok(removeBtn, 'Expected reaction remove button inside drawer');

        removeBtn.click();
        await flushAsync();

        const likePill = dom.window.document.querySelector('[data-reaction-type="like"]');
        assert.equal(likePill.classList.contains('is-active'), false);
        assert.equal(likePill.getAttribute('aria-pressed'), 'false');
        assert.equal(likePill.querySelector('.reaction-count').textContent, '1');
        assert.equal(likePill.getAttribute('aria-label'), 'Curtir (1)');
        assert.equal(dom.window.document.getElementById('articleTotalReactions').textContent, '1');
        assert.equal(
            dom.window.document.getElementById('articleTotalReactionsLabel').textContent,
            'reação'
        );
        assert.equal(reactionFeedbackEl.textContent, '');
        assert.equal(reactionFeedbackEl.classList.contains('is-success'), false);
    });

    it('deleting a comment for the open article in the drawer triggers SSR reload, while other articles do not', async () => {
        let reloadCount = 0;

        globalThis.fetch = async (url, options = {}) => {
            if (url.startsWith('/api/account/comments')) {
                return createJsonResponse(200, {
                    items: [
                        {
                            id: 42,
                            articleTitle: 'Fundamentos de Arquitetura',
                            articleSlug: 'fundamentos-arquitetura',
                            categorySlug: 'engenharia-de-software',
                            articleUrl: '/artigos/engenharia-de-software/fundamentos-arquitetura',
                            content: 'Excelente artigo!',
                            createdAt: '2026-12-10T10:00:00Z'
                        }
                    ],
                    pagination: { page: 1, totalPages: 1, totalItems: 1 }
                });
            }
            if (options.method === 'DELETE' && url === '/api/comments/42') {
                return createJsonResponse(200, { deleted: true });
            }
            return createJsonResponse(404, {});
        };

        drawerModule.initAccountDrawer();
        commentActionsModule.initCommentActions({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'fundamentos-arquitetura',
            reloadPage: () => {
                reloadCount += 1;
            }
        });

        // Event for a different article must be ignored
        articleEventsModule.dispatchArticleEvent(
            articleEventsModule.ARTICLE_EVENTS.COMMENT_DELETED,
            {
                categorySlug: 'ciberseguranca',
                articleSlug: 'outro-artigo',
                commentId: 99
            }
        );
        assert.equal(reloadCount, 0);

        // Now delete a comment belonging to the open article via the drawer UI
        dom.window.document.querySelector('[data-account-drawer="comments"]').click();
        await flushAsync();

        const triggerDeleteBtn = dom.window.document.querySelector(
            '#accountDrawerList .drawer-card-action-btn'
        );
        assert.ok(triggerDeleteBtn, 'Expected comment delete trigger inside drawer');
        triggerDeleteBtn.click();

        const confirmDeleteBtn = dom.window.document.querySelector('.drawer-inline-delete-btn');
        assert.ok(confirmDeleteBtn, 'Expected inline delete confirmation button inside drawer');
        confirmDeleteBtn.click();
        await flushAsync();

        assert.equal(reloadCount, 1);
    });

    it('ignores bookmark and reaction events targeting a different article', () => {
        const context = {
            categorySlug: 'engenharia-de-software',
            articleSlug: 'fundamentos-arquitetura',
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            authState: 'verified',
            loginUrl: '/login'
        };

        engagementModule.initArticleSaveButton(context);
        engagementModule.initArticleReactions(context);

        articleEventsModule.dispatchArticleEvent(
            articleEventsModule.ARTICLE_EVENTS.BOOKMARK_CHANGED,
            {
                categorySlug: 'infra-e-cloud',
                articleSlug: 'outro-artigo',
                saved: false
            }
        );
        articleEventsModule.dispatchArticleEvent(
            articleEventsModule.ARTICLE_EVENTS.REACTION_CHANGED,
            {
                categorySlug: 'infra-e-cloud',
                articleSlug: 'outro-artigo',
                counts: { like: 0, rocket: 0 },
                userReaction: null,
                totalReactions: 0
            }
        );

        assert.equal(dom.window.document.getElementById('saveArticleBtn').dataset.saved, 'true');
        assert.equal(dom.window.document.getElementById('articleTotalReactions').textContent, '2');
    });
});
