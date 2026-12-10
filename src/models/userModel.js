/******************************************************************************
 * @fileoverview User Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries against the `users` table with strict
 * column projections (zero `SELECT *`):
 * - `PUBLIC_USER_COLUMNS` omits `password` hashes for profile/admin listings
 * - `AUTH_USER_COLUMNS` includes `password` strictly for authentication/reset flows
 * Database errors propagate cleanly to the service/controller layer for
 * centralized structured logging.
 *****************************************************************************/

const databasePool = require('../config/database');
const { clampLimit, clampOffset } = require('../utils/pagination');

const PUBLIC_USER_COLUMNS =
    'id, email, first_name, last_name, avatar_url, role, is_verified, created_at, modified_at';

const AUTH_USER_COLUMNS =
    'id, email, first_name, last_name, password, avatar_url, role, is_verified';

/**
 * Inserts a new user record into the `users` table.
 *
 * @param {string} email - Normalized lowercase email address.
 * @param {string} firstName - Trimmed first name.
 * @param {string} lastName - Trimmed last name.
 * @param {string} hashedPassword - Bcrypt password hash.
 * @returns {Promise<number>} Newly created user ID.
 */
async function createUser(email, firstName, lastName, hashedPassword) {
    const query = 'INSERT INTO users (email, first_name, last_name, password) VALUES (?, ?, ?, ?)';
    const [result] = await databasePool.query(query, [email, firstName, lastName, hashedPassword]);

    if (result.affectedRows > 0) {
        return result.insertId;
    }

    throw new Error('Failed to insert new user record into database.');
}

/**
 * Retrieves a user by ID including the password hash (for auth/reset flows only).
 *
 * @param {number} userId - Positive integer user ID.
 * @returns {Promise<object | null>} User auth record or null if not found.
 */
async function getUserById(userId) {
    const query = `SELECT ${AUTH_USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`;
    const [rows] = await databasePool.query(query, [userId]);
    return rows[0] || null;
}

/**
 * Retrieves a user by email including the password hash (for login/reset flows).
 *
 * @param {string} email - Normalized lowercase email address.
 * @returns {Promise<object | null>} User auth record or null if not found.
 */
async function getUserByEmail(email) {
    const query = `SELECT ${AUTH_USER_COLUMNS} FROM users WHERE email = ? LIMIT 1`;
    const [rows] = await databasePool.query(query, [email]);
    return rows[0] || null;
}

/**
 * Retrieves a user's public/profile columns by ID without exposing password hashes.
 *
 * @param {number} userId - Positive integer user ID.
 * @returns {Promise<object | null>} Safe user profile record or null if not found.
 */
async function getPublicUserById(userId) {
    const query = `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`;
    const [rows] = await databasePool.query(query, [userId]);
    return rows[0] || null;
}

/**
 * Retrieves a paginated list of users using safe public columns (no password hashes).
 *
 * @param {number} [limit=50] - Maximum records to return (clamped to 1–100).
 * @param {number} [offset=0] - Pagination offset (clamped to >= 0).
 * @returns {Promise<object[]>} Array of safe user records.
 */
async function getAllUsers(limit = 50, offset = 0) {
    const safeLimit = clampLimit(limit, 50);
    const safeOffset = clampOffset(offset);
    const query = `SELECT ${PUBLIC_USER_COLUMNS} FROM users ORDER BY id ASC LIMIT ? OFFSET ?`;
    const [rows] = await databasePool.query(query, [safeLimit, safeOffset]);
    return rows;
}

/**
 * Updates a user's bcrypt password hash by ID.
 *
 * @param {number} userId - Positive integer user ID.
 * @param {string} hashedPassword - New bcrypt password hash.
 * @returns {Promise<object>} MySQL `ResultSetHeader`.
 */
async function updatePasswordById(userId, hashedPassword) {
    const query = 'UPDATE users SET password = ? WHERE id = ?';
    const [result] = await databasePool.query(query, [hashedPassword, userId]);
    return result;
}

/**
 * Updates a user's email verification status by ID.
 *
 * @param {number} userId - Positive integer user ID.
 * @param {boolean} [isVerified=true] - New verification flag.
 * @returns {Promise<object>} MySQL `ResultSetHeader`.
 */
