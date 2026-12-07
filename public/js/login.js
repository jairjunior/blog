/**
 * @fileoverview Login page form controller.
 * Handles email normalization, validation, authentication requests, password
 * visibility toggling, and client-side Open Redirect protection (CWE-601).
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail, isSafeInternalRedirect } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';
import { initPasswordVisibilityToggles } from './ui/password-toggle.js';

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const emailInput = document.getElementById('emailInput');
    const passwordInput = document.getElementById('passwordInput');
    const redirectToInput = document.getElementById('redirectTo');
    const submitBtn = document.getElementById('submitBtn');

    if (!loginForm || !feedbackMessage || !emailInput || !passwordInput || !submitBtn) return;

    let isSubmitting = false;

    // Clear error banners and custom validity messages as the user edits inputs
    [emailInput, passwordInput].forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    initPasswordVisibilityToggles(loginForm);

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
            emailInput.setCustomValidity(
                'Por favor, insira um e-mail válido (ex: nome@dominio.com).'
            );
            emailInput.reportValidity();
            return;
        }

        const password = passwordInput.value;
        const redirectTo = redirectToInput ? redirectToInput.value : '/';
        const companyFax = loginForm.elements.companyFax ? loginForm.elements.companyFax.value : '';

        const originalBtnHtml = setButtonLoading(submitBtn, 'Realizando Login...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/login',
                { email, password, redirectTo, companyFax },
                { defaultErrorMessage: 'E-mail e/ou senha inválidos.' }
            );

            requestSucceeded = true;
            // Zero-Trust check on client before navigating (CWE-601)
            const targetUrl = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/';
            window.location.href = targetUrl;
        } catch (error) {
            console.error('Error during login:', error);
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
