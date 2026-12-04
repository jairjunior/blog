/**
 * @fileoverview Password reset page controller.
 * Validates password complexity and confirmation, submits the reset token to the
 * API, locks sensitive password inputs after success, and starts redirect countdown.
 */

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

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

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

    if (
        !resetPasswordForm ||
        !resetTokenInput ||
        !passwordInput ||
        !confirmPasswordInput ||
        !feedbackMessage ||
        !submitBtn
    ) {
        return;
    }

    const resetToken = resetTokenInput.value.trim();
    const passwordInputs = [passwordInput, confirmPasswordInput];
    let isSubmitting = false;

    // Clear feedback and custom validity when editing password fields
    passwordInputs.forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    initPasswordVisibilityToggles(resetPasswordForm);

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
            console.error('Error resetting password:', error);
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

/* ==========================================================================
 * Post-Reset Field Locking
 * ========================================================================== */

/**
 * Clears sensitive password values from inputs, disables them, and removes
 * visibility toggle buttons after password reset succeeds.
 *
 * @param {HTMLInputElement[]} passwordInputs - Password and confirmation input elements.
 * @param {NodeListOf<HTMLButtonElement>} toggleButtons - Associated visibility toggle buttons.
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
