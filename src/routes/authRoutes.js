/******************************************************************************
 * @fileoverview Authentication API Routes (`/api/auth`)
 *
 * Maps authentication endpoints to centralized rate limiters (dual IP + IP/email
 * barriers on login and password recovery) and thin HTTP handlers in `authController`.
 *****************************************************************************/

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const {
    registerLimiter,
    loginIpLimiter,
    loginLimiter,
    forgotPasswordIpLimiter,
    forgotPasswordLimiter,
    resetPasswordLimiter,
    verificationEmailLimiter
} = require('../middlewares/rateLimiters');
const { createHoneypotGuard } = require('../middlewares/honeypotMiddleware');

const registerHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 201,
    body: {
        success: true,
        redirectUrl: '/informacoes-para-verificar-conta',
        messageEn: 'Registration received. Please check your inbox for confirmation instructions.',
        messagePt:
            'Solicitação recebida! Verifique sua caixa de entrada (e spam) para concluir a ativação.'
    }
});

const loginHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 401,
    body: {
        success: false,
        messageEn: 'Invalid email or password.',
        messagePt: 'E-mail e/ou senha inválidos.'
    }
});

const forgotPasswordHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 200,
    body: {
        success: true,
        messageEn: 'If the email is registered, a link to reset your password has been sent.',
        messagePt:
            'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
    }
});

router.post('/register', registerLimiter, registerHoneypot, authController.register);
router.post('/login', loginIpLimiter, loginLimiter, loginHoneypot, authController.login);
router.post(
    '/forgot-password',
    forgotPasswordIpLimiter,
    forgotPasswordLimiter,
    forgotPasswordHoneypot,
    authController.forgotPassword
);
router.post('/reset-password', resetPasswordLimiter, authController.resetPassword);
router.post(
    '/resend-verification-email',
    verificationEmailLimiter,
    authController.resendVerificationEmail
);
router.post('/logout', authController.logout);

module.exports = router;
