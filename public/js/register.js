/**
 * @fileoverview Account registration page controller.
 * Validates user profile fields, email format, password complexity, and password
 * confirmation before submitting to the registration API.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail, isStrongPassword, isSafeInternalRedirect } from './core/validators.js';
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
    const formInputs = [
        firstNameInput,
        lastNameInput,
        emailInput,
        passwordInput,
        confirmPasswordInput
    ];

    // Clear feedback and custom validity messages on input
    formInputs.forEach((inputElement) => {
        inputElement.addEventListener('input', () => {
            inputElement.setCustomValidity('');
            clearFeedbackState(feedbackMessage);
        });
    });

    initPasswordVisibilityToggles(registerForm);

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
            emailInput.setCustomValidity(
                'Por favor, insira um e-mail no formato válido (ex: nome@dominio.com).'
            );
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

        const companyFax = registerForm.elements.companyFax
            ? registerForm.elements.companyFax.value
            : '';

        const originalBtnHtml = setButtonLoading(submitBtn, 'Cadastrando...');
        isSubmitting = true;
        let requestSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/register',
                { firstName, lastName, email, password, companyFax },
                { defaultErrorMessage: 'Não foi possível concluir o cadastro.' }
            );

            requestSucceeded = true;
            // Zero-Trust validation before redirecting (CWE-601)
            const targetUrl = isSafeInternalRedirect(responseData.redirectUrl)
                ? responseData.redirectUrl
                : '/informacoes-para-verificar-conta';
            window.location.href = targetUrl;
        } catch (error) {
            console.error('Error registering user:', error);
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
