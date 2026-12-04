/**
 * @fileoverview Redirect countdown timer UI helper.
 * Updates a numeric countdown badge every second and performs a safe internal
 * redirect once the timer reaches zero (CWE-601).
 */

import { isSafeInternalRedirect } from '../core/validators.js';

/* ==========================================================================
 * Public Countdown Helper
 * ========================================================================== */

/**
 * Starts a one-second interval countdown and navigates to redirectPath when finished.
 *
 * @param {object} config - Countdown options.
 * @param {HTMLElement | null} config.numberEl - Element displaying remaining seconds.
 * @param {HTMLElement | null} [config.wrapperEl=null] - Optional container hidden with .hidden.
 * @param {number} config.initialSeconds - Starting countdown duration in seconds.
 * @param {string} config.redirectPath - Internal destination path validated against CWE-601.
 */
export function startRedirectCountdown({
    numberEl,
    wrapperEl = null,
    initialSeconds,
    redirectPath
}) {
    if (!numberEl) return;

    let secondsRemaining = initialSeconds;
    numberEl.textContent = String(secondsRemaining);

    if (wrapperEl) {
        wrapperEl.classList.remove('hidden');
        wrapperEl.setAttribute('aria-hidden', 'false');
    }

    const timer = setInterval(() => {
        secondsRemaining -= 1;
        numberEl.textContent = String(Math.max(secondsRemaining, 0));

        if (secondsRemaining <= 0) {
            clearInterval(timer);
            window.location.href = isSafeInternalRedirect(redirectPath) ? redirectPath : '/';
        }
    }, 1000);
}
