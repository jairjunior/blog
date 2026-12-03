/******************************************************************************
 * PÁGINA DE INSTRUÇÕES PARA CONFIRMAÇÃO DE E-MAIL
 * Controla o reenvio do link de ativação da conta e o temporizador (cooldown)
 * progressivo para prevenir cliques repetidos e abuso de SMTP.
 *****************************************************************************/

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';


/*---------------------------------------------------------------------------*/
/* Constantes de configuração                                                 */
/*---------------------------------------------------------------------------*/
const COOLDOWN_STEPS_SECONDS = [120, 180, 300]; // Escalonamento progressivo após cada reenvio


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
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
     * Renderiza o texto do botão durante o cooldown mantendo o número em <span>
     * estilizado e com espaços preservados para leitores de tela.
     *
     * @param {number} seconds - Segundos restantes para liberar novo envio.
     */
    const renderCooldownText = (seconds) => {
        const prefix = document.createTextNode('Aguarde ');
        const badge = document.createElement('span');
        badge.textContent = String(seconds);
        const suffix = document.createTextNode(' segundos para reenviar');
        resendBtn.replaceChildren(prefix, badge, suffix);
    };

    /**
     * Inicia ou reinicia o temporizador regressivo de bloqueio do botão de reenvio.
     *
     * @param {number} seconds - Duração do cooldown em segundos.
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

    // Apenas no primeiro acesso pós-cadastro sem falha inicial o botão inicia em cooldown de 60s.
    if (isFirstVisit && !emailFailed) {
        startCooldown(60);
    } else {
        resendBtn.disabled = false;
    }

    // Evento de clique no botão de reenvio
    resendBtn.addEventListener('click', async () => {
        if (isSubmitting || resendBtn.disabled) return;

        if (!userEmail) {
            setFeedbackState(feedbackMessage, 'error', 'Não foi possível identificar o e-mail da conta para reenvio.');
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
                responseData.messagePt || 'Um novo link de confirmação foi enviado para o seu e-mail.'
            );

            const stepIndex = Math.min(resendAttempts, COOLDOWN_STEPS_SECONDS.length - 1);
            const nextCooldown = COOLDOWN_STEPS_SECONDS[stepIndex];
            resendAttempts += 1;
            startCooldown(nextCooldown);
        } catch (error) {
            console.error('ERRO ao reenviar e-mail de confirmação:', error);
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
