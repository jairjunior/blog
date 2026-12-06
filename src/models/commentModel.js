/******************************************************************************
 * @fileoverview Comment Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries against the `comments` table with
 * explicit column projections, bounded result limits, and consistent return
 * contracts (`insertId` on creation, array on listings).
 *****************************************************************************/

const databasePool = require('../config/database');

const MAX_COMMENTS_LIMIT = 100;

/**
 * Inserts a new comment associated with a published article and verified user.
 *
 * @param {number} postId - Target article numeric ID.
 * @param {number} userId - Author numeric user ID.
 * @param {string} commentContent - Trimmed, validated comment text.
 * @returns {Promise<number>} Newly inserted comment ID.
 */
async function createComment(postId, userId, commentContent) {
    const query = 'INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)';
    const [result] = await databasePool.query(query, [postId, userId, commentContent]);

    if (result.affectedRows > 0) {
        return result.insertId;
    }

    throw new Error('Failed to insert comment record into database.');
}

/**
 * Retrieves comments for a specific article ordered chronologically with a
 * bounded row limit.
 *
 * @param {number} postId - Article numeric ID.
 * @param {number} [limit=20] - Maximum comments to return (clamped to 1–100).
 * @returns {Promise<object[]>} Comment records with author display names.
 */
async function getComments(postId, limit = 20) {
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), MAX_COMMENTS_LIMIT);
    const query = `
    SELECT
      c.id,
      c.content,
      c.created_at,
      CONCAT(u.first_name, ' ', u.last_name) AS user_name
    FROM comments c
    INNER JOIN users u ON c.user_id = u.id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC
    LIMIT ?
  `;
    const [rows] = await databasePool.query(query, [postId, safeLimit]);
    return rows;
}

/**
 * Retrieves the elapsed time in seconds since the user's most recent comment
 * on the specified article (used for server-side anti-spam cooldown checks).
 *
 * @param {number} postId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<Array<{ seconds_elapsed: number }>>} Single-element array or empty array.
 */
async function getLastCommentTimeByUser(postId, userId) {
    const query = `
    SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS seconds_elapsed
    FROM comments
    WHERE post_id = ? AND user_id = ?
    ORDER BY created_at DESC
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [postId, userId]);
    return rows;
}

module.exports = {
    createComment,
    getComments,
    getLastCommentTimeByUser
};
