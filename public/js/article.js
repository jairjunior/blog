/******************************************************************************
 * PÁGINA DE LEITURA DE ARTIGO E COMENTÁRIOS
 * Gerencia o envio de comentários, controle de cooldown (HTTP 429), modal
 * de reautenticação em caso de sessão expirada (HTTP 401) e foco acessível.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Constantes de UI e configuração                                            */
/*---------------------------------------------------------------------------*/
const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;

const REQUEST_TIMEOUT_MS = 15000;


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

    if (reauthModal) {
        reauthModal.setAttribute('aria-hidden', 'true');
        reauthModal.inert = true;
    }

    const openReauthModal = () => {
        if (!reauthModal) return;
        reauthModal.style.display = 'flex';
        reauthModal.setAttribute('aria-hidden', 'false');
        reauthModal.inert = false;
        setBackgroundInert(true);
        document.body.classList.add('modal-open');
        modalEmailInput?.focus();
    };

    const closeReauthModal = ({ restoreFocus = false } = {}) => {
        if (!reauthModal || reauthModal.style.display !== 'flex') return;

        if (modalLoginFeedback) modalLoginFeedback.textContent = '';
        if (modalPasswordInput) modalPasswordInput.value = '';
        reauthModal.style.display = 'none';
        reauthModal.setAttribute('aria-hidden', 'true');
        reauthModal.inert = true;
        setBackgroundInert(false);
        document.body.classList.remove('modal-open');

        if (restoreFocus && commentSubmitBtn) {
            commentSubmitBtn.focus();
        }
    };

    // Inicia contagem regressiva quando o backend retorna HTTP 429 (rate limit de comentários)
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

            const originalBtnHtml = commentSubmitBtn.innerHTML;
            commentSubmitBtn.innerHTML = `${GEAR_SPINNER_SVG} <span>Enviando...</span>`;
            commentSubmitBtn.disabled = true;
            isSubmittingComment = true;
            let keepButtonLocked = false;

            try {
                const postEndpoint = `${window.location.pathname}/comments`;
                const { ok, status, data } = await postJsonResponse(postEndpoint, { commentContent });

                if (ok) {
                    keepButtonLocked = true;
                    location.reload();
                } else if (status === 401) {
                    savedCommentDraft = commentContent;
                    openReauthModal();
                } else if (status === 429) {
                    keepButtonLocked = true;
                    const cooldownMsg = `⚠️ ${data.messagePt || 'Aguarde alguns segundos para comentar novamente.'}`;
                    commentFeedbackMessage.textContent = cooldownMsg;
                    commentSubmitBtn.innerHTML = originalBtnHtml;
                    startCommentCountdown(cooldownMsg);
                } else {
                    commentFeedbackMessage.textContent = `⚠️ ${data.messagePt || 'Não foi possível adicionar o comentário.'}`;
                }
            } catch (error) {
                console.error('ERRO ao postar comentário:', error);
                const message = error?.isTimeoutError
                    ? error.message
                    : 'Erro de conexão ao enviar o comentário. Tente novamente.';
                commentFeedbackMessage.textContent = `⚠️ ${message}`;
            } finally {
                isSubmittingComment = false;
                if (!keepButtonLocked) {
                    commentSubmitBtn.innerHTML = originalBtnHtml;
                    commentSubmitBtn.disabled = false;
                }
            }
        });
    }

    // Submissão do modal de reautenticação (faz login e reenvia o rascunho salvo)
    if (reauthModalForm && modalEmailInput && modalPasswordInput && modalLoginFeedback) {
        const reauthSubmitBtn = reauthModalForm.querySelector('button[type="submit"]');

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

            const originalReauthHtml = reauthSubmitBtn ? reauthSubmitBtn.innerHTML : '';
            if (reauthSubmitBtn) {
                reauthSubmitBtn.innerHTML = `${GEAR_SPINNER_SVG} <span>Autenticando...</span>`;
                reauthSubmitBtn.disabled = true;
            }
            isSubmittingReauth = true;
            let reauthAndCommentSucceeded = false;

            try {
                const loginResult = await postJsonResponse('/api/auth/login', { email, password });
                if (!loginResult.ok) {
                    modalLoginFeedback.textContent = loginResult.data.messagePt || 'E-mail e/ou senha inválidos.';
                    return;
                }

                const retryEndpoint = `${window.location.pathname}/comments`;
                const retryResult = await postJsonResponse(retryEndpoint, { commentContent: savedCommentDraft });

                if (retryResult.ok) {
                    reauthAndCommentSucceeded = true;
                    savedCommentDraft = '';
                    closeReauthModal();
                    location.reload();
                } else {
                    if (commentFeedbackMessage) {
                        commentFeedbackMessage.textContent =
                            `⚠️ ${retryResult.data.messagePt || 'Login realizado, mas houve erro ao postar o comentário.'}`;
                    }
                    closeReauthModal({ restoreFocus: true });
                }
            } catch (error) {
                console.error('ERRO no modal de reautenticação:', error);
                modalLoginFeedback.textContent = error?.isTimeoutError
                    ? error.message
                    : 'Erro de conexão com o servidor. Tente novamente.';
            } finally {
                isSubmittingReauth = false;
                if (!reauthAndCommentSucceeded && reauthSubmitBtn) {
                    reauthSubmitBtn.innerHTML = originalReauthHtml;
                    reauthSubmitBtn.disabled = false;
                }
            }
        });
    }

    // Fecha o modal de reautenticação com ESC ou clique no fundo escuro
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeReauthModal({ restoreFocus: true });
        }
    });

    if (reauthModal) {
        reauthModal.addEventListener('click', (event) => {
            if (event.target === reauthModal) {
                closeReauthModal({ restoreFocus: true });
            }
        });
    }
});


/*---------------------------------------------------------------------------*/
/* Realiza requisição POST JSON com timeout (AbortController) retornando      */
/* { ok, status, data } sem quebrar em respostas não-JSON.                   */
/*---------------------------------------------------------------------------*/
async function postJsonResponse(url, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
            ? await response.json().catch(() => ({}))
            : {};

        return { ok: response.ok, status: response.status, data };
    } catch (error) {
        if (error?.name === 'AbortError') {
            const timeoutError = new Error('O servidor demorou para responder. Tente novamente em instantes.');
            timeoutError.isTimeoutError = true;
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}


/*---------------------------------------------------------------------------*/
/* Trava/destrava o restante da página com inert enquanto o modal está aberto */
/*---------------------------------------------------------------------------*/
function setBackgroundInert(shouldLock) {
    const header = document.querySelector('header.site-header');
    const mainContent = document.querySelector('body main');
    const footer = document.querySelector('footer.site-footer');

    [header, mainContent, footer].forEach((section) => {
        if (section) {
            section.inert = shouldLock;
        }
    });
}
