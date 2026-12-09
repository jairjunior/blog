/******************************************************************************
 * @fileoverview Authentication & Account Lifecycle SSR Views Controller
 *
 * Handles GET rendering for standalone authentication pages and email-token
 * verification/password-reset flows:
 * - Guest-only pages (`/cadastrar`, `/login`, `/recuperar-senha`) guarded by
 *   `redirectIfAuthenticated` at the route layer
 * - Anti-Open-Redirect sanitization on `/login?redirectTo=...` (CWE-601)
 * - OWASP/NIST-aligned account verification (renews `authToken` only for the
 *   exact same logged-in user; never auto-logs in from email links)
 * - Signed `verifyContext` cookie handling for anti-enumeration registration UX
 *****************************************************************************/

const authService = require('../services/authService');
const {
    setAuthCookie,
    readVerifyContextCookie,
    clearVerifyContextCookie
} = require('../utils/authUtils');
const { getSafeRedirectTarget, maskEmail } = require('../utils/validators');
const { printConsoleError, printConsoleWarning, printSecurityAudit } = require('../utils/logger');

/**
 * Renders the registration page (`GET /cadastrar`).
 */
function renderRegisterPage(_req, res) {
    return res.render('register');
}

/**
 * Renders the login page (`GET /login`), sanitizing the optional `redirectTo`
 * query parameter against Open Redirect attacks (CWE-601).
 */
function renderLoginPage(req, res) {
    const redirectTo = getSafeRedirectTarget(req.query.redirectTo, '/');
    return res.render('login', { redirectTo });
}

/**
 * Renders the password recovery request page (`GET /recuperar-senha`).
 */
function renderForgotPasswordPage(_req, res) {
    return res.render('forgot-password');
}

/**
 * Renders the password reset page (`GET /alterar-senha?resetToken=...`).
 * Validates the reset token via `authService` and returns HTTP 400 + `WARN`
 * when invalid/expired (reserving `ERROR` strictly for internal DB failures).
 */
