/**
 * @fileoverview Article reading page and comment submission controller.
 * Manages comment submission, rate-limit cooldown countdown (HTTP 429),
 * session-expired reauthentication modal (HTTP 401) preserving comment drafts,
 * and accessible focus management.
 */

import { postJson, patchJson, putJson, deleteJson, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail } from './core/validators.js';
import { setButtonLoading, restoreButton } from './ui/feedback.js';
import { createModalController } from './ui/modal.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';

/* ==========================================================================
 * Curated Comment Emoji Palette (Native Lightweight Popover)
 * ========================================================================== */

const COMMENT_EMOJIS = [
    '👍',
    '👏',
    '🔥',
    '🚀',
    '💡',
    '❤️',
    '😄',
    '😊',
    '🤔',
    '😅',
    '🤯',
    '👀',
    '🙌',
    '🎉',
    '💪',
    '🤝',
    '🙏',
    '😎',
    '💻',
    '🐛',
    '🔧',
    '⚙️',
    '🔐',
    '🛡️',
    '📚',
    '⚡',
    '✅',
    '❌',
    '⚠️',
    '📌',
    '🧠',
    '🧪',
    '📝',
    '🎯',
    '☕',
    '🌟'
];

/**
 * Initializes the lightweight native emoji picker popover bound to a textarea.
 * Inserts chosen emojis at the exact cursor/selection position while respecting
 * `maxLength` and providing accessible Escape / outside-click dismissal.
 * Returns a `destroy()` cleanup function for dynamically mounted editors.
 *
 * @param {object} config - Picker DOM references.
 * @param {HTMLButtonElement | null} config.buttonEl - Toggle button element.
 * @param {HTMLElement | null} config.popoverEl - Popover dialog container.
 * @param {HTMLTextAreaElement | null} config.textareaEl - Target comment textarea.
 * @returns {() => void} Cleanup callback removing global document listeners.
 */
function initEmojiPicker({ buttonEl, popoverEl, textareaEl }) {
    if (!buttonEl || !popoverEl || !textareaEl) return () => {};

    const fragment = document.createDocumentFragment();
    COMMENT_EMOJIS.forEach((emoji) => {
        const optionBtn = document.createElement('button');
        optionBtn.type = 'button';
        optionBtn.className = 'emoji-option';
        optionBtn.textContent = emoji;
        optionBtn.setAttribute('aria-label', `Inserir emoji ${emoji}`);

        optionBtn.addEventListener('click', () => {
            const start = textareaEl.selectionStart ?? textareaEl.value.length;
            const end = textareaEl.selectionEnd ?? textareaEl.value.length;
            const currentValue = textareaEl.value;
            const maxLen = textareaEl.maxLength > 0 ? textareaEl.maxLength : Infinity;

            const nextValue = currentValue.slice(0, start) + emoji + currentValue.slice(end);
            if (nextValue.length <= maxLen) {
                textareaEl.value = nextValue;
                const nextCaret = start + emoji.length;
                textareaEl.setSelectionRange(nextCaret, nextCaret);
                textareaEl.dispatchEvent(new Event('input', { bubbles: true }));
            }

            closePopover(false);
            textareaEl.focus();
        });

        fragment.appendChild(optionBtn);
    });
    popoverEl.appendChild(fragment);

    const openPopover = () => {
        popoverEl.classList.remove('hidden');
        popoverEl.setAttribute('aria-hidden', 'false');
        buttonEl.setAttribute('aria-expanded', 'true');
    };

    const closePopover = (restoreButtonFocus = false) => {
        if (popoverEl.classList.contains('hidden')) return;
        popoverEl.classList.add('hidden');
        popoverEl.setAttribute('aria-hidden', 'true');
        buttonEl.setAttribute('aria-expanded', 'false');
        if (restoreButtonFocus) {
            buttonEl.focus();
        }
    };

    const handleButtonClick = (event) => {
        event.stopPropagation();
        if (popoverEl.classList.contains('hidden')) {
            openPopover();
        } else {
            closePopover(false);
        }
    };

    const handleOutsideClick = (event) => {
        if (
            !popoverEl.classList.contains('hidden') &&
            !popoverEl.contains(event.target) &&
            !buttonEl.contains(event.target)
        ) {
            closePopover(false);
        }
    };

    const handleKeydown = (event) => {
        if (event.key === 'Escape' && !popoverEl.classList.contains('hidden')) {
            event.stopPropagation();
            closePopover(true);
        }
    };

    buttonEl.addEventListener('click', handleButtonClick);
    document.addEventListener('click', handleOutsideClick);
    document.addEventListener('keydown', handleKeydown);

    return () => {
        buttonEl.removeEventListener('click', handleButtonClick);
        document.removeEventListener('click', handleOutsideClick);
        document.removeEventListener('keydown', handleKeydown);
    };
}

