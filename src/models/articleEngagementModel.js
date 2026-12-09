/******************************************************************************
 * @fileoverview Article Engagement Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries for `article_reactions` and
 * `saved_articles` with explicit column projections (zero `SELECT *`) and
 * race-condition-safe idempotent writes (`ON DUPLICATE KEY UPDATE` and
 * `INSERT IGNORE`, CWE-362).
 *****************************************************************************/

const databasePool = require('../config/database');

const REACTION_TYPES = Object.freeze([
    'like',
    'dislike',
    'love',
    'rocket',
    'insightful',
    'fire',
    'mindblown'
]);

/**
 * Builds a zero-initialized reaction count map covering all 7 official types.
 *
 * @returns {Record<string, number>} Map with every reaction type set to `0`.
 */
function createEmptyReactionCounts() {
    return {
        like: 0,
        dislike: 0,
        love: 0,
        rocket: 0,
        insightful: 0,
        fire: 0,
        mindblown: 0
    };
}

/**
 * Retrieves aggregated reaction counts per type for an article and (optionally)
 * the current user's active reaction.
 *
 * @param {number} articleId - Published article numeric ID.
 * @param {number | null} [userId=null] - Optional authenticated user ID.
 * @returns {Promise<{ counts: Record<string, number>, totalReactions: number, userReaction: string | null }>}
 */
async function getReactionSummary(articleId, userId = null) {
    const countsQuery = `
    SELECT reaction_type, COUNT(*) AS total
    FROM article_reactions
    WHERE article_id = ?
    GROUP BY reaction_type
  `;
    const [countRows] = await databasePool.query(countsQuery, [articleId]);

    const counts = createEmptyReactionCounts();
    let totalReactions = 0;

    for (const row of countRows) {
        if (Object.prototype.hasOwnProperty.call(counts, row.reaction_type)) {
            const count = Number(row.total) || 0;
            counts[row.reaction_type] = count;
            totalReactions += count;
        }
    }

    let userReaction = null;
    if (userId) {
        userReaction = await getUserReaction(articleId, userId);
    }

    return { counts, totalReactions, userReaction };
}

/**
 * Retrieves the reaction type selected by a specific user on an article.
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<string | null>} Reaction type string or null.
 */
async function getUserReaction(articleId, userId) {
    const query = `
    SELECT reaction_type
    FROM article_reactions
    WHERE article_id = ? AND user_id = ?
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [articleId, userId]);
    return rows[0]?.reaction_type || null;
}

/**
 * Atomically inserts or replaces a user's single reaction on an article using
 * the `UNIQUE (article_id, user_id)` constraint (race-condition-safe, CWE-362).
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @param {string} reactionType - Validated reaction type enum value.
 * @returns {Promise<boolean>} True if the statement executed cleanly.
 */
async function upsertReaction(articleId, userId, reactionType) {
    const query = `
    INSERT INTO article_reactions (article_id, user_id, reaction_type)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE reaction_type = VALUES(reaction_type), updated_at = CURRENT_TIMESTAMP
  `;
    await databasePool.query(query, [articleId, userId, reactionType]);
    return true;
}

/**
 * Removes a user's reaction from an article.
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<boolean>} True if a row was deleted.
 */
async function deleteReaction(articleId, userId) {
    const query = 'DELETE FROM article_reactions WHERE article_id = ? AND user_id = ?';
    const [result] = await databasePool.query(query, [articleId, userId]);
    return result.affectedRows > 0;
}

/**
 * Checks whether a user has saved (bookmarked) a specific article.
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<boolean>} True if saved.
 */
async function isArticleSavedByUser(articleId, userId) {
    const query = `
    SELECT 1 AS is_saved
    FROM saved_articles
    WHERE user_id = ? AND article_id = ?
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [userId, articleId]);
    return rows.length > 0;
}

/**
 * Idempotently bookmarks an article for a user (`INSERT IGNORE` prevents
 * duplicate-key race errors, CWE-362).
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<boolean>} True if persisted.
 */
async function saveArticle(articleId, userId) {
    const query = 'INSERT IGNORE INTO saved_articles (user_id, article_id) VALUES (?, ?)';
    await databasePool.query(query, [userId, articleId]);
    return true;
}

/**
 * Idempotently removes an article bookmark for a user.
 *
 * @param {number} articleId - Article numeric ID.
 * @param {number} userId - User numeric ID.
 * @returns {Promise<boolean>} True if a bookmark row was deleted.
 */
async function unsaveArticle(articleId, userId) {
    const query = 'DELETE FROM saved_articles WHERE user_id = ? AND article_id = ?';
    const [result] = await databasePool.query(query, [userId, articleId]);
    return result.affectedRows > 0;
}

module.exports = {
    REACTION_TYPES,
    createEmptyReactionCounts,
    getReactionSummary,
    getUserReaction,
    upsertReaction,
    deleteReaction,
    isArticleSavedByUser,
    saveArticle,
    unsaveArticle
};
