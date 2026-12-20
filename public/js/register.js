/**
 * @fileoverview Account registration page controller.
 * Validates user profile fields, email format, password complexity, and password
 * confirmation before submitting to the registration API.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isSafeInternalRedirect } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';
import {
    bindInputReset,
    validateEmailField,
    validatePasswordPair,
    getHoneypotValue,
    initPostInteractionValidation
} from './ui/form-helpers.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';
import { initPasswordStrengthMeters, initPasswordMatchIndicators } from './ui/password-strength.js';

document.addEventListener('DOMContentLoaded', () => {
    const registerForm = document.getElementById('registerForm');
    const firstNameInput = document.getElementById('firstNameInput');
    const lastNameInput = document.getElementById('lastNameInput');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const confirmPasswordInput = document.getElementById('confirmPasswordInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (
        !registerForm ||
        !firstNameInput ||
        !lastNameInput ||
        !emailInput ||
        !passwordInput ||
        !confirmPasswordInput ||
        !feedbackMessage ||
        !submitBtn
    ) {
        return;
    }

    let isSubmitting = false;

    bindInputReset(
        [firstNameInput, lastNameInput, emailInput, passwordInput, confirmPasswordInput],
        feedbackMessage
    );
    initPostInteractionValidation(registerForm);
    initPasswordVisibilityToggles(registerForm);
    initPasswordStrengthMeters(registerForm);
    initPasswordMatchIndicators(registerForm);

    registerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        firstNameInput.value = firstNameInput.value.trim();
        lastNameInput.value = lastNameInput.value.trim();
        emailInput.value = emailInput.value.trim();

        if (!registerForm.checkValidity()) {
            registerForm.reportValidity();
            return;
        }

        if (!validateEmailField(emailInput)) return;
        if (!validatePasswordPair(passwordInput, confirmPasswordInput, feedbackMessage)) return;

        const payload = {
            firstName: firstNameInput.value,
            lastName: lastNameInput.value,
            email: emailInput.value,
            password: passwordInput.value,
            companyFax: getHoneypotValue(registerForm)
        };

        const originalBtnHtml = setButtonLoading(submitBtn, 'Cadastrando...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe('/api/auth/register', payload, {
                defaultErrorMessage: 'Não foi possível concluir o cadastro.'
            });

            requestSucceeded = true;
            // Zero-Trust validation before redirecting (CWE-601)
            window.location.href = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/informacoes-para-verificar-conta';
        } catch (error) {
            console.error('Error registering user:', error);
            setFeedbackState(feedbackMessage, 'error', getFriendlyErrorMessage(error));
        } finally {
            isSubmitting = false;
            if (!requestSucceeded) {
                restoreButton(submitBtn, originalBtnHtml);
            }
        }
    });
});