/**
 * Builds the smiley SVG icon used inside emoji picker toggle buttons.
 *
 * @returns {SVGSVGElement} Accessible decorative SVG icon.
 */
function createEmojiIconSvg() {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const circle = document.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');

    const smile = document.createElementNS(svgNs, 'path');
    smile.setAttribute('d', 'M8 14s1.5 2 4 2 4-2 4-2');

    const leftEye = document.createElementNS(svgNs, 'line');
    leftEye.setAttribute('x1', '9');
    leftEye.setAttribute('y1', '9');
    leftEye.setAttribute('x2', '9.01');
    leftEye.setAttribute('y2', '9');

    const rightEye = document.createElementNS(svgNs, 'line');
    rightEye.setAttribute('x1', '15');
    rightEye.setAttribute('y1', '9');
    rightEye.setAttribute('x2', '15.01');
    rightEye.setAttribute('y2', '9');

    svg.append(circle, smile, leftEye, rightEye);
    return svg;
}

/**
 * Formats all rendered `<time class="comment-date" datetime="...">` elements
 * into the viewer's local browser timezone (`DD/MM/YYYY às HH:mm`) with a full
 * localized PT-BR date tooltip.
 */
function formatLocalCommentDates() {
    const timeElements = document.querySelectorAll('time.comment-date[datetime]');
    if (timeElements.length === 0) return;

    const pad = (num) => String(num).padStart(2, '0');

    timeElements.forEach((timeEl) => {
        const isoValue = timeEl.getAttribute('datetime');
        if (!isoValue) return;

        const date = new Date(isoValue);
        if (Number.isNaN(date.getTime())) return;

        const day = pad(date.getDate());
        const month = pad(date.getMonth() + 1);
        const year = date.getFullYear();
        const hours = pad(date.getHours());
        const minutes = pad(date.getMinutes());

        timeEl.textContent = `${day}/${month}/${year} às ${hours}:${minutes}`;

        const fullDate = date.toLocaleDateString('pt-BR', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
        timeEl.setAttribute('title', `${fullDate} às ${hours}:${minutes}`);
    });

    // Also localize "Editado" tooltip bubbles to the viewer's timezone (mobile & desktop)
    const editedTooltips = document.querySelectorAll('.comment-edited-tooltip[data-edited-iso]');
    editedTooltips.forEach((tooltipEl) => {
        const isoValue = tooltipEl.getAttribute('data-edited-iso');
        if (!isoValue) return;

        const date = new Date(isoValue);
        if (Number.isNaN(date.getTime())) return;

        const day = pad(date.getDate());
        const month = pad(date.getMonth() + 1);
        const year = date.getFullYear();
        const hours = pad(date.getHours());
        const minutes = pad(date.getMinutes());

        tooltipEl.textContent = `Editado em ${day}/${month}/${year} às ${hours}:${minutes}`;
    });
}

/**
 * Enables tap-to-toggle support on `.comment-edited-badge` buttons so mobile
 * touch users can inspect the exact edit date/time without needing mouse hover.
 */
function initEditedBadgeTooltips() {
    const wrappers = Array.from(document.querySelectorAll('.comment-edited-wrapper'));
    if (wrappers.length === 0) return;

    const closeAll = (exceptWrapper = null) => {
        wrappers.forEach((wrapper) => {
            if (wrapper === exceptWrapper) return;
            wrapper.classList.remove('is-tooltip-open');
            const badgeBtn = wrapper.querySelector('.comment-edited-badge');
            if (badgeBtn) badgeBtn.setAttribute('aria-expanded', 'false');
        });
    };

    wrappers.forEach((wrapper) => {
        const badgeBtn = wrapper.querySelector('.comment-edited-badge');
        if (!badgeBtn) return;

        badgeBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            const willOpen = !wrapper.classList.contains('is-tooltip-open');
            closeAll(wrapper);
            wrapper.classList.toggle('is-tooltip-open', willOpen);
            badgeBtn.setAttribute('aria-expanded', String(willOpen));
        });
    });

    document.addEventListener('click', (event) => {
        if (!event.target.closest('.comment-edited-wrapper')) {
            closeAll();
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeAll();
        }
    });
}

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

/**
 * Builds a clean, collision-free anchor slug from heading text for the
 * Table of Contents (`id` attribute).
 *
 * @param {string} rawText - Heading text content.
 * @param {Set<string>} usedIds - Already allocated heading IDs.
 * @param {number} index - Fallback numeric suffix.
 * @returns {string} Unique heading anchor ID.
 */
