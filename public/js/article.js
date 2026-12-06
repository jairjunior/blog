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
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const commentForm = document.getElementById('commentForm');
    const commentTextArea = document.getElementById('commentTextArea');
    const commentFeedbackMessage = document.getElementById('commentFeedbackMessage');
    const commentSubmitBtn = document.getElementById('commentSubmitBtn');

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
     * Starts a live cooldown countdown when the backend responds with HTTP 429.
     *
     * @param {string} initialText - Server message containing remaining seconds.
     */
    const startCommentCountdown = (initialText) => {
        if (!commentFeedbackMessage || !commentSubmitBtn) return;

        const numbersFound = initialText.match(/\d+/);
        if (!numbersFound) return;

        if (activeCooldownTimer) {
            clearInterval(activeCooldownTimer);
        }

        let secondsRemaining = parseInt(numbersFound[0], 10);
        commentFeedbackMessage.classList.remove('fade-out');
        commentSubmitBtn.disabled = true;

        activeCooldownTimer = setInterval(() => {
            secondsRemaining -= 1;
            if (secondsRemaining >= 0) {
                commentFeedbackMessage.textContent = `⚠️ Aguarde ${secondsRemaining} segundos para comentar novamente.`;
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
            if (!activeCooldownTimer) {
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
                    keepButtonLocked = true;
                    const cooldownMsg = `⚠️ ${data.messagePt || 'Aguarde alguns segundos para comentar novamente.'}`;
                    commentFeedbackMessage.textContent = cooldownMsg;
                    restoreButton(commentSubmitBtn, originalBtnHtml);
                    startCommentCountdown(cooldownMsg);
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
