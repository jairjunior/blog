/**
 * @fileoverview Login page form controller.
 * Handles email normalization, validation, authentication requests, password
 * visibility toggling, and client-side Open Redirect protection (CWE-601).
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
    getHoneypotValue,
    initPostInteractionValidation
} from './ui/form-helpers.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';

document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const redirectToInput = document.getElementById('redirectTo');
    const submitBtn = document.getElementById('submitBtn');

    if (!loginForm || !feedbackMessage || !emailInput || !passwordInput || !submitBtn) return;

    let isSubmitting = false;

    bindInputReset([emailInput, passwordInput], feedbackMessage);
    initPostInteractionValidation(loginForm);
    initPasswordVisibilityToggles(loginForm);

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);
        emailInput.value = emailInput.value.trim();

        if (!loginForm.checkValidity()) {
            loginForm.reportValidity();
            return;
        }

        if (!validateEmailField(emailInput)) return;

        const payload = {
            email: emailInput.value,
            password: passwordInput.value,
            redirectTo: redirectToInput ? redirectToInput.value : '/',
            companyFax: getHoneypotValue(loginForm)
        };

        const originalBtnHtml = setButtonLoading(submitBtn, 'Realizando Login...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe('/api/auth/login', payload, {
                defaultErrorMessage: 'E-mail e/ou senha inválidos.'
            });

            requestSucceeded = true;
            // Zero-Trust check on client before navigating (CWE-601)
            window.location.href = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/';
        } catch (error) {
            console.error('Error during login:', error);
            setFeedbackState(feedbackMessage, 'error', getFriendlyErrorMessage(error));
        } finally {
            isSubmitting = false;
            if (!requestSucceeded) {
                restoreButton(submitBtn, originalBtnHtml);
            }
        }
    });
});
