/* ************************************************************************** */
/*                   CLIENT COMMENT COMPOSER & REAUTH TESTS                   */
/* ************************************************************************** */
/* Tests public/js/article/comment-composer.js and                            */
/* public/js/article/comment-reauth.js through their Promise-based seam.      */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupJsdom, createJsonResponse, flushAsync } = require('../helpers/jsdomEnv');

const COMPOSER_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <form id="commentForm" data-max-comments="3" data-limit-reached="false">
    <div class="comment-composer">
      <textarea id="commentTextArea"></textarea>
      <button id="commentSubmitBtn" type="submit">Publicar comentário</button>
    </div>
    <p id="commentFeedbackMessage" class="error-message" role="alert"></p>
  </form>

  <div id="reauthModal" class="modal-overlay" aria-hidden="true" inert>
    <div class="modal-content">
      <button id="reauthCloseBtn" type="button">Fechar</button>
      <form id="reauthModalForm">
        <input id="modalEmail" type="email" required value="leitor@outofbounds.com.br" />
        <input id="modalPassword" type="password" required value="SenhaForte1!" />
        <p id="modalLoginFeedbackMessage"></p>
        <button type="submit">Entrar</button>
      </form>
    </div>
  </div>
</body>
</html>
`;

describe('client comment composer & reauth prompt seam', () => {
    let dom;
    let cleanupDom;
    let originalFetch;
    let composerModule;
    let reauthModule;

    beforeEach(async () => {
        const env = setupJsdom(COMPOSER_HTML, {
            url: 'http://localhost:3000/artigos/engenharia-de-software/fundamentos-arquitetura'
        });
        dom = env.dom;
        cleanupDom = env.cleanup;
        originalFetch = globalThis.fetch;

        composerModule = await import('../../public/js/article/comment-composer.js');
        reauthModule = await import('../../public/js/article/comment-reauth.js');
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        cleanupDom();
    });

    it('submits a comment and reloads the page on HTTP 201', async () => {
        let reloadCount = 0;
        const calls = [];

        globalThis.fetch = async (url, options) => {
            calls.push({ url, body: JSON.parse(options.body) });
            return createJsonResponse(201, { id: 10 });
        };

        composerModule.initCommentComposer({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            reloadPage: () => {
                reloadCount += 1;
            }
        });

        const textarea = dom.window.document.getElementById('commentTextArea');
        textarea.value = '  Artigo muito claro!  ';

        dom.window.document
            .getElementById('commentForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        assert.equal(calls.length, 1);
        assert.equal(
            calls[0].url,
            '/api/articles/engenharia-de-software/fundamentos-arquitetura/comments'
        );
        assert.deepEqual(calls[0].body, { commentContent: 'Artigo muito claro!' });
        assert.equal(reloadCount, 1);
    });

    it('opens reauth modal on 401, authenticates via login, retries comment POST, and reloads', async () => {
        let reloadCount = 0;
        let commentAttempts = 0;
        const endpoints = [];

        globalThis.fetch = async (url) => {
            endpoints.push(url);
            if (url.endsWith('/comments')) {
                commentAttempts += 1;
                if (commentAttempts === 1) {
                    return createJsonResponse(401, { messagePt: 'Sessão expirada.' });
                }
                return createJsonResponse(201, { id: 11 });
            }
            if (url === '/api/auth/login') {
                return createJsonResponse(200, { authenticated: true });
            }
            return createJsonResponse(404, {});
        };

        const reauth = reauthModule.initReauthModal();
        composerModule.initCommentComposer({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            requestReauthentication: reauth.requestReauthentication,
            reloadPage: () => {
                reloadCount += 1;
            }
        });

        const textarea = dom.window.document.getElementById('commentTextArea');
        textarea.value = 'Comentário após sessão expirada';

        dom.window.document
            .getElementById('commentForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        const modalEl = dom.window.document.getElementById('reauthModal');
        assert.equal(modalEl.classList.contains('is-open'), true);
        assert.equal(textarea.value, 'Comentário após sessão expirada');

        dom.window.document
            .getElementById('reauthModalForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        assert.deepEqual(endpoints, [
            '/api/articles/engenharia-de-software/fundamentos-arquitetura/comments',
            '/api/auth/login',
            '/api/articles/engenharia-de-software/fundamentos-arquitetura/comments'
        ]);
        assert.equal(modalEl.classList.contains('is-open'), false);
        assert.equal(reloadCount, 1);
    });

    it('cancelling reauth modal preserves textarea draft, skips retry, and re-enables submit button', async () => {
        let commentAttempts = 0;

        globalThis.fetch = async (url) => {
            if (url.endsWith('/comments')) {
                commentAttempts += 1;
                return createJsonResponse(401, { messagePt: 'Sessão expirada.' });
            }
            return createJsonResponse(404, {});
        };

        const reauth = reauthModule.initReauthModal();
        composerModule.initCommentComposer({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            requestReauthentication: reauth.requestReauthentication
        });

        const textarea = dom.window.document.getElementById('commentTextArea');
        const submitBtn = dom.window.document.getElementById('commentSubmitBtn');
        textarea.value = 'Rascunho preservado';

        dom.window.document
            .getElementById('commentForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        dom.window.document.getElementById('reauthCloseBtn').click();
        await flushAsync();

        assert.equal(commentAttempts, 1);
        assert.equal(textarea.value, 'Rascunho preservado');
        assert.equal(submitBtn.disabled, false);
    });

    it('applies limit-reached UI removal cleanly when post-reauth retry returns 429 COMMENT_LIMIT_REACHED', async () => {
        let commentAttempts = 0;

        globalThis.fetch = async (url) => {
            if (url.endsWith('/comments')) {
                commentAttempts += 1;
                if (commentAttempts === 1) {
                    return createJsonResponse(401, { messagePt: 'Sessão expirada.' });
                }
                return createJsonResponse(429, {
                    code: 'COMMENT_LIMIT_REACHED',
                    messagePt: 'Você atingiu o limite máximo de 3 comentários neste artigo.'
                });
            }
            if (url === '/api/auth/login') {
                return createJsonResponse(200, { authenticated: true });
            }
            return createJsonResponse(404, {});
        };

        const reauth = reauthModule.initReauthModal();
        composerModule.initCommentComposer({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            requestReauthentication: reauth.requestReauthentication
        });

        dom.window.document.getElementById('commentTextArea').value = 'Quarto comentário';
        dom.window.document
            .getElementById('commentForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        dom.window.document
            .getElementById('reauthModalForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        const form = dom.window.document.getElementById('commentForm');
        const feedback = dom.window.document.getElementById('commentFeedbackMessage');
        assert.equal(form.querySelector('.comment-composer'), null);
        assert.equal(form.dataset.limitReached, 'true');
        assert.equal(feedback.classList.contains('comment-feedback-warning'), true);
        assert.equal(feedback.getAttribute('role'), 'status');
        assert.match(feedback.textContent, /limite máximo de 3 comentários/i);
    });

    it('keeps reauth modal open with feedback when login credentials fail', async () => {
        let commentAttempts = 0;

        globalThis.fetch = async (url) => {
            if (url.endsWith('/comments')) {
                commentAttempts += 1;
                return createJsonResponse(401, { messagePt: 'Sessão expirada.' });
            }
            if (url === '/api/auth/login') {
                return createJsonResponse(401, { messagePt: 'E-mail e/ou senha inválidos.' });
            }
            return createJsonResponse(404, {});
        };

        const reauth = reauthModule.initReauthModal();
        composerModule.initCommentComposer({
            articleApiBase: '/api/articles/engenharia-de-software/fundamentos-arquitetura',
            requestReauthentication: reauth.requestReauthentication
        });

        dom.window.document.getElementById('commentTextArea').value = 'Meu comentário';
        dom.window.document
            .getElementById('commentForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        dom.window.document
            .getElementById('reauthModalForm')
            .dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        await flushAsync();

        const modalEl = dom.window.document.getElementById('reauthModal');
        const modalFeedback = dom.window.document.getElementById('modalLoginFeedbackMessage');
        assert.equal(modalEl.classList.contains('is-open'), true);
        assert.equal(modalFeedback.textContent, 'E-mail e/ou senha inválidos.');
        assert.equal(commentAttempts, 1);

        // Cleanly close modal so pending promise settles
        dom.window.document.getElementById('reauthCloseBtn').click();
        await flushAsync();
    });
});
