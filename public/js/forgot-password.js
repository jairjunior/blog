/******************************************************************************
 * PÁGINA DE SOLICITAÇÃO DE RECUPERAÇÃO DE SENHA
 * Valida o e-mail informado e envia a solicitação de envio do link de
 * redefinição para a API de autenticação.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Constantes de UI e validação                                               */
/*---------------------------------------------------------------------------*/
const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const REQUEST_TIMEOUT_MS = 15000;


/*---------------------------------------------------------------------------*/
/* Inicialização do formulário                                                */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const forgotForm = document.getElementById('forgotForm');
    const emailInput = document.getElementById('emailInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (!forgotForm || !emailInput || !feedbackMessage || !submitBtn) return;

    let isSubmitting = false;

    // Limpa validade customizada e feedback visual ao digitar
    emailInput.addEventListener('input', () => {
        emailInput.setCustomValidity('');
        clearFeedbackState(feedbackMessage);
    });

    // Submissão do formulário de recuperação
    forgotForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        const normalizedEmail = emailInput.value.trim();
        emailInput.value = normalizedEmail;

        if (!forgotForm.checkValidity()) {
            forgotForm.reportValidity();
            return;
        }

        if (!EMAIL_REGEX.test(normalizedEmail)) {
            emailInput.setCustomValidity('Por favor, insira um e-mail válido (ex: nome@dominio.com).');
            emailInput.reportValidity();
            return;
        }

        emailInput.setCustomValidity('');

        const originalBtnHtml = submitBtn.innerHTML;
        submitBtn.innerHTML = `${GEAR_SPINNER_SVG} <span>Enviando...</span>`;
        submitBtn.disabled = true;
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe('/api/auth/forgot-password', { email: normalizedEmail });

            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
            );
            emailInput.value = '';
        } catch (error) {
            console.error('ERRO ao solicitar recuperação de senha:', error);
            const friendlyMessage = error?.isApiError && error.message
                ? error.message
                : 'Ocorreu um erro interno ao processar a solicitação. Tente novamente em instantes.';
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            submitBtn.innerHTML = originalBtnHtml;
            submitBtn.disabled = false;
        }
    });
});


/*---------------------------------------------------------------------------*/
/* Realiza requisição POST JSON com timeout (AbortController) e tratamento    */
/* seguro de respostas não-JSON sem vazar exceções técnicas na UI.            */
/*---------------------------------------------------------------------------*/
async function postJsonSafe(url, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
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
        const responseData = contentType.includes('application/json')
            ? await response.json().catch(() => ({}))
            : {};

        if (!response.ok) {
            const apiError = new Error(responseData.messagePt || 'Não foi possível processar a solicitação.');
            apiError.isApiError = true;
            throw apiError;
        }

        return responseData;
    } catch (error) {
        if (error?.name === 'AbortError') {
            const timeoutError = new Error('O servidor demorou para responder. Tente novamente em instantes.');
            timeoutError.isApiError = true;
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}


/*---------------------------------------------------------------------------*/
/* Utilitários de feedback visual e acessível (WAI-ARIA)                      */
/*---------------------------------------------------------------------------*/
function clearFeedbackState(element) {
    element.className = 'feedback-message';
    element.removeAttribute('role');
    element.textContent = '';
}

function setFeedbackState(element, type, message) {
    element.setAttribute('role', type === 'error' ? 'alert' : 'status');
    element.className = `feedback-message ${type}`;
    element.textContent = message;
}
