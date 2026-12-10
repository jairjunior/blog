/**
 * @fileoverview Personal profile & password-gated email update controller
 * (`#accountProfileForm`, `PUT /api/account/profile`).
 */

import { putJson, getFriendlyErrorMessage } from '../core/http.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { validateEmailField } from '../ui/form-helpers.js';
import { setAccountFeedback, syncAvatarInitialFromName } from './shared.js';

/**
 * Initializes `#accountProfileForm`, revealing the current-password confirmation
 * field only when the email address is modified and syncing header identity +
 * initial-letter fallback immediately on save.
 */
export function initProfileForm() {
    const form = document.getElementById('accountProfileForm');
    const firstNameInput = document.getElementById('accountFirstName');
    const lastNameInput = document.getElementById('accountLastName');
    const emailInput = document.getElementById('accountEmail');
    const emailPasswordBox = document.getElementById('emailChangePasswordBox');
    const currentPasswordInput = document.getElementById('profileCurrentPassword');
    const feedbackEl = document.getElementById('profileFeedback');
    const submitBtn = document.getElementById('profileSubmitBtn');

    if (!form || !firstNameInput || !lastNameInput || !emailInput || !submitBtn) return;

    let originalEmail = (form.dataset.originalEmail || '').trim().toLowerCase();
    let isSubmitting = false;

    const isEmailModified = () => emailInput.value.trim().toLowerCase() !== originalEmail;

    const syncEmailPasswordBox = () => {
        const changed = isEmailModified();
        if (emailPasswordBox) {
            emailPasswordBox.classList.toggle('hidden', !changed);
            emailPasswordBox.setAttribute('aria-hidden', String(!changed));
        }
        if (currentPasswordInput) {
            currentPasswordInput.required = changed;
            if (!changed) {
                currentPasswordInput.value = '';
                currentPasswordInput.setCustomValidity('');
            }
        }
    };

    [firstNameInput, lastNameInput, emailInput, currentPasswordInput]
        .filter(Boolean)
        .forEach((input) => {
            input.addEventListener('input', () => {
                input.setCustomValidity('');
                setAccountFeedback(feedbackEl, '', '');
                if (input === emailInput) {
                    syncEmailPasswordBox();
                }
            });
        });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        firstNameInput.value = firstNameInput.value.trim();
        lastNameInput.value = lastNameInput.value.trim();
        emailInput.value = emailInput.value.trim().toLowerCase();
        setAccountFeedback(feedbackEl, '', '');

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        if (!validateEmailField(emailInput)) {
            return;
        }

        const payload = {
            firstName: firstNameInput.value,
            lastName: lastNameInput.value,
            email: emailInput.value
        };

        if (isEmailModified()) {
            if (!currentPasswordInput?.value) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    'Informe sua senha atual para alterar o endereço de e-mail.'
                );
                currentPasswordInput?.focus();
                return;
            }
            payload.currentPassword = currentPasswordInput.value;
        }

        const originalHtml = setButtonLoading(submitBtn, 'Salvando...');
        isSubmitting = true;

        try {
            const { ok, data } = await putJson('/api/account/profile', payload);
            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível atualizar os dados da conta.'
                );
                return;
            }

            // Update header dropdown identity and fallback initial letter immediately
            const dropdownName = document.querySelector('.dropdown-header-name');
            const dropdownEmail = document.querySelector('.dropdown-header-email');
            if (dropdownName) dropdownName.textContent = `${payload.firstName} ${payload.lastName}`;
            if (dropdownEmail) dropdownEmail.textContent = payload.email;
            syncAvatarInitialFromName(payload.firstName);

            if (data.emailChanged) {
                setAccountFeedback(
                    feedbackEl,
                    data.verificationEmailSent ? 'warning' : 'error',
                    data.messagePt
                );
                // Reload cleanly after short pause so header banner, preset locks & disabled drawer buttons sync with unverified state
                setTimeout(() => {
                    window.location.reload();
                }, 1800);
                return;
            }

            originalEmail = payload.email;
            form.dataset.originalEmail = originalEmail;
            syncEmailPasswordBox();
            setAccountFeedback(
                feedbackEl,
                'success',
                data.messagePt || 'Informações atualizadas com sucesso!'
            );
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao salvar suas informações.')
            );
        } finally {
            isSubmitting = false;
            restoreButton(submitBtn, originalHtml);
        }
    });
}
