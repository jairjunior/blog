/******************************************************************************
 * @fileoverview Reader Account SSR & JSON API Controller
 *
 * Handles:
 * - SSR `/conta` redirect and `/conta/informacoes` account settings page
 * - JSON profile/email updates (`PUT /api/account/profile`)
 * - JSON password changes (`PUT /api/account/password`)
 * - Secure avatar upload/preset/removal (`POST /api/account/avatar`,
 *   `PUT /api/account/avatar/preset`, `DELETE /api/account/avatar`)
 * - LGPD self-service account deletion (`DELETE /api/account`)
 * - Paginated reader activity lists for the left slide-over drawer
 *   (`GET /api/account/saved-articles`, `/reactions`, `/comments`)
 *****************************************************************************/

const accountService = require('../services/accountService');
const emailService = require('../services/emailService');
const { setAuthCookie, clearAuthCookie } = require('../utils/authUtils');
const { maskEmail, accountActivityQuerySchema } = require('../utils/validators');
const { sendSuccess, sendError, sendServerError } = require('../utils/httpResponses');
const { respondFromOutcome } = require('../utils/outcomeTranslator');
const { printConsoleError, printSecurityAudit } = require('../utils/logger');

/* ==========================================================================
 * Shared Domain Outcome Descriptors
 * ========================================================================== */

const USER_NOT_FOUND_OUTCOME = Object.freeze({
    httpStatus: 404,
    payload: Object.freeze({
        messageEn: 'User account not found.',
        messagePt: 'Conta de usuário não encontrada.'
    })
});

/**
 * Builds the HTTP 401 + forensic warning outcome descriptor when a sensitive
 * account mutation fails current-password verification.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {string} actionLabel - Short English description of the rejected action.
 */
function buildInvalidPasswordOutcome(userId, actionLabel) {
    return {
        httpStatus: 401,
        warn: {
            event: 'ACCOUNT_WARN_INVALID_PASSWORD',
            message: `${actionLabel} rejected due to invalid current password for user ID: [${userId}]`
        },
        payload: {
            code: 'INVALID_CURRENT_PASSWORD',
            messageEn: 'The current password is incorrect.',
            messagePt: 'A senha atual informada está incorreta.'
        }
    };
}

/**
 * Factory for paginated reader activity drawer endpoints (`GET /api/account/*`),
 * centralizing query validation, delegation, and structured error handling.
 *
 * @param {keyof typeof accountService} serviceMethod - Account service method name.
 * @param {object} config - Endpoint error metadata.
 * @param {string} config.errorEvent - Official `ACCOUNT_ERROR_*` logger event tag.
 * @param {{ messageEn: string, messagePt: string }} config.invalidQueryMessages
 * @param {{ messageEn: string, messagePt: string }} config.errorMessages
 * @returns {import('express').RequestHandler}
 */
function createActivityListHandler(
    serviceMethod,
    { errorEvent, invalidQueryMessages, errorMessages }
) {
    return async function handleActivityList(req, res) {
        const parsed = accountActivityQuerySchema.safeParse(req.query);
        if (!parsed.success) {
            return sendError(res, 400, invalidQueryMessages);
        }

        try {
            const data = await accountService[serviceMethod](
                res.locals.currentUser.id,
                parsed.data
            );
            return sendSuccess(res, 200, data);
        } catch (error) {
            return sendServerError(req, res, errorEvent, error, errorMessages);
        }
    };
}

/* ==========================================================================
 * SSR Views (`/conta` & `/conta/informacoes`)
 * ========================================================================== */

/**
 * Redirects `GET /conta` to the canonical account settings page.
 */
function redirectToAccountInfo(_req, res) {
    return res.redirect('/conta/informacoes');
}

/**
 * Renders the dedicated reader account settings page (`GET /conta/informacoes`).
 * Unauthenticated visitors are redirected to `/login?redirectTo=/conta/informacoes`.
 */
async function renderAccountInfoPage(req, res) {
    if (!res.locals.currentUser || res.locals.tokenFailure === true) {
        return res.redirect('/login?redirectTo=/conta/informacoes');
    }

    try {
        const accountData = await accountService.getAccountSettingsData(res.locals.currentUser.id);
        if (!accountData) {
            clearAuthCookie(res);
            return res.redirect('/login?redirectTo=/conta/informacoes');
        }

        return res.render('account', {
            account: accountData
        });
    } catch (error) {
        printConsoleError('ACCOUNT_ERROR_RENDER_PAGE', error, req);
        return res.status(500).render('error', { statusCode: 500 });
    }
}

/* ==========================================================================
 * Profile & Email Update (`PUT /api/account/profile`)
 * ========================================================================== */

/**
 * Updates the authenticated user's name and optionally email address.
 */
