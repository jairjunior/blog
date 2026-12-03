/******************************************************************************
 * PÁGINA DE REDEFINIÇÃO DE SENHA
 * Valida a nova senha (complexidade e confirmação), envia o token de reset
 * para a API, trava os campos após sucesso e redireciona automaticamente.
 *****************************************************************************/

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isStrongPassword } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';
import { startRedirectCountdown } from './ui/countdown.js';


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const resetPasswordForm = document.getElementById('resetPasswordForm');
    const resetTokenInput = document.getElementById('resetToken');
    const passwordInput = document.getElementById('passwordInput');
    const confirmPasswordInput = document.getElementById('confirmPasswordInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');
    const togglePasswordButtons = document.querySelectorAll('button.btn-toggle-password');
    const countdownWrapper = document.getElementById('countdownWrapper');
    const countdownNumber = document.getElementById('countdownNumber');

    if (!resetPasswordForm || !resetTokenInput || !passwordInput ||
        !confirmPasswordInput || !feedbackMessage || !submitBtn) {
        return;
    }

    const resetToken = resetTokenInput.value.trim();
    const passwordInputs = [passwordInput, confirmPasswordInput];
    let isSubmitting = false;

    // Limpa feedback visual e validade customizada ao digitar
    passwordInputs.forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    // Configura alternância de visibilidade para todos os campos de senha
    initPasswordVisibilityToggles(resetPasswordForm);

    // Submissão do formulário de redefinição de senha
    resetPasswordForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        if (!resetToken) {
            setFeedbackState(
                feedbackMessage,
                'error',
                'Token de redefinição ausente. Solicite um novo link de recuperação.'
            );
            return;
        }

        if (!resetPasswordForm.checkValidity()) {
            resetPasswordForm.reportValidity();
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
                'A senha informada não atende aos requisitos mínimos estabelecidos.'
            );
            passwordInput.focus();
            return;
        }

        const originalBtnHtml = setButtonLoading(submitBtn, 'Salvando Nova Senha...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/reset-password',
                { resetToken, password },
                { defaultErrorMessage: 'Não foi possível alterar a senha.' }
            );

            requestSucceeded = true;
            lockPasswordFields(passwordInputs, togglePasswordButtons);

            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Senha alterada com sucesso! Você será redirecionado para a página inicial em alguns segundos.'
            );
            submitBtn.innerHTML = originalBtnHtml;
            startRedirectCountdown({
                numberEl: countdownNumber,
                wrapperEl: countdownWrapper,
                initialSeconds: 20,
                redirectPath: '/'
            });
        } catch (error) {
            console.error('ERRO ao redefinir senha:', error);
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


/*---------------------------------------------------------------------------*/
/* Bloqueia os campos de senha após conclusão da redefinição                  */
/*---------------------------------------------------------------------------*/
/**
 * Limpa valores sensíveis dos inputs de senha, desabilita-os e remove os
 * botões de alternância para evitar alterações pós-sucesso.
 *
 * @param {HTMLInputElement[]} passwordInputs - Inputs de nova senha e confirmação.
 * @param {NodeListOf<HTMLButtonElement>} toggleButtons - Botões de exibir/ocultar senha.
 */
function lockPasswordFields(passwordInputs, toggleButtons) {
    passwordInputs.forEach((inputElement) => {
        inputElement.value = '';
        inputElement.disabled = true;
    });

    toggleButtons.forEach((toggleBtn) => {
        toggleBtn.remove();
    });
}
