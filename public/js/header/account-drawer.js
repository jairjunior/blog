/**
 * @fileoverview Left slide-over reader activity drawer controller
 * (`#accountActivityDrawer`).
 * Loads paginated Saved Articles, My Reactions (with positive/all/emoji filters),
 * and My Comments from `/api/account/*`, supports direct item removal with
 * inline comment delete confirmation, and synchronizes open article page state.
 */

import { getJson, putJson, deleteJson, getFriendlyErrorMessage } from '../core/http.js';
import { formatLocalDateTimePt } from '../core/formatters.js';
import { createModalController } from '../ui/modal.js';

const TAB_TITLES = {
    saved: 'Artigos salvos',
    reactions: 'Minhas reações',
    comments: 'Meus comentários'
};

const EMPTY_MESSAGES = {
    saved: 'Você ainda não salvou nenhum artigo. Clique em "Salvar" no topo de qualquer artigo para montar sua lista de leitura.',
    reactions: 'Nenhum artigo encontrado para este filtro de reação.',
    comments: 'Você ainda não publicou comentários em nenhum artigo.'
};

/**
 * Builds an accessible `<svg><use href="/img/icons.svg#icon-..."></use></svg>`
 * node without using `innerHTML`.
 *
 * @param {string} name - Icon symbol suffix.
 * @param {{ size?: number, fill?: string }} [opts]
 * @returns {SVGSVGElement}
 */
function createSpriteIcon(name, { size = 16, fill = 'none' } = {}) {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', fill);
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const use = document.createElementNS(svgNs, 'use');
    use.setAttribute('href', `/img/icons.svg#icon-${name}`);
    svg.appendChild(use);
    return svg;
}

/**
 * Returns true when the currently open page is the single-article view matching
 * the given category and article slugs.
 *
 * @param {string} categorySlug - Category slug.
 * @param {string} articleSlug - Article slug.
 * @returns {boolean}
 */
function isViewingArticle(categorySlug, articleSlug) {
    const articleEl = document.querySelector('.single-article');
    return Boolean(
        articleEl &&
        articleEl.dataset.categorySlug === categorySlug &&
        articleEl.dataset.articleSlug === articleSlug
    );
}

/**
 * Synchronizes the currently open article page DOM when the reader removes
 * a bookmark belonging to the visible article from inside the activity drawer.
 */
function syncOpenArticleBookmark(categorySlug, articleSlug) {
    if (!isViewingArticle(categorySlug, articleSlug)) {
        return;
    }

    const saveBtn = document.getElementById('saveArticleBtn');
    if (!saveBtn) return;
    saveBtn.dataset.saved = 'false';
    saveBtn.setAttribute('aria-pressed', 'false');
    saveBtn.setAttribute('aria-label', 'Salvar artigo para ler depois');
    saveBtn.title = 'Salvar artigo';
    saveBtn.classList.remove('is-saved');
    const svg = saveBtn.querySelector('svg');
    if (svg) svg.setAttribute('fill', 'none');
    const labelEl = saveBtn.querySelector('.article-save-label');
    if (labelEl) labelEl.textContent = 'Salvar';
}

/**
 * Synchronizes the open article reaction bar when a reaction is removed from
 * the activity drawer.
 */
function syncOpenArticleReaction(categorySlug, articleSlug, data) {
    if (!isViewingArticle(categorySlug, articleSlug)) {
        return;
    }

    const reactionsBar = document.getElementById('articleReactionsBar');
    if (!reactionsBar) return;

    const counts = data?.counts || {};
    const activeType = data?.userReaction || null;
    reactionsBar.querySelectorAll('.reaction-pill').forEach((pill) => {
        const type = pill.dataset.reactionType;
        const nextCount = typeof counts[type] === 'number' ? counts[type] : 0;
        const isActive = type === activeType;
        pill.classList.toggle('is-active', isActive);
        pill.setAttribute('aria-pressed', String(isActive));
        const countEl = pill.querySelector('.reaction-count');
        if (countEl) countEl.textContent = String(nextCount);
    });

    const total = typeof data?.totalReactions === 'number' ? data.totalReactions : 0;
    const totalEl = document.getElementById('articleTotalReactions');
    const totalLabelEl = document.getElementById('articleTotalReactionsLabel');
    if (totalEl) totalEl.textContent = String(total);
    if (totalLabelEl) totalLabelEl.textContent = total === 1 ? 'reação' : 'reações';
}

