/**
 * @fileoverview Password change form controller
 * (`#accountPasswordForm`, `PUT /api/account/password`).
 */

import { putJson, getFriendlyErrorMessage } from '../core/http.js';
import { isStrongPassword } from '../core/validators.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import {
    initPasswordStrengthMeters,
    initPasswordMatchIndicators,
    storePasswordCredential
} from '../ui/password-strength.js';
import { setAccountFeedback } from './shared.js';

/**
 * Initializes `#accountPasswordForm` with client-side strength, match, and
 * non-reuse checks mirroring the backend validators.
 */
export function initPasswordForm() {
    const form = document.getElementById('accountPasswordForm');
    const currentInput = document.getElementById('currentPasswordInput');
    const newInput = document.getElementById('newPasswordInput');
    const confirmInput = document.getElementById('confirmNewPasswordInput');
    const feedbackEl = document.getElementById('passwordFeedback');
    const submitBtn = document.getElementById('passwordSubmitBtn');

    if (!form || !currentInput || !newInput || !confirmInput || !submitBtn) return;

    initPasswordStrengthMeters(form);
    initPasswordMatchIndicators(form);

    let isSubmitting = false;

    [currentInput, newInput, confirmInput].forEach((input) => {
        input.addEventListener('input', () => {
            input.setCustomValidity('');
            setAccountFeedback(feedbackEl, '', '');
        });
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        setAccountFeedback(feedbackEl, '', '');

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        if (!isStrongPassword(newInput.value)) {
            setAccountFeedback(
                feedbackEl,
                'error',
                'A nova senha não atende aos requisitos mínimos de complexidade.'
            );
            newInput.focus();
            return;
        }

        if (newInput.value !== confirmInput.value) {
            setAccountFeedback(feedbackEl, 'error', 'A nova senha e a confirmação não coincidem.');
            confirmInput.focus();
            return;
        }

        if (newInput.value === currentInput.value) {
            setAccountFeedback(
                feedbackEl,
                'error',
                'A nova senha precisa ser diferente da sua senha atual.'
            );
            newInput.focus();
            return;
        }

        const originalHtml = setButtonLoading(submitBtn, 'Atualizando...');
        isSubmitting = true;

        try {
            const { ok, data } = await putJson('/api/account/password', {
                currentPassword: currentInput.value,
                newPassword: newInput.value,
                confirmPassword: confirmInput.value
            });

            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível alterar sua senha.'
                );
                return;
            }

            const usernameInput = form.querySelector('input[name="username"]');
            storePasswordCredential(usernameInput ? usernameInput.value : '', newInput.value);

            form.reset();
            setAccountFeedback(
                feedbackEl,
                'success',
                data.messagePt || 'Senha alterada com sucesso!'
            );
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao alterar sua senha.')
            );
        } finally {
            isSubmitting = false;
            restoreButton(submitBtn, originalHtml);
        }
    });
}
