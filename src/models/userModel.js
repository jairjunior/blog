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

const PUBLIC_USER_COLUMNS =
    'id, email, first_name, last_name, avatar_url, role, is_verified, created_at, modified_at';

const AUTH_USER_COLUMNS =
    'id, email, first_name, last_name, password, avatar_url, role, is_verified';

const MAX_USERS_PAGE_LIMIT = 100;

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
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), MAX_USERS_PAGE_LIMIT);
    const safeOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);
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
    updateUserProfileById
};
