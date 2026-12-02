/******************************************************************************
 * PÁGINA DE CADASTRO DE NOVO USUÁRIO
 * Valida os campos no cliente (e-mail, complexidade e confirmação de senha),
 * envia os dados para a API e gerencia alternância de visibilidade de senha.
 *****************************************************************************/

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import {
    isValidEmail,
    isStrongPassword,
    isSafeInternalRedirect
} from './core/validators.js';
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
    initPasswordVisibilityToggles(registerForm);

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

        if (!isValidEmail(email)) {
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

        if (!isStrongPassword(password)) {
            setFeedbackState(
                feedbackMessage,
                'error',
                'A senha informada não atende aos requisitos mínimos de complexidade.'
            );
            passwordInput.focus();
            return;
        }

        const originalBtnHtml = setButtonLoading(submitBtn, 'Cadastrando...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/register',
                { firstName, lastName, email, password },
                { defaultErrorMessage: 'Não foi possível concluir o cadastro.' }
            );

            requestSucceeded = true;
            const targetUrl = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/informacoes-para-verificar-conta';
            window.location.href = targetUrl;
        } catch (error) {
            console.error('ERRO ao cadastrar usuário:', error);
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
