/**
 * @fileoverview Shared form validation, input reset, and honeypot helpers.
 * Eliminates duplicated boilerplate across authentication and contact forms
 * while unifying PT-BR validation copy.
 */

import { isValidEmail, isStrongPassword } from '../core/validators.js';
import { clearFeedbackState, setFeedbackState } from './feedback.js';

/**
 * Attaches `input` listeners that clear custom HTML5 validity messages and
 * reset the shared form feedback banner whenever the user edits any field.
 *
 * @param {Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>} inputs
 * @param {HTMLElement | null} feedbackEl
 */
export function bindInputReset(inputs, feedbackEl) {
    inputs.filter(Boolean).forEach((input) => {
        input.addEventListener('input', () => {
            input.setCustomValidity('');
            clearFeedbackState(feedbackEl);
        });
    });
}

/**
 * Validates an email input element using the project's canonical email format
 * check, reporting a standardized PT-BR message via native validity UI.
 *
 * @param {HTMLInputElement} emailInput - Email input element.
 * @returns {boolean} True when valid.
 */
export function validateEmailField(emailInput) {
    const value = emailInput.value.trim();
    emailInput.value = value;

    if (!isValidEmail(value)) {
        emailInput.setCustomValidity('Por favor, insira um e-mail válido (ex: nome@dominio.com).');
        emailInput.reportValidity();
        return false;
    }

    emailInput.setCustomValidity('');
    return true;
}

/**
 * Validates a new password + confirmation pair against the platform strength
 * policy and equality check, rendering consistent PT-BR feedback on failure.
 *
 * @param {HTMLInputElement} passwordInput - Primary new password input.
 * @param {HTMLInputElement} confirmInput - Confirmation password input.
 * @param {HTMLElement | null} feedbackEl - Feedback banner element.
 * @returns {boolean} True when both checks pass.
 */
export function validatePasswordPair(passwordInput, confirmInput, feedbackEl) {
    if (!isStrongPassword(passwordInput.value)) {
        setFeedbackState(
            feedbackEl,
            'error',
            'A senha não atende aos requisitos mínimos de complexidade.'
        );
        passwordInput.focus();
        return false;
    }

    if (passwordInput.value !== confirmInput.value) {
        setFeedbackState(feedbackEl, 'error', 'As senhas informadas não coincidem.');
        confirmInput.focus();
        return false;
    }

    return true;
}

/**
 * Extracts the optional anti-bot honeypot field (`companyFax`) value from a form.
 *
 * @param {HTMLFormElement | null} form - Target HTML form.
 * @returns {string} Raw honeypot value (empty string for human users).
 */
export function getHoneypotValue(form) {
    return form?.elements?.companyFax ? form.elements.companyFax.value : '';
}