async function renderResetPasswordPage(req, res) {
    const { resetToken } = req.query;
    if (!resetToken || typeof resetToken !== 'string') {
        return res.redirect('/');
    }

    try {
        const validation = await authService.validatePasswordResetToken(resetToken);

        if (!validation.valid) {
            const detail =
                validation.reason === 'email_mismatch'
                    ? `Email mismatch between token [${maskEmail(validation.tokenEmail)}] and DB [${maskEmail(validation.user.email)}].`
                    : `Reason: [${validation.reason}]`;

            printConsoleWarning(
                'AUTH_WARN_RESET_TOKEN_INVALID',
                `Password reset page token rejected. ${detail}`,
                req
            );

            return res.status(400).render('reset-password', {
                success: false,
                messageEn:
                    'The recovery link is invalid or has already expired.\nPlease submit a new request to recover your password or contact the administrator.',
                messagePt:
                    'O link de recuperação é inválido ou já expirou.\nFaça uma nova solicitação para recuperar a senha.'
            });
        }

        return res.render('reset-password', {
            success: true,
            resetToken,
            email: validation.user.email
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_RESET_PASSWORD', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/**
 * Renders email confirmation instructions (`GET /informacoes-para-verificar-conta`).
 * Supports both authenticated unverified users and short-lived post-registration
 * `verifyContext` cookies (enabling uniform anti-enumeration after `POST /register`).
 */
function renderAccountVerifyInformationPage(req, res) {
    if (res.locals.currentUser && res.locals.currentUser.isVerified === true) {
        return res.redirect('/');
    }

    const verifyContext = readVerifyContextCookie(req);
    if (req.cookies?.verifyContext) {
        clearVerifyContextCookie(res);
    }

    // Case 1: Authenticated unverified user
    if (res.locals.currentUser && res.locals.tokenFailure !== true) {
        return res.render('account-verify-info', {
            email: res.locals.currentUser.email,
            firstName: res.locals.currentUser.firstName,
            verificationEmailFailed: req.query.error === 'email_failed',
            isFirstVisitAfterRegister: Boolean(verifyContext)
        });
    }

    // Case 2: Unauthenticated visitor immediately following anti-enumeration registration
    if (verifyContext) {
        return res.render('account-verify-info', {
            email: verifyContext.email,
            firstName: verifyContext.firstName,
            verificationEmailFailed: false,
            isFirstVisitAfterRegister: true
        });
    }

    return res.redirect('/login?redirectTo=/informacoes-para-verificar-conta');
}

/**
 * Validates the 24-hour email verification token (`GET /verificar-conta`) and
 * activates the account idempotently.
 *
 * Security (OWASP ASVS V2/V3 & NIST SP 800-63B): renews `authToken` ONLY if
 * the visitor is already authenticated as the same user (`currentUser.id === user.id`);
 * never grants automatic session login from an email link.
 */
async function renderAccountVerifyPage(req, res) {
    const { verificationToken } = req.query;
    if (!verificationToken || typeof verificationToken !== 'string') {
        return res.redirect('/');
    }

    try {
        const result = await authService.verifyAccountByToken(verificationToken);

        if (result.status === 'invalid_token') {
            printConsoleWarning(
                'AUTH_WARN_VERIFICATION_TOKEN_INVALID',
                `Account verification attempted with invalid/expired token. Reason: [${result.error?.message || 'invalid'}]`,
                req
            );
            return res.status(400).render('account-verify', {
                success: false,
                messageEn:
                    'The verification link is invalid or has already expired. Please request a new verification link.',
                messagePt:
                    'O link de verificação é inválido ou já expirou. Solicite um novo link de confirmação para ativar sua conta.'
            });
        }

        if (result.status === 'user_mismatch') {
            printConsoleWarning(
                'AUTH_WARN_VERIFY_USER_NOT_FOUND',
                `Valid verification token points to missing user or mismatched email. Payload ID: [${result.decoded?.userId}]`,
                req
            );
            return res.status(400).render('account-verify', {
                success: false,
                messageEn:
                    'The verification link is invalid or no longer corresponds to an active account.',
                messagePt: 'O link de verificação é inválido ou não corresponde a uma conta ativa.'
            });
        }

        const { user } = result;
        if (result.status === 'verified') {
            printSecurityAudit(
                'AUTH_AUDIT_ACCOUNT_VERIFIED',
                `Account verified successfully. User ID: [${user.id}], Email: [${maskEmail(user.email)}]`,
                req
            );
        } else {
            printConsoleWarning(
                'AUTH_WARN_ACCOUNT_ALREADY_VERIFIED',
                `User ID: [${user.id}], Email: [${maskEmail(user.email)}] is already verified (possible email-scanner prefetch).`,
                req
            );
        }

        // Renew session cookie ONLY if the browser is already logged into this exact account
        const isSameLoggedInUser =
            Boolean(res.locals.currentUser) &&
            res.locals.tokenFailure !== true &&
            res.locals.currentUser.id === user.id;

        if (isSameLoggedInUser) {
            setAuthCookie(res, user);
        }

        return res.render('account-verify', {
            success: true,
            userName: user.first_name,
            sessionRenewed: isSameLoggedInUser
        });
    } catch (error) {
        const event =
            error.stage === 'db_update'
                ? 'AUTH_ERROR_VERIFY_ACCOUNT_DB_UPDATE'
                : 'VIEW_ERROR_VERIFY_ACCOUNT_DB_FETCH';

        printConsoleError(event, error, req);
        return res.status(500).render('account-verify', {
            success: false,
            messageEn:
                'An internal error occurred while verifying your account. Please try again later.',
            messagePt:
                'Ocorreu um erro interno ao verificar sua conta. Tente novamente em alguns instantes.'
        });
    }
}

module.exports = {
    renderRegisterPage,
    renderLoginPage,
    renderForgotPasswordPage,
    renderResetPasswordPage,
    renderAccountVerifyInformationPage,
    renderAccountVerifyPage
};
