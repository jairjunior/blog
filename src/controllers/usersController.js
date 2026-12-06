/******************************************************************************
 * @fileoverview Users API HTTP Controller (`/api/users`)
 *
 * Thin HTTP adapter delegating user listing, profile retrieval, and profile
 * updates to `userService`:
 * - Relies on route-level RBAC & anti-IDOR guards (`requireAuth`, `requireRole`,
 *   `requireSelfOrAdmin`) using `res.locals.currentUser` and `req.validatedParamId`
 * - Uses strict public projections (zero `password` exposure, CWE-200)
 * - Validates profile updates via `updateUserSchema` (Zod allowlist, CWE-915)
 * - Renews `authToken` when a user updates their own profile (reflecting
 *   `isVerified: false` immediately if email changed)
 *****************************************************************************/

const userService = require('../services/userService');
const { setAuthCookie } = require('../utils/authUtils');
const { updateUserSchema, maskEmail } = require('../utils/validators');
const { printConsoleError, printSecurityAudit } = require('../utils/logger');

/**
 * Handles `GET /api/users` (admin only).
 * Returns a paginated list of users without password hashes.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function getAllUsers(req, res) {
    try {
        const users = await userService.listUsers({
            limit: req.query.limit,
            offset: req.query.offset
        });

        return res.status(200).json({
            success: true,
            messageEn: 'Users retrieved successfully.',
            messagePt: 'Usuários listados com sucesso.',
            data: users
        });
    } catch (error) {
        printConsoleError('DB_ERROR_CONNECTION_OR_QUERY', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro interno do servidor. Entre em contato com o administrador.'
        });
    }
}

/**
 * Handles `GET /api/users/profile`.
 * Returns the authenticated user's own safe profile record.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function getProfile(req, res) {
    try {
        const userId = res.locals.currentUser.id;
        const user = await userService.getUserProfile(userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                messageEn: 'User not found.',
                messagePt: 'Usuário não encontrado.'
            });
        }

        return res.status(200).json({
            success: true,
            messageEn: 'User profile retrieved successfully.',
            messagePt: 'Perfil carregado com sucesso.',
            data: user
        });
    } catch (error) {
        printConsoleError('DB_ERROR_CONNECTION_OR_QUERY', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro interno do servidor. Entre em contato com o administrador.'
        });
    }
}

/**
 * Handles `GET /api/users/:id` (self or admin via `requireSelfOrAdmin`).
 * Returns the requested user's safe profile record.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function getUserById(req, res) {
    try {
        const user = await userService.getUserProfile(req.validatedParamId);

        if (!user) {
            return res.status(404).json({
                success: false,
                messageEn: 'User not found.',
                messagePt: 'Usuário não encontrado.'
            });
        }

        return res.status(200).json({
            success: true,
            messageEn: 'User retrieved successfully.',
            messagePt: 'Usuário encontrado com sucesso.',
            data: user
        });
    } catch (error) {
        printConsoleError('DB_ERROR_CONNECTION_OR_QUERY', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro interno do servidor. Entre em contato com o administrador.'
        });
    }
}

/**
 * Handles `PUT /api/users/:id` (self or admin via `requireSelfOrAdmin`).
 * Validates allowlisted fields via Zod, updates profile via `userService`,
 * handles duplicate email conflicts (`409`), and refreshes the session cookie
 * when the authenticated user edits their own account.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function updateUser(req, res) {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            messageEn: 'Please provide valid profile information.',
            messagePt: 'Por favor, informe dados de perfil válidos.'
        });
    }

    const targetUserId = req.validatedParamId;
    const { first_name: firstName, last_name: lastName, email } = parsed.data;

    try {
        const result = await userService.updateUserProfile(targetUserId, {
            firstName,
            lastName,
            email
        });

        if (result.status === 'not_found') {
            return res.status(404).json({
                success: false,
                messageEn: 'User not found.',
                messagePt: 'Usuário não encontrado.'
            });
        }

        // Refresh auth cookie if the authenticated user updated their own profile
        if (res.locals.currentUser.id === targetUserId && result.user) {
            setAuthCookie(res, result.user);
        }

        printSecurityAudit(
            'USERS_AUDIT_PROFILE_UPDATED',
            `Profile updated for user ID: [${targetUserId}] by actor ID: [${res.locals.currentUser.id}]. Email changed: [${result.emailChanged}], Email: [${maskEmail(email)}]`,
            req
        );

        return res.status(200).json({
            success: true,
            emailChanged: result.emailChanged,
            messageEn: result.emailChanged
                ? 'User updated successfully. Please verify your new email address.'
                : 'User updated successfully.',
            messagePt: result.emailChanged
                ? 'Perfil atualizado com sucesso. Confirme o seu novo endereço de e-mail.'
                : 'Perfil atualizado com sucesso.',
            data: result.user
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                messageEn: 'This email address is already in use.',
                messagePt: 'Este endereço de e-mail já está em uso.'
            });
        }

        printConsoleError('DB_ERROR_CONNECTION_OR_QUERY', error, req);
        return res.status(500).json({
            success: false,
            messageEn: 'Internal server error. Contact the administrator.',
            messagePt: 'Erro interno do servidor. Entre em contato com o administrador.'
        });
    }
}

module.exports = {
    getAllUsers,
    getProfile,
    getUserById,
    updateUser
};
