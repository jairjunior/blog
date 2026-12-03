/******************************************************************************
 * PÁGINA DE CONFIRMAÇÃO DE CONTA
 * Gerencia a animação festiva (respeitando prefers-reduced-motion) e o
 * contador regressivo para redirecionamento automático à página inicial.
 *****************************************************************************/

import { startRedirectCountdown } from './ui/countdown.js';


/*---------------------------------------------------------------------------*/
/* Inicialização da página                                                    */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const countdownNumber = document.getElementById('countdownNumber');

    launchCelebrationConfetti();
    startRedirectCountdown({
        numberEl: countdownNumber,
        initialSeconds: 30,
        redirectPath: '/'
    });
});


/*---------------------------------------------------------------------------*/
/* Animação festiva acessível                                                 */
/*---------------------------------------------------------------------------*/
/**
 * Dispara confetes apenas se a biblioteca global estiver carregada e o usuário
 * não tiver preferência de movimento reduzido (WCAG / acessibilidade).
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
