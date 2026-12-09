/******************************************************************************
 * @fileoverview Declarative Authorization & RBAC Guard Middlewares
 *
 * Composable Express route guards enforcing authentication, email verification,
 * role-based access control (RBAC), and resource ownership checks (anti-IDOR)
 * at the route layer (OWASP A01, CWE-862, CWE-639).
 *****************************************************************************/

const { printConsoleWarning } = require('../utils/logger');
const { positiveIntIdSchema } = require('../utils/validators');
const { sendError } = require('../utils/httpResponses');

/**
 * Redirects already-authenticated users away from guest-only SSR views
 * (`/login`, `/cadastrar`, `/recuperar-senha`).
 *
 * @param {import('express').Request} _req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function redirectIfAuthenticated(_req, res, next) {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    return next();
}

/**
 * Ensures the caller holds a valid authenticated session (`res.locals.currentUser`).
 * Distinguishes expired/invalid tokens (`tokenFailure === true`) so frontend
 * modals can prompt smooth reauthentication.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function requireAuth(req, res, next) {
    if (res.locals.tokenFailure === true) {
        return sendError(res, 401, {
            code: 'TOKEN_EXPIRED',
            messageEn: 'Expired token. Please log in again to continue.',
            messagePt: 'Token expirado. Por favor, realize o login novamente para continuar.'
        });
    }

    if (!res.locals.currentUser) {
        printConsoleWarning(
            'AUTH_WARN_UNAUTHORIZED_OR_FORBIDDEN',
            'Unauthenticated access attempt to protected route.',
            req
        );
        return sendError(res, 401, {
            messageEn: 'You need to be logged in to perform this action.',
            messagePt: 'Você precisa estar logado para realizar esta ação.'
        });
    }

    return next();
}

/**
 * Ensures the authenticated user has confirmed their email address.
 * Returns `403 Forbidden` (authenticated, but lacking verified permission).
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Next middleware callback.
 */
function requireVerified(req, res, next) {
    const user = res.locals.currentUser;
    if (!user) {
        return requireAuth(req, res, next);
    }

    if (user.isVerified !== true) {
        printConsoleWarning(
            'AUTH_WARN_UNAUTHORIZED_OR_FORBIDDEN',
            `Unverified user ID [${user.id}] attempted restricted action.`,
            req
        );
        return sendError(res, 403, {
            messageEn: 'You need to verify your email address to perform this action.',
            messagePt: 'Você precisa verificar o seu e-mail para realizar esta ação.'
        });
    }

    return next();
}

/**
 * Builds an RBAC guard middleware allowing only users whose `role` is in
 * `allowedRoles`.
 *
 * @param {...string} allowedRoles - Permitted platform roles (e.g. `'admin'`, `'editor'`).
 * @returns {import('express').RequestHandler} Express authorization middleware.
 */
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        const user = res.locals.currentUser;
        if (!user) {
            return requireAuth(req, res, next);
        }

        if (!allowedRoles.includes(user.role)) {
            printConsoleWarning(
                'AUTH_WARN_UNAUTHORIZED_OR_FORBIDDEN',
                `Access denied for user ID [${user.id}] with role [${user.role}]. Required: [${allowedRoles.join(', ')}]`,
                req
            );
            return sendError(res, 403, {
                messageEn: 'Access denied. Insufficient permissions.',
                messagePt: 'Acesso negado. Você não tem permissão para realizar esta ação.'
            });
        }

        return next();
    };
}

/**
 * Builds an anti-IDOR ownership guard verifying that the target route parameter
 * is a strict positive integer and matches the authenticated user's own ID,
 * unless the caller has the `admin` role (CWE-639).
 *
 * Attaches the validated numeric ID to `req.validatedParamId`.
 *
 * @param {string} [paramName='id'] - Name of the route parameter holding the target user ID.
 * @returns {import('express').RequestHandler} Express anti-IDOR middleware.
 */
function requireSelfOrAdmin(paramName = 'id') {
    return (req, res, next) => {
        const user = res.locals.currentUser;
        if (!user) {
            return requireAuth(req, res, next);
        }

        const parsedId = positiveIntIdSchema.safeParse(req.params?.[paramName]);
        if (!parsedId.success) {
            return sendError(res, 400, {
                messageEn: 'Invalid user ID parameter.',
                messagePt: 'Parâmetro de identificador de usuário inválido.'
            });
        }

        const targetId = parsedId.data;
        if (user.id !== targetId && user.role !== 'admin') {
            printConsoleWarning(
                'USERS_WARN_IDOR_ATTEMPT',
                `User ID [${user.id}] with role [${user.role}] attempted unauthorized access to user ID [${targetId}].`,
                req
            );
            return sendError(res, 403, {
                messageEn: 'Access denied. You can only access your own account.',
                messagePt: 'Acesso negado. Você só pode acessar os dados da sua própria conta.'
            });
        }

        req.validatedParamId = targetId;
        return next();
    };
}

module.exports = {
    redirectIfAuthenticated,
    requireAuth,
    requireVerified,
    requireRole,
    requireSelfOrAdmin
};
