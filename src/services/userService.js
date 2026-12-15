/******************************************************************************
 * @fileoverview User Profile & Account Management Domain Service
 *
 * Encapsulates user read and profile-update rules using strictly public SQL
 * projections (never exposing password hashes) and enforcing email
 * re-verification whenever a user changes their email address.
 *****************************************************************************/

const userModel = require('../models/userModel');
const { signVerificationToken, buildVerificationUrl } = require('../utils/authUtils');

/**
 * Retrieves a paginated list of users using safe public columns (admin only).
 *
 * @param {object} [pagination={}] - Optional pagination parameters.
 * @param {number} [pagination.limit=50] - Maximum users to return (1–100).
 * @param {number} [pagination.offset=0] - Pagination offset.
 * @returns {Promise<object[]>} Safe user records without password hashes.
 */
async function listUsers({ limit = 50, offset = 0 } = {}) {
    return userModel.getAllUsers(limit, offset);
}

/**
 * Retrieves a single user's safe public profile by ID.
 *
 * @param {number} userId - Validated positive integer user ID.
 * @returns {Promise<object | null>} Safe user record or null if not found.
 */
async function getUserProfile(userId) {
    return userModel.getPublicUserById(userId);
}

/**
 * Updates allowed profile fields for an existing user. Automatically resets
 * `is_verified = false` when the email address changes to prevent email
 * verification bypass.
 *
 * @param {number} userId - Target positive integer user ID.
 * @param {object} fields - Validated profile fields.
 * @param {string} fields.firstName - Trimmed first name.
 * @param {string} fields.lastName - Trimmed last name.
 * @param {string} fields.email - Normalized lowercase email.
 * @returns {Promise<{ status: 'not_found' | 'updated', user?: object, emailChanged?: boolean }>}
 */
async function updateUserProfile(userId, { firstName, lastName, email }) {
    const existing = await userModel.getPublicUserById(userId);
    if (!existing) {
        return { status: 'not_found' };
    }

    const emailChanged = existing.email !== email;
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
        verificationUrl = buildVerificationUrl(token);
    }

    return {
        status: 'updated',
        user: updatedUser,
        emailChanged,
        verificationUrl
    };
}

module.exports = {
    listUsers,
    getUserProfile,
    updateUserProfile
};
