/**
 * @fileoverview Article engagement interactions: bookmarking (save/unsave)
 * and the 7-reaction bar, with XSS-safe authentication prompts for guests
 * and unverified users.
 */

import { putJson, deleteJson, getFriendlyErrorMessage } from '../core/http.js';
import { ARTICLE_EVENTS, matchesArticleSlugs } from '../core/article-events.js';

/**
 * Renders a safe inline prompt with an internal navigation link when a guest
 * or unverified user attempts to save or react to an article (zero `innerHTML`).
 *
 * @param {HTMLElement} targetEl - Feedback paragraph element.
 * @param {string} authState - `'guest'` or `'unverified'`.
 * @param {string} loginUrl - Safe relative login URL with `redirectTo`.
 * @param {string} actionLabel - PT-BR verb phrase (e.g., `'salvar este artigo'`).
 */
function renderAuthActionPrompt(targetEl, authState, loginUrl, actionLabel) {
    targetEl.textContent = '';
    targetEl.classList.remove('is-success');
    targetEl.classList.add('is-error');

    const link = document.createElement('a');
    if (authState === 'unverified') {
        link.href = '/informacoes-para-verificar-conta';
        link.textContent = 'verifique seu e-mail';
        targetEl.append('Confirme sua conta (', link, `) para ${actionLabel}.`);
    } else {
        link.href = loginUrl || '/login';
        link.textContent = 'Faça login';
        targetEl.append(link, ` para ${actionLabel}.`);
    }
}

/**
 * Applies the canonical saved/unsaved visual and ARIA state to the article
 * bookmark button. Serves as the single DOM writer for `#saveArticleBtn`.
 *
 * @param {HTMLButtonElement | null} saveBtn - Bookmark button element.
 * @param {boolean} isSaved - Whether the article is currently saved.
 */
export function applyBookmarkState(saveBtn, isSaved) {
    if (!saveBtn) return;

    const nextSaved = Boolean(isSaved);
    saveBtn.dataset.saved = nextSaved ? 'true' : 'false';
    saveBtn.setAttribute('aria-pressed', nextSaved ? 'true' : 'false');
    saveBtn.setAttribute(
        'aria-label',
        nextSaved ? 'Remover artigo dos salvos' : 'Salvar artigo para ler depois'
    );
    saveBtn.title = nextSaved ? 'Artigo salvo' : 'Salvar artigo';
    saveBtn.classList.toggle('is-saved', nextSaved);

    const svg = saveBtn.querySelector('svg');
    if (svg) svg.setAttribute('fill', nextSaved ? 'currentColor' : 'none');

    const labelEl = saveBtn.querySelector('.article-save-label');
    if (labelEl) labelEl.textContent = nextSaved ? 'Salvo' : 'Salvar';
}

/**
 * Applies the canonical reaction counts, active pill state, accessible labels,
 * and total counter to the 7-reaction bar. Serves as the single DOM writer for
 * `#articleReactionsBar`.
 *
 * @param {object} elements - Reaction bar DOM elements.
 * @param {HTMLElement | null} elements.reactionsBar - Container holding `.reaction-pill` buttons.
 * @param {HTMLElement | null} [elements.totalEl] - Numeric total reactions element.
 * @param {HTMLElement | null} [elements.totalLabelEl] - Singular/plural label element.
 * @param {object} payload - Server reaction state payload.
 * @param {Record<string, number>} [payload.counts] - Per-reaction count map.
 * @param {string | null} [payload.userReaction] - Active reaction type or `null`.
 * @param {number} [payload.totalReactions] - Aggregate reaction count.
 */
export function applyReactionBarState(
    { reactionsBar, totalEl = null, totalLabelEl = null },
    { counts = {}, userReaction = null, totalReactions = 0 } = {}
) {
    if (!reactionsBar) return;

    const reactionButtons = Array.from(reactionsBar.querySelectorAll('.reaction-pill'));
    const activeType = userReaction || null;

    reactionButtons.forEach((pill) => {
        const type = pill.dataset.reactionType;
        const nextCount = typeof counts[type] === 'number' ? counts[type] : 0;
        const isActive = type === activeType;

        pill.classList.toggle('is-active', isActive);
        pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');

        const countEl = pill.querySelector('.reaction-count');
        if (countEl) countEl.textContent = String(nextCount);

        const labelText = pill.querySelector('.reaction-label')?.textContent || type;
        pill.setAttribute('aria-label', `${labelText} (${nextCount})`);
    });

    const total = typeof totalReactions === 'number' ? totalReactions : 0;
    if (totalEl) totalEl.textContent = String(total);
    if (totalLabelEl) totalLabelEl.textContent = total === 1 ? 'reação' : 'reações';
}

/**
 * Initializes the top Save Article bookmark button (`PUT` / `DELETE /api/articles/:cat/:slug/save`)
 * and subscribes to drawer bookmark sync events for the active article.
 *
 * @param {object} context - Resolved article context from `.single-article`.
 * @param {string} [context.categorySlug] - Active article category slug.
 * @param {string} [context.articleSlug] - Active article slug.
 * @param {string} context.articleApiBase - Base API URL for the current article.
 * @param {string} context.authState - `'guest'`, `'unverified'`, or `'verified'`.
 * @param {string} context.loginUrl - Safe relative login URL with `redirectTo`.
 */