async function updateVerificationStatusById(userId, isVerified = true) {
    const query = 'UPDATE users SET is_verified = ? WHERE id = ?';
    const [result] = await databasePool.query(query, [Boolean(isVerified), userId]);
    return result;
}

/**
 * Updates allowed user profile fields by ID. When `isVerified` is explicitly
 * provided as a boolean (e.g., resetting verification on email change), updates
 * `is_verified` atomically in the same statement.
 *
 * @param {number} userId - Positive integer user ID.
 * @param {object} fields - Validated profile fields.
 * @param {string} fields.firstName - Trimmed first name.
 * @param {string} fields.lastName - Trimmed last name.
 * @param {string} fields.email - Normalized lowercase email.
 * @param {boolean} [fields.isVerified] - Optional verification status override.
 * @returns {Promise<object>} MySQL `ResultSetHeader`.
 */
async function updateUserProfileById(userId, { firstName, lastName, email, isVerified }) {
    if (typeof isVerified === 'boolean') {
        const query =
            'UPDATE users SET first_name = ?, last_name = ?, email = ?, is_verified = ? WHERE id = ?';
        const [result] = await databasePool.query(query, [
            firstName,
            lastName,
            email,
            isVerified,
            userId
        ]);
        return result;
    }

    const query = 'UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE id = ?';
    const [result] = await databasePool.query(query, [firstName, lastName, email, userId]);
    return result;
}

/**
 * Updates a user's stored `avatar_url` filename (or resets it to `NULL`).
 *
 * @param {number} userId - Positive integer user ID.
 * @param {string | null} avatarUrl - Validated avatar filename or null.
 * @returns {Promise<object>} MySQL `ResultSetHeader`.
 */
async function updateAvatarUrlById(userId, avatarUrl) {
    const query = 'UPDATE users SET avatar_url = ? WHERE id = ?';
    const [result] = await databasePool.query(query, [avatarUrl || null, userId]);
    return result;
}

/**
 * Checks whether a user owns an editorial profile in the `authors` table.
 * Accounts with an `authors` record are protected from self-service deletion
 * to preserve the published editorial archive (`ON DELETE RESTRICT`).
 *
 * @param {number} userId - Positive integer user ID.
 * @returns {Promise<boolean>} True when the user has a row in `authors`.
 */
async function isAuthorUser(userId) {
    const query = 'SELECT 1 AS is_author FROM authors WHERE user_id = ? LIMIT 1';
    const [rows] = await databasePool.query(query, [userId]);
    return rows.length > 0;
}

/**
 * Permanently deletes a non-author user account inside an explicit ACID
 * transaction. Database foreign-key policies automatically anonymize published
 * comments (`comments.user_id = NULL` via `ON DELETE SET NULL`) and cascade
 * deletion of `saved_articles` and `article_reactions`.
 *
 * @param {number} userId - Positive integer user ID.
 * @returns {Promise<{ status: 'deleted' | 'author_protected' | 'not_found' }>}
 */
async function deleteUserAccountTransaction(userId) {
    const connection = await databasePool.getConnection();
    try {
        await connection.beginTransaction();

        const [authorRows] = await connection.query(
            'SELECT 1 AS is_author FROM authors WHERE user_id = ? LIMIT 1',
            [userId]
        );
        if (authorRows.length > 0) {
            await connection.rollback();
            return { status: 'author_protected' };
        }

        const [deleteResult] = await connection.query('DELETE FROM users WHERE id = ?', [userId]);
        if (deleteResult.affectedRows === 0) {
            await connection.rollback();
            return { status: 'not_found' };
        }

        await connection.commit();
        return { status: 'deleted' };
    } catch (error) {
        await connection.rollback();
        if (error && error.code === 'ER_ROW_IS_REFERENCED_2') {
            return { status: 'author_protected' };
        }
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = {
    PUBLIC_USER_COLUMNS,
    AUTH_USER_COLUMNS,
    createUser,
    getUserById,
    getUserByEmail,
    getPublicUserById,
    getAllUsers,
    updatePasswordById,
    updateVerificationStatusById,
    updateUserProfileById,
    updateAvatarUrlById,
    isAuthorUser,
    deleteUserAccountTransaction
};
