/**
 * @fileoverview Session-expired reauthentication modal controller for article
 * comments. Preserves unsent comment drafts across HTTP 401 responses, authenticates
 * the user in-place, and automatically retries the comment submission.
 */

import { postJson, getFriendlyErrorMessage } from '../core/http.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { validateEmailField } from '../ui/form-helpers.js';
import { createModalController } from '../ui/modal.js';
import { initPasswordVisibilityToggles } from '../ui/password-toggle.js';

/**
 * Initializes the reauthentication modal and binds automatic comment retry
 * after successful in-place login.
 *
 * @param {object} config - Modal configuration and composer callbacks.
 * @param {string} config.articleApiBase - Base API URL for the current article.
 * @param {number} config.maxCommentsLimit - Per-article maximum comment limit.
 * @param {HTMLElement | null} config.returnFocusEl - Default element to focus on close.
 * @param {(seconds: number) => void} config.onCooldown - Invoked if retry hits HTTP 429 cooldown.
 * @param {(message: string) => void} config.onLimitReached - Invoked if retry hits comment limit.
 * @param {(message: string) => void} config.onRetryError - Invoked on other retry errors.
 * @returns {{ openWithDraft: (draft: string, triggerEl?: HTMLElement | null) => boolean }}
 */
export function initReauthModal({
    articleApiBase,
    maxCommentsLimit,
    returnFocusEl,
    onCooldown,
    onLimitReached,
    onRetryError
}) {
    const reauthModal = document.getElementById('reauthModal');
    const reauthCloseBtn = document.getElementById('reauthCloseBtn');
    const reauthModalForm = document.getElementById('reauthModalForm');
    const modalEmailInput = document.getElementById('modalEmail');
    const modalPasswordInput = document.getElementById('modalPassword');
    const modalLoginFeedback = document.getElementById('modalLoginFeedbackMessage');

    if (!reauthModal) {
        return { openWithDraft: () => false };
    }

    let savedCommentDraft = '';
    let isSubmittingReauth = false;

    const modalController = createModalController({
        modalEl: reauthModal,
        openClass: 'is-open',
        initialFocusEl: modalEmailInput,
        returnFocusEl,
        canClose: () => !isSubmittingReauth,
        onClose: () => {
            if (modalLoginFeedback) modalLoginFeedback.textContent = '';
            if (modalPasswordInput) modalPasswordInput.value = '';
        }
    });

    if (reauthCloseBtn) {
        reauthCloseBtn.addEventListener('click', () => {
            modalController.close({ restoreFocus: true });
        });
    }

    if (reauthModalForm && modalEmailInput && modalPasswordInput && modalLoginFeedback) {
        const reauthSubmitBtn = reauthModalForm.querySelector('button[type="submit"]');
        initPasswordVisibilityToggles(reauthModalForm);

        reauthModalForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSubmittingReauth) return;

            modalEmailInput.value = modalEmailInput.value.trim();
            modalLoginFeedback.textContent = '';

            if (!reauthModalForm.checkValidity()) {
                reauthModalForm.reportValidity();
                return;
            }

            if (!validateEmailField(modalEmailInput)) {
                return;
            }

            const email = modalEmailInput.value;
            const password = modalPasswordInput.value;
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
                    modalController.close({ force: true });
                    location.reload();
                } else if (
                    retryResult.status === 429 &&
                    retryResult.data.code === 'COMMENT_COOLDOWN' &&
                    Number.isFinite(Number(retryResult.data.remainingSeconds)) &&
                    Number(retryResult.data.remainingSeconds) > 0
                ) {
                    modalController.close({ force: true, restoreFocus: true });
                    onCooldown(Number(retryResult.data.remainingSeconds));
                } else if (
                    retryResult.status === 429 &&
                    retryResult.data.code === 'COMMENT_LIMIT_REACHED'
                ) {
                    onLimitReached(
                        retryResult.data.messagePt ||
                            `Você atingiu o limite máximo de ${maxCommentsLimit} comentários neste artigo.`
                    );
                    modalController.close({ force: true });
                } else {
                    onRetryError(
                        retryResult.data.messagePt ||
                            'Login realizado, mas houve erro ao postar o comentário.'
                    );
                    modalController.close({ force: true, restoreFocus: true });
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

    return {
        openWithDraft: (draft, triggerEl = returnFocusEl) => {
            savedCommentDraft = draft;
            modalController.open(triggerEl);
            return true;
        }
    };
}
