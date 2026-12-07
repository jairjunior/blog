/**
 * @fileoverview Article reading page and comment submission controller.
 * Manages comment submission, rate-limit cooldown countdown (HTTP 429),
 * session-expired reauthentication modal (HTTP 401) preserving comment drafts,
 * and accessible focus management.
 */

import { postJson, getFriendlyErrorMessage } from './core/http.js';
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
 *
 * @param {object} config - Picker DOM references.
 * @param {HTMLButtonElement | null} config.buttonEl - Toggle button element.
 * @param {HTMLElement | null} config.popoverEl - Popover dialog container.
 * @param {HTMLTextAreaElement | null} config.textareaEl - Target comment textarea.
 */
function initEmojiPicker({ buttonEl, popoverEl, textareaEl }) {
    if (!buttonEl || !popoverEl || !textareaEl) return;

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

    buttonEl.addEventListener('click', (event) => {
        event.stopPropagation();
        if (popoverEl.classList.contains('hidden')) {
            openPopover();
        } else {
            closePopover(false);
        }
    });

    document.addEventListener('click', (event) => {
        if (
            !popoverEl.classList.contains('hidden') &&
            !popoverEl.contains(event.target) &&
            !buttonEl.contains(event.target)
        ) {
            closePopover(false);
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !popoverEl.classList.contains('hidden')) {
            closePopover(true);
        }
    });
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
}

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    formatLocalCommentDates();

    const commentForm = document.getElementById('commentForm');
    const commentTextArea = document.getElementById('commentTextArea');
    const commentFeedbackMessage = document.getElementById('commentFeedbackMessage');
    const commentSubmitBtn = document.getElementById('commentSubmitBtn');
    const emojiPickerBtn = document.getElementById('emojiPickerBtn');
    const emojiPickerPopover = document.getElementById('emojiPickerPopover');

    initEmojiPicker({
        buttonEl: emojiPickerBtn,
        popoverEl: emojiPickerPopover,
        textareaEl: commentTextArea
    });

    const reauthModal = document.getElementById('reauthModal');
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
              onClose: () => {
                  if (modalLoginFeedback) modalLoginFeedback.textContent = '';
                  if (modalPasswordInput) modalPasswordInput.value = '';
              }
          })
        : null;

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
                const postEndpoint = `${window.location.pathname.replace(/^\/artigos\//, '/api/articles/')}/comments`;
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
                        isCommentLimitReached = true;
                        commentSubmitBtn.disabled = true;
                        commentTextArea.disabled = true;
                        if (emojiPickerBtn) emojiPickerBtn.disabled = true;
                        commentFeedbackMessage.textContent = `⚠️ ${data.messagePt || 'Você atingiu o limite máximo de 3 comentários neste artigo.'}`;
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
                const retryEndpoint = `${window.location.pathname.replace(/^\/artigos\//, '/api/articles/')}/comments`;
                const retryResult = await postJson(retryEndpoint, {
                    commentContent: savedCommentDraft
                });

                if (retryResult.ok) {
                    reauthAndCommentSucceeded = true;
                    savedCommentDraft = '';
                    reauthModalController?.close();
                    location.reload();
                } else {
                    if (commentFeedbackMessage) {
                        commentFeedbackMessage.textContent = `⚠️ ${retryResult.data.messagePt || 'Login realizado, mas houve erro ao postar o comentário.'}`;
                    }
                    reauthModalController?.close({ restoreFocus: true });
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
});