async function updateProfile(req, res) {
    const userId = res.locals.currentUser.id;
    const { firstName, lastName, email, currentPassword } = req.validatedBody;

    try {
        const result = await accountService.updateAccountProfile(userId, {
            firstName,
            lastName,
            email,
            currentPassword
        });

        const handled = respondFromOutcome(req, res, result, {
            not_found: USER_NOT_FOUND_OUTCOME,
            current_password_required: {
                httpStatus: 400,
                payload: {
                    code: 'CURRENT_PASSWORD_REQUIRED',
                    messageEn: 'Please provide your current password to change your email address.',
                    messagePt: 'Informe sua senha atual para alterar o endereço de e-mail.'
                }
            },
            invalid_password: buildInvalidPasswordOutcome(userId, 'Email change'),
            email_in_use: {
                httpStatus: 409,
                payload: {
                    code: 'EMAIL_ALREADY_IN_USE',
                    messageEn: 'This email address is already associated with another account.',
                    messagePt: 'Este endereço de e-mail já está vinculado a outra conta.'
                }
            }
        });
        if (handled) return;

        setAuthCookie(res, result.user);

        let verificationEmailSent = false;
        if (result.emailChanged && result.verificationUrl) {
            try {
                await emailService.sendNewUserVerificationEmail(
                    result.user.email,
                    `${result.user.first_name} ${result.user.last_name}`,
                    result.verificationUrl
                );
                verificationEmailSent = true;
            } catch (emailError) {
                printConsoleError('AUTH_ERROR_VERIFICATION_EMAIL', emailError, req);
            }
        }

        printSecurityAudit(
            'ACCOUNT_AUDIT_PROFILE_UPDATED',
            `User ID: [${userId}] updated profile (emailChanged=${result.emailChanged}, email=[${maskEmail(result.user.email)}])`,
            req
        );

        const messagePt = result.emailChanged
            ? verificationEmailSent
                ? 'Dados atualizados! Enviamos um novo link de confirmação para o seu novo e-mail.'
                : 'Dados atualizados! Seu novo e-mail precisa ser confirmado, mas houve uma falha temporária ao enviar o link — você pode reenviá-lo na página de verificação.'
            : 'Informações do perfil atualizadas com sucesso!';

        return sendSuccess(res, 200, {
            messageEn: 'Profile updated successfully.',
            messagePt,
            emailChanged: result.emailChanged,
            verificationEmailSent,
            user: {
                firstName: result.user.first_name,
                lastName: result.user.last_name,
                email: result.user.email,
                isVerified: Boolean(result.user.is_verified)
            }
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_UPDATE_PROFILE', error, {
            messageEn: 'Internal error while updating your profile.',
            messagePt: 'Erro interno ao atualizar os dados da conta. Tente novamente.'
        });
    }
}

/* ==========================================================================
 * Password Change (`PUT /api/account/password`)
 * ========================================================================== */

/**
 * Changes the authenticated user's password, renews the session cookie, and
 * fires a non-blocking security alert email.
 */
async function changePassword(req, res) {
    const userId = res.locals.currentUser.id;
    const { currentPassword, newPassword } = req.validatedBody;

    try {
        const result = await accountService.changeAccountPassword(userId, {
            currentPassword,
            newPassword
        });

        const handled = respondFromOutcome(req, res, result, {
            not_found: USER_NOT_FOUND_OUTCOME,
            invalid_password: buildInvalidPasswordOutcome(userId, 'Password change'),
            same_password: {
                httpStatus: 400,
                payload: {
                    code: 'SAME_PASSWORD',
                    messageEn: 'The new password must be different from your current password.',
                    messagePt: 'A nova senha precisa ser diferente da sua senha atual.'
                }
            }
        });
        if (handled) return;

        setAuthCookie(res, result.user);

        printSecurityAudit(
            'AUTH_AUDIT_PASSWORD_CHANGED',
            `User ID: [${userId}] changed account password successfully.`,
            req
        );

        // Fire-and-forget security notification email (never blocks user UX)
        emailService
            .sendPasswordChangedEmail(
                result.user.email,
                `${result.user.first_name} ${result.user.last_name}`
            )
            .catch((emailError) => {
                printConsoleError('ACCOUNT_ERROR_PASSWORD_ALERT_EMAIL', emailError, req);
            });

        return sendSuccess(res, 200, {
            messageEn: 'Password updated successfully.',
            messagePt: 'Senha alterada com sucesso!'
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_CHANGE_PASSWORD', error, {
            messageEn: 'Internal error while changing your password.',
            messagePt: 'Erro interno ao alterar sua senha. Tente novamente.'
        });
    }
}

/* ==========================================================================
 * Secure Avatar Management (Upload / Preset / Remove)
 * ========================================================================== */

/**
 * Processes and saves an uploaded custom avatar (`POST /api/account/avatar`).
 */
