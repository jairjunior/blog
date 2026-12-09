/**
 * @fileoverview Primary comment composer controller.
 * Handles comment submission (`POST /api/articles/:cat/:slug/comments`),
 * HTTP 429 cooldown countdowns, per-article comment-limit UI removal,
 * and delegation to the reauthentication modal when a session expires (HTTP 401).
 */

import { postJson, getFriendlyErrorMessage } from '../core/http.js';
import { formatRemainingDurationPt } from '../core/formatters.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { createCountdown } from '../ui/countdown.js';
import { initEmojiPicker } from './emoji-picker.js';

/**
 * Initializes the primary article comment composer and returns state hooks
 * consumed by the session-reauthentication modal on draft retries.
 *
 * @param {object} config - Composer configuration.
 * @param {string} config.articleApiBase - Base API URL for the current article.
 * @param {(draft: string, triggerEl: HTMLElement | null) => boolean} config.onSessionExpired
 *   Callback invoked on HTTP 401; returns true if the reauth modal handled it.
 * @returns {object} Composer controller exposing cooldown, limit, and feedback helpers.
 */
export function initCommentComposer({ articleApiBase, onSessionExpired }) {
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

    let isSubmittingComment = false;
    let activeCooldown = null;
    let isCommentLimitReached = commentForm?.dataset.limitReached === 'true';

    /**
     * Starts a live cooldown countdown when the backend responds with HTTP 429
     * (`code: 'COMMENT_COOLDOWN'`) using the explicit numeric `remainingSeconds`
     * value instead of fragile regex text parsing.
     *
     * @param {number} initialSeconds - Exact remaining cooldown seconds from the API.
     */
    const startCooldown = (initialSeconds) => {
        if (!commentFeedbackMessage || !commentSubmitBtn) return;

        const seconds = Math.floor(Number(initialSeconds));
        if (!Number.isFinite(seconds) || seconds <= 0) return;

        if (activeCooldown) {
            activeCooldown.stop();
        }

        commentFeedbackMessage.classList.remove('fade-out');
        commentSubmitBtn.disabled = true;

        activeCooldown = createCountdown({
            initialSeconds: seconds,
            onTick: (remaining) => {
                commentFeedbackMessage.textContent = `⚠️ Aguarde ${formatRemainingDurationPt(remaining)} para comentar novamente neste artigo.`;
            },
            onComplete: () => {
                activeCooldown = null;
                commentFeedbackMessage.classList.add('fade-out');
                setTimeout(() => {
                    commentFeedbackMessage.textContent = '';
                    commentFeedbackMessage.classList.remove('fade-out');
                }, 500);
                commentSubmitBtn.disabled = false;
            }
        });
    };

    /**
     * Immediately removes the comment composer from the DOM when the user
     * reaches the per-article comment limit and styles the persistent notice
     * in the centered warning theme.
     *
     * @param {string} [messageText] - PT-BR warning message to display.
     */
    const applyLimitReachedUI = (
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

    /**
     * Displays a warning/error feedback message below the comment composer.
     *
     * @param {string} messageText - PT-BR message text (without prefix icon).
     */
    const setFeedbackError = (messageText) => {
        if (commentFeedbackMessage) {
            commentFeedbackMessage.textContent = `⚠️ ${messageText}`;
        }
    };

    if (commentForm && commentTextArea && commentFeedbackMessage && commentSubmitBtn) {
        commentTextArea.addEventListener('input', () => {
            commentTextArea.setCustomValidity('');
            if (!activeCooldown && !isCommentLimitReached) {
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
                } else if (status === 401 && onSessionExpired(commentContent, commentSubmitBtn)) {
                    // Reauthentication modal opened with the preserved comment draft
                } else if (status === 429) {
                    restoreButton(commentSubmitBtn, originalBtnHtml);

                    if (
                        data.code === 'COMMENT_COOLDOWN' &&
                        Number.isFinite(Number(data.remainingSeconds)) &&
                        Number(data.remainingSeconds) > 0
                    ) {
                        keepButtonLocked = true;
                        startCooldown(Number(data.remainingSeconds));
                    } else if (data.code === 'COMMENT_LIMIT_REACHED') {
                        keepButtonLocked = true;
                        applyLimitReachedUI(
                            data.messagePt ||
                                `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
                        );
                    } else {
                        setFeedbackError(
                            data.messagePt ||
                                'Muitos envios de comentários. Aguarde alguns minutos.'
                        );
                    }
                } else {
                    setFeedbackError(data.messagePt || 'Não foi possível adicionar o comentário.');
                }
            } catch (error) {
                console.error('Error submitting comment:', error);
                setFeedbackError(
                    getFriendlyErrorMessage(
                        error,
                        'Erro de conexão ao enviar o comentário. Tente novamente.'
                    )
                );
            } finally {
                isSubmittingComment = false;
                if (!keepButtonLocked) {
                    restoreButton(commentSubmitBtn, originalBtnHtml);
                }
            }
        });
    }

    return {
        applyLimitReachedUI,
        startCooldown,
        setFeedbackError,
        maxCommentsLimit,
        submitButton: commentSubmitBtn
    };
}
