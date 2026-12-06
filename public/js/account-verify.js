/**
 * @fileoverview Account email verification confirmation page controller.
 * Runs a celebration confetti animation (respecting prefers-reduced-motion)
 * and initiates an automatic redirect countdown to the home page.
 */

import { startRedirectCountdown } from './ui/countdown.js';
import { isSafeInternalRedirect } from './core/validators.js';

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const countdownNumber = document.getElementById('countdownNumber');
    const homeLink = document.getElementById('homeLink');
    const rawTarget = homeLink ? homeLink.getAttribute('href') : '/';
    const redirectPath = isSafeInternalRedirect(rawTarget) ? rawTarget : '/';

    launchCelebrationConfetti();
    startRedirectCountdown({
        numberEl: countdownNumber,
        initialSeconds: 30,
        redirectPath
    });
});

/* ==========================================================================
 * Accessible Celebration Animation
 * ========================================================================== */

/**
 * Launches celebratory confetti bursts only when the CDN script is loaded and
 * the user has not enabled prefers-reduced-motion (WCAG compliance).
 */
function launchCelebrationConfetti() {
    if (typeof confetti !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const durationMs = 3000;
    const animationEnd = Date.now() + durationMs;
    const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 0 };

    const randomInRange = (min, max) => Math.random() * (max - min) + min;

    const interval = setInterval(() => {
        const timeLeft = animationEnd - Date.now();
        if (timeLeft <= 0) {
            clearInterval(interval);
            return;
        }

        const particleCount = Math.round(50 * (timeLeft / durationMs));
        confetti({
            ...defaults,
            particleCount,
            origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 }
        });
        confetti({
            ...defaults,
            particleCount,
            origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 }
        });
    }, 250);
}