async function uploadAvatar(req, res) {
    const userId = res.locals.currentUser.id;
    if (!req.file || !Buffer.isBuffer(req.file.buffer)) {
        return sendError(res, 400, {
            messageEn: 'Please select an image file (JPEG, PNG, or WebP, up to 2 MB).',
            messagePt: 'Selecione uma imagem válida (JPEG, PNG ou WebP, até 2 MB).'
        });
    }

    try {
        const result = await accountService.uploadCustomAvatar(userId, req.file.buffer);
        const handled = respondFromOutcome(req, res, result, {
            not_found: USER_NOT_FOUND_OUTCOME,
            invalid_image: {
                httpStatus: 400,
                warn: {
                    event: 'ACCOUNT_WARN_INVALID_AVATAR',
                    message: `Rejected invalid avatar image upload from user ID: [${userId}]`
                },
                payload: {
                    messageEn:
                        'The uploaded file is not a valid JPEG, PNG, or WebP image (max 2 MB).',
                    messagePt:
                        'O arquivo enviado não é uma imagem JPEG, PNG ou WebP válida (máximo 2 MB).'
                }
            }
        });
        if (handled) return;

        setAuthCookie(res, result.user);

        printSecurityAudit(
            'ACCOUNT_AUDIT_AVATAR_UPDATED',
            `User ID: [${userId}] uploaded a custom WebP avatar.`,
            req
        );

        return sendSuccess(res, 200, {
            messageEn: 'Avatar updated successfully.',
            messagePt: 'Foto de perfil atualizada com sucesso!',
            avatarFilename: result.user.avatar_url,
            avatarUrl: result.avatarUrl
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_AVATAR_UPLOAD', error, {
            messageEn: 'Internal error while saving your avatar.',
            messagePt: 'Erro interno ao salvar sua foto de perfil. Tente novamente.'
        });
    }
}

/**
 * Selects a built-in preset avatar (`PUT /api/account/avatar/preset`).
 */
async function selectPresetAvatar(req, res) {
    const userId = res.locals.currentUser.id;
    const { presetFilename } = req.validatedBody;

    try {
        const result = await accountService.selectPresetAvatar(userId, presetFilename);
        const handled = respondFromOutcome(req, res, result, {
            invalid_preset: {
                httpStatus: 400,
                payload: {
                    messageEn: 'Invalid preset avatar selection.',
                    messagePt: 'Avatar pré-definido inválido.'
                }
            },
            not_found: USER_NOT_FOUND_OUTCOME,
            verification_required: {
                httpStatus: 403,
                warn: {
                    event: 'ACCOUNT_WARN_PRESET_LOCKED',
                    message: `Unverified user ID: [${userId}] attempted to select verified-only preset [${presetFilename}].`
                },
                payload: {
                    code: 'PRESET_REQUIRES_VERIFICATION',
                    messageEn:
                        'Email verification is required to use this exclusive preset avatar.',
                    messagePt: 'Confirme seu e-mail para desbloquear e usar este avatar exclusivo.'
                }
            }
        });
        if (handled) return;

        setAuthCookie(res, result.user);

        printSecurityAudit(
            'ACCOUNT_AUDIT_AVATAR_UPDATED',
            `User ID: [${userId}] selected preset avatar [${presetFilename}].`,
            req
        );

        return sendSuccess(res, 200, {
            messageEn: 'Preset avatar selected successfully.',
            messagePt: 'Avatar pré-definido aplicado com sucesso!',
            avatarFilename: result.user.avatar_url,
            avatarUrl: result.avatarUrl
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_AVATAR_UPLOAD', error, {
            messageEn: 'Internal error while updating your avatar.',
            messagePt: 'Erro interno ao atualizar seu avatar. Tente novamente.'
        });
    }
}

/**
 * Removes the user's current avatar (`DELETE /api/account/avatar`), returning
 * to the initial-letter fallback circle.
 */
async function removeAvatar(req, res) {
    const userId = res.locals.currentUser.id;

    try {
        const result = await accountService.removeAccountAvatar(userId);
        if (respondFromOutcome(req, res, result, { not_found: USER_NOT_FOUND_OUTCOME })) {
            return;
        }

        setAuthCookie(res, result.user);

        printSecurityAudit(
            'ACCOUNT_AUDIT_AVATAR_REMOVED',
            `User ID: [${userId}] removed their profile avatar.`,
            req
        );

        return sendSuccess(res, 200, {
            messageEn: 'Avatar removed successfully.',
            messagePt: 'Foto de perfil removida. Seu avatar voltou para a inicial do nome.',
            avatarFilename: null,
            avatarUrl: null
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_AVATAR_REMOVE', error, {
            messageEn: 'Internal error while removing your avatar.',
            messagePt: 'Erro interno ao remover sua foto de perfil. Tente novamente.'
        });
    }
}

