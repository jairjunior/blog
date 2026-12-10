/******************************************************************************
 * @fileoverview Reader Account JSON API Routes (`/api/account/*`)
 *
 * Mounts authenticated self-service account endpoints with Zero-Trust checks:
 * - Profile/email, password, avatar, and LGPD deletion require `requireAuth`
 *   (so unverified users can still fix their email or delete their account)
 * - Reader activity drawer lists (`saved-articles`, `reactions`, `comments`)
 *   require `requireAuth` + `requireVerified`
 * - Custom avatar uploads use `multer.memoryStorage()` with a strict 2 MB limit
 *   and MIME allowlist before `sharp` binary verification/re-encoding (CWE-434)
 *****************************************************************************/

const express = require('express');
const multer = require('multer');
const router = express.Router();

const accountController = require('../controllers/accountController');
const { requireAuth, requireVerified } = require('../middlewares/authorizeMiddleware');
const { validateBody } = require('../middlewares/validateMiddleware');
const { accountMutationLimiter, accountSecurityLimiter } = require('../middlewares/rateLimiters');
const {
    accountProfileUpdateSchema,
    accountPasswordChangeSchema,
    accountPresetAvatarSchema,
    accountDeleteSchema
} = require('../utils/validators');
const { AVATAR_MAX_BYTES, ALLOWED_UPLOAD_MIME_TYPES } = require('../utils/avatarUtils');
const { sendError } = require('../utils/httpResponses');
const { printConsoleWarning } = require('../utils/logger');

const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: AVATAR_MAX_BYTES,
        files: 1
    },
    fileFilter: (_req, file, callback) => {
        if (!ALLOWED_UPLOAD_MIME_TYPES.includes(file.mimetype)) {
            const err = new Error('Unsupported avatar MIME type.');
            err.code = 'UNSUPPORTED_AVATAR_TYPE';
            return callback(err, false);
        }
        return callback(null, true);
    }
});

/**
 * Wraps `multer.single('avatar')` so upload-size and MIME errors return clean,
 * localized HTTP 400/413 JSON payloads instead of triggering the generic 500 handler.
 */
function handleAvatarUploadMiddleware(req, res, next) {
    avatarUpload.single('avatar')(req, res, (err) => {
        if (!err) return next();

        if (err.code === 'LIMIT_FILE_SIZE') {
            printConsoleWarning(
                'ACCOUNT_WARN_AVATAR_TOO_LARGE',
                `Rejected oversized avatar upload (> ${AVATAR_MAX_BYTES} bytes) from user ID: [${res.locals.currentUser?.id || 'unknown'}]`,
                req
            );
            return sendError(res, 413, {
                messageEn: 'The selected image exceeds the 2 MB maximum file size.',
                messagePt: 'A imagem selecionada excede o tamanho máximo permitido de 2 MB.'
            });
        }

        if (err.code === 'UNSUPPORTED_AVATAR_TYPE') {
            printConsoleWarning(
                'ACCOUNT_WARN_INVALID_AVATAR',
                `Rejected unsupported avatar MIME type from user ID: [${res.locals.currentUser?.id || 'unknown'}]`,
                req
            );
            return sendError(res, 400, {
                messageEn: 'Only JPEG, PNG, and WebP images are accepted.',
                messagePt: 'Envie apenas imagens nos formatos JPEG, PNG ou WebP.'
            });
        }

        return sendError(res, 400, {
            messageEn: 'Could not process the uploaded image file.',
            messagePt: 'Não foi possível processar o arquivo enviado. Tente novamente.'
        });
    });
}

const validateProfileBody = validateBody(accountProfileUpdateSchema, {
    messageEn: 'Please provide valid first name, last name, and email.',
    messagePt: 'Informe nome, sobrenome e e-mail válidos.'
});

const validatePasswordBody = validateBody(accountPasswordChangeSchema, (issues) => {
    const confirmMismatch = issues.some((issue) => issue.path.includes('confirmPassword'));
    if (confirmMismatch) {
        return {
            messageEn: 'New password and confirmation do not match.',
            messagePt: 'A nova senha e a confirmação não coincidem.'
        };
    }
    return {
        messageEn:
            'Password must be 8–72 bytes with uppercase, lowercase, number, and special character.',
        messagePt:
            'A nova senha deve ter no mínimo 8 caracteres com letra maiúscula, minúscula, número e caractere especial.'
    };
});

const validatePresetBody = validateBody(accountPresetAvatarSchema, {
    messageEn: 'Please select a valid preset avatar.',
    messagePt: 'Selecione um avatar pré-definido válido.'
});

const validateDeleteBody = validateBody(accountDeleteSchema, {
    messageEn: 'Please provide your current password and type "OUT OF BOUNDS".',
    messagePt: 'Informe sua senha atual e digite "OUT OF BOUNDS" para confirmar.'
});

// Profile & Security Management (allowed for authenticated users regardless of verification)
router.put(
    '/profile',
    requireAuth,
    accountMutationLimiter,
    validateProfileBody,
    accountController.updateProfile
);

router.put(
    '/password',
    requireAuth,
    accountSecurityLimiter,
    validatePasswordBody,
    accountController.changePassword
);

router.post(
    '/avatar',
    requireAuth,
    accountMutationLimiter,
    handleAvatarUploadMiddleware,
    accountController.uploadAvatar
);

router.put(
    '/avatar/preset',
    requireAuth,
    accountMutationLimiter,
    validatePresetBody,
    accountController.selectPresetAvatar
);

router.delete('/avatar', requireAuth, accountMutationLimiter, accountController.removeAvatar);

router.delete(
    '/',
    requireAuth,
    accountSecurityLimiter,
    validateDeleteBody,
    accountController.deleteAccount
);

// Paginated Reader Activity Lists (strictly require verified accounts)
router.get('/saved-articles', requireAuth, requireVerified, accountController.getSavedArticles);
router.get('/reactions', requireAuth, requireVerified, accountController.getReactedArticles);
router.get('/comments', requireAuth, requireVerified, accountController.getUserComments);

module.exports = router;
