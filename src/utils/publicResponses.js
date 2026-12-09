/******************************************************************************
 * @fileoverview Canonical Public API Response Constants (Anti-Enumeration)
 *
 * Single source of truth for byte-identical JSON payloads shared between real
 * controllers and anti-bot honeypot middlewares (CWE-204). Prevents silent
 * message drift across registration, login, password recovery, and contact.
 *****************************************************************************/

const REGISTER_SUCCESS_RESPONSE = Object.freeze({
    success: true,
    redirectUrl: '/informacoes-para-verificar-conta',
    messageEn: 'Registration received. Please check your inbox for confirmation instructions.',
    messagePt:
        'Solicitação recebida! Verifique sua caixa de entrada (e spam) para concluir a ativação.'
});

const LOGIN_INVALID_RESPONSE = Object.freeze({
    success: false,
    messageEn: 'Invalid email or password.',
    messagePt: 'E-mail e/ou senha inválidos.'
});

const FORGOT_PASSWORD_RESPONSE = Object.freeze({
    success: true,
    messageEn: 'If the email is registered, a link to reset your password has been sent.',
    messagePt:
        'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
});

const CONTACT_SUCCESS_RESPONSE = Object.freeze({
    success: true,
    messageEn: 'Your message has been sent successfully! I will contact you soon.',
    messagePt: 'Sua mensagem foi enviada com sucesso! Em breve entrarei em contato.'
});

module.exports = {
    REGISTER_SUCCESS_RESPONSE,
    LOGIN_INVALID_RESPONSE,
    FORGOT_PASSWORD_RESPONSE,
    CONTACT_SUCCESS_RESPONSE
};
