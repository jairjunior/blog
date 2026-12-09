/**
 * @fileoverview Reusable UI countdown timers (generic and safe-redirect variants).
 * Centralizes `setInterval` lifecycle management across verification cooldowns,
 * comment rate-limit countdowns, and post-action safe redirects (CWE-601).
 */

import { isSafeInternalRedirect } from '../core/validators.js';

/**
 * Starts a generic 1-second countdown timer invoking `onTick(secondsLeft)`
 * immediately and on each second, followed by `onComplete()` at zero.
 *
 * @param {object} config - Timer configuration.
 * @param {number} config.initialSeconds - Starting duration in seconds (> 0).
 * @param {(secondsLeft: number) => void} [config.onTick] - Called immediately and every second while > 0.
 * @param {() => void} [config.onComplete] - Called once when countdown reaches 0.
 * @returns {{ stop: () => void }} Controller exposing `stop()` for cleanup.
 */
export function createCountdown({ initialSeconds, onTick, onComplete }) {
    let remaining = Math.floor(Number(initialSeconds));
    if (!Number.isFinite(remaining) || remaining <= 0) {
        if (typeof onComplete === 'function') onComplete();
        return { stop: () => {} };
    }

    if (typeof onTick === 'function') {
        onTick(remaining);
    }

    let timerId = setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
            if (typeof onTick === 'function') onTick(remaining);
            return;
        }

        clearInterval(timerId);
        timerId = null;
        if (typeof onComplete === 'function') onComplete();
    }, 1000);

    return {
        stop: () => {
            if (timerId !== null) {
                clearInterval(timerId);
                timerId = null;
            }
        }
    };
}

/**
 * Starts a one-second interval countdown and safely navigates to `redirectPath`
 * when finished (validated against Open Redirect — CWE-601).
 *
 * @param {object} config - Countdown options.
 * @param {HTMLElement | null} config.numberEl - Element displaying remaining seconds.
 * @param {HTMLElement | null} [config.wrapperEl=null] - Optional container hidden with `.hidden`.
 * @param {number} config.initialSeconds - Starting countdown duration in seconds.
 * @param {string} [config.redirectPath='/'] - Internal destination path validated against CWE-601.
 * @returns {{ stop: () => void }} Timer handle exposing `stop()`.
 */
export function startRedirectCountdown({
    numberEl,
    wrapperEl = null,
    initialSeconds,
    redirectPath = '/'
}) {
    if (!numberEl) return { stop: () => {} };

    if (wrapperEl) {
        wrapperEl.classList.remove('hidden');
        wrapperEl.setAttribute('aria-hidden', 'false');
    }

    const safeTarget = isSafeInternalRedirect(redirectPath) ? redirectPath : '/';

    return createCountdown({
        initialSeconds,
        onTick: (remaining) => {
            numberEl.textContent = String(remaining);
        },
        onComplete: () => {
            numberEl.textContent = '0';
            window.location.href = safeTarget;
        }
    });
}