function buildUniqueHeadingId(rawText, usedIds, index) {
    const base =
        String(rawText || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .slice(0, 60) || `secao-${index + 1}`;

    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }
    usedIds.add(candidate);
    return candidate;
}

/**
 * Generates the dynamic Table of Contents from `.article-body h2, h3` headings
 * and attaches an `IntersectionObserver` scrollspy highlighting the section
 * currently in view. Stays hidden when the article has fewer than 2 headings.
 */
function initArticleToc() {
    const articleBody = document.querySelector('.article-body');
    const tocContainer = document.getElementById('articleToc');
    const tocList = document.getElementById('articleTocList');
    if (!articleBody || !tocContainer || !tocList) return;

    const headings = Array.from(articleBody.querySelectorAll('h2, h3')).filter(
        (el) => el.textContent && el.textContent.trim().length > 0
    );

    if (headings.length < 2) {
        tocContainer.classList.add('hidden');
        return;
    }

    const usedIds = new Set();
    const linkById = new Map();
    const fragment = document.createDocumentFragment();

    headings.forEach((heading, index) => {
        if (!heading.id) {
            heading.id = buildUniqueHeadingId(heading.textContent, usedIds, index);
        } else {
            usedIds.add(heading.id);
        }

        const item = document.createElement('li');
        item.className = `article-toc-item article-toc-item--${heading.tagName.toLowerCase()}`;

        const link = document.createElement('a');
        link.className = 'article-toc-link';
        link.href = `#${heading.id}`;
        link.textContent = heading.textContent.trim();

        item.appendChild(link);
        fragment.appendChild(item);
        linkById.set(heading.id, link);
    });

    tocList.textContent = '';
    tocList.appendChild(fragment);
    tocContainer.classList.remove('hidden');

    // Collapse TOC by default on narrow viewports so reading starts immediately
    const tocDetails = tocContainer.querySelector('.article-toc-details');
    if (tocDetails && window.matchMedia('(max-width: 1179px)').matches) {
        tocDetails.open = false;
    }

    const setActiveHeading = (activeId) => {
        linkById.forEach((linkEl, id) => {
            const isMatch = id === activeId;
            linkEl.classList.toggle('is-active', isMatch);
            if (isMatch) {
                linkEl.setAttribute('aria-current', 'location');
            } else {
                linkEl.removeAttribute('aria-current');
            }
        });
    };

    setActiveHeading(headings[0].id);

    if (typeof window.IntersectionObserver === 'function') {
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible.length > 0) {
                    setActiveHeading(visible[0].target.id);
                }
            },
            { rootMargin: '-96px 0px -65% 0px', threshold: 0 }
        );

        headings.forEach((heading) => observer.observe(heading));
    }
}

/**
 * Renders a safe inline prompt with an internal navigation link when a guest
 * or unverified user attempts to save or react to an article (zero `innerHTML`).
 *
 * @param {HTMLElement} targetEl - Feedback paragraph element.
 * @param {string} authState - `'guest'` or `'unverified'`.
 * @param {string} loginUrl - Safe relative login URL with `redirectTo`.
 * @param {string} actionLabel - PT-BR verb phrase (e.g., `'salvar artigos'`).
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
 * Initializes the top Save Article bookmark button (`PUT` / `DELETE /api/articles/:cat/:slug/save`).
 */
