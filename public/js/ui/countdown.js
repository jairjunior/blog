/******************************************************************************
 * MÓDULO DE CONTADOR REGRESSIVO E REDIRECIONAMENTO (UI)
 * Atualiza elemento numérico de contagem a cada segundo e redireciona o usuário
 * somente para caminhos internos seguros ao término do tempo configurado.
 *****************************************************************************/

import { isSafeInternalRedirect } from '../core/validators.js';


/*---------------------------------------------------------------------------*/
/* Inicia contagem regressiva visível e executa redirecionamento seguro       */
/*---------------------------------------------------------------------------*/
/**
 * Exibe e atualiza um contador regressivo e navega para redirectPath ao zerar.
 *
 * @param {object} config - Parâmetros do contador.
 * @param {HTMLElement | null} config.numberEl - Elemento onde o número de segundos é exibido.
 * @param {HTMLElement | null} [config.wrapperEl=null] - Container opcional oculto com .hidden.
 * @param {number} config.initialSeconds - Quantidade inicial de segundos.
 * @param {string} config.redirectPath - Caminho relativo interno de destino (validado contra CWE-601).
 */
export function startRedirectCountdown({ numberEl, wrapperEl = null, initialSeconds, redirectPath }) {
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
