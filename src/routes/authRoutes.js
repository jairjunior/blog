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

router.post('/register', registerLimiter, authController.register);
router.post('/login', loginIpLimiter, loginLimiter, authController.login);
router.post(
    '/forgot-password',
    forgotPasswordIpLimiter,
    forgotPasswordLimiter,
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
