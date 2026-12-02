/******************************************************************************
 * MÓDULO DE FEEDBACK VISUAL E ESTADOS DE CARREGAMENTO (UI)
 * Padroniza ícones de spinner em botões durante requisições assíncronas e
 * exibição acessível (WAI-ARIA) de mensagens de sucesso ou erro com textContent.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Ícone SVG de engrenagem reutilizado nos estados de loading dos botões     */
/*---------------------------------------------------------------------------*/
export const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;


/*---------------------------------------------------------------------------*/
/* Gerenciamento seguro de estado de carregamento em botões                   */
/*---------------------------------------------------------------------------*/
/**
 * Coloca um botão em estado de carregamento com spinner acessível e desabilitado.
 * Retorna o HTML original para restauração segura no bloco finally.
 *
 * @param {HTMLButtonElement | null} button - Botão alvo.
 * @param {string} loadingLabel - Texto exibido durante a requisição (escapado com textContent).
 * @returns {string} HTML original do botão antes da alteração.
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
 * Restaura o conteúdo original e reabilita o botão após término da requisição.
 *
 * @param {HTMLButtonElement | null} button - Botão alvo.
 * @param {string} originalHtml - HTML capturado anteriormente por setButtonLoading.
 */
export function restoreButton(button, originalHtml) {
    if (!button) return;
    button.innerHTML = originalHtml;
    button.disabled = false;
}


/*---------------------------------------------------------------------------*/
/* Gerenciamento acessível de mensagens de feedback (WAI-ARIA + anti-XSS)     */
/*---------------------------------------------------------------------------*/
/**
 * Limpa uma caixa de feedback visual removendo texto, classes de estado e role.
 *
 * @param {HTMLElement | null} element - Elemento container de feedback.
 * @param {object} [options] - Opções de ocultação.
 * @param {boolean} [options.hideWhenEmpty=false] - Adiciona classe .hidden quando vazio.
 */
export function clearFeedbackState(element, { hideWhenEmpty = false } = {}) {
    if (!element) return;
    element.className = hideWhenEmpty ? 'feedback-message hidden' : 'feedback-message';
    element.removeAttribute('role');
    element.textContent = '';
}

/**
 * Exibe mensagem de feedback usando textContent (prevenção contra XSS — CWE-79)
 * e role="alert" ou role="status" para leitores de tela.
 *
 * @param {HTMLElement | null} element - Elemento container de feedback.
 * @param {'success' | 'error'} type - Tipo semântico do feedback.
 * @param {string} message - Mensagem amigável exibida ao usuário.
 */
export function setFeedbackState(element, type, message) {
    if (!element) return;
    element.setAttribute('role', type === 'error' ? 'alert' : 'status');
    element.className = `feedback-message ${type}`;
    element.textContent = message;
}
