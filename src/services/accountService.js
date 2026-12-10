/******************************************************************************
 * @fileoverview Reader Account Management & Activity Domain Service
 *
 * Encapsulates business rules for `/conta/informacoes` and the left-side
 * reader activity drawer:
 * - Profile updates (free name edits; password-gated email changes with
 *   uniqueness checks, verification reset, and fresh confirmation link)
 * - Password changes (current password check, anti-reuse check, bcrypt hashing)
 * - Secure avatar lifecycle (custom WebP upload, preset selection, removal)
 * - LGPD self-service account deletion (ACID transaction, password + phrase
 *   verification, explicit protection for `admin` and `authors` accounts)
 * - Paginated reader activity queries (saved articles, reactions, comments)
 *****************************************************************************/

const bcrypt = require('bcryptjs');
const env = require('../config/env');
const userModel = require('../models/userModel');
const articleEngagementModel = require('../models/articleEngagementModel');
const commentModel = require('../models/commentModel');
const { REACTION_CATALOG } = require('./articleEngagementService');
const { signVerificationToken } = require('../utils/authUtils');
const {
    PRESET_AVATARS,
    getPresetAvatar,
    resolveAvatarUrl,
    processAndSaveCustomAvatar,
    deleteCustomAvatarFile
} = require('../utils/avatarUtils');

const BCRYPT_SALT_ROUNDS = 10;
const ACCOUNT_DELETE_CONFIRMATION_PHRASE = 'OUT OF BOUNDS';
const REACTION_CATALOG_BY_TYPE = Object.freeze(
    Object.fromEntries(REACTION_CATALOG.map((item) => [item.type, item]))
);

/**
 * Truncates plain text cleanly to a maximum character count for drawer cards.
 *
 * @param {unknown} text - Source string.
 * @param {number} [maxLength=150] - Character limit.
 * @returns {string} Truncated plain string.
 */
