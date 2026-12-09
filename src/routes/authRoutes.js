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
const {
    REGISTER_SUCCESS_RESPONSE,
    LOGIN_INVALID_RESPONSE,
    FORGOT_PASSWORD_RESPONSE
} = require('../utils/publicResponses');

const registerHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 201,
    body: REGISTER_SUCCESS_RESPONSE
});

const loginHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 401,
    body: LOGIN_INVALID_RESPONSE
});

const forgotPasswordHoneypot = createHoneypotGuard({
    eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
    status: 200,
    body: FORGOT_PASSWORD_RESPONSE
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
