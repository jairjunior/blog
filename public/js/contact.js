/******************************************************************************
 * PÁGINA DE CONTATO
 * Valida os campos do formulário, realiza envio seguro via fetch com timeout e
 * controla a acessibilidade/exibição do modal de feedback.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Constantes de UI e validação                                               */
/*---------------------------------------------------------------------------*/
const GEAR_SPINNER_SVG = `
    <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
`;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const REQUEST_TIMEOUT_MS = 20000;


/*---------------------------------------------------------------------------*/
/* Inicialização do formulário de contato e modal                             */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('contactForm');
    const nameInput = document.getElementById('contactName');
    const emailInput = document.getElementById('contactEmail');
    const subjectSelect = document.getElementById('subject');
    const messageInput = document.getElementById('message');
    const submitButton = document.getElementById('contactSubmitBtn');
    const modal = document.getElementById('contactFeedbackModal');

    if (!form || !nameInput || !emailInput || !subjectSelect || !messageInput || !submitButton || !modal) {
        return;
    }

    let isSubmitting = false;
    modal.inert = true;

    configureModalEvents(modal, submitButton);

    // Limpa validade customizada ao editar os campos
    [nameInput, emailInput, subjectSelect, messageInput].forEach((field) => {
        field.addEventListener('input', () => field.setCustomValidity(''));
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        const cleanName = nameInput.value.trim();
        const cleanEmail = emailInput.value.trim();
        const cleanSubject = subjectSelect.value.trim();
        const cleanMessage = messageInput.value.trim();

        nameInput.value = cleanName;
        emailInput.value = cleanEmail;
        messageInput.value = cleanMessage;

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        if (!EMAIL_REGEX.test(cleanEmail)) {
            emailInput.setCustomValidity('Por favor, insira um e-mail válido no formato nome@dominio.com.');
            emailInput.reportValidity();
            return;
        }

        if (!cleanMessage) {
            messageInput.setCustomValidity('Por favor, escreva uma mensagem antes de enviar.');
            messageInput.reportValidity();
            return;
        }

        const formData = {
            name: cleanName,
            email: cleanEmail,
            subject: cleanSubject,
            message: cleanMessage
        };

        const originalBtnHtml = submitButton.innerHTML;
        submitButton.innerHTML = `${GEAR_SPINNER_SVG} <span>Enviando...</span>`;
        submitButton.disabled = true;
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe('/api/contact', formData);
            openFeedbackModal(
                modal,
                responseData.messagePt || 'Sua mensagem foi enviada com sucesso! Em breve entrarei em contato.',
                true
            );
            form.reset();
        } catch (error) {
            console.error('ERRO ao enviar mensagem de contato:', error);
            const friendlyMessage = error?.isApiError && error.message
                ? error.message
                : 'Erro de conexão com o servidor. Tente novamente mais tarde.';
            openFeedbackModal(modal, friendlyMessage, false);
        } finally {
            isSubmitting = false;
            submitButton.innerHTML = originalBtnHtml;
            submitButton.disabled = false;
        }
    });
});


/*---------------------------------------------------------------------------*/
/* Abre o modal de feedback configurando estado visual, texto e foco          */
/*---------------------------------------------------------------------------*/
function openFeedbackModal(modal, message, isSuccess) {
    const modalTitle = document.getElementById('modalTitle');
    const modalIcon = document.getElementById('modalIcon');
    const modalMessage = document.getElementById('modalMessage');
    const modalActionBtn = document.getElementById('modalActionBtn');

    if (!modalTitle || !modalIcon || !modalMessage || !modalActionBtn) return;

    modalMessage.textContent = message;

    if (isSuccess) {
        modalTitle.textContent = 'Sucesso';
        modalTitle.classList.remove('modal-color-red');
        modalTitle.classList.add('modal-color-green');
        modalIcon.textContent = '✔';
        modalIcon.classList.remove('modal-color-red');
        modalIcon.classList.add('modal-color-green');
        modalActionBtn.classList.remove('modal-btn-error');
        modalActionBtn.classList.add('modal-btn-success');
    } else {
        modalTitle.textContent = 'Erro';
        modalTitle.classList.remove('modal-color-green');
        modalTitle.classList.add('modal-color-red');
        modalIcon.textContent = '✖';
        modalIcon.classList.remove('modal-color-green');
        modalIcon.classList.add('modal-color-red');
        modalActionBtn.classList.remove('modal-btn-success');
        modalActionBtn.classList.add('modal-btn-error');
    }

    setBackgroundInert(true);
    modal.inert = false;
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');

    setTimeout(() => {
        modalActionBtn.focus();
    }, 80);
}


/*---------------------------------------------------------------------------*/
/* Fecha o modal de feedback e devolve o foco ao botão do formulário          */
/*---------------------------------------------------------------------------*/
function closeFeedbackModal(modal, returnFocusElement) {
    setBackgroundInert(false);
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    modal.inert = true;

    if (returnFocusElement) {
        returnFocusElement.focus();
    }
}


/*---------------------------------------------------------------------------*/
/* Registra eventos de fechamento do modal (ESC, backdrop e botão Fechar)     */
/*---------------------------------------------------------------------------*/
function configureModalEvents(modal, returnFocusElement) {
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && modal.classList.contains('active')) {
            closeFeedbackModal(modal, returnFocusElement);
        }
    });

    modal.addEventListener('click', (event) => {
        if (event.target === modal) {
            closeFeedbackModal(modal, returnFocusElement);
        }
    });

    const modalActionBtn = document.getElementById('modalActionBtn');
    if (modalActionBtn) {
        modalActionBtn.addEventListener('click', () => closeFeedbackModal(modal, returnFocusElement));
    }
}


/*---------------------------------------------------------------------------*/
/* Trava/destrava navegação por teclado no restante da página durante o modal */
/*---------------------------------------------------------------------------*/
function setBackgroundInert(shouldLock) {
    const header = document.querySelector('header.site-header');
    const mainContent = document.querySelector('body main');
    const footer = document.querySelector('footer.site-footer');

    [header, mainContent, footer].forEach((section) => {
        if (section) {
            section.inert = shouldLock;
        }
    });

    document.body.classList.toggle('modal-open', shouldLock);
}


/*---------------------------------------------------------------------------*/
/* Realiza requisição POST JSON com timeout (AbortController) e tratamento    */
/* seguro de respostas não-JSON sem vazar exceções técnicas na UI.            */
/*---------------------------------------------------------------------------*/
async function postJsonSafe(url, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const contentType = response.headers.get('content-type') || '';
        const responseData = contentType.includes('application/json')
            ? await response.json().catch(() => ({}))
            : {};

        if (!response.ok) {
            const apiError = new Error(responseData.messagePt || 'Erro inesperado ao enviar a mensagem.');
            apiError.isApiError = true;
            throw apiError;
        }

        return responseData;
    } catch (error) {
        if (error?.name === 'AbortError') {
            const timeoutError = new Error('O servidor demorou para responder. Tente novamente em instantes.');
            timeoutError.isApiError = true;
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}