/**
 * Removes a deleted comment card from the currently open article page DOM if present.
 */
function syncOpenArticleCommentDeleted(commentId) {
    const item = document.querySelector(
        `.comment-item[data-comment-id="${CSS.escape(String(commentId))}"]`
    );
    if (item) {
        item.remove();
    }
}

/**
 * Initializes the left slide-over reader activity drawer and binds profile
 * dropdown buttons (`[data-account-drawer]`).
 *
 * @param {object} [options] - Coordination hooks.
 * @param {() => void} [options.onBeforeOpen] - Invoked before opening the drawer.
 * @returns {{ isOpen: () => boolean, close: () => void }}
 */
export function initAccountDrawer({ onBeforeOpen = () => {} } = {}) {
    const drawerOverlay = document.getElementById('accountActivityDrawer');
    const closeBtn = document.getElementById('accountDrawerCloseBtn');
    const titleEl = document.getElementById('accountDrawerTitle');
    const filtersEl = document.getElementById('accountDrawerReactionFilters');
    const totalLabelEl = document.getElementById('accountDrawerTotalLabel');
    const limitSelectEl = document.getElementById('accountDrawerLimitSelect');
    const bodyEl = document.getElementById('accountDrawerBody');
    const statusEl = document.getElementById('accountDrawerStatus');
    const listEl = document.getElementById('accountDrawerList');
    const prevBtn = document.getElementById('accountDrawerPrevBtn');
    const nextBtn = document.getElementById('accountDrawerNextBtn');
    const pageInfoEl = document.getElementById('accountDrawerPageInfo');

    const triggerButtons = Array.from(
        document.querySelectorAll('[data-account-drawer]:not([disabled])')
    );

    if (!drawerOverlay || triggerButtons.length === 0) {
        return { isOpen: () => false, close: () => {} };
    }

    const tabButtons = Array.from(drawerOverlay.querySelectorAll('[data-drawer-tab]'));
    const filterButtons = Array.from(drawerOverlay.querySelectorAll('[data-reaction-filter]'));

    const state = {
        tab: 'saved',
        filter: 'positive',
        page: 1,
        limit: Number(limitSelectEl?.value) || 5,
        total: 0,
        totalPages: 1,
        requestSeq: 0
    };

    const modalController = createModalController({
        modalEl: drawerOverlay,
        openClass: 'is-open',
        initialFocusEl: closeBtn,
        returnFocusEl: () => document.getElementById('profileToggleBtn'),
        focusDelayMs: 60,
        onOpen: () => {
            onBeforeOpen();
        }
    });

    const showStatus = (message, { isError = false } = {}) => {
        if (!statusEl) return;
        statusEl.textContent = message;
        statusEl.classList.toggle('is-error', isError);
        statusEl.classList.remove('hidden');
    };

    const hideStatus = () => {
        if (!statusEl) return;
        statusEl.textContent = '';
        statusEl.classList.remove('is-error');
        statusEl.classList.add('hidden');
    };

    const syncHeaderControls = () => {
        if (titleEl) {
            titleEl.textContent = TAB_TITLES[state.tab] || TAB_TITLES.saved;
        }

        tabButtons.forEach((btn) => {
            const isActive = btn.dataset.drawerTab === state.tab;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });

        if (filtersEl) {
            filtersEl.classList.toggle('hidden', state.tab !== 'reactions');
        }

        filterButtons.forEach((btn) => {
            const isActive = btn.dataset.reactionFilter === state.filter;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    };

    const syncPaginationFooter = () => {
        if (totalLabelEl) {
            const unit = state.total === 1 ? 'item' : 'itens';
            totalLabelEl.textContent = `${state.total} ${unit}`;
        }
        if (pageInfoEl) {
            pageInfoEl.textContent = `Página ${state.page} de ${state.totalPages}`;
        }
        if (prevBtn) {
            prevBtn.disabled = state.page <= 1;
        }
        if (nextBtn) {
            nextBtn.disabled = state.page >= state.totalPages;
        }
    };

    /** Builds a Saved Article or Reacted Article card safely via DOM nodes. */
    const buildArticleCard = (item, mode) => {
        const card = document.createElement('article');
        card.className = 'drawer-item-card';

        const top = document.createElement('div');
        top.className = 'drawer-card-top';

        if (item.coverImageUrl) {
            const thumb = document.createElement('img');
            thumb.className = 'drawer-card-thumb';
            thumb.src = item.coverImageUrl;
            thumb.alt = `Capa do artigo ${item.title}`;
            thumb.loading = 'lazy';
            top.appendChild(thumb);
        } else {
            const placeholder = document.createElement('div');
            placeholder.className = 'drawer-card-thumb-placeholder';
            placeholder.setAttribute('aria-hidden', 'true');
            placeholder.textContent = 'oB';
            top.appendChild(placeholder);
        }

        const main = document.createElement('div');
        main.className = 'drawer-card-main';

        const titleLink = document.createElement('a');
        titleLink.className = 'drawer-card-title';
        titleLink.href = item.articleUrl;
        titleLink.textContent = item.title;

        const summary = document.createElement('p');
        summary.className = 'drawer-card-summary';
        summary.textContent = item.summaryExcerpt || '';

        main.append(titleLink, summary);
        top.appendChild(main);

        const footer = document.createElement('div');
        footer.className = 'drawer-card-footer';

        const meta = document.createElement('div');
        meta.className = 'drawer-card-meta';

        if (mode === 'reactions') {
            const badge = document.createElement('span');
            badge.className = 'drawer-reaction-badge';
            badge.textContent = `${item.reactionEmoji} ${item.reactionLabel}`;
            meta.appendChild(badge);
        }

        const dateEl = document.createElement('span');
        const dateIso = mode === 'saved' ? item.savedAtIso : item.reactedAtIso;
        const formattedDate = formatLocalDateTimePt(dateIso);
        dateEl.textContent = formattedDate
            ? mode === 'saved'
                ? `Salvo em ${formattedDate}`
                : formattedDate
            : '';
        meta.appendChild(dateEl);

        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        if (mode === 'saved') {
            actionBtn.className = 'drawer-card-action-btn is-bookmark';
            actionBtn.title = 'Remover dos artigos salvos';
            actionBtn.setAttribute('aria-label', `Remover "${item.title}" dos artigos salvos`);
            actionBtn.appendChild(createSpriteIcon('bookmark', { size: 15, fill: 'currentColor' }));
            actionBtn.addEventListener('click', async () => {
                actionBtn.disabled = true;
                try {
                    const endpoint = `/api/articles/${encodeURIComponent(item.categorySlug)}/${encodeURIComponent(item.slug)}/save`;
                    const { ok, data } = await deleteJson(endpoint);
                    if (ok) {
                        syncOpenArticleBookmark(item.categorySlug, item.slug);
                        await loadCurrentTab();
                    } else {
                        actionBtn.disabled = false;
                        showStatus(
                            data?.messagePt || 'Não foi possível remover o artigo dos salvos.',
                            { isError: true }
                        );
                    }
                } catch (error) {
                    actionBtn.disabled = false;
                    showStatus(
                        getFriendlyErrorMessage(error, 'Erro de conexão ao remover o artigo.'),
                        { isError: true }
                    );
                }
            });
        } else {
            actionBtn.className = 'drawer-card-action-btn';
            actionBtn.title = 'Remover reação';
            actionBtn.setAttribute('aria-label', `Remover reação do artigo "${item.title}"`);
            actionBtn.appendChild(createSpriteIcon('trash', { size: 14 }));
            actionBtn.addEventListener('click', async () => {
                actionBtn.disabled = true;
                try {
                    const endpoint = `/api/articles/${encodeURIComponent(item.categorySlug)}/${encodeURIComponent(item.slug)}/reaction`;
                    const { ok, data } = await putJson(endpoint, {
                        reactionType: item.reactionType
                    });
                    if (ok) {
                        syncOpenArticleReaction(item.categorySlug, item.slug, data);
                        await loadCurrentTab();
                    } else {
                        actionBtn.disabled = false;
                        showStatus(data?.messagePt || 'Não foi possível remover a reação.', {
                            isError: true
                        });
                    }
                } catch (error) {
                    actionBtn.disabled = false;
                    showStatus(
                        getFriendlyErrorMessage(error, 'Erro de conexão ao remover a reação.'),
                        { isError: true }
                    );
                }
            });
        }

        footer.append(meta, actionBtn);
        card.append(top, footer);
        return card;
    };

    /** Builds a My Comments card with inline delete confirmation. */
    const buildCommentCard = (item) => {
        const card = document.createElement('article');
        card.className = 'drawer-item-card';

        const titleLink = document.createElement('a');
        titleLink.className = 'drawer-card-title';
        titleLink.href = item.articleUrl;
        titleLink.textContent = item.articleTitle;

        const excerpt = document.createElement('p');
        excerpt.className = 'drawer-comment-excerpt';
        excerpt.textContent = item.excerpt;

        const footer = document.createElement('div');
        footer.className = 'drawer-card-footer';

        const meta = document.createElement('div');
        meta.className = 'drawer-card-meta';

        const dateEl = document.createElement('span');
        dateEl.textContent = formatLocalDateTimePt(item.createdAtIso) || '';
        meta.appendChild(dateEl);

        if (item.isEdited) {
            const editedPill = document.createElement('span');
            editedPill.className = 'drawer-edited-pill';
            editedPill.textContent = 'Editado';
            meta.appendChild(editedPill);
        }

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'drawer-card-action-btn';
        deleteBtn.title = 'Excluir comentário';
        deleteBtn.setAttribute('aria-label', `Excluir comentário no artigo "${item.articleTitle}"`);
        deleteBtn.appendChild(createSpriteIcon('trash', { size: 14 }));

        footer.append(meta, deleteBtn);

        // Accessible inline confirmation bar inside the card (avoids modal-over-drawer stacking)
        const confirmBar = document.createElement('div');
        confirmBar.className = 'drawer-inline-confirm hidden';
        confirmBar.setAttribute('role', 'alert');

        const confirmText = document.createElement('span');
        confirmText.textContent = 'Excluir permanentemente?';

        const confirmActions = document.createElement('div');
        confirmActions.className = 'drawer-inline-confirm-actions';

        const cancelConfirmBtn = document.createElement('button');
        cancelConfirmBtn.type = 'button';
        cancelConfirmBtn.className = 'drawer-inline-cancel-btn';
        cancelConfirmBtn.textContent = 'Cancelar';

        const doDeleteBtn = document.createElement('button');
        doDeleteBtn.type = 'button';
        doDeleteBtn.className = 'drawer-inline-delete-btn';
        doDeleteBtn.textContent = 'Excluir';

        confirmActions.append(cancelConfirmBtn, doDeleteBtn);
        confirmBar.append(confirmText, confirmActions);

        deleteBtn.addEventListener('click', () => {
            footer.classList.add('hidden');
            confirmBar.classList.remove('hidden');
            cancelConfirmBtn.focus();
        });

        cancelConfirmBtn.addEventListener('click', () => {
            confirmBar.classList.add('hidden');
            footer.classList.remove('hidden');
            deleteBtn.focus();
        });

        doDeleteBtn.addEventListener('click', async () => {
            doDeleteBtn.disabled = true;
            cancelConfirmBtn.disabled = true;
            doDeleteBtn.textContent = 'Excluindo...';

            try {
                const { ok, data } = await deleteJson(`/api/comments/${item.id}`);
                if (ok) {
                    syncOpenArticleCommentDeleted(item.id);
                    await loadCurrentTab();
                } else {
                    doDeleteBtn.disabled = false;
                    cancelConfirmBtn.disabled = false;
                    doDeleteBtn.textContent = 'Excluir';
                    showStatus(data?.messagePt || 'Não foi possível excluir o comentário.', {
                        isError: true
                    });
                }
            } catch (error) {
                doDeleteBtn.disabled = false;
                cancelConfirmBtn.disabled = false;
                doDeleteBtn.textContent = 'Excluir';
                showStatus(
                    getFriendlyErrorMessage(error, 'Erro de conexão ao excluir o comentário.'),
                    { isError: true }
                );
            }
        });

        card.append(titleLink, excerpt, footer, confirmBar);
        return card;
    };

    /** Fetches the active tab's paginated dataset from `/api/account/*`. */
    const loadCurrentTab = async () => {
        const currentSeq = (state.requestSeq += 1);
        syncHeaderControls();

        if (listEl) listEl.textContent = '';
        showStatus('Carregando...');

        const params = new URLSearchParams({
            page: String(state.page),
            limit: String(state.limit)
        });

        let endpoint = '/api/account/saved-articles';
        if (state.tab === 'reactions') {
            endpoint = '/api/account/reactions';
            params.set('filter', state.filter);
        } else if (state.tab === 'comments') {
            endpoint = '/api/account/comments';
        }

        try {
            const { ok, data } = await getJson(`${endpoint}?${params.toString()}`);
            if (currentSeq !== state.requestSeq) return;

            if (!ok) {
                showStatus(data.messagePt || 'Não foi possível carregar sua lista.', {
                    isError: true
                });
                return;
            }

            const pagination = data.pagination || { page: 1, total: 0, totalPages: 1 };
            state.total = Number(pagination.total) || 0;
            state.totalPages = Math.max(1, Number(pagination.totalPages) || 1);

            // If user deleted the last item on page > 1, step back cleanly and reload
            if (state.page > state.totalPages && state.total > 0) {
                state.page = state.totalPages;
                await loadCurrentTab();
                return;
            }

            syncPaginationFooter();

            const items = Array.isArray(data.items) ? data.items : [];
            if (items.length === 0) {
                showStatus(EMPTY_MESSAGES[state.tab] || 'Nenhum item encontrado.');
                return;
            }

            hideStatus();
            const fragment = document.createDocumentFragment();
            items.forEach((item) => {
                if (state.tab === 'comments') {
                    fragment.appendChild(buildCommentCard(item));
                } else {
                    fragment.appendChild(buildArticleCard(item, state.tab));
                }
            });
            listEl?.appendChild(fragment);

            if (bodyEl) bodyEl.scrollTop = 0;
        } catch (error) {
            if (currentSeq !== state.requestSeq) return;
            showStatus(
                getFriendlyErrorMessage(error, 'Erro de conexão ao carregar suas atividades.'),
                { isError: true }
            );
        }
    };

    // Bind dropdown trigger buttons
    triggerButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetTab = btn.dataset.accountDrawer || 'saved';
            state.tab = targetTab;
            state.page = 1;
            modalController.open(btn);
            loadCurrentTab();
        });
    });

    closeBtn?.addEventListener('click', () => {
        modalController.close({ restoreFocus: true });
    });

    tabButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextTab = btn.dataset.drawerTab;
            if (!nextTab || nextTab === state.tab) return;
            state.tab = nextTab;
            state.page = 1;
            loadCurrentTab();
        });
    });

    filterButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextFilter = btn.dataset.reactionFilter;
            if (!nextFilter || nextFilter === state.filter) return;
            state.filter = nextFilter;
            state.page = 1;
            loadCurrentTab();
        });
    });

    limitSelectEl?.addEventListener('change', () => {
        const nextLimit = Number(limitSelectEl.value);
        if ([5, 10, 20].includes(nextLimit)) {
            state.limit = nextLimit;
            state.page = 1;
            loadCurrentTab();
        }
    });

    prevBtn?.addEventListener('click', () => {
        if (state.page > 1) {
            state.page -= 1;
            loadCurrentTab();
        }
    });

    nextBtn?.addEventListener('click', () => {
        if (state.page < state.totalPages) {
            state.page += 1;
            loadCurrentTab();
        }
    });

    return {
        isOpen: () => modalController.isOpen(),
        close: () => modalController.close({ restoreFocus: false })
    };
}
