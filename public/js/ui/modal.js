/******************************************************************************
 * MÓDULO DE CONTROLE ACESSÍVEL DE MODAIS (UI)
 * Padroniza abertura, fechamento (ESC/backdrop), bloqueio de rolagem no body,
 * travamento do fundo via inert e gerenciamento de foco (WCAG / WAI-ARIA).
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Bloqueio de fundo da página com inert e trava de scroll                    */
/*---------------------------------------------------------------------------*/
/**
 * Aplica ou remove o atributo inert nas seções principais fora do modal e
 * alterna a classe body.modal-open para impedir rolagem em segundo plano.
 *
 * @param {boolean} shouldLock - Indica se o restante da página deve ser bloqueado.
 * @param {object} [options] - Configurações opcionais.
 * @param {Element[]} [options.backgroundElements] - Lista explícita de elementos a bloquear.
 */
export function setPageBackgroundInert(shouldLock, { backgroundElements } = {}) {
    const targets = backgroundElements || [
        document.querySelector('header.site-header'),
        document.querySelector('body main'),
        document.querySelector('footer.site-footer')
    ].filter(Boolean);

    targets.forEach((section) => {
        section.inert = shouldLock;
    });

    document.body.classList.toggle('modal-open', shouldLock);
}


/*---------------------------------------------------------------------------*/
/* Fábrica de controladores reutilizáveis para modais                         */
/*---------------------------------------------------------------------------*/
/**
 * Cria um controlador acessível para um elemento de modal baseado em classe CSS.
 *
 * @param {object} config - Configuração do modal.
 * @param {HTMLElement} config.modalEl - Overlay raiz do modal.
 * @param {string} [config.openClass='is-open'] - Classe CSS aplicada quando aberto.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.initialFocusEl] - Elemento focado ao abrir.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.returnFocusEl] - Elemento focado ao fechar.
 * @param {() => Element[]} [config.getBackgroundElements] - Função para obter seções bloqueadas.
 * @param {() => void} [config.onOpen] - Callback executado antes/após abrir.
 * @param {() => void} [config.onClose] - Callback executado ao fechar (ex.: limpar senha/feedback).
 * @param {number} [config.focusDelayMs=0] - Atraso opcional para foco após início da transição CSS.
 * @returns {{ open: () => void, close: (opts?: { restoreFocus?: boolean }) => void, isOpen: () => boolean }}
 */
export function createModalController({
    modalEl,
    openClass = 'is-open',
    initialFocusEl = null,
    returnFocusEl = null,
    getBackgroundElements = null,
    onOpen = null,
    onClose = null,
    focusDelayMs = 0
}) {
    let lastTriggerEl = null;

    // Estado inicial fechado e inerte para leitores de tela/navegação por teclado
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.inert = true;

    const resolveElement = (elOrFn) => (typeof elOrFn === 'function' ? elOrFn() : elOrFn);
    const isOpen = () => modalEl.classList.contains(openClass);

    const open = (triggerElement = null) => {
        if (triggerElement) {
            lastTriggerEl = triggerElement;
        }
        if (typeof onOpen === 'function') {
            onOpen();
        }

        setPageBackgroundInert(true, {
            backgroundElements: typeof getBackgroundElements === 'function'
                ? getBackgroundElements()
                : undefined
        });

        modalEl.classList.add(openClass);
        modalEl.setAttribute('aria-hidden', 'false');
        modalEl.inert = false;

        const targetFocus = resolveElement(initialFocusEl);
        if (targetFocus) {
            if (focusDelayMs > 0) {
                setTimeout(() => targetFocus.focus(), focusDelayMs);
            } else {
                targetFocus.focus();
            }
        }
    };

    const close = ({ restoreFocus = false } = {}) => {
        if (!isOpen()) return;

        if (typeof onClose === 'function') {
            onClose();
        }

        modalEl.classList.remove(openClass);
        modalEl.setAttribute('aria-hidden', 'true');
        modalEl.inert = true;

        setPageBackgroundInert(false, {
            backgroundElements: typeof getBackgroundElements === 'function'
                ? getBackgroundElements()
                : undefined
        });

        if (restoreFocus) {
            const targetReturnFocus = lastTriggerEl || resolveElement(returnFocusEl);
            if (targetReturnFocus) {
                targetReturnFocus.focus();
            }
            lastTriggerEl = null;
        }
    };

    // Fecha ao clicar diretamente no backdrop escuro do modal
    modalEl.addEventListener('click', (event) => {
        if (event.target === modalEl) {
            close({ restoreFocus: true });
        }
    });

    // Fecha ao pressionar a tecla Escape enquanto o modal estiver aberto
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && isOpen()) {
            close({ restoreFocus: true });
        }
    });

    return { open, close, isOpen };
}
