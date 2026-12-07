/**
 * @fileoverview Password recovery request page controller.
 * Normalizes and validates the email input before requesting a reset link from
 * the authentication API.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const forgotForm = document.getElementById('forgotForm');
    const emailInput = document.getElementById('emailInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (!forgotForm || !emailInput || !feedbackMessage || !submitBtn) return;

    let isSubmitting = false;

    // Clear custom validity and status banner when editing email
    emailInput.addEventListener('input', () => {
        emailInput.setCustomValidity('');
        clearFeedbackState(feedbackMessage);
    });

    forgotForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        const normalizedEmail = emailInput.value.trim();
        emailInput.value = normalizedEmail;

        if (!forgotForm.checkValidity()) {
            forgotForm.reportValidity();
            return;
        }

        if (!isValidEmail(normalizedEmail)) {
            emailInput.setCustomValidity(
                'Por favor, insira um e-mail válido (ex: nome@dominio.com).'
            );
            emailInput.reportValidity();
            return;
        }

        emailInput.setCustomValidity('');

        const companyFax = forgotForm.elements.companyFax
            ? forgotForm.elements.companyFax.value
            : '';

        const originalBtnHtml = setButtonLoading(submitBtn, 'Enviando...');
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/forgot-password',
                { email: normalizedEmail, companyFax },
                { defaultErrorMessage: 'Não foi possível processar a solicitação.' }
            );

            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
            );
            emailInput.value = '';
        } catch (error) {
            console.error('Error requesting password reset:', error);
            const friendlyMessage = getFriendlyErrorMessage(error);
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            restoreButton(submitBtn, originalBtnHtml);
        }
    });
});
