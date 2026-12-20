/**
 * @fileoverview Contact page form and feedback modal controller.
 * Normalizes and validates contact inputs, submits JSON payloads with an
 * extended SMTP timeout, and displays an accessible status modal.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { setButtonLoading, restoreButton } from './ui/feedback.js';
import {
    validateEmailField,
    getHoneypotValue,
    initPostInteractionValidation
} from './ui/form-helpers.js';
import { createModalController } from './ui/modal.js';

// Extended timeout to accommodate outbound SMTP relay latency
const CONTACT_TIMEOUT_MS = 20000;

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('contactForm');
    const nameInput = document.getElementById('contactName');
    const emailInput = document.getElementById('contactEmail');
    const subjectSelect = document.getElementById('subject');
    const messageInput = document.getElementById('message');
    const submitButton = document.getElementById('contactSubmitBtn');
    const modal = document.getElementById('contactFeedbackModal');
    const modalCloseBtn = document.getElementById('contactModalCloseBtn');
    const modalActionBtn = document.getElementById('modalActionBtn');

    if (
        !form ||
        !nameInput ||
        !emailInput ||
        !subjectSelect ||
        !messageInput ||
        !submitButton ||
        !modal
    ) {
        return;
    }

    let isSubmitting = false;

    const modalController = createModalController({
        modalEl: modal,
        openClass: 'active',
        initialFocusEl: modalActionBtn,
        returnFocusEl: submitButton,
        focusDelayMs: 80
    });

    [modalCloseBtn, modalActionBtn].filter(Boolean).forEach((btn) => {
        btn.addEventListener('click', () => {
            modalController.close({ restoreFocus: true });
        });
    });

    initPostInteractionValidation(form);

    // Clear custom validity errors as the user edits fields
    [nameInput, emailInput, messageInput].forEach((field) => {
        field.addEventListener('input', () => field.setCustomValidity(''));
    });
    subjectSelect.addEventListener('change', () => subjectSelect.setCustomValidity(''));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        nameInput.value = nameInput.value.trim();
        emailInput.value = emailInput.value.trim();
        messageInput.value = messageInput.value.trim();

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        if (!validateEmailField(emailInput)) return;

        const formData = {
            name: nameInput.value,
            email: emailInput.value,
            subject: subjectSelect.value.trim(),
            message: messageInput.value,
            companyFax: getHoneypotValue(form)
        };

        const originalBtnHtml = setButtonLoading(submitButton, 'Enviando...');
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe('/api/contact', formData, {
                timeoutMs: CONTACT_TIMEOUT_MS,
                defaultErrorMessage: 'Erro inesperado ao enviar a mensagem.'
            });

            showFeedbackModal(
                modalController,
                responseData.messagePt ||
                    'Sua mensagem foi enviada com sucesso! Em breve entrarei em contato.',
                true
            );
            form.reset();
        } catch (error) {
            console.error('Error sending contact message:', error);
            showFeedbackModal(
                modalController,
                getFriendlyErrorMessage(
                    error,
                    'Erro de conexão com o servidor. Tente novamente mais tarde.'
                ),
                false
            );
        } finally {
            isSubmitting = false;
            restoreButton(submitButton, originalBtnHtml);
        }
    });
});

/**
 * Updates the contact feedback modal icon, title, color modifiers, and message
 * using textContent before opening it.
 *
 * @param {{ open: (trigger?: Element | null) => void }} modalController - Modal controller instance.
 * @param {string} message - Friendly PT-BR message returned by the API or fallback.
 * @param {boolean} isSuccess - Switches between success (Verdant) and error (Danger) styles.
 */
function showFeedbackModal(modalController, message, isSuccess) {
    const modalTitle = document.getElementById('modalTitle');
    const modalIcon = document.getElementById('modalIcon');
    const modalMessage = document.getElementById('modalMessage');
    const modalActionBtn = document.getElementById('modalActionBtn');

    if (!modalTitle || !modalIcon || !modalMessage || !modalActionBtn) return;

    modalMessage.textContent = message;

    modalTitle.textContent = isSuccess ? 'Sucesso' : 'Erro';
    modalTitle.classList.toggle('modal-color-green', isSuccess);
    modalTitle.classList.toggle('modal-color-red', !isSuccess);

    modalIcon.textContent = isSuccess ? '✔' : '✖';
    modalIcon.classList.toggle('modal-color-green', isSuccess);
    modalIcon.classList.toggle('modal-color-red', !isSuccess);

    modalActionBtn.classList.toggle('modal-btn-success', isSuccess);
    modalActionBtn.classList.toggle('modal-btn-error', !isSuccess);

    modalController.open();
}
