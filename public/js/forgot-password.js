/******************************************************************************
 * PÁGINA DE SOLICITAÇÃO DE RECUPERAÇÃO DE SENHA
 * Valida o e-mail informado e envia a solicitação de envio do link de
 * redefinição para a API de autenticação.
 *****************************************************************************/

import { postJsonSafe, getFriendlyErrorMessage } from './core/http.js';
import { isValidEmail } from './core/validators.js';
import {
    setButtonLoading,
    restoreButton,
    setFeedbackState,
    clearFeedbackState
} from './ui/feedback.js';


/*---------------------------------------------------------------------------*/
/* Inicialização do formulário                                                */
/*---------------------------------------------------------------------------*/
document.addEventListener('DOMContentLoaded', () => {
    const forgotForm = document.getElementById('forgotForm');
    const emailInput = document.getElementById('emailInput');
    const feedbackMessage = document.getElementById('feedbackMessage');
    const submitBtn = document.getElementById('submitBtn');

    if (!forgotForm || !emailInput || !feedbackMessage || !submitBtn) return;

    let isSubmitting = false;

    // Limpa validade customizada e feedback visual ao digitar
    emailInput.addEventListener('input', () => {
        emailInput.setCustomValidity('');
        clearFeedbackState(feedbackMessage);
    });

    // Submissão do formulário de recuperação
    forgotForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (isSubmitting) return;

        clearFeedbackState(feedbackMessage);

        const normalizedEmail = emailInput.value.trim();
        emailInput.value = normalizedEmail;

        if (!forgotForm.checkValidity()) {
            forgotForm.reportValidity();
            return;
        }

        if (!isValidEmail(normalizedEmail)) {
            emailInput.setCustomValidity('Por favor, insira um e-mail válido (ex: nome@dominio.com).');
            emailInput.reportValidity();
            return;
        }

        emailInput.setCustomValidity('');

        const originalBtnHtml = setButtonLoading(submitBtn, 'Enviando...');
        isSubmitting = true;

        try {
            const responseData = await postJsonSafe(
                '/api/auth/forgot-password',
                { email: normalizedEmail },
                { defaultErrorMessage: 'Não foi possível processar a solicitação.' }
            );

            setFeedbackState(
                feedbackMessage,
                'success',
                responseData.messagePt ||
                    'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
            );
            emailInput.value = '';
        } catch (error) {
            console.error('ERRO ao solicitar recuperação de senha:', error);
            const friendlyMessage = getFriendlyErrorMessage(error);
            setFeedbackState(feedbackMessage, 'error', friendlyMessage);
        } finally {
            isSubmitting = false;
            restoreButton(submitBtn, originalBtnHtml);
        }
    });
});
