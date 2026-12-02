/******************************************************************************
 * MÓDULO DE ALTERNÂNCIA DE VISIBILIDADE DE SENHA (UI)
 * Gerencia botões .btn-toggle-password dentro de .password-wrapper com
 * sincronização dinâmica de ícone SVG, aria-label, title e aria-pressed.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Ícones SVG de olho aberto (visível) e olho fechado (oculto)                */
/*---------------------------------------------------------------------------*/
const OPEN_EYE_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
        <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/>
    </svg>
`;

const CLOSED_EYE_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M20 9C20 9 19.6797 9.66735 19 10.5144M12 14C10.392 14 9.04786 13.5878 7.94861 13M12 14C13.608 14 14.9521 13.5878 16.0514 13M12 14V17.5M4 9C4 9 4.35367 9.73682 5.10628 10.6448M7.94861 13L5 16M7.94861 13C6.6892 12.3266 5.75124 11.4228 5.10628 10.6448M16.0514 13L18.5 16M16.0514 13C17.3818 12.2887 18.3535 11.3202 19 10.5144M5.10628 10.6448L2 12M19 10.5144L22 12"/>
    </svg>
`;


/*---------------------------------------------------------------------------*/
/* Inicialização dos controles de exibição/ocultação de senha                 */
/*---------------------------------------------------------------------------*/
/**
 * Associa eventos de clique aos botões de alternância dentro de .password-wrapper,
 * mantendo atributos WAI-ARIA e ícones coerentes com o tipo atual do campo.
 *
 * @param {ParentNode} [root=document] - Escopo DOM onde buscar os wrappers de senha.
 */
export function initPasswordVisibilityToggles(root = document) {
    const passwordGroups = root.querySelectorAll('div.password-wrapper');

    passwordGroups.forEach((passwordGroup) => {
        const inputElement = passwordGroup.querySelector('input[type="password"], input[type="text"]');
        const toggleBtn = passwordGroup.querySelector('button.btn-toggle-password');
        if (!inputElement || !toggleBtn) return;

        // Garante estado inicial explícito para leitores de tela antes do primeiro clique
        if (!toggleBtn.hasAttribute('aria-pressed')) {
            toggleBtn.setAttribute('aria-pressed', 'false');
        }

        toggleBtn.addEventListener('click', () => {
            const willShowPassword = inputElement.type === 'password';
            inputElement.type = willShowPassword ? 'text' : 'password';
            toggleBtn.innerHTML = willShowPassword ? OPEN_EYE_SVG : CLOSED_EYE_SVG;

            const label = willShowPassword ? 'Ocultar senha' : 'Visualizar senha';
            toggleBtn.setAttribute('aria-label', label);
            toggleBtn.setAttribute('title', label);
            toggleBtn.setAttribute('aria-pressed', String(willShowPassword));
        });
    });
}
