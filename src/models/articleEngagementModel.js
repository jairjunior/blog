/******************************************************************************
 * @fileoverview Article Engagement Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries for `article_reactions` and
 * `saved_articles` with explicit column projections (zero `SELECT *`),
 * injectable database executor (`createArticleEngagementModel(db)`), and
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

const NEGATIVE_REACTION_TYPE = 'dislike';

/**
 * Builds a zero-initialized reaction count map covering all 7 official types.
 *
 * @returns {Record<string, number>} Map with every reaction type set to `0`.
 */
function createEmptyReactionCounts() {
    return Object.fromEntries(REACTION_TYPES.map((type) => [type, 0]));
}

/**
 * Creates an article engagement persistence adapter bound to the given database
 * executor (`db.query`), defaulting to the shared MySQL connection pool.
 *
 * @param {{ query: Function }} [db=databasePool] - Database query executor.
 * @returns {object} Article engagement repository methods.
 */
function createArticleEngagementModel(db = databasePool) {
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
        const [rows] = await db.query(query, [articleId, userId]);
        return rows[0]?.reaction_type || null;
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
        const [countRows] = await db.query(countsQuery, [articleId]);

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
        await db.query(query, [articleId, userId, reactionType]);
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
        const [result] = await db.query(query, [articleId, userId]);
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
        const [rows] = await db.query(query, [userId, articleId]);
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
        await db.query(query, [userId, articleId]);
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
        const [result] = await db.query(query, [userId, articleId]);
        return result.affectedRows > 0;
    }

    /**
     * Retrieves a user's bookmarked published articles ordered newest-saved first
     * along with the total count for pagination.
     *
     * @param {number} userId - Authenticated user numeric ID.
     * @param {{ limit?: number, offset?: number }} [pagination] - Page window.
     * @returns {Promise<{ items: object[], total: number }>}
     */
    async function getUserSavedArticlesPaginated(userId, { limit = 5, offset = 0 } = {}) {
        const countQuery = `
    SELECT COUNT(*) AS total
    FROM saved_articles sa
    INNER JOIN articles a ON sa.article_id = a.id
    WHERE sa.user_id = ? AND a.status = 'published'
  `;
        const listQuery = `
    SELECT
      a.id AS article_id,
      a.title,
      a.slug,
      a.summary,
      a.cover_image,
      c.name AS category_name,
      c.slug AS category_slug,
      sa.created_at AS saved_at
    FROM saved_articles sa
    INNER JOIN articles a ON sa.article_id = a.id
    INNER JOIN categories c ON a.category_id = c.id
    WHERE sa.user_id = ? AND a.status = 'published'
    ORDER BY sa.created_at DESC
    LIMIT ? OFFSET ?
  `;

        const [[countRows], [rows]] = await Promise.all([
            db.query(countQuery, [userId]),
            db.query(listQuery, [userId, limit, offset])
        ]);

        return {
            items: rows,
            total: Number(countRows[0]?.total) || 0
        };
    }

    /**
     * Retrieves published articles the user reacted to, ordered by most recent
     * reaction first, supporting `'positive'` (all except `NEGATIVE_REACTION_TYPE`),
     * `'all'`, or any single reaction type enum value.
     *
     * @param {number} userId - Authenticated user numeric ID.
     * @param {{ filter?: string, limit?: number, offset?: number }} [options]
     * @returns {Promise<{ items: object[], total: number }>}
     */
    async function getUserReactedArticlesPaginated(
        userId,
        { filter = 'positive', limit = 5, offset = 0 } = {}
    ) {
        let filterClause = 'AND ar.reaction_type <> ?';
        const baseParams = [userId];

        if (filter === 'all') {
            filterClause = '';
        } else if (REACTION_TYPES.includes(filter)) {
            filterClause = 'AND ar.reaction_type = ?';
            baseParams.push(filter);
        } else {
            baseParams.push(NEGATIVE_REACTION_TYPE);
        }

        const countQuery = `
    SELECT COUNT(*) AS total
    FROM article_reactions ar
    INNER JOIN articles a ON ar.article_id = a.id
    WHERE ar.user_id = ? AND a.status = 'published' ${filterClause}
  `;
        const listQuery = `
    SELECT
      a.id AS article_id,
      a.title,
      a.slug,
      a.summary,
      a.cover_image,
      c.name AS category_name,
      c.slug AS category_slug,
      ar.reaction_type,
      COALESCE(ar.updated_at, ar.created_at) AS reacted_at
    FROM article_reactions ar
    INNER JOIN articles a ON ar.article_id = a.id
    INNER JOIN categories c ON a.category_id = c.id
    WHERE ar.user_id = ? AND a.status = 'published' ${filterClause}
    ORDER BY COALESCE(ar.updated_at, ar.created_at) DESC, ar.id DESC
    LIMIT ? OFFSET ?
  `;

        const [[countRows], [rows]] = await Promise.all([
            db.query(countQuery, baseParams),
            db.query(listQuery, [...baseParams, limit, offset])
        ]);

        return {
            items: rows,
            total: Number(countRows[0]?.total) || 0
        };
    }

    return {
        getReactionSummary,
        getUserReaction,
        upsertReaction,
        deleteReaction,
        isArticleSavedByUser,
        saveArticle,
        unsaveArticle,
        getUserSavedArticlesPaginated,
        getUserReactedArticlesPaginated
    };
}

const defaultEngagementModel = createArticleEngagementModel();

module.exports = {
    REACTION_TYPES,
    NEGATIVE_REACTION_TYPE,
    createEmptyReactionCounts,
    createArticleEngagementModel,
    ...defaultEngagementModel
};