/* ==========================================================================
 * LGPD Self-Service Account Deletion (`DELETE /api/account`)
 * ========================================================================== */

/**
 * Permanently deletes a reader account after validating current password and
 * the `"OUT OF BOUNDS"` confirmation phrase. Explicitly blocks `admin` and
 * `authors` accounts to safeguard editorial archives.
 */
async function deleteAccount(req, res) {
    const userId = res.locals.currentUser.id;
    const { currentPassword, confirmationText } = req.validatedBody;

    try {
        const result = await accountService.deleteAccount(userId, {
            currentPassword,
            confirmationText
        });

        if (result.status === 'not_found') {
            clearAuthCookie(res);
        }

        const handled = respondFromOutcome(req, res, result, {
            invalid_confirmation: {
                httpStatus: 400,
                payload: {
                    code: 'INVALID_CONFIRMATION_TEXT',
                    messageEn: 'Please type "OUT OF BOUNDS" exactly to confirm account deletion.',
                    messagePt:
                        'Digite exatamente "OUT OF BOUNDS" no campo de confirmação para excluir sua conta.'
                }
            },
            protected_account: (r) => ({
                httpStatus: 403,
                warn: {
                    event: 'ACCOUNT_WARN_DELETE_PROTECTED',
                    message: `Blocked self-deletion for protected ${r.reason} account ID: [${userId}]`
                },
                payload: {
                    code: 'PROTECTED_ACCOUNT',
                    messageEn:
                        'Administrator and author accounts cannot be self-deleted. Please contact the platform administrator.',
                    messagePt:
                        'Contas de administrador ou autor não podem ser excluídas por esta página para preservar o acervo editorial. Solicite ao administrador através do formulário de Contato.'
                }
            }),
            invalid_password: buildInvalidPasswordOutcome(userId, 'Account deletion'),
            not_found: USER_NOT_FOUND_OUTCOME
        });
        if (handled) return;

        clearAuthCookie(res);

        printSecurityAudit(
            'ACCOUNT_AUDIT_DELETED',
            `User ID: [${result.deletedUser.id}] (${maskEmail(result.deletedUser.email)}) permanently deleted their account under LGPD (comments anonymized).`,
            req
        );

        return sendSuccess(res, 200, {
            messageEn: 'Your account has been permanently deleted.',
            messagePt:
                'Sua conta foi excluída permanentemente e seus comentários publicados foram anonimizados conforme a LGPD.'
        });
    } catch (error) {
        return sendServerError(req, res, 'ACCOUNT_ERROR_DELETE', error, {
            messageEn: 'Internal error while deleting your account.',
            messagePt: 'Erro interno ao excluir sua conta. Tente novamente.'
        });
    }
}

/* ==========================================================================
 * Paginated Reader Activity Drawer Endpoints (`GET /api/account/*`)
 * ========================================================================== */

const INVALID_PAGINATION_MESSAGES = Object.freeze({
    messageEn: 'Invalid pagination parameters.',
    messagePt: 'Parâmetros de paginação inválidos.'
});

/** Returns paginated bookmarked articles (`GET /api/account/saved-articles`). */
const getSavedArticles = createActivityListHandler('getSavedArticles', {
    errorEvent: 'ACCOUNT_ERROR_LIST_SAVED',
    invalidQueryMessages: INVALID_PAGINATION_MESSAGES,
    errorMessages: {
        messageEn: 'Error loading your saved articles.',
        messagePt: 'Erro ao carregar seus artigos salvos.'
    }
});

/** Returns paginated reacted articles (`GET /api/account/reactions`). */
const getReactedArticles = createActivityListHandler('getReactedArticles', {
    errorEvent: 'ACCOUNT_ERROR_LIST_REACTIONS',
    invalidQueryMessages: {
        messageEn: 'Invalid pagination or reaction filter parameters.',
        messagePt: 'Parâmetros de paginação ou filtro de reação inválidos.'
    },
    errorMessages: {
        messageEn: 'Error loading your article reactions.',
        messagePt: 'Erro ao carregar suas reações.'
    }
});

/** Returns paginated comments authored by the user (`GET /api/account/comments`). */
const getUserComments = createActivityListHandler('getUserComments', {
    errorEvent: 'ACCOUNT_ERROR_LIST_COMMENTS',
    invalidQueryMessages: INVALID_PAGINATION_MESSAGES,
    errorMessages: {
        messageEn: 'Error loading your comments.',
        messagePt: 'Erro ao carregar seus comentários.'
    }
});

module.exports = {
    redirectToAccountInfo,
    renderAccountInfoPage,
    updateProfile,
    changePassword,
    uploadAvatar,
    selectPresetAvatar,
    removeAvatar,
    deleteAccount,
    getSavedArticles,
    getReactedArticles,
    getUserComments
};