export function initArticleSaveButton({
    categorySlug = '',
    articleSlug = '',
    articleApiBase,
    authState,
    loginUrl
}) {
    const saveBtn = document.getElementById('saveArticleBtn');
    const feedbackEl = document.getElementById('articleSaveFeedback');
    if (!saveBtn || !feedbackEl) return;

    document.addEventListener(ARTICLE_EVENTS.BOOKMARK_CHANGED, (event) => {
        if (!matchesArticleSlugs(event.detail, categorySlug, articleSlug)) return;
        applyBookmarkState(saveBtn, event.detail.saved);
        feedbackEl.textContent = '';
        feedbackEl.classList.remove('is-error', 'is-success');
    });

    let isSubmitting = false;

    saveBtn.addEventListener('click', async () => {
        if (isSubmitting) return;

        if (authState !== 'verified') {
            renderAuthActionPrompt(feedbackEl, authState, loginUrl, 'salvar este artigo');
            return;
        }

        const currentlySaved = saveBtn.dataset.saved === 'true';
        const endpoint = `${articleApiBase}/save`;

        isSubmitting = true;
        saveBtn.disabled = true;
        feedbackEl.textContent = '';
        feedbackEl.classList.remove('is-error', 'is-success');

        try {
            const { ok, data } = currentlySaved
                ? await deleteJson(endpoint)
                : await putJson(endpoint);

            if (!ok) {
                feedbackEl.classList.add('is-error');
                feedbackEl.textContent =
                    data.messagePt || 'Não foi possível atualizar seus artigos salvos.';
                return;
            }

            const nextSaved = Boolean(data.saved);
            applyBookmarkState(saveBtn, nextSaved);

            feedbackEl.classList.add('is-success');
            feedbackEl.textContent = nextSaved
                ? 'Artigo salvo na sua lista.'
                : 'Artigo removido dos seus salvos.';
        } catch (error) {
            feedbackEl.classList.add('is-error');
            feedbackEl.textContent = getFriendlyErrorMessage(
                error,
                'Erro de conexão ao salvar o artigo. Tente novamente.'
            );
        } finally {
            isSubmitting = false;
            saveBtn.disabled = false;
        }
    });
}

/**
 * Initializes the highlighted 7-reaction bar at the bottom of the article
 * (`PUT /api/articles/:cat/:slug/reaction`) and subscribes to drawer reaction
 * sync events for the active article.
 *
 * @param {object} context - Resolved article context from `.single-article`.
 * @param {string} [context.categorySlug] - Active article category slug.
 * @param {string} [context.articleSlug] - Active article slug.
 * @param {string} context.articleApiBase - Base API URL for the current article.
 * @param {string} context.authState - `'guest'`, `'unverified'`, or `'verified'`.
 * @param {string} context.loginUrl - Safe relative login URL with `redirectTo`.
 */
export function initArticleReactions({
    categorySlug = '',
    articleSlug = '',
    articleApiBase,
    authState,
    loginUrl
}) {
    const reactionsBar = document.getElementById('articleReactionsBar');
    const feedbackEl = document.getElementById('articleReactionsFeedback');
    const totalEl = document.getElementById('articleTotalReactions');
    const totalLabelEl = document.getElementById('articleTotalReactionsLabel');
    if (!reactionsBar || !feedbackEl) return;

    document.addEventListener(ARTICLE_EVENTS.REACTION_CHANGED, (event) => {
        if (!matchesArticleSlugs(event.detail, categorySlug, articleSlug)) return;
        applyReactionBarState({ reactionsBar, totalEl, totalLabelEl }, event.detail);
        feedbackEl.textContent = '';
        feedbackEl.classList.remove('is-error', 'is-success');
    });

    const reactionButtons = Array.from(reactionsBar.querySelectorAll('.reaction-pill'));
    let isSubmitting = false;

    reactionsBar.addEventListener('click', async (event) => {
        const btn = event.target.closest('.reaction-pill');
        if (!btn || isSubmitting) return;

        if (authState !== 'verified') {
            renderAuthActionPrompt(feedbackEl, authState, loginUrl, 'reagir a este artigo');
            return;
        }

        const reactionType = btn.dataset.reactionType;
        if (!reactionType) return;

        const endpoint = `${articleApiBase}/reaction`;
        isSubmitting = true;
        reactionButtons.forEach((b) => {
            b.disabled = true;
        });
        feedbackEl.textContent = '';
        feedbackEl.classList.remove('is-error', 'is-success');

        try {
            const { ok, data } = await putJson(endpoint, { reactionType });
            if (!ok) {
                feedbackEl.classList.add('is-error');
                feedbackEl.textContent = data.messagePt || 'Não foi possível registrar sua reação.';
                return;
            }

            applyReactionBarState({ reactionsBar, totalEl, totalLabelEl }, data);

            feedbackEl.classList.add('is-success');
            feedbackEl.textContent =
                data.action === 'removed'
                    ? 'Sua reação foi removida.'
                    : 'Reação registrada! Obrigado pelo feedback.';
        } catch (error) {
            feedbackEl.classList.add('is-error');
            feedbackEl.textContent = getFriendlyErrorMessage(
                error,
                'Erro de conexão ao registrar reação. Tente novamente.'
            );
        } finally {
            isSubmitting = false;
            reactionButtons.forEach((b) => {
                b.disabled = false;
            });
        }
    });
}
