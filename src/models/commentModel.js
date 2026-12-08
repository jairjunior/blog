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
 * @param {number} articleId - Target article numeric ID.
 * @param {number} userId - Author numeric user ID.
 * @param {string} commentContent - Trimmed, validated comment text.
 * @returns {Promise<number>} Newly inserted comment ID.
 */
async function createComment(articleId, userId, commentContent) {
    const query = 'INSERT INTO comments (article_id, user_id, content) VALUES (?, ?, ?)';
    const [result] = await databasePool.query(query, [articleId, userId, commentContent]);

    if (result.affectedRows > 0) {
        return result.insertId;
    }

    throw new Error('Failed to insert comment record into database.');
}

/**
 * Retrieves comments for a specific article ordered chronologically with a
 * bounded row limit. Uses `LEFT JOIN users` so LGPD-anonymized comments
 * (`user_id IS NULL`) remain visible as "Usuário removido".
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} [limit=20] - Maximum comments to return (clamped to 1–100).
 * @returns {Promise<object[]>} Comment records with author display names.
 */
async function getComments(articleId, limit = 20) {
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), MAX_COMMENTS_LIMIT);
    const query = `
    SELECT
      c.id,
      c.user_id,
      c.content,
      c.created_at,
      c.updated_at,
      COALESCE(CONCAT(u.first_name, ' ', u.last_name), 'Usuário removido') AS user_name
    FROM comments c
    LEFT JOIN users u ON c.user_id = u.id
    WHERE c.article_id = ?
    ORDER BY c.created_at ASC
    LIMIT ?
  `;
    const [rows] = await databasePool.query(query, [articleId, safeLimit]);
    return rows;
}

/**
 * Retrieves a single comment record by numeric ID using an explicit projection.
 *
 * @param {number} commentId - Comment numeric ID.
 * @returns {Promise<{ id: number, article_id: number, user_id: number | null, content: string, created_at: Date, updated_at: Date | null } | null>}
 */
async function getCommentById(commentId) {
    const query = `
    SELECT id, article_id, user_id, content, created_at, updated_at
    FROM comments
    WHERE id = ?
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [commentId]);
    return rows[0] || null;
}

/**
 * Updates the text content of an existing comment and records `updated_at = NOW()`.
 *
 * @param {number} commentId - Comment numeric ID.
 * @param {string} commentContent - Validated new comment content.
 * @returns {Promise<boolean>} True if a row was updated.
 */
async function updateCommentContent(commentId, commentContent) {
    const query = 'UPDATE comments SET content = ?, updated_at = NOW() WHERE id = ?';
    const [result] = await databasePool.query(query, [commentContent, commentId]);
    return result.affectedRows > 0;
}

/**
 * Permanently deletes a comment record by numeric ID.
 *
 * @param {number} commentId - Comment numeric ID.
 * @returns {Promise<boolean>} True if a row was deleted.
 */
async function deleteCommentById(commentId) {
    const query = 'DELETE FROM comments WHERE id = ?';
    const [result] = await databasePool.query(query, [commentId]);
    return result.affectedRows > 0;
}

/**
 * Retrieves the user's total comment count and elapsed time in seconds since
 * their most recent comment on a specific article (used for server-side
 * progressive cooldown and maximum-comments-per-article enforcement).
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<{ commentCount: number, secondsElapsed: number | null }>}
 */
async function getUserCommentActivityOnArticle(articleId, userId) {
    const query = `
    SELECT
      COUNT(*) AS comment_count,
      TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS seconds_elapsed
    FROM comments
    WHERE article_id = ? AND user_id = ?
  `;
    const [rows] = await databasePool.query(query, [articleId, userId]);
    const row = rows[0] || {};
    const commentCount = Number(row.comment_count) || 0;
    const secondsElapsed =
        row.seconds_elapsed !== null && row.seconds_elapsed !== undefined
            ? Number(row.seconds_elapsed)
            : null;

    return { commentCount, secondsElapsed };
}

module.exports = {
    createComment,
    getComments,
    getCommentById,
    updateCommentContent,
    deleteCommentById,
    getUserCommentActivityOnArticle
};
