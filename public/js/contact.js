/**
 * @fileoverview Contact page form and feedback modal controller.
 * Normalizes and validates contact inputs, submits JSON payloads with an
 * extended SMTP timeout, and displays an accessible status modal.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail } from './core/validators.js';
import { setButtonLoading, restoreButton } from './ui/feedback.js';
import { createModalController } from './ui/modal.js';

/* ==========================================================================
 * Configuration Constants
 * ========================================================================== */

// Extended timeout to accommodate outbound SMTP relay latency
const CONTACT_TIMEOUT_MS = 20000;

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('contactForm');
    const nameInput = document.getElementById('contactName');
    const emailInput = document.getElementById('contactEmail');
    const subjectSelect = document.getElementById('subject');
    const messageInput = document.getElementById('message');
    const submitButton = document.getElementById('contactSubmitBtn');
    const modal = document.getElementById('contactFeedbackModal');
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

    if (modalActionBtn) {
        modalActionBtn.addEventListener('click', () => {
            modalController.close({ restoreFocus: true });
        });
    }

    // Clear custom validity errors as the user edits fields
    [nameInput, emailInput, messageInput].forEach((field) => {
        field.addEventListener('input', () => field.setCustomValidity(''));
    });
    subjectSelect.addEventListener('change', () => subjectSelect.setCustomValidity(''));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        const cleanName = nameInput.value.trim();
        const cleanEmail = emailInput.value.trim();
        const cleanSubject = subjectSelect.value.trim();
        const cleanMessage = messageInput.value.trim();

        nameInput.value = cleanName;
        emailInput.value = cleanEmail;
        messageInput.value = cleanMessage;

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        if (!isValidEmail(cleanEmail)) {
            emailInput.setCustomValidity(
                'Por favor, insira um e-mail válido no formato nome@dominio.com.'
            );
            emailInput.reportValidity();
            return;
        }

        if (!cleanMessage) {
            messageInput.setCustomValidity('Por favor, escreva uma mensagem antes de enviar.');
            messageInput.reportValidity();
            return;
        }

        const companyFax = form.elements.companyFax ? form.elements.companyFax.value : '';

        const formData = {
            name: cleanName,
            email: cleanEmail,
            subject: cleanSubject,
            message: cleanMessage,
            companyFax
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
            const friendlyMessage = getFriendlyErrorMessage(
                error,
                'Erro de conexão com o servidor. Tente novamente mais tarde.'
            );
            showFeedbackModal(modalController, friendlyMessage, false);
        } finally {
            isSubmitting = false;
            restoreButton(submitButton, originalBtnHtml);
        }
    });
});

/* ==========================================================================
 * Feedback Modal Rendering
 * ========================================================================== */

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
