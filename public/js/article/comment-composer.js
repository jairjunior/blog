/**
 * @fileoverview Primary comment composer controller.
 * Sole owner of comment submission (`POST /api/articles/:cat/:slug/comments`),
 * HTTP 401 session-recovery retry flow, HTTP 429 cooldown countdowns, and
 * per-article comment-limit UI removal.
 */

import { postJson, getFriendlyErrorMessage } from '../core/http.js';
import { formatRemainingDurationPt } from '../core/formatters.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { createCountdown } from '../ui/countdown.js';
import { initEmojiPicker } from './emoji-picker.js';
import { initMarkdownToolbar } from './markdown-toolbar.js';

/**
 * Initializes the primary article comment composer.
 *
 * @param {object} config - Composer configuration.
 * @param {string} config.articleApiBase - Base API URL for the current article.
 * @param {(triggerEl: HTMLElement | null) => Promise<boolean>} [config.requestReauthentication]
 *   Optional async credential prompt invoked on HTTP 401; resolves to `true`
 *   when login succeeds and the composer should retry the submission.
 * @param {() => void} [config.reloadPage] - Reload hook invoked on publish success.
 */
export function initCommentComposer({
    articleApiBase,
    requestReauthentication = async () => false,
    reloadPage = () => window.location.reload()
}) {
    const commentForm = document.getElementById('commentForm');
    const commentTextArea = document.getElementById('commentTextArea');
    const commentFeedbackMessage = document.getElementById('commentFeedbackMessage');
    const commentSubmitBtn = document.getElementById('commentSubmitBtn');
    const emojiPickerBtn = document.getElementById('emojiPickerBtn');
    const emojiPickerPopover = document.getElementById('emojiPickerPopover');
    const maxCommentsLimit = Number(commentForm?.dataset.maxComments) || 3;

    if (!commentForm || !commentTextArea || !commentFeedbackMessage || !commentSubmitBtn) {
        return;
    }

    const markdownToolbarController = initMarkdownToolbar({
        toolbarEl: document.getElementById('commentMarkdownToolbar'),
        textareaEl: commentTextArea
    });

    initEmojiPicker({
        buttonEl: emojiPickerBtn,
        popoverEl: emojiPickerPopover,
        textareaEl: commentTextArea
    });

    let isSubmittingComment = false;
    let activeCooldown = null;
    let isCommentLimitReached = commentForm.dataset.limitReached === 'true';

    /**
     * Starts a live cooldown countdown when the backend responds with HTTP 429
     * (`code: 'COMMENT_COOLDOWN'`) using the explicit numeric `remainingSeconds`
     * value instead of fragile regex text parsing.
     *
     * @param {number} initialSeconds - Exact remaining cooldown seconds from the API.
     */
    const startCooldown = (initialSeconds) => {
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
        commentForm.dataset.limitReached = 'true';
        const composerEl = commentForm.querySelector('.comment-composer');
        if (composerEl) composerEl.remove();

        commentFeedbackMessage.classList.remove('fade-out', 'error-message');
        commentFeedbackMessage.classList.add('comment-feedback-warning');
        commentFeedbackMessage.setAttribute('role', 'status');
        commentFeedbackMessage.textContent = `⚠️ ${messageText}`;
    };

    /**
     * Displays a warning/error feedback message below the comment composer.
     *
     * @param {string} messageText - PT-BR message text (without prefix icon).
     */
    const setFeedbackError = (messageText) => {
        commentFeedbackMessage.textContent = `⚠️ ${messageText}`;
    };

    /**
     * Handles the server response for both initial submission and post-reauth
     * retry from a single canonical branch.
     *
     * @param {{ ok: boolean, status: number, data: Record<string, unknown> }} result
     * @param {string} originalBtnHtml - Original submit button markup.
     * @param {boolean} isRetry - Whether this response came from a post-reauth retry.
     * @returns {boolean} True when the submit button must remain locked after `finally`.
     */
    const handleSubmissionResult = ({ ok, status, data }, originalBtnHtml, isRetry) => {
        if (ok) {
            reloadPage();
            return true;
        }

        if (status === 429) {
            restoreButton(commentSubmitBtn, originalBtnHtml);

            if (
                data.code === 'COMMENT_COOLDOWN' &&
                Number.isFinite(Number(data.remainingSeconds)) &&
                Number(data.remainingSeconds) > 0
            ) {
                startCooldown(Number(data.remainingSeconds));
                return true;
            }

            if (data.code === 'COMMENT_LIMIT_REACHED') {
                applyLimitReachedUI(
                    data.messagePt ||
                        `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
                );
                return true;
            }

            setFeedbackError(
                data.messagePt || 'Muitos envios de comentários. Aguarde alguns minutos.'
            );
            return false;
        }

        setFeedbackError(
            data.messagePt ||
                (isRetry
                    ? 'Login realizado, mas houve erro ao postar o comentário.'
                    : 'Não foi possível adicionar o comentário.')
        );
        return false;
    };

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
            commentTextArea.setCustomValidity('Por favor, escreva um comentário antes de enviar.');
            commentTextArea.reportValidity();
            return;
        }

        commentFeedbackMessage.textContent = '';
        commentFeedbackMessage.classList.remove('fade-out');

        const originalBtnHtml = setButtonLoading(commentSubmitBtn, 'Enviando...');
        isSubmittingComment = true;
        markdownToolbarController.setDisabled(true);
        let keepButtonLocked = false;
        let submissionSucceeded = false;

        try {
            const postEndpoint = `${articleApiBase}/comments`;
            let result = await postJson(postEndpoint, { commentContent });

            if (!result.ok && result.status === 401) {
                const authenticated = await requestReauthentication(commentSubmitBtn);
                if (!authenticated) {
                    return;
                }
                result = await postJson(postEndpoint, { commentContent });
                submissionSucceeded = result.ok;
                keepButtonLocked = handleSubmissionResult(result, originalBtnHtml, true);
                return;
            }

            submissionSucceeded = result.ok;
            keepButtonLocked = handleSubmissionResult(result, originalBtnHtml, false);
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
            if (!submissionSucceeded) {
                markdownToolbarController.setDisabled(false);
            }
            if (!keepButtonLocked) {
                restoreButton(commentSubmitBtn, originalBtnHtml);
            }
        }
    });
}
