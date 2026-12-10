/**
 * @fileoverview Danger Zone — LGPD Account Deletion Modal controller
 * (`#deleteAccountModal`, `DELETE /api/account`).
 */

import { deleteJson, getFriendlyErrorMessage } from '../core/http.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { createModalController } from '../ui/modal.js';
import { startRedirectCountdown } from '../ui/countdown.js';
import { setAccountFeedback } from './shared.js';

const DELETE_CONFIRM_PHRASE = 'OUT OF BOUNDS';

/**
 * Initializes `#deleteAccountModal`, requiring current password + exact
 * `"OUT OF BOUNDS"` confirmation phrase and running a 4-second safe redirect
 * countdown after permanent deletion.
 */
export function initDeleteAccountModal() {
    const openBtn = document.getElementById('openDeleteAccountModalBtn');
    const modalEl = document.getElementById('deleteAccountModal');
    const closeBtn = document.getElementById('deleteAccountCloseBtn');
    const cancelBtn = document.getElementById('deleteAccountCancelBtn');
    const formStateEl = document.getElementById('deleteAccountFormState');
    const successStateEl = document.getElementById('deleteAccountSuccessState');
    const form = document.getElementById('deleteAccountForm');
    const passwordInput = document.getElementById('deleteAccountPassword');
    const phraseInput = document.getElementById('deleteAccountConfirmPhrase');
    const feedbackEl = document.getElementById('deleteAccountFeedback');
    const confirmBtn = document.getElementById('deleteAccountConfirmBtn');
    const countdownNumEl = document.getElementById('deleteCountdownNumber');
    const countdownWrapperEl = document.getElementById('deleteRedirectWrapper');

    if (!openBtn || !modalEl || !form || !passwordInput || !phraseInput || !confirmBtn) return;

    let isDeleting = false;
    let isDeleted = false;

    const syncConfirmButtonState = () => {
        const matchesPhrase = phraseInput.value.trim() === DELETE_CONFIRM_PHRASE;
        const hasPassword = passwordInput.value.length > 0;
        confirmBtn.disabled = isDeleting || !matchesPhrase || !hasPassword;
    };

    const modalController = createModalController({
        modalEl,
        openClass: 'is-open',
        initialFocusEl: passwordInput,
        returnFocusEl: openBtn,
        canClose: () => !isDeleting && !isDeleted,
        onClose: () => {
            form.reset();
            setAccountFeedback(feedbackEl, '', '');
            syncConfirmButtonState();
        }
    });

    openBtn.addEventListener('click', () => {
        syncConfirmButtonState();
        modalController.open(openBtn);
    });

    closeBtn?.addEventListener('click', () => {
        modalController.close({ restoreFocus: true });
    });

    cancelBtn?.addEventListener('click', () => {
        modalController.close({ restoreFocus: true });
    });

    [passwordInput, phraseInput].forEach((input) => {
        input.addEventListener('input', () => {
            setAccountFeedback(feedbackEl, '', '');
            syncConfirmButtonState();
        });
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isDeleting || isDeleted) return;

        const confirmationText = phraseInput.value.trim();
        if (confirmationText !== DELETE_CONFIRM_PHRASE) {
            setAccountFeedback(
                feedbackEl,
                'error',
                'Digite exatamente "OUT OF BOUNDS" para confirmar a exclusão.'
            );
            phraseInput.focus();
            return;
        }

        setAccountFeedback(feedbackEl, '', '');
        const originalHtml = setButtonLoading(confirmBtn, 'Excluindo conta...');
        isDeleting = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (closeBtn) closeBtn.disabled = true;

        try {
            const { ok, data } = await deleteJson('/api/account', {
                payload: {
                    currentPassword: passwordInput.value,
                    confirmationText
                }
            });

            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível excluir sua conta.'
                );
                return;
            }

            isDeleted = true;
            closeBtn?.classList.add('hidden');
            formStateEl?.classList.add('hidden');
            successStateEl?.classList.remove('hidden');
            successStateEl?.setAttribute('aria-hidden', 'false');

            startRedirectCountdown({
                numberEl: countdownNumEl,
                wrapperEl: countdownWrapperEl,
                initialSeconds: 4,
                redirectPath: '/'
            });
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao excluir sua conta.')
            );
        } finally {
            isDeleting = false;
            if (!isDeleted) {
                restoreButton(confirmBtn, originalHtml);
                if (cancelBtn) cancelBtn.disabled = false;
                if (closeBtn) closeBtn.disabled = false;
                syncConfirmButtonState();
            }
        }
    });
}
