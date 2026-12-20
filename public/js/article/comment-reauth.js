/**
 * @fileoverview Session-expired reauthentication modal controller for article
 * comments. Prompts the user for credentials in-place via a Promise-based
 * interface without owning comment submission or retry logic.
 */

import { postJson, getFriendlyErrorMessage } from '../core/http.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { validateEmailField, initPostInteractionValidation } from '../ui/form-helpers.js';
import { createModalController } from '../ui/modal.js';
import { initPasswordVisibilityToggles } from '../ui/password-toggle.js';

/**
 * Initializes the reauthentication modal and returns a Promise-based
 * `requestReauthentication(triggerEl)` prompt that resolves to `true` after
 * a successful `/api/auth/login` or `false` if cancelled/unavailable.
 *
 * @returns {{ requestReauthentication: (triggerEl?: HTMLElement | null) => Promise<boolean> }}
 */
export function initReauthModal() {
    const reauthModal = document.getElementById('reauthModal');
    const reauthCloseBtn = document.getElementById('reauthCloseBtn');
    const reauthModalForm = document.getElementById('reauthModalForm');
    const modalEmailInput = document.getElementById('modalEmail');
    const modalPasswordInput = document.getElementById('modalPassword');
    const modalLoginFeedback = document.getElementById('modalLoginFeedbackMessage');

    if (!reauthModal || !reauthModalForm || !modalEmailInput || !modalPasswordInput) {
        return { requestReauthentication: async () => false };
    }

    let isSubmittingReauth = false;
    let pendingPromise = null;
    let resolvePending = null;

    const settlePending = (authenticated) => {
        if (!resolvePending) return;
        const resolve = resolvePending;
        pendingPromise = null;
        resolvePending = null;
        resolve(authenticated);
    };

    const modalController = createModalController({
        modalEl: reauthModal,
        openClass: 'is-open',
        initialFocusEl: modalEmailInput,
        canClose: () => !isSubmittingReauth,
        onClose: () => {
            if (modalLoginFeedback) modalLoginFeedback.textContent = '';
            modalPasswordInput.value = '';
            settlePending(false);
        }
    });

    if (reauthCloseBtn) {
        reauthCloseBtn.addEventListener('click', () => {
            modalController.close({ restoreFocus: true });
        });
    }

    const reauthSubmitBtn = reauthModalForm.querySelector('button[type="submit"]');
    initPostInteractionValidation(reauthModalForm);
    initPasswordVisibilityToggles(reauthModalForm);

    reauthModalForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmittingReauth) return;

        modalEmailInput.value = modalEmailInput.value.trim();
        if (modalLoginFeedback) modalLoginFeedback.textContent = '';

        if (!reauthModalForm.checkValidity()) {
            reauthModalForm.reportValidity();
            return;
        }

        if (!validateEmailField(modalEmailInput)) {
            return;
        }

        const email = modalEmailInput.value;
        const password = modalPasswordInput.value;
        const originalReauthHtml = setButtonLoading(reauthSubmitBtn, 'Autenticando...');
        isSubmittingReauth = true;

        try {
            const loginResult = await postJson('/api/auth/login', { email, password });
            if (!loginResult.ok) {
                if (modalLoginFeedback) {
                    modalLoginFeedback.textContent =
                        loginResult.data.messagePt || 'E-mail e/ou senha inválidos.';
                }
                return;
            }

            settlePending(true);
            modalController.close({ force: true });
        } catch (error) {
            console.error('Error in reauthentication modal:', error);
            if (modalLoginFeedback) {
                modalLoginFeedback.textContent = getFriendlyErrorMessage(
                    error,
                    'Erro de conexão com o servidor. Tente novamente.'
                );
            }
        } finally {
            isSubmittingReauth = false;
            restoreButton(reauthSubmitBtn, originalReauthHtml);
        }
    });

    return {
        requestReauthentication: (triggerEl = null) => {
            if (pendingPromise) {
                return pendingPromise;
            }
            const { promise, resolve } = Promise.withResolvers();
            pendingPromise = promise;
            resolvePending = resolve;
            modalController.open(triggerEl);
            return pendingPromise;
        }
    };
}