function buildExcerpt(text, maxLength = 150) {
    const normalized = String(text || '')
        .replace(/\s+/g, ' ')
        .trim();
    if (normalized.length <= maxLength) {
        return normalized;
    }
    return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Computes consistent pagination metadata for account activity endpoints.
 *
 * @param {number} page - Requested 1-based page number.
 * @param {number} limit - Validated items per page (5, 10, or 20).
 * @param {number} total - Total matching records in the database.
 * @returns {{ page: number, limit: number, total: number, totalPages: number }}
 */
function buildPaginationMeta(page, limit, total) {
    const totalPages = total > 0 ? Math.ceil(total / limit) : 1;
    return {
        page: Math.min(page, totalPages),
        limit,
        total,
        totalPages
    };
}

/**
 * Retrieves the complete view-model for rendering `/conta/informacoes`.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @returns {Promise<object | null>} Account view data or null if missing.
 */
async function getAccountSettingsData(userId) {
    const [user, isAuthor] = await Promise.all([
        userModel.getPublicUserById(userId),
        userModel.isAuthorUser(userId)
    ]);

    if (!user) {
        return null;
    }

    const isAdmin = user.role === 'admin';
    const isVerified = Boolean(user.is_verified);
    return {
        user,
        avatarResolvedUrl: resolveAvatarUrl(user.avatar_url),
        isAdmin,
        isAuthor,
        canSelfDelete: !isAdmin && !isAuthor,
        presetAvatars: PRESET_AVATARS.map((preset) => ({
            ...preset,
            url: resolveAvatarUrl(preset.filename),
            isSelected: user.avatar_url === preset.filename,
            isLocked: Boolean(preset.requiresVerified) && !isVerified
        }))
    };
}

/**
 * Updates first name, last name, and optionally email for the authenticated user.
 * Changing the email requires the current password, checks email uniqueness,
 * resets `is_verified = false`, and produces a fresh verification URL.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {{ firstName: string, lastName: string, email: string, currentPassword?: string }} payload
 * @returns {Promise<object>} Result object with status, updated user, and optional verificationUrl.
 */
async function updateAccountProfile(userId, { firstName, lastName, email, currentPassword }) {
    const existing = await userModel.getUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    const normalizedCurrentEmail = existing.email.toLowerCase();
    const emailChanged = normalizedCurrentEmail !== email;

    if (emailChanged) {
        if (!currentPassword) {
            return { status: 'current_password_required' };
        }

        const isPasswordValid = await bcrypt.compare(currentPassword, existing.password);
        if (!isPasswordValid) {
            return { status: 'invalid_password' };
        }

        const conflictingUser = await userModel.getUserByEmail(email);
        if (conflictingUser && conflictingUser.id !== userId) {
            return { status: 'email_in_use' };
        }
    }

    try {
        await userModel.updateUserProfileById(userId, {
            firstName,
            lastName,
            email,
            ...(emailChanged ? { isVerified: false } : {})
        });
    } catch (error) {
        if (error && error.code === 'ER_DUP_ENTRY') {
            return { status: 'email_in_use' };
        }
        throw error;
    }

    const updatedUser = await userModel.getPublicUserById(userId);
    let verificationUrl = null;

    if (emailChanged && updatedUser) {
        const token = signVerificationToken(updatedUser.id, updatedUser.email);
        verificationUrl = `${env.appUrl}/verificar-conta?verificationToken=${encodeURIComponent(token)}`;
    }

    return {
        status: 'updated',
        user: updatedUser,
        emailChanged,
        verificationUrl
    };
}

/**
 * Changes the authenticated user's password after verifying their current password
 * and rejecting reuse of the exact same password.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {{ currentPassword: string, newPassword: string }} payload
 * @returns {Promise<{ status: 'not_found' | 'invalid_password' | 'same_password' | 'changed', user?: object }>}
 */
async function changeAccountPassword(userId, { currentPassword, newPassword }) {
    const existing = await userModel.getUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, existing.password);
    if (!isCurrentValid) {
        return { status: 'invalid_password' };
    }

    const isSameAsCurrent = await bcrypt.compare(newPassword, existing.password);
    if (isSameAsCurrent) {
        return { status: 'same_password' };
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    await userModel.updatePasswordById(userId, hashedPassword);

    const updatedUser = await userModel.getPublicUserById(userId);
    return {
        status: 'changed',
        user: updatedUser
    };
}

/**
 * Validates, re-encodes (256x256 WebP without EXIF), and saves a custom avatar
 * outside `public/`, updating `users.avatar_url` and cleaning up the previous
 * custom avatar file if present.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {Buffer} fileBuffer - Raw uploaded bytes from `multer.memoryStorage()`.
 * @returns {Promise<{ status: 'not_found' | 'invalid_image' | 'updated', user?: object, avatarUrl?: string }>}
 */
async function uploadCustomAvatar(userId, fileBuffer) {
    const existing = await userModel.getPublicUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    let saved;
    try {
        saved = await processAndSaveCustomAvatar(fileBuffer);
    } catch (error) {
        if (error && error.code === 'INVALID_IMAGE') {
            return { status: 'invalid_image' };
        }
        throw error;
    }

    try {
        await userModel.updateAvatarUrlById(userId, saved.filename);
    } catch (dbError) {
        await deleteCustomAvatarFile(saved.filename).catch(() => {});
        throw dbError;
    }

    if (existing.avatar_url && existing.avatar_url !== saved.filename) {
        await deleteCustomAvatarFile(existing.avatar_url).catch(() => {});
    }

    const updatedUser = await userModel.getPublicUserById(userId);
    return {
        status: 'updated',
        user: updatedUser,
        avatarUrl: resolveAvatarUrl(saved.filename)
    };
}

/**
 * Selects one of the allowlisted preset avatars for the authenticated user,
 * enforcing email-verification requirements for exclusive presets and cleaning
 * up any previous custom avatar file from disk.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {string} presetFilename - Allowlisted preset filename (`preset-*.webp`).
 * @returns {Promise<{ status: 'invalid_preset' | 'not_found' | 'verification_required' | 'updated', user?: object, avatarUrl?: string }>}
 */
async function selectPresetAvatar(userId, presetFilename) {
    const preset = getPresetAvatar(presetFilename);
    if (!preset) {
        return { status: 'invalid_preset' };
    }

    const existing = await userModel.getPublicUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    if (preset.requiresVerified && !existing.is_verified) {
        return { status: 'verification_required' };
    }

    await userModel.updateAvatarUrlById(userId, preset.filename);

    if (existing.avatar_url && existing.avatar_url !== preset.filename) {
        await deleteCustomAvatarFile(existing.avatar_url).catch(() => {});
    }

    const updatedUser = await userModel.getPublicUserById(userId);
    return {
        status: 'updated',
        user: updatedUser,
        avatarUrl: resolveAvatarUrl(preset.filename)
    };
}

/**
 * Clears the user's stored avatar (falling back to the initial-letter circle),
 * cleaning up any previous custom avatar file from disk.
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @returns {Promise<{ status: 'not_found' | 'removed', user?: object }>}
 */
async function removeAccountAvatar(userId) {
    const existing = await userModel.getPublicUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    await userModel.updateAvatarUrlById(userId, null);

    if (existing.avatar_url) {
        await deleteCustomAvatarFile(existing.avatar_url).catch(() => {});
    }

    const updatedUser = await userModel.getPublicUserById(userId);
    return {
        status: 'removed',
        user: updatedUser
    };
}

/**
 * Permanently deletes a reader's account in an ACID transaction under LGPD:
 * - Blocks `admin` and `authors` accounts to protect editorial archives
 * - Requires exact confirmation phrase `"OUT OF BOUNDS"` and valid current password
 * - Removes custom uploaded avatar file from disk (never touches presets)
 * - Database constraints anonymize comments (`ON DELETE SET NULL`) and cascade
 *   saved articles & reactions (`ON DELETE CASCADE`)
 *
 * @param {number} userId - Authenticated user numeric ID.
 * @param {{ currentPassword: string, confirmationText: string }} payload
 * @returns {Promise<{ status: string, reason?: string, deletedUser?: { id: number, email: string } }>}
 */
async function deleteAccount(userId, { currentPassword, confirmationText }) {
    if (String(confirmationText || '').trim() !== ACCOUNT_DELETE_CONFIRMATION_PHRASE) {
        return { status: 'invalid_confirmation' };
    }

    const [existing, isAuthor] = await Promise.all([
        userModel.getUserById(userId),
        userModel.isAuthorUser(userId)
    ]);
    if (!existing) {
        return { status: 'not_found' };
    }

    if (existing.role === 'admin') {
        return { status: 'protected_account', reason: 'admin' };
    }

    if (isAuthor) {
        return { status: 'protected_account', reason: 'author' };
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, existing.password);
    if (!isPasswordValid) {
        return { status: 'invalid_password' };
    }

    const txResult = await userModel.deleteUserAccountTransaction(userId);
    if (txResult.status === 'author_protected') {
        return { status: 'protected_account', reason: 'author' };
    }
    if (txResult.status === 'not_found') {
        return { status: 'not_found' };
    }

    if (existing.avatar_url) {
        await deleteCustomAvatarFile(existing.avatar_url).catch(() => {});
    }

    return {
        status: 'deleted',
        deletedUser: {
            id: existing.id,
            email: existing.email
        }
    };
}

/**
 * Maps shared article summary fields for reader activity drawer cards.
 *
 * @param {object} row - Joined article/category row from engagement queries.
 * @returns {object} Normalized camelCase article card metadata.
 */
function mapArticleActivityBase(row) {
    return {
        articleId: row.article_id,
        title: row.title,
        slug: row.slug,
        categorySlug: row.category_slug,
        categoryName: row.category_name,
        summaryExcerpt: buildExcerpt(row.summary, 130),
        coverImageUrl: row.cover_image ? `/img/${encodeURIComponent(row.cover_image)}` : null,
        articleUrl: `/artigos/${encodeURIComponent(row.category_slug)}/${encodeURIComponent(row.slug)}`
    };
}

/**
 * Retrieves paginated saved (bookmarked) articles for the left activity drawer.
 *
 * @param {number} userId - Verified user numeric ID.
 * @param {{ page?: number, limit?: number }} [query]
 */
async function getSavedArticles(userId, { page = 1, limit = 5 } = {}) {
    const offset = (page - 1) * limit;
    const { items, total } = await articleEngagementModel.getUserSavedArticlesPaginated(userId, {
        limit,
        offset
    });

    return {
        items: items.map((row) => ({
            ...mapArticleActivityBase(row),
            savedAtIso: row.saved_at ? new Date(row.saved_at).toISOString() : null
        })),
        pagination: buildPaginationMeta(page, limit, total)
    };
}

/**
 * Retrieves paginated reacted articles for the left activity drawer with
 * support for `'positive'`, `'all'`, or any individual reaction type filter.
 *
 * @param {number} userId - Verified user numeric ID.
 * @param {{ filter?: string, page?: number, limit?: number }} [query]
 */
async function getReactedArticles(userId, { filter = 'positive', page = 1, limit = 5 } = {}) {
    const offset = (page - 1) * limit;
    const { items, total } = await articleEngagementModel.getUserReactedArticlesPaginated(userId, {
        filter,
        limit,
        offset
    });

    return {
        filter,
        items: items.map((row) => {
            const meta = REACTION_CATALOG_BY_TYPE[row.reaction_type] || {
                type: row.reaction_type,
                emoji: '👍',
                label: row.reaction_type
            };

            return {
                ...mapArticleActivityBase(row),
                reactionType: row.reaction_type,
                reactionEmoji: meta.emoji,
                reactionLabel: meta.label,
                reactedAtIso: row.reacted_at ? new Date(row.reacted_at).toISOString() : null
            };
        }),
        pagination: buildPaginationMeta(page, limit, total)
    };
}

/**
 * Retrieves paginated comments authored by the user for the left activity drawer.
 *
 * @param {number} userId - Verified user numeric ID.
 * @param {{ page?: number, limit?: number }} [query]
 */
async function getUserComments(userId, { page = 1, limit = 5 } = {}) {
    const offset = (page - 1) * limit;
    const { items, total } = await commentModel.getUserCommentsPaginated(userId, {
        limit,
        offset
    });

    return {
        items: items.map((row) => {
            const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
            const updatedMs = row.updated_at ? new Date(row.updated_at).getTime() : 0;
            const isEdited = Boolean(createdMs && updatedMs && updatedMs - createdMs >= 1000);

            return {
                id: row.id,
                articleId: row.article_id,
                articleTitle: row.article_title,
                articleSlug: row.article_slug,
                categorySlug: row.category_slug,
                categoryName: row.category_name,
                articleUrl: `/artigos/${encodeURIComponent(row.category_slug)}/${encodeURIComponent(row.article_slug)}#comments`,
                excerpt: buildExcerpt(row.content, 180),
                isEdited,
                createdAtIso: row.created_at ? new Date(row.created_at).toISOString() : null,
                updatedAtIso: row.updated_at ? new Date(row.updated_at).toISOString() : null
            };
        }),
        pagination: buildPaginationMeta(page, limit, total)
    };
}

module.exports = {
    ACCOUNT_DELETE_CONFIRMATION_PHRASE,
    buildExcerpt,
    getAccountSettingsData,
    updateAccountProfile,
    changeAccountPassword,
    uploadCustomAvatar,
    selectPresetAvatar,
    removeAccountAvatar,
    deleteAccount,
    getSavedArticles,
    getReactedArticles,
    getUserComments
};
