/**
 * @fileoverview Password reset page controller.
 * Validates password complexity and confirmation, submits the reset token to the
 * API, locks sensitive password inputs after success, and starts redirect countdown.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';
import {
    bindInputReset,
    validatePasswordPair,
    initPostInteractionValidation
} from './ui/form-helpers.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';
import {
    initPasswordStrengthMeters,
    initPasswordMatchIndicators,
    storePasswordCredential
} from './ui/password-strength.js';
import { startRedirectCountdown } from './ui/countdown.js';

document.addEventListener('DOMContentLoaded', () => {
    const resetPasswordForm = document.getElementById('resetPasswordForm');
    const resetTokenInput = document.getElementById('resetToken');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const confirmPasswordInput = document.getElementById('confirmPasswordInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');
    const countdownWrapper = document.getElementById('countdownWrapper');
    const countdownNumber = document.getElementById('countdownNumber');
    const resetLoginLinkGroup = document.getElementById('resetLoginLinkGroup');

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

    const togglePasswordButtons = resetPasswordForm.querySelectorAll('button.btn-toggle-password');
    const resetToken = resetTokenInput.value.trim();
    const passwordInputs = [passwordInput, confirmPasswordInput];
    let isSubmitting = false;

    bindInputReset(passwordInputs, feedbackMessage);
    initPostInteractionValidation(resetPasswordForm);
    initPasswordVisibilityToggles(resetPasswordForm);
    initPasswordStrengthMeters(resetPasswordForm);
    initPasswordMatchIndicators(resetPasswordForm);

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

        if (!validatePasswordPair(passwordInput, confirmPasswordInput, feedbackMessage)) return;

        const originalBtnHtml = setButtonLoading(submitBtn, 'Salvando Nova Senha...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const newPassword = passwordInput.value;
            const responseData = await postJsonSafe(
                '/api/auth/reset-password',
                { resetToken, password: newPassword },
                { defaultErrorMessage: 'Não foi possível alterar a senha.' }
            );

            requestSucceeded = true;
            lockPasswordFields(passwordInputs, togglePasswordButtons);

            if (resetLoginLinkGroup) {
                resetLoginLinkGroup.classList.add('hidden');
                resetLoginLinkGroup.setAttribute('aria-hidden', 'true');
            }

            // Prompt browser password managers to update immediately instead of waiting for redirect
            storePasswordCredential(emailInput ? emailInput.value : '', newPassword);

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
                initialSeconds: 15,
                redirectPath: '/'
            });
        } catch (error) {
            console.error('Error resetting password:', error);
            setFeedbackState(feedbackMessage, 'error', getFriendlyErrorMessage(error));
        } finally {
            isSubmitting = false;
            if (!requestSucceeded) {
                restoreButton(submitBtn, originalBtnHtml);
            }
        }
    });
});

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
        inputElement.dispatchEvent(new Event('input', { bubbles: true }));
        inputElement.disabled = true;
    });

    toggleButtons.forEach((toggleBtn) => {
        toggleBtn.remove();
    });
}
