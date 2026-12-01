/******************************************************************************
 * PÁGINA DE CONFIRMAÇÃO DE CONTA
 * Gerencia a animação festiva (respeitando prefers-reduced-motion) e o
 * contador regressivo para redirecionamento automático à página inicial.
 *****************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    launchCelebrationConfetti();
    startRedirectCountdown(30, '/');
});


/*---------------------------------------------------------------------------*/
/* Dispara confetes apenas se a biblioteca estiver disponível e o usuário não */
/* preferir movimento reduzido (WCAG / acessibilidade).                        */
/*---------------------------------------------------------------------------*/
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


/*---------------------------------------------------------------------------*/
/* Inicia a contagem regressiva exibida no card e redireciona ao término.      */
/*---------------------------------------------------------------------------*/
function startRedirectCountdown(initialSeconds, redirectPath) {
    const countdownNumber = document.getElementById('countdownNumber');
    if (!countdownNumber) return;

    let secondsRemaining = initialSeconds;
    countdownNumber.textContent = String(secondsRemaining);

    const timer = setInterval(() => {
        secondsRemaining -= 1;
        countdownNumber.textContent = String(Math.max(secondsRemaining, 0));

        if (secondsRemaining <= 0) {
            clearInterval(timer);
            window.location.href = redirectPath;
        }
    }, 1000);
}
