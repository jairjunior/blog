/**
 * @fileoverview UI feedback and button loading-state helpers.
 * Standardizes accessible loading spinners and XSS-safe feedback banners
 * using textContent and WAI-ARIA live roles (CWE-79).
 */

/* ==========================================================================
 * Loading Spinner Markup
 * ========================================================================== */

export const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;

/* ==========================================================================
 * Button Loading State Controls
 * ========================================================================== */

/**
 * Switches a submit/action button into a disabled loading state with a spinner
 * and returns its previous HTML so callers can restore it in a finally block.
 *
 * @param {HTMLButtonElement | null} button - Target button element.
 * @param {string} loadingLabel - Accessible status label shown beside the spinner.
 * @returns {string} Original button innerHTML prior to mutation.
 */
export function setButtonLoading(button, loadingLabel) {
    if (!button) return '';

    const originalHtml = button.innerHTML;
    button.innerHTML = GEAR_SPINNER_SVG;

    const labelSpan = document.createElement('span');
    labelSpan.textContent = loadingLabel;
    button.appendChild(document.createTextNode(' '));
    button.appendChild(labelSpan);

    button.disabled = true;
    return originalHtml;
}

/**
 * Restores a button's original markup and re-enables interaction.
 *
 * @param {HTMLButtonElement | null} button - Target button element.
 * @param {string} originalHtml - Markup previously returned by setButtonLoading.
 */
export function restoreButton(button, originalHtml) {
    if (!button) return;
    button.innerHTML = originalHtml;
    button.disabled = false;
}

/* ==========================================================================
 * Accessible Feedback Banner Helpers (WAI-ARIA + XSS-Safe)
 * ========================================================================== */

/**
 * Resets a feedback banner element, clearing its text, state classes, and role.
 *
 * @param {HTMLElement | null} element - Feedback container element.
 * @param {object} [options] - Optional visibility behavior.
 * @param {boolean} [options.hideWhenEmpty=false] - Appends .hidden when cleared.
 */
export function clearFeedbackState(element, { hideWhenEmpty = false } = {}) {
    if (!element) return;
    element.className = hideWhenEmpty ? 'feedback-message hidden' : 'feedback-message';
    element.removeAttribute('role');
    element.textContent = '';
}

/**
 * Displays a feedback message using textContent (CWE-79 XSS protection) and
 * assigns an appropriate WAI-ARIA role ("alert" for errors, "status" otherwise).
 *
 * @param {HTMLElement | null} element - Feedback container element.
 * @param {'success' | 'error'} type - Visual and semantic feedback variant.
 * @param {string} message - User-facing message text.
 */
export function setFeedbackState(element, type, message) {
    if (!element) return;
    element.setAttribute('role', type === 'error' ? 'alert' : 'status');
    element.className = `feedback-message ${type}`;
    element.textContent = message;
}
