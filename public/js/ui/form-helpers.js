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

const VALIDATABLE_SELECTOR = 'input:not([type="hidden"]):not([tabindex="-1"]), select, textarea';

/**
 * Links or unlinks a field's `data-error` element ID inside `aria-describedby`
 * so screen readers announce hidden error copy only while the field is invalid.
 *
 * @param {HTMLElement} field - Target form control.
 * @param {boolean} isInvalid - Current invalid state.
 */
function syncFieldErrorDescription(field, isInvalid) {
    const errorId = field.dataset?.error;
    if (!errorId) return;
    const ids = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
    if (isInvalid) {
        ids.push(errorId);
    }
    if (ids.length > 0) {
        field.setAttribute('aria-describedby', ids.join(' '));
    } else {
        field.removeAttribute('aria-describedby');
    }
}

/**
 * Synchronizes `aria-invalid` and optional `data-error` `aria-describedby`
 * references with native CSS `:user-invalid` post-interaction validation,
 * providing a `WeakMap`-backed fallback class (`user-invalid-fallback` /
 * `user-valid-fallback`) in browsers without `:user-invalid` support.
 *
 * @param {HTMLFormElement | null} form - Target HTML form element.
 * @returns {() => void} Cleanup callback removing attached listeners.
 */
export function initPostInteractionValidation(form) {
    if (!form) return () => {};

    const supportsUserInvalid = Boolean(
        typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)')
    );
    const dirtyState = new WeakMap();
    const flaggedFields = new WeakSet();

    const isValidatable = (el) =>
        el instanceof HTMLElement &&
        typeof el.matches === 'function' &&
        el.matches(VALIDATABLE_SELECTOR);

    const syncNativeAria = (field) => {
        if (!isValidatable(field)) return;
        const invalid = field.matches(':user-invalid');
        if (invalid) {
            field.setAttribute('aria-invalid', 'true');
            syncFieldErrorDescription(field, true);
            flaggedFields.add(field);
        } else if (flaggedFields.has(field) || field.getAttribute('aria-invalid') !== 'true') {
            field.setAttribute('aria-invalid', 'false');
            syncFieldErrorDescription(field, false);
            flaggedFields.delete(field);
        }
    };

    const syncFallbackState = (field) => {
        if (!isValidatable(field) || !field.validity) return;
        const isValid = field.validity.valid;
        field.classList.toggle('user-invalid-fallback', !isValid);
        field.classList.toggle('user-valid-fallback', isValid);
        field.setAttribute('aria-invalid', isValid ? 'false' : 'true');
        syncFieldErrorDescription(field, !isValid);
    };

    // Start every visible control at aria-invalid="false" so untouched required
    // fields are not announced as invalid on initial page load
    form.querySelectorAll(VALIDATABLE_SELECTOR).forEach((field) => {
        if (!field.hasAttribute('aria-invalid')) {
            field.setAttribute('aria-invalid', 'false');
        }
    });

    const handleBlur = (event) => {
        const field = event.target;
        if (!isValidatable(field)) return;
        if (supportsUserInvalid) {
            syncNativeAria(field);
            return;
        }
        const state = dirtyState.get(field) || { hasInteracted: false, hasBlurred: false };
        state.hasBlurred = true;
        dirtyState.set(field, state);
        if (state.hasInteracted) {
            syncFallbackState(field);
        }
    };

    const handleInput = (event) => {
        const field = event.target;
        if (!isValidatable(field)) return;
        if (supportsUserInvalid) {
            if (field.hasAttribute('aria-invalid')) {
                syncNativeAria(field);
            }
            return;
        }
        const state = dirtyState.get(field) || { hasInteracted: false, hasBlurred: false };
        state.hasInteracted = true;
        dirtyState.set(field, state);
        if (state.hasBlurred) {
            syncFallbackState(field);
        }
    };

    const handleChange = (event) => {
        const field = event.target;
        if (!isValidatable(field)) return;
        if (supportsUserInvalid) {
            syncNativeAria(field);
            return;
        }
        const state = dirtyState.get(field) || { hasInteracted: false, hasBlurred: false };
        state.hasInteracted = true;
        dirtyState.set(field, state);
        if (state.hasBlurred) {
            syncFallbackState(field);
        }
    };

    const handleInvalid = (event) => {
        const field = event.target;
        if (!isValidatable(field)) return;
        if (supportsUserInvalid) {
            syncNativeAria(field);
            return;
        }
        dirtyState.set(field, { hasInteracted: true, hasBlurred: true });
        syncFallbackState(field);
    };

    const handleReset = () => {
        setTimeout(() => {
            form.querySelectorAll(VALIDATABLE_SELECTOR).forEach((field) => {
                dirtyState.delete(field);
                flaggedFields.delete(field);
                field.classList.remove('user-invalid-fallback', 'user-valid-fallback');
                field.setAttribute('aria-invalid', 'false');
                syncFieldErrorDescription(field, false);
            });
        }, 0);
    };

    form.addEventListener('blur', handleBlur, true);
    form.addEventListener('input', handleInput);
    form.addEventListener('change', handleChange, true);
    form.addEventListener('invalid', handleInvalid, true);
    form.addEventListener('reset', handleReset, true);

    return () => {
        form.removeEventListener('blur', handleBlur, true);
        form.removeEventListener('input', handleInput);
        form.removeEventListener('change', handleChange, true);
        form.removeEventListener('invalid', handleInvalid, true);
        form.removeEventListener('reset', handleReset, true);
    };
}