function initArticleSaveButton() {
    const articleEl = document.querySelector('.single-article');
    const saveBtn = document.getElementById('saveArticleBtn');
    const feedbackEl = document.getElementById('articleSaveFeedback');
    if (!articleEl || !saveBtn || !feedbackEl) return;

    const categorySlug = articleEl.dataset.categorySlug;
    const articleSlug = articleEl.dataset.articleSlug;
    const authState = articleEl.dataset.authState || 'guest';
    const loginUrl = articleEl.dataset.loginUrl || '/login';

    let isSubmitting = false;

    saveBtn.addEventListener('click', async () => {
        if (isSubmitting) return;

        if (authState !== 'verified') {
            renderAuthActionPrompt(feedbackEl, authState, loginUrl, 'salvar este artigo');
            return;
        }

        const currentlySaved = saveBtn.dataset.saved === 'true';
        const endpoint = `/api/articles/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}/save`;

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
 * (`PUT /api/articles/:cat/:slug/reaction`).
 */
function initArticleReactions() {
    const articleEl = document.querySelector('.single-article');
    const reactionsBar = document.getElementById('articleReactionsBar');
    const feedbackEl = document.getElementById('articleReactionsFeedback');
    const totalEl = document.getElementById('articleTotalReactions');
    const totalLabelEl = document.getElementById('articleTotalReactionsLabel');
    if (!articleEl || !reactionsBar || !feedbackEl) return;

    const categorySlug = articleEl.dataset.categorySlug;
    const articleSlug = articleEl.dataset.articleSlug;
    const authState = articleEl.dataset.authState || 'guest';
    const loginUrl = articleEl.dataset.loginUrl || '/login';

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

        const endpoint = `/api/articles/${encodeURIComponent(categorySlug)}/${encodeURIComponent(articleSlug)}/reaction`;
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

            const counts = data.counts || {};
            const activeType = data.userReaction || null;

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

            const total = typeof data.totalReactions === 'number' ? data.totalReactions : 0;
            if (totalEl) totalEl.textContent = String(total);
            if (totalLabelEl) totalLabelEl.textContent = total === 1 ? 'reação' : 'reações';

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

document.addEventListener('DOMContentLoaded', () => {
    formatLocalCommentDates();
    initArticleToc();
    initArticleSaveButton();
    initArticleReactions();
    initEditedBadgeTooltips();

    const articleEl = document.querySelector('.single-article');
    const articleApiBase =
        articleEl?.dataset.categorySlug && articleEl?.dataset.articleSlug
            ? `/api/articles/${encodeURIComponent(articleEl.dataset.categorySlug)}/${encodeURIComponent(articleEl.dataset.articleSlug)}`
            : window.location.pathname
                  .replace(/\/+$/, '')
                  .replace(/^\/artigos\//, '/api/articles/');

    const commentForm = document.getElementById('commentForm');
    const commentTextArea = document.getElementById('commentTextArea');
    const commentFeedbackMessage = document.getElementById('commentFeedbackMessage');
    const commentSubmitBtn = document.getElementById('commentSubmitBtn');
    const emojiPickerBtn = document.getElementById('emojiPickerBtn');
    const emojiPickerPopover = document.getElementById('emojiPickerPopover');
    const maxCommentsLimit = Number(commentForm?.dataset.maxComments) || 3;

    initEmojiPicker({
        buttonEl: emojiPickerBtn,
        popoverEl: emojiPickerPopover,
        textareaEl: commentTextArea
    });

    const reauthModal = document.getElementById('reauthModal');
    const reauthCloseBtn = document.getElementById('reauthCloseBtn');
    const reauthModalForm = document.getElementById('reauthModalForm');
    const modalEmailInput = document.getElementById('modalEmail');
    const modalPasswordInput = document.getElementById('modalPassword');
    const modalLoginFeedback = document.getElementById('modalLoginFeedbackMessage');

    // Temporarily holds unsent comment text when the user session expires (HTTP 401)
    let savedCommentDraft = '';
    let isSubmittingComment = false;
    let isSubmittingReauth = false;
    let activeCooldownTimer = null;
    let isCommentLimitReached = commentForm?.dataset.limitReached === 'true';

    const reauthModalController = reauthModal
        ? createModalController({
              modalEl: reauthModal,
              openClass: 'is-open',
              initialFocusEl: modalEmailInput,
              returnFocusEl: commentSubmitBtn,
              canClose: () => !isSubmittingReauth,
              onClose: () => {
                  if (modalLoginFeedback) modalLoginFeedback.textContent = '';
                  if (modalPasswordInput) modalPasswordInput.value = '';
              }
          })
        : null;

    if (reauthCloseBtn && reauthModalController) {
        reauthCloseBtn.addEventListener('click', () => {
            reauthModalController.close({ restoreFocus: true });
        });
    }

    /**
     * Formats a remaining cooldown duration in seconds into clear PT-BR text
     * matching the backend wording (e.g. `4 minutos e 58 segundos`, `1 minuto`, `45 segundos`).
     *
     * @param {number} totalSeconds - Positive number of seconds remaining.
     * @returns {string} Localized PT-BR duration phrase.
     */
    const formatRemainingDurationPt = (totalSeconds) => {
        const safeSeconds = Math.max(1, Math.ceil(totalSeconds));
        const minutes = Math.floor(safeSeconds / 60);
        const seconds = safeSeconds % 60;

        if (minutes === 0) {
            return `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
        }

        const minText = `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
        if (seconds === 0) {
            return minText;
        }

        const secText = `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
        return `${minText} e ${secText}`;
    };

    /**
     * Starts a live cooldown countdown when the backend responds with HTTP 429
     * (`code: 'COMMENT_COOLDOWN'`) using the explicit numeric `remainingSeconds`
     * value instead of fragile regex text parsing.
     *
     * @param {number} initialSeconds - Exact remaining cooldown seconds from the API.
     */
    const startCommentCountdown = (initialSeconds) => {
        if (!commentFeedbackMessage || !commentSubmitBtn) return;

        let secondsRemaining = Math.floor(Number(initialSeconds));
        if (!Number.isFinite(secondsRemaining) || secondsRemaining <= 0) return;

        if (activeCooldownTimer) {
            clearInterval(activeCooldownTimer);
        }

        commentFeedbackMessage.classList.remove('fade-out');
        commentFeedbackMessage.textContent = `⚠️ Aguarde ${formatRemainingDurationPt(secondsRemaining)} para comentar novamente neste artigo.`;
        commentSubmitBtn.disabled = true;

        activeCooldownTimer = setInterval(() => {
            secondsRemaining -= 1;
            if (secondsRemaining > 0) {
                commentFeedbackMessage.textContent = `⚠️ Aguarde ${formatRemainingDurationPt(secondsRemaining)} para comentar novamente neste artigo.`;
            } else {
                clearInterval(activeCooldownTimer);
                activeCooldownTimer = null;
                commentFeedbackMessage.classList.add('fade-out');
                setTimeout(() => {
                    commentFeedbackMessage.textContent = '';
                    commentFeedbackMessage.classList.remove('fade-out');
                }, 500);
                commentSubmitBtn.disabled = false;
            }
        }, 1000);
    };

    /**
     * Immediately removes the comment composer from the DOM when the user
     * reaches the per-article comment limit and styles the persistent notice
     * in the centered warning theme.
     *
     * @param {string} [messageText] - PT-BR warning message to display.
     */
    const applyCommentLimitReachedUI = (
        messageText = `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
    ) => {
        isCommentLimitReached = true;
        if (commentForm) {
            commentForm.dataset.limitReached = 'true';
            const composerEl = commentForm.querySelector('.comment-composer');
            if (composerEl) composerEl.remove();
        }
        if (commentFeedbackMessage) {
            commentFeedbackMessage.classList.remove('fade-out', 'error-message');
            commentFeedbackMessage.classList.add('comment-feedback-warning');
            commentFeedbackMessage.setAttribute('role', 'status');
            commentFeedbackMessage.textContent = `⚠️ ${messageText}`;
        }
    };

    /* ======================================================================
     * Primary Comment Form Submission
     * ====================================================================== */

    if (commentForm && commentTextArea && commentFeedbackMessage && commentSubmitBtn) {
        commentTextArea.addEventListener('input', () => {
            commentTextArea.setCustomValidity('');
            if (!activeCooldownTimer && !isCommentLimitReached) {
                commentFeedbackMessage.textContent = '';
            }
        });

        commentForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSubmittingComment || commentSubmitBtn.disabled) return;

            const commentContent = commentTextArea.value.trim();
            if (!commentContent) {
                commentTextArea.setCustomValidity(
                    'Por favor, escreva um comentário antes de enviar.'
                );
                commentTextArea.reportValidity();
                return;
            }

            commentFeedbackMessage.textContent = '';
            commentFeedbackMessage.classList.remove('fade-out');

            const originalBtnHtml = setButtonLoading(commentSubmitBtn, 'Enviando...');
            isSubmittingComment = true;
            let keepButtonLocked = false;

            try {
                const postEndpoint = `${articleApiBase}/comments`;
                const { ok, status, data } = await postJson(postEndpoint, { commentContent });

                if (ok) {
                    keepButtonLocked = true;
                    location.reload();
                } else if (status === 401 && reauthModalController) {
                    savedCommentDraft = commentContent;
                    reauthModalController.open(commentSubmitBtn);
                } else if (status === 429) {
                    restoreButton(commentSubmitBtn, originalBtnHtml);

                    if (
                        data.code === 'COMMENT_COOLDOWN' &&
                        Number.isFinite(Number(data.remainingSeconds)) &&
                        Number(data.remainingSeconds) > 0
                    ) {
                        keepButtonLocked = true;
                        startCommentCountdown(Number(data.remainingSeconds));
                    } else if (data.code === 'COMMENT_LIMIT_REACHED') {
                        keepButtonLocked = true;
                        applyCommentLimitReachedUI(
                            data.messagePt ||
                                `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
                        );
                    } else {
                        commentFeedbackMessage.textContent = `⚠️ ${data.messagePt || 'Muitos envios de comentários. Aguarde alguns minutos.'}`;
                    }
                } else {
                    commentFeedbackMessage.textContent = `⚠️ ${data.messagePt || 'Não foi possível adicionar o comentário.'}`;
                }
            } catch (error) {
                console.error('Error submitting comment:', error);
                const message = getFriendlyErrorMessage(
                    error,
                    'Erro de conexão ao enviar o comentário. Tente novamente.'
                );
                commentFeedbackMessage.textContent = `⚠️ ${message}`;
            } finally {
                isSubmittingComment = false;
                if (!keepButtonLocked) {
                    restoreButton(commentSubmitBtn, originalBtnHtml);
                }
            }
        });
    }

    /* ======================================================================
     * Session Reauthentication Modal Form
     * ====================================================================== */

    if (reauthModalForm && modalEmailInput && modalPasswordInput && modalLoginFeedback) {
        const reauthSubmitBtn = reauthModalForm.querySelector('button[type="submit"]');
        initPasswordVisibilityToggles(reauthModalForm);

        reauthModalForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSubmittingReauth) return;

            const email = modalEmailInput.value.trim();
            const password = modalPasswordInput.value;
            modalEmailInput.value = email;
            modalLoginFeedback.textContent = '';

            if (!reauthModalForm.checkValidity()) {
                reauthModalForm.reportValidity();
                return;
            }

            if (!isValidEmail(email)) {
                modalEmailInput.setCustomValidity(
                    'Por favor, insira um e-mail válido (ex: nome@dominio.com).'
                );
                modalEmailInput.reportValidity();
                return;
            }
            modalEmailInput.setCustomValidity('');

            const originalReauthHtml = setButtonLoading(reauthSubmitBtn, 'Autenticando...');
            isSubmittingReauth = true;
            let reauthAndCommentSucceeded = false;

            try {
                const loginResult = await postJson('/api/auth/login', { email, password });
                if (!loginResult.ok) {
                    modalLoginFeedback.textContent =
                        loginResult.data.messagePt || 'E-mail e/ou senha inválidos.';
                    return;
                }

                // Automatically resubmit the preserved comment draft after login succeeds
                const retryEndpoint = `${articleApiBase}/comments`;
                const retryResult = await postJson(retryEndpoint, {
                    commentContent: savedCommentDraft
                });

                if (retryResult.ok) {
                    reauthAndCommentSucceeded = true;
                    savedCommentDraft = '';
                    reauthModalController?.close({ force: true });
                    location.reload();
                } else if (
                    retryResult.status === 429 &&
                    retryResult.data.code === 'COMMENT_COOLDOWN' &&
                    Number.isFinite(Number(retryResult.data.remainingSeconds)) &&
                    Number(retryResult.data.remainingSeconds) > 0
                ) {
                    reauthModalController?.close({ force: true, restoreFocus: true });
                    startCommentCountdown(Number(retryResult.data.remainingSeconds));
                } else if (
                    retryResult.status === 429 &&
                    retryResult.data.code === 'COMMENT_LIMIT_REACHED'
                ) {
                    applyCommentLimitReachedUI(
                        retryResult.data.messagePt ||
                            `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
                    );
                    reauthModalController?.close({ force: true });
                } else {
                    if (commentFeedbackMessage) {
                        commentFeedbackMessage.textContent = `⚠️ ${retryResult.data.messagePt || 'Login realizado, mas houve erro ao postar o comentário.'}`;
                    }
                    reauthModalController?.close({ force: true, restoreFocus: true });
                }
            } catch (error) {
                console.error('Error in reauthentication modal:', error);
                modalLoginFeedback.textContent = getFriendlyErrorMessage(
                    error,
                    'Erro de conexão com o servidor. Tente novamente.'
                );
            } finally {
                isSubmittingReauth = false;
                if (!reauthAndCommentSucceeded) {
                    restoreButton(reauthSubmitBtn, originalReauthHtml);
                }
            }
        });
    }

    /* ======================================================================
     * Inline Comment Editing & Accessible Deletion Confirmation Modal
     * ====================================================================== */

    const commentsList = document.querySelector('.comments-list');
    const deleteCommentModal = document.getElementById('deleteCommentModal');
    const deleteCommentCloseBtn = document.getElementById('deleteCommentCloseBtn');
    const deleteCommentCancelBtn = document.getElementById('deleteCommentCancelBtn');
    const deleteCommentConfirmBtn = document.getElementById('deleteCommentConfirmBtn');
    const deleteCommentFeedback = document.getElementById('deleteCommentFeedback');

    let pendingDeleteCommentId = null;
    let isDeletingComment = false;
    let activeEditCleanup = null;

    const deleteModalController = deleteCommentModal
        ? createModalController({
              modalEl: deleteCommentModal,
              openClass: 'is-open',
              // Focus Cancel first to prevent accidental deletions on Enter/Space
              initialFocusEl: deleteCommentCancelBtn,
              focusDelayMs: 40,
              canClose: () => !isDeletingComment,
              onClose: () => {
                  pendingDeleteCommentId = null;
                  if (deleteCommentFeedback) deleteCommentFeedback.textContent = '';
              }
          })
        : null;

    if (deleteCommentCloseBtn && deleteModalController) {
        deleteCommentCloseBtn.addEventListener('click', () => {
            if (!isDeletingComment) {
                deleteModalController.close({ restoreFocus: true });
            }
        });
    }

    if (deleteCommentCancelBtn && deleteModalController) {
        deleteCommentCancelBtn.addEventListener('click', () => {
            if (!isDeletingComment) {
                deleteModalController.close({ restoreFocus: true });
            }
        });
    }

    if (deleteCommentConfirmBtn && deleteModalController) {
        deleteCommentConfirmBtn.addEventListener('click', async () => {
            if (isDeletingComment || !pendingDeleteCommentId) return;

            if (deleteCommentFeedback) deleteCommentFeedback.textContent = '';

            const originalBtnHtml = setButtonLoading(deleteCommentConfirmBtn, 'Excluindo...');
            isDeletingComment = true;
            if (deleteCommentCancelBtn) deleteCommentCancelBtn.disabled = true;
            if (deleteCommentCloseBtn) deleteCommentCloseBtn.disabled = true;
            let deleteSucceeded = false;

            try {
                const { ok, data } = await deleteJson(`/api/comments/${pendingDeleteCommentId}`);
                if (ok) {
                    deleteSucceeded = true;
                    location.reload();
                } else if (deleteCommentFeedback) {
                    deleteCommentFeedback.textContent = `⚠️ ${data.messagePt || 'Não foi possível excluir o comentário.'}`;
                }
            } catch (error) {
                console.error('Error deleting comment:', error);
                if (deleteCommentFeedback) {
                    deleteCommentFeedback.textContent = `⚠️ ${getFriendlyErrorMessage(
                        error,
                        'Erro de conexão ao excluir o comentário. Tente novamente.'
                    )}`;
                }
            } finally {
                isDeletingComment = false;
                if (!deleteSucceeded) {
                    restoreButton(deleteCommentConfirmBtn, originalBtnHtml);
                    if (deleteCommentCancelBtn) deleteCommentCancelBtn.disabled = false;
                    if (deleteCommentCloseBtn) deleteCommentCloseBtn.disabled = false;
                }
            }
        });
    }

    /**
     * Opens an inline Markdown edit form inside a comment card, restoring the
     * original view cleanly on cancel or Escape.
     *
     * @param {HTMLElement} commentItem - The `.comment-item` article element.
     * @param {HTMLButtonElement} triggerBtn - The edit button that opened the editor.
     */
    const openInlineCommentEditor = (commentItem, triggerBtn) => {
        if (typeof activeEditCleanup === 'function') {
            activeEditCleanup(false);
        }

        const commentId = commentItem.dataset.commentId;
        const rawContent = commentItem.dataset.rawContent || '';
        const commentBody = commentItem.querySelector('.comment-body');
        const renderedContent = commentItem.querySelector('.comment-markdown');
        const actionsSlot = commentItem.querySelector('.comment-actions-slot');

        if (!commentId || !commentBody || !renderedContent) return;

        const editForm = document.createElement('form');
        editForm.className = 'comment-edit-form';
        editForm.noValidate = true;

        const textarea = document.createElement('textarea');
        textarea.className = 'comment-edit-textarea';
        textarea.rows = 4;
        textarea.maxLength = 2000;
        textarea.required = true;
        textarea.value = rawContent;
        textarea.setAttribute('aria-label', 'Editar texto do comentário');

        const footer = document.createElement('div');
        footer.className = 'comment-edit-footer';

        const toolsDiv = document.createElement('div');
        toolsDiv.className = 'comment-edit-tools';

        const editEmojiWrapper = document.createElement('div');
        editEmojiWrapper.className = 'emoji-picker-wrapper';

        const editEmojiBtn = document.createElement('button');
        editEmojiBtn.type = 'button';
        editEmojiBtn.className = 'comment-tool-btn';
        editEmojiBtn.setAttribute('aria-label', 'Inserir emoji');
        editEmojiBtn.setAttribute('title', 'Inserir emoji');
        editEmojiBtn.setAttribute('aria-expanded', 'false');
        const editPopoverId = `editEmojiPopover-${commentId}`;
        editEmojiBtn.setAttribute('aria-controls', editPopoverId);
        editEmojiBtn.appendChild(createEmojiIconSvg());

        const editEmojiPopover = document.createElement('div');
        editEmojiPopover.id = editPopoverId;
        editEmojiPopover.className = 'emoji-popover hidden';
        editEmojiPopover.setAttribute('role', 'dialog');
        editEmojiPopover.setAttribute('aria-label', 'Selecionar emoji');
        editEmojiPopover.setAttribute('aria-hidden', 'true');

        editEmojiWrapper.append(editEmojiBtn, editEmojiPopover);

        const feedbackEl = document.createElement('p');
        feedbackEl.className = 'comment-edit-feedback';
        feedbackEl.setAttribute('role', 'alert');

        toolsDiv.append(editEmojiWrapper, feedbackEl);

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'comment-edit-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'comment-edit-cancel-btn';
        cancelBtn.textContent = 'Cancelar';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'comment-edit-save-btn';
        saveBtn.textContent = 'Salvar';

        actionsDiv.append(cancelBtn, saveBtn);
        footer.append(toolsDiv, actionsDiv);
        editForm.append(textarea, footer);

        const destroyEditEmojiPicker = initEmojiPicker({
            buttonEl: editEmojiBtn,
            popoverEl: editEmojiPopover,
            textareaEl: textarea
        });

        renderedContent.classList.add('hidden');
        if (actionsSlot) actionsSlot.classList.add('hidden');
        commentBody.appendChild(editForm);

        let isSavingEdit = false;

        const closeEditor = (restoreFocus = true) => {
            destroyEditEmojiPicker();
            editForm.remove();
            renderedContent.classList.remove('hidden');
            if (actionsSlot) actionsSlot.classList.remove('hidden');
            activeEditCleanup = null;
            if (restoreFocus && triggerBtn) {
                triggerBtn.focus();
            }
        };

        activeEditCleanup = closeEditor;

        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);

        textarea.addEventListener('input', () => {
            textarea.setCustomValidity('');
            feedbackEl.textContent = '';
        });

        textarea.addEventListener('keydown', (event) => {
            if (
                event.key === 'Escape' &&
                !isSavingEdit &&
                editEmojiPopover.classList.contains('hidden')
            ) {
                event.preventDefault();
                closeEditor(true);
            }
        });

        cancelBtn.addEventListener('click', () => {
            if (!isSavingEdit) {
                closeEditor(true);
            }
        });

        editForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSavingEdit) return;

            const updatedContent = textarea.value.trim();
            if (!updatedContent) {
                textarea.setCustomValidity('O comentário não pode ficar vazio.');
                textarea.reportValidity();
                return;
            }

            if (updatedContent === rawContent.trim()) {
                closeEditor(true);
                return;
            }

            feedbackEl.textContent = '';
            const originalSaveHtml = setButtonLoading(saveBtn, 'Salvando...');
            isSavingEdit = true;
            cancelBtn.disabled = true;
            editEmojiBtn.disabled = true;
            textarea.disabled = true;
            let saveSucceeded = false;

            try {
                const { ok, data } = await patchJson(`/api/comments/${commentId}`, {
                    commentContent: updatedContent
                });

                if (ok) {
                    saveSucceeded = true;
                    location.reload();
                } else {
                    feedbackEl.textContent = `⚠️ ${data.messagePt || 'Não foi possível atualizar o comentário.'}`;
                }
            } catch (error) {
                console.error('Error updating comment:', error);
                feedbackEl.textContent = `⚠️ ${getFriendlyErrorMessage(
                    error,
                    'Erro de conexão ao salvar o comentário. Tente novamente.'
                )}`;
            } finally {
                isSavingEdit = false;
                if (!saveSucceeded) {
                    restoreButton(saveBtn, originalSaveHtml);
                    cancelBtn.disabled = false;
                    editEmojiBtn.disabled = false;
                    textarea.disabled = false;
                }
            }
        });
    };

    if (commentsList) {
        commentsList.addEventListener('click', (event) => {
            const editBtn = event.target.closest('.comment-edit-btn');
            if (editBtn) {
                const commentItem = editBtn.closest('.comment-item');
                if (commentItem) {
                    openInlineCommentEditor(commentItem, editBtn);
                }
                return;
            }

            const deleteBtn = event.target.closest('.comment-delete-btn');
            if (deleteBtn && deleteModalController) {
                const commentItem = deleteBtn.closest('.comment-item');
                if (commentItem?.dataset.commentId) {
                    pendingDeleteCommentId = commentItem.dataset.commentId;
                    deleteModalController.open(deleteBtn);
                }
            }
        });
    }
});
