/******************************************************************************
 * PÁGINA DE LOGIN
 * Gerencia validação de entrada, autenticação via API, proteção contra
 * redirecionamento aberto (Open Redirect) no cliente e alternância de senha.
 *****************************************************************************/

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail, isSafeInternalRedirect } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const redirectToInput = document.getElementById('redirectTo');
    const submitBtn = document.getElementById('submitBtn');

    if (!loginForm || !feedbackMessage || !emailInput || !passwordInput || !submitBtn) return;

    let isSubmitting = false;

    // Limpa mensagens de erro e validade customizada quando o usuário digita
    [emailInput, passwordInput].forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    // Alternância acessível entre exibir e ocultar a senha
    initPasswordVisibilityToggles(loginForm);

    // Submissão do formulário de login
    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        const email = emailInput.value.trim();
        emailInput.value = email;

        if (!loginForm.checkValidity()) {
            loginForm.reportValidity();
            return;
        }

        if (!isValidEmail(email)) {
            emailInput.setCustomValidity('Por favor, insira um e-mail válido (ex: nome@dominio.com).');
            emailInput.reportValidity();
            return;
        }

        const password = passwordInput.value;
        const redirectTo = redirectToInput ? redirectToInput.value : '/';

        const originalBtnHtml = setButtonLoading(submitBtn, 'Realizando Login...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/login',
                { email, password, redirectTo },
                { defaultErrorMessage: 'E-mail e/ou senha inválidos.' }
            );

            requestSucceeded = true;
            const targetUrl = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/';
            window.location.href = targetUrl;
        } catch (error) {
            console.error('ERRO ao realizar login:', error);
            const friendlyMessage = getFriendlyErrorMessage(error);
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            if (!requestSucceeded) {
                restoreButton(submitBtn, originalBtnHtml);
            }
        }
    });
});
