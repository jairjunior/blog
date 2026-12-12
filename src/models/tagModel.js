/******************************************************************************
 * @fileoverview Tag Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries against `tags` and `article_tags`:
 * - Enforces explicit column projections (zero `SELECT *`)
 * - Restricts public tag counts and lookups to published articles
 * - Clamps list limits via `clampLimit` (CWE-400)
 *****************************************************************************/

const databasePool = require('../config/database');
const { clampLimit } = require('../utils/pagination');

/**
 * Retrieves a single tag record by its URL slug.
 *
 * @param {string} tagSlug - Normalized tag URL slug.
 * @returns {Promise<{ id: number, name: string, slug: string } | null>}
 */
async function getTagBySlug(tagSlug) {
    const query = `
    SELECT id, name, slug
    FROM tags
    WHERE slug = ?
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [tagSlug]);
    return rows[0] || null;
}

/**
 * Retrieves all tags associated with a given article ID, ordered alphabetically.
 *
 * @param {number} articleId - Numeric article ID.
 * @returns {Promise<Array<{ id: number, name: string, slug: string }>>}
 */
async function getTagsByArticleId(articleId) {
    const query = `
    SELECT t.id, t.name, t.slug
    FROM tags t
    INNER JOIN article_tags at ON at.tag_id = t.id
    WHERE at.article_id = ?
    ORDER BY t.name ASC
  `;
    const [rows] = await databasePool.query(query, [articleId]);
    return rows;
}

/**
 * Retrieves the most frequently used tags across published articles.
 *
 * @param {number} [limit=10] - Maximum number of tags to return (1–100).
 * @returns {Promise<Array<{ id: number, name: string, slug: string, article_count: number }>>}
 */
async function getPopularTags(limit = 10) {
    const safeLimit = clampLimit(limit, 10);
    const query = `
    SELECT t.id, t.name, t.slug, COUNT(a.id) AS article_count
    FROM tags t
    INNER JOIN article_tags at ON at.tag_id = t.id
    INNER JOIN articles a ON a.id = at.article_id
    WHERE a.status = 'published'
    GROUP BY t.id, t.name, t.slug
    ORDER BY article_count DESC, t.name ASC
    LIMIT ?
  `;
    const [rows] = await databasePool.query(query, [safeLimit]);
    return rows;
}

module.exports = {
    getTagBySlug,
    getTagsByArticleId,
    getPopularTags
};
