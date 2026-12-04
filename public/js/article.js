/******************************************************************************
 * PÁGINA DE LEITURA DE ARTIGO E COMENTÁRIOS
 * Gerencia o envio de comentários, controle de cooldown (HTTP 429) e o modal
 * de reautenticação acessível em caso de sessão expirada (HTTP 401).
 *****************************************************************************/

import { postJson, getFriendlyErrorMessage } from './core/http.js';
import { setButtonLoading, restoreButton } from './ui/feedback.js';
import { createModalController } from './ui/modal.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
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

    // Armazena temporariamente o rascunho caso o token expire (HTTP 401)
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
     * Inicia contagem regressiva quando o backend retorna HTTP 429 (cooldown de comentários).
     *
     * @param {string} initialText - Texto de retorno contendo o tempo de espera em segundos.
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

    // Submissão do formulário principal de comentários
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
                commentTextArea.setCustomValidity('Por favor, escreva um comentário antes de enviar.');
                commentTextArea.reportValidity();
                return;
            }

            commentFeedbackMessage.textContent = '';
            commentFeedbackMessage.classList.remove('fade-out');

            const originalBtnHtml = setButtonLoading(commentSubmitBtn, 'Enviando...');
            isSubmittingComment = true;
            let keepButtonLocked = false;

            try {
                const postEndpoint = `${window.location.pathname}/comments`;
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
                console.error('ERRO ao postar comentário:', error);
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

    // Submissão do modal de reautenticação (faz login e reenvia o rascunho salvo)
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
                    modalLoginFeedback.textContent = loginResult.data.messagePt || 'E-mail e/ou senha inválidos.';
                    return;
                }

                const retryEndpoint = `${window.location.pathname}/comments`;
                const retryResult = await postJson(retryEndpoint, { commentContent: savedCommentDraft });

                if (retryResult.ok) {
                    reauthAndCommentSucceeded = true;
                    savedCommentDraft = '';
                    reauthModalController?.close();
                    location.reload();
                } else {
                    if (commentFeedbackMessage) {
                        commentFeedbackMessage.textContent =
                            `⚠️ ${retryResult.data.messagePt || 'Login realizado, mas houve erro ao postar o comentário.'}`;
                    }
                    reauthModalController?.close({ restoreFocus: true });
                }
            } catch (error) {
                console.error('ERRO no modal de reautenticação:', error);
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
