/******************************************************************************
 * PÁGINA DE CADASTRO DE NOVO USUÁRIO
 * Valida os campos no cliente (e-mail, complexidade e confirmação de senha),
 * envia os dados para a API e gerencia alternância de visibilidade de senha.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Constantes de UI e regras de validação                                     */
/*---------------------------------------------------------------------------*/
const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;

const OPEN_EYE_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
        <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/>
    </svg>
`;

const CLOSED_EYE_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M20 9C20 9 19.6797 9.66735 19 10.5144M12 14C10.392 14 9.04786 13.5878 7.94861 13M12 14C13.608 14 14.9521 13.5878 16.0514 13M12 14V17.5M4 9C4 9 4.35367 9.73682 5.10628 10.6448M7.94861 13L5 16M7.94861 13C6.6892 12.3266 5.75124 11.4228 5.10628 10.6448M16.0514 13L18.5 16M16.0514 13C17.3818 12.2887 18.3535 11.3202 19 10.5144M5.10628 10.6448L2 12M19 10.5144L22 12"/>
    </svg>
`;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
// Mínimo 8 caracteres, 1 maiúscula, 1 minúscula, 1 número e 1 caractere especial
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#.\-_])[A-Za-z\d@$!%*?&#.\-_]{8,}$/;
const REQUEST_TIMEOUT_MS = 15000;


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const registerForm = document.getElementById('registerForm');
    const firstNameInput = document.getElementById('firstNameInput');
    const lastNameInput = document.getElementById('lastNameInput');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const confirmPasswordInput = document.getElementById('confirmPasswordInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (!registerForm || !firstNameInput || !lastNameInput || !emailInput ||
        !passwordInput || !confirmPasswordInput || !feedbackMessage || !submitBtn) {
        return;
    }

    let isSubmitting = false;
    const formInputs = [firstNameInput, lastNameInput, emailInput, passwordInput, confirmPasswordInput];

    // Limpa feedback e validade customizada quando o usuário edita qualquer campo
    formInputs.forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    // Configura alternância de visibilidade para todos os campos de senha
    initPasswordVisibilityToggles();

    // Submissão do formulário de cadastro
    registerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        const firstName = firstNameInput.value.trim();
        const lastName = lastNameInput.value.trim();
        const email = emailInput.value.trim();
        firstNameInput.value = firstName;
        lastNameInput.value = lastName;
        emailInput.value = email;

        if (!registerForm.checkValidity()) {
            registerForm.reportValidity();
            return;
        }

        if (!EMAIL_REGEX.test(email)) {
            emailInput.setCustomValidity('Por favor, insira um e-mail no formato válido (ex: nome@dominio.com).');
            emailInput.reportValidity();
            return;
        }

        const password = passwordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        if (password !== confirmPassword) {
            setFeedbackState(feedbackMessage, 'error', 'As senhas informadas não correspondem.');
            confirmPasswordInput.focus();
            return;
        }

        if (!PASSWORD_REGEX.test(password)) {
            setFeedbackState(
                feedbackMessage,
                'error',
                'A senha informada não atende aos requisitos mínimos de complexidade.'
            );
            passwordInput.focus();
            return;
        }

        const payload = { firstName, lastName, email, password };
        const originalBtnHtml = submitBtn.innerHTML;
        submitBtn.innerHTML = `${GEAR_SPINNER_SVG} <span>Cadastrando...</span>`;
        submitBtn.disabled = true;
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe('/api/auth/register', payload);

            requestSucceeded = true;
            const targetUrl = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/informacoes-para-verificar-conta';
            window.location.href = targetUrl;
        } catch (error) {
            console.error('ERRO ao cadastrar usuário:', error);
            const friendlyMessage = error?.isApiError && error.message
                ? error.message
                : 'Ocorreu um erro interno ao processar a solicitação. Tente novamente em instantes.';
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            if (!requestSucceeded) {
                submitBtn.innerHTML = originalBtnHtml;
                submitBtn.disabled = false;
            }
        }
    });
});


/*---------------------------------------------------------------------------*/
/* Configura os botões de exibir/ocultar senha no formulário                  */
/*---------------------------------------------------------------------------*/
function initPasswordVisibilityToggles() {
    const passwordGroups = document.querySelectorAll('div.password-wrapper');
    passwordGroups.forEach((passwordGroup) => {
        const inputElement = passwordGroup.querySelector('input[type="password"], input[type="text"]');
        const toggleBtn = passwordGroup.querySelector('button.btn-toggle-password');
        if (!inputElement || !toggleBtn) return;

        toggleBtn.addEventListener('click', () => {
            const willShowPassword = inputElement.type === 'password';
            inputElement.type = willShowPassword ? 'text' : 'password';
            toggleBtn.innerHTML = willShowPassword ? OPEN_EYE_SVG : CLOSED_EYE_SVG;

            const label = willShowPassword ? 'Ocultar senha' : 'Visualizar senha';
            toggleBtn.setAttribute('aria-label', label);
            toggleBtn.setAttribute('title', label);
            toggleBtn.setAttribute('aria-pressed', String(willShowPassword));
        });
    });
}


/*---------------------------------------------------------------------------*/
/* Validação Zero-Trust no cliente contra Open Redirect (CWE-601)             */
/*---------------------------------------------------------------------------*/
function isSafeInternalRedirect(url) {
    return typeof url === 'string' &&
        url.startsWith('/') &&
        !url.startsWith('//') &&
        !url.includes('\\');
}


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
            const apiError = new Error(responseData.messagePt || 'Não foi possível concluir o cadastro.');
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
