/**
 * @fileoverview Password recovery request page controller.
 * Normalizes and validates the email input before requesting a reset link from
 * the authentication API.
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
    validateEmailField,
    getHoneypotValue,
    initPostInteractionValidation
} from './ui/form-helpers.js';

document.addEventListener('DOMContentLoaded', () => {
    const forgotForm = document.getElementById('forgotForm');
    const emailInput = document.getElementById('emailInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (!forgotForm || !emailInput || !feedbackMessage || !submitBtn) return;

    let isSubmitting = false;

    bindInputReset([emailInput], feedbackMessage);
    initPostInteractionValidation(forgotForm);

    forgotForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);
        emailInput.value = emailInput.value.trim();

        if (!forgotForm.checkValidity()) {
            forgotForm.reportValidity();
            return;
        }

        if (!validateEmailField(emailInput)) return;

        const originalBtnHtml = setButtonLoading(submitBtn, 'Enviando...');
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/forgot-password',
                { email: emailInput.value, companyFax: getHoneypotValue(forgotForm) },
                { defaultErrorMessage: 'Não foi possível processar a solicitação.' }
            );

            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
            );
            // Reset the form rather than clearing `.value` directly so native :user-invalid/:user-valid return to pristine state
            forgotForm.reset();
        } catch (error) {
            console.error('Error requesting password reset:', error);
            setFeedbackState(feedbackMessage, 'error', getFriendlyErrorMessage(error));
        } finally {
            isSubmitting = false;
            restoreButton(submitBtn, originalBtnHtml);
        }
    });
});
