/******************************************************************************
 * PÁGINA DE INSTRUÇÕES PARA CONFIRMAÇÃO DE E-MAIL
 * Controla o reenvio do link de ativação da conta e o temporizador (cooldown)
 * progressivo para prevenir cliques repetidos e abuso de SMTP.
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
const COOLDOWN_STEPS_SECONDS = [120, 180, 300]; // Escalonamento progressivo após cada reenvio


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const resendBtn = document.getElementById('resendBtn');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const emailDisplay = document.getElementById('userEmailDisplay');
    const verificationCard = document.getElementById('verificationCard');

    if (!resendBtn || !emailDisplay || !feedbackMessage) return;

    const userEmail = (emailDisplay.dataset.email || '').trim();
    const emailFailed = verificationCard?.dataset.emailFailed === 'true';
    const isFirstVisit = verificationCard?.dataset.firstVisit === 'true';

    let resendAttempts = 0;
    let isSubmitting = false;
    let activeCooldownTimer = null;

    const renderCooldownText = (seconds) => {
        const prefix = document.createTextNode('Aguarde');
        const badge = document.createElement('span');
        badge.textContent = String(seconds);
        const suffix = document.createTextNode('segundos para reenviar');
        resendBtn.replaceChildren(prefix, badge, suffix);
    };

    const startCooldown = (seconds) => {
        if (activeCooldownTimer) {
            clearInterval(activeCooldownTimer);
        }

        let remaining = seconds;
        resendBtn.disabled = true;
        renderCooldownText(remaining);

        activeCooldownTimer = setInterval(() => {
            remaining -= 1;
            if (remaining > 0) {
                renderCooldownText(remaining);
            } else {
                clearInterval(activeCooldownTimer);
                activeCooldownTimer = null;
                resendBtn.disabled = false;
                resendBtn.textContent = 'Reenviar e-mail de confirmação';
            }
        }, 1000);
    };

    // Apenas no primeiro acesso pós-cadastro sem falha inicial o botão inicia em cooldown de 60s.
    if (isFirstVisit && !emailFailed) {
        startCooldown(60);
    } else {
        resendBtn.disabled = false;
    }

    // Evento de clique no botão de reenvio
    resendBtn.addEventListener('click', async () => {
        if (isSubmitting || resendBtn.disabled) return;

        if (!userEmail) {
            setFeedbackState(feedbackMessage, 'error', 'Não foi possível identificar o e-mail da conta para reenvio.');
            return;
        }

        clearFeedbackState(feedbackMessage);

        const originalBtnText = resendBtn.textContent;
        resendBtn.innerHTML = `${GEAR_SPINNER_SVG} <span>Reenviando...</span>`;
        resendBtn.disabled = true;
        isSubmitting = true;
        let resendSucceeded = false;

        try {
            const responseData = await postJsonSafe('/api/auth/resend-verification-email', { email: userEmail });

            resendSucceeded = true;
            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt || 'Um novo link de confirmação foi enviado para o seu e-mail.'
            );

            const stepIndex = Math.min(resendAttempts, COOLDOWN_STEPS_SECONDS.length - 1);
            const nextCooldown = COOLDOWN_STEPS_SECONDS[stepIndex];
            resendAttempts += 1;
            startCooldown(nextCooldown);
        } catch (error) {
            console.error('ERRO ao reenviar e-mail de confirmação:', error);
            const friendlyMessage = error?.isApiError && error.message
                ? error.message
                : 'Ocorreu um erro interno ao processar a solicitação. Tente novamente em instantes.';
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            if (!resendSucceeded) {
                resendBtn.textContent = originalBtnText;
                resendBtn.disabled = false;
            }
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
            const apiError = new Error(responseData.messagePt || 'Não foi possível reenviar o e-mail de confirmação.');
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
    element.className = 'feedback-message hidden';
    element.removeAttribute('role');
    element.textContent = '';
}

function setFeedbackState(element, type, message) {
    element.setAttribute('role', type === 'error' ? 'alert' : 'status');
    element.className = `feedback-message ${type}`;
    element.textContent = message;
}
