/******************************************************************************
 * @fileoverview Authentication HTTP Controller (`/api/auth/*`)
 *
 * Thin HTTP adapter delegating authentication business rules to `authService`:
 * - Validates all incoming payloads via centralized Zod schemas (Zero Trust / CWE-20)
 * - Enforces uniform anti-enumeration responses on register, login, forgot-password,
 *   reset-password, and resend-verification flows (CWE-204 / CWE-208)
 * - Uses symmetric cookie helpers (`setAuthCookie`, `clearAuthCookie`, `setVerifyContextCookie`)
 * - Logs security audit and warning events with forensic `req` context and LGPD email masking
 *****************************************************************************/

const authService = require('../services/authService');
const { setAuthCookie, clearAuthCookie, setVerifyContextCookie } = require('../utils/authUtils');
const {
    registerSchema,
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    resendVerificationSchema,
    getSafeRedirectTarget,
    maskEmail
} = require('../utils/validators');
const { printConsoleError, printConsoleWarning, printSecurityAudit } = require('../utils/logger');

/**
 * Handles `POST /api/auth/register`.
 * Creates a new reader account and issues a generic response identical to
 * duplicate-email attempts to prevent account enumeration (CWE-204).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.register = async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const field = firstIssue?.path?.[0];

        if (field === 'email') {
            return res.status(400).json({
                success: false,
                messageEn: 'Invalid email format.',
                messagePt: 'Formato de e-mail inválido.'
            });
        }

        if (field === 'password') {
            return res.status(400).json({
                success: false,
                messageEn: 'Password does not meet the minimum complexity or length requirements.',
                messagePt:
                    'A senha informada não atende aos requisitos mínimos de complexidade ou tamanho.'
            });
        }

        return res.status(400).json({
            success: false,
            messageEn: 'Please provide all required information accurately.',
            messagePt: 'Por favor, preencha todas as informações exigidas corretamente.'
        });
    }

    const { email, firstName, lastName, password } = parsed.data;

    try {
        const { user, emailFailed, emailError } = await authService.registerUser({
            email,
            firstName,
            lastName,
            password
        });

        let redirectUrl = '/informacoes-para-verificar-conta';
        if (emailFailed) {
            printConsoleError('AUTH_ERROR_SEND_VERIFICATION_EMAIL', emailError, req);
            redirectUrl = '/informacoes-para-verificar-conta?error=email_failed';
        }

        setAuthCookie(res, user);
        setVerifyContextCookie(res, { firstName: user.first_name, email: user.email });

        printSecurityAudit(
            'AUTH_AUDIT_USER_CREATED',
            `New user registered successfully. ID: [${user.id}], Email: [${maskEmail(user.email)}]`,
            req
        );

        return res.status(201).json({
            success: true,
            redirectUrl,
            messageEn:
                'Registration received. Please check your inbox for confirmation instructions.',
            messagePt:
                'Solicitação recebida! Verifique sua caixa de entrada (e spam) para concluir a ativação.'
        });
    } catch (error) {
        // Anti-enumeration (CWE-204): duplicate email returns the exact same HTTP 201
        // and redirect flow as a new registration, WITHOUT issuing an `authToken` cookie.
        if (error.code === 'ER_DUP_ENTRY') {
            printConsoleWarning(
                'AUTH_WARN_REGISTER_DUPLICATE_EMAIL',
                `Duplicate registration attempt for existing email: [${maskEmail(email)}]`,
                req
            );

            setVerifyContextCookie(res, { firstName, email });

            return res.status(201).json({
                success: true,
                redirectUrl: '/informacoes-para-verificar-conta',
                messageEn:
                    'Registration received. Please check your inbox for confirmation instructions.',
                messagePt:
                    'Solicitação recebida! Verifique sua caixa de entrada (e spam) para concluir a ativação.'
            });
        }

        printConsoleError('AUTH_ERROR_REGISTER_NEW_USER', error, req);
        return res.status(500).json({
            success: false,
            messageEn:
                'Internal server error. Please try again later or contact the administrator.',
            messagePt:
                'Erro interno do servidor. Tente novamente mais tarde ou entre em contato com o administrador.'
        });
    }
};

/**
 * Handles `POST /api/auth/login`.
 * Authenticates credentials in constant time and issues the `HttpOnly` session cookie.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.login = async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Please provide both a valid email and password.',
            messagePt: 'Por favor, informe um e-mail válido e a sua senha para realizar o login.'
        });
    }

    const { email, password, redirectTo } = parsed.data;

    try {
        const result = await authService.authenticateUser({ email, password });

        if (!result.authenticated) {
            if (result.reason === 'email_not_found') {
                printConsoleWarning(
                    'AUTH_WARN_LOGIN_EMAIL_NOT_FOUND',
                    `Login attempt for unregistered email: [${maskEmail(email)}]`,
                    req
                );
            } else {
                printConsoleWarning(
                    'AUTH_WARN_LOGIN_WRONG_PASSWORD',
                    `Authentication failed (wrong password) for user ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`,
                    req
                );
            }

            return res.status(401).json({
                success: false,
                messageEn: 'Invalid email or password.',
                messagePt: 'E-mail e/ou senha inválidos.'
            });
        }

        const { user } = result;
        setAuthCookie(res, user);

        const safeRedirect = getSafeRedirectTarget(redirectTo, '/');

        printSecurityAudit(
            'AUTH_AUDIT_LOGIN_SUCCESS',
            `Successful login for user ID: [${user.id}], Email: [${maskEmail(user.email)}]`,
            req
        );

        return res.status(200).json({
            success: true,
            messageEn: 'Login successful.',
            messagePt: 'Login realizado com sucesso.',
            redirectUrl: safeRedirect
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_LOGIN', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt:
                'Erro no servidor. Tente novamente mais tarde ou entre em contato com o administrador.'
        });
    }
};

/**
 * Handles `POST /api/auth/logout`.
 * Clears the session cookie with symmetric attributes and redirects safely to
 * an internal path derived from the trusted `env.appOrigin`.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.logout = async (req, res) => {
    clearAuthCookie(res);

    const userIdentifier = res.locals.currentUser
        ? `ID: [${res.locals.currentUser.id}], Email: [${maskEmail(res.locals.currentUser.email)}]`
        : 'Anonymous session';

    printSecurityAudit('AUTH_AUDIT_LOGOUT', `Logout executed for: ${userIdentifier}`, req);

    const safeLogoutRedirect = authService.getSafeLogoutRedirect(req.get('referer'));
    return res.redirect(safeLogoutRedirect);
};

/**
 * Handles `POST /api/auth/forgot-password`.
 * Dispatches a 15-minute password recovery email using `env.appUrl` and always
 * returns a uniform HTTP 200 message to prevent email enumeration (CWE-204).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.forgotPassword = async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Please provide a valid email address.',
            messagePt: 'Por favor, informe um endereço de e-mail válido.'
        });
    }

    const { email } = parsed.data;

    try {
        const result = await authService.requestPasswordReset(email);

        if (!result.found) {
            printConsoleWarning(
                'AUTH_WARN_FORGOT_EMAIL_NOT_FOUND',
                `Password recovery requested for unregistered email: [${maskEmail(email)}]`,
                req
            );
        } else {
            printSecurityAudit(
                'AUTH_AUDIT_PASSWORD_RESET_REQUESTED',
                `Password reset link sent for user ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`,
                req
            );
        }

        return res.status(200).json({
            success: true,
            messageEn: 'If the email is registered, a link to reset your password has been sent.',
            messagePt:
                'Se o e-mail estiver cadastrado, um link para redefinir sua senha foi enviado. Verifique sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_FORGOT_PASSWORD', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'An internal error occurred while processing the request.',
            messagePt:
                'Ocorreu um erro interno ao processar a solicitação.\nTente novamente mais tarde ou entre em contato com o administrador.'
        });
    }
};

/**
 * Handles `POST /api/auth/reset-password`.
 * Validates the single-use reset token and updates the user's password hash.
 * Uses a single generic HTTP 400 error for all invalid token cases (CWE-204).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.resetPassword = async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
        const field = parsed.error.issues[0]?.path?.[0];
        if (field === 'password') {
            return res.status(400).json({
                success: false,
                messageEn: 'Password does not meet the minimum complexity or length requirements.',
                messagePt:
                    'A senha informada não atende aos requisitos mínimos de complexidade ou tamanho.'
            });
        }

        return res.status(400).json({
            success: false,
            messageEn: 'Please provide all required information.',
            messagePt: 'Por favor, informe todas as informações exigidas.'
        });
    }

    const { resetToken, password } = parsed.data;

    try {
        const result = await authService.resetUserPassword(resetToken, password);

        if (!result.success) {
            const userContext = result.user
                ? `User ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`
                : `Reason: [${result.reason}]`;

            printConsoleWarning(
                'AUTH_WARN_RESET_TOKEN_INVALID',
                `Password reset rejected (${result.reason}). ${userContext}`,
                req
            );

            return res.status(400).json({
                success: false,
                messageEn: 'Invalid or expired Reset Token. Please request a new password reset.',
                messagePt:
                    'O link para redefinição de senha é inválido ou já expirou.\nSolicite um novo link.'
            });
        }

        setAuthCookie(res, result.user);

        printSecurityAudit(
            'AUTH_AUDIT_PASSWORD_CHANGED',
            `Password changed successfully for user ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`,
            req
        );

        return res.status(200).json({
            success: true,
            messageEn: 'Password reset successfully.',
            messagePt:
                'Senha alterada com sucesso!\nVocê será redirecionado para a página inicial em alguns segundos.'
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_RESET_PASSWORD', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt:
                'Erro no servidor.\nTente novamente mais tarde ou entre em contato com o administrador.'
        });
    }
};

/**
 * Handles `POST /api/auth/resend-verification-email`.
 * Re-dispatches a verification email only if the account exists and is pending,
 * always returning an identical HTTP 200 payload to prevent enumeration (CWE-204).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
exports.resendVerificationEmail = async (req, res) => {
    const parsed = resendVerificationSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Please provide a valid email address.',
            messagePt: 'Por favor, informe um endereço de e-mail válido.'
        });
    }

    const { email } = parsed.data;

    try {
        const result = await authService.resendVerificationEmail(email);

        if (result.status === 'not_found') {
            printConsoleWarning(
                'AUTH_WARN_RESEND_EMAIL_NOT_FOUND',
                `Verification resend requested for unregistered email: [${maskEmail(email)}]`,
                req
            );
        } else if (result.status === 'already_verified') {
            printConsoleWarning(
                'AUTH_WARN_ACCOUNT_ALREADY_VERIFIED',
                `Verification resend requested for already-verified user ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`,
                req
            );
        } else {
            printSecurityAudit(
                'AUTH_AUDIT_VERIFY_EMAIL_RESENT',
                `Verification email resent for user ID: [${result.user.id}], Email: [${maskEmail(result.user.email)}]`,
                req
            );
        }

        return res.status(200).json({
            success: true,
            messageEn: 'If the email is pending activation, a new verification link has been sent.',
            messagePt:
                'Se o e-mail estiver pendente de ativação, um novo link de confirmação foi enviado. Verifique também sua caixa de spam.'
        });
    } catch (error) {
        printConsoleError('AUTH_ERROR_RESEND_VERIFICATION_EMAIL', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error while resending verification email.',
            messagePt:
                'Erro no servidor ao reenviar e-mail de confirmação. Tente novamente mais tarde.'
        });
    }
};
