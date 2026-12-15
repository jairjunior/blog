/******************************************************************************
 * @fileoverview Users API HTTP Controller (`/api/users`)
 *
 * Thin HTTP adapter delegating user listing, profile retrieval, and profile
 * updates to `userService` using centralized HTTP response helpers.
 *****************************************************************************/

const userService = require('../services/userService');
const emailService = require('../services/emailService');
const { setAuthCookie } = require('../utils/authUtils');
const { maskEmail } = require('../utils/validators');
const { sendSuccess, sendError, sendServerError } = require('../utils/httpResponses');
const { respondFromOutcome } = require('../utils/outcomeTranslator');
const { printSecurityAudit, printError } = require('../utils/logger');

const USER_NOT_FOUND = Object.freeze({
    messageEn: 'User not found.',
    messagePt: 'Usuário não encontrado.'
});

const UPDATE_USER_OUTCOMES = Object.freeze({
    not_found: { httpStatus: 404, payload: USER_NOT_FOUND },
    email_in_use: {
        httpStatus: 409,
        payload: {
            messageEn: 'This email address is already in use.',
            messagePt: 'Este endereço de e-mail já está em uso.'
        }
    }
});

/**
 * Handles `GET /api/users` (admin only).
 * Returns a paginated list of users without password hashes.
 */
async function getAllUsers(req, res) {
    try {
        const users = await userService.listUsers({
            limit: req.query.limit,
            offset: req.query.offset
        });

        return sendSuccess(res, 200, {
            messageEn: 'Users retrieved successfully.',
            messagePt: 'Usuários listados com sucesso.',
            data: users
        });
    } catch (error) {
        return sendServerError(req, res, 'DB_ERROR_CONNECTION_OR_QUERY', error);
    }
}

/**
 * Handles `GET /api/users/profile`.
 * Returns the authenticated user's own safe profile record.
 */
async function getProfile(req, res) {
    try {
        const user = await userService.getUserProfile(res.locals.currentUser.id);
        if (!user) {
            return sendError(res, 404, USER_NOT_FOUND);
        }

        return sendSuccess(res, 200, {
            messageEn: 'User profile retrieved successfully.',
            messagePt: 'Perfil carregado com sucesso.',
            data: user
        });
    } catch (error) {
        return sendServerError(req, res, 'DB_ERROR_CONNECTION_OR_QUERY', error);
    }
}

/**
 * Handles `GET /api/users/:id` (self or admin via `requireSelfOrAdmin`).
 */
async function getUserById(req, res) {
    try {
        const user = await userService.getUserProfile(req.validatedParamId);
        if (!user) {
            return sendError(res, 404, USER_NOT_FOUND);
        }

        return sendSuccess(res, 200, {
            messageEn: 'User retrieved successfully.',
            messagePt: 'Usuário encontrado com sucesso.',
            data: user
        });
    } catch (error) {
        return sendServerError(req, res, 'DB_ERROR_CONNECTION_OR_QUERY', error);
    }
}

/**
 * Handles `PUT /api/users/:id` (admin only via `requireRole('admin')`).
 * Readers update their own profile through `PUT /api/account/profile` with
 * current-password verification for email changes.
 */
async function updateUser(req, res) {
    const targetUserId = req.validatedParamId;
    const { first_name: firstName, last_name: lastName, email } = req.validatedBody;

    try {
        const result = await userService.updateUserProfile(targetUserId, {
            firstName,
            lastName,
            email
        });

        if (respondFromOutcome(req, res, result, UPDATE_USER_OUTCOMES)) {
            return;
        }

        // Refresh auth cookie if the admin updated their own profile
        if (res.locals.currentUser.id === targetUserId && result.user) {
            setAuthCookie(res, result.user);
        }

        if (result.emailChanged && result.verificationUrl && result.user) {
            const fullName = `${result.user.first_name} ${result.user.last_name}`.trim();
            emailService
                .sendNewUserVerificationEmail(result.user.email, fullName, result.verificationUrl)
                .catch((mailErr) => {
                    printError('USERS_ERROR_VERIFICATION_EMAIL', mailErr, req);
                });
        }

        printSecurityAudit(
            'USERS_AUDIT_PROFILE_UPDATED',
            `Profile updated for user ID: [${targetUserId}] by actor ID: [${res.locals.currentUser.id}]. Email changed: [${result.emailChanged}], Email: [${maskEmail(email)}]`,
            req
        );

        return sendSuccess(res, 200, {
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
        return sendServerError(req, res, 'DB_ERROR_CONNECTION_OR_QUERY', error);
    }
}

module.exports = {
    getAllUsers,
    getProfile,
    getUserById,
    updateUser
};
