/**
 * @fileoverview Account verification instructions and resend controller.
 * Manages verification email resend requests and applies a progressive cooldown
 * timer to prevent accidental double clicks and SMTP quota abuse.
 */

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';

/* ==========================================================================
 * Configuration Constants
 * ========================================================================== */

// Progressive cooldown backoff (in seconds) after each resend attempt
const COOLDOWN_STEPS_SECONDS = [120, 180, 300];

/* ==========================================================================
 * Page Initialization
 * ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    const resendBtn = document.getElementById('resendBtn');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const emailDisplay = document.getElementById('userEmailDisplay');
    const verificationCard = document.getElementById('verificationCard');

    if (!resendBtn || !emailDisplay || !feedbackMessage) return;

    const userEmail = (emailDisplay.dataset.email || '').trim();
    const emailFailed = verificationCard?.dataset.emailFailed === 'true';
    const isFirstVisit = verificationCard?.dataset.firstVisit === 'true';

    let resendAttempts = 0;
    let isSubmitting = false;
    let activeCooldownTimer = null;

    /**
     * Renders the resend button label with a styled numeric badge while keeping
     * spaces around the number for screen readers.
     *
     * @param {number} seconds - Remaining cooldown seconds.
     */
    const renderCooldownText = (seconds) => {
        const prefix = document.createTextNode('Aguarde ');
        const badge = document.createElement('span');
        badge.textContent = String(seconds);
        const suffix = document.createTextNode(' segundos para reenviar');
        resendBtn.replaceChildren(prefix, badge, suffix);
    };

    /**
     * Starts or resets the countdown timer that disables the resend button.
     *
     * @param {number} seconds - Cooldown duration in seconds.
     */
    const startCooldown = (seconds) => {
        if (activeCooldownTimer) {
            clearInterval(activeCooldownTimer);
        }

        let remaining = seconds;
        resendBtn.disabled = true;
        renderCooldownText(remaining);

        activeCooldownTimer = setInterval(() => {
            remaining -= 1;
            if (remaining > 0) {
                renderCooldownText(remaining);
            } else {
                clearInterval(activeCooldownTimer);
                activeCooldownTimer = null;
                resendBtn.disabled = false;
                resendBtn.textContent = 'Reenviar e-mail de confirmação';
            }
        }, 1000);
    };

    // Start an initial 60s cooldown only on the first visit after successful signup
    if (isFirstVisit && !emailFailed) {
        startCooldown(60);
    } else {
        resendBtn.disabled = false;
    }

    resendBtn.addEventListener('click', async () => {
        if (isSubmitting || resendBtn.disabled) return;

        if (!userEmail) {
            setFeedbackState(
                feedbackMessage,
                'error',
                'Não foi possível identificar o e-mail da conta para reenvio.'
            );
            return;
        }

        clearFeedbackState(feedbackMessage, { hideWhenEmpty: true });

        const originalBtnHtml = setButtonLoading(resendBtn, 'Reenviando...');
        isSubmitting = true;
        let resendSucceeded = false;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/resend-verification-email',
                { email: userEmail },
                { defaultErrorMessage: 'Não foi possível reenviar o e-mail de confirmação.' }
            );

            resendSucceeded = true;
            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Um novo link de confirmação foi enviado para o seu e-mail.'
            );

            const stepIndex = Math.min(resendAttempts, COOLDOWN_STEPS_SECONDS.length - 1);
            const nextCooldown = COOLDOWN_STEPS_SECONDS[stepIndex];
            resendAttempts += 1;
            startCooldown(nextCooldown);
        } catch (error) {
            console.error('Error resending verification email:', error);
            const friendlyMessage = getFriendlyErrorMessage(error);
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            if (!resendSucceeded) {
                restoreButton(resendBtn, originalBtnHtml);
            }
        }
    });
});
