/******************************************************************************
 * @fileoverview Article Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries for published articles (`articles` table):
 * - Enforces `a.status = 'published'` across all public read and ID lookups
 *   (preventing comments or reads against `draft`, `scheduled`, or `archived` articles)
 * - Enforces explicit column projections and bounded `LIMIT` clauses (CWE-400)
 * - Returns `null` consistently when single-record lookups find no match
 *****************************************************************************/

const databasePool = require('../config/database');

const MAX_ARTICLES_LIMIT = 100;

/**
 * Clamps a requested result limit into a safe positive integer range (`1–100`).
 *
 * @param {number} rawLimit - Requested row limit.
 * @param {number} defaultLimit - Fallback limit when input is invalid.
 * @returns {number} Safe bounded integer limit.
 */
function clampLimit(rawLimit, defaultLimit) {
    const parsed = Number.parseInt(rawLimit, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
        return defaultLimit;
    }
    return Math.min(parsed, MAX_ARTICLES_LIMIT);
}

/**
 * Retrieves the most recent published articles across all categories.
 *
 * @param {number} [numberOfArticles=18] - Maximum number of articles (1–100).
 * @returns {Promise<object[]>} Published article summary records.
 */
async function getLatestArticles(numberOfArticles = 18) {
    const safeLimit = clampLimit(numberOfArticles, 18);
    const query = `
    SELECT
      a.title, a.slug, a.summary, a.cover_image, a.published_at, a.views,
      c.name AS category_name, c.slug AS category_slug,
      CONCAT(u.first_name, ' ', u.last_name) AS author_name
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    INNER JOIN users u ON a.author_id = u.id
    WHERE a.status = 'published'
    ORDER BY a.published_at DESC
    LIMIT ?
  `;
    const [rows] = await databasePool.query(query, [safeLimit]);
    return rows;
}

/**
 * Retrieves published articles belonging to a specific category slug with a
 * bounded row limit.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {number} [limit=50] - Maximum number of articles (1–100).
 * @returns {Promise<object[]>} Published article summaries for the category.
 */
async function getArticlesByCategory(categorySlug, limit = 50) {
    const safeLimit = clampLimit(limit, 50);
    const query = `
    SELECT
      a.title, a.slug, a.summary, a.cover_image, a.published_at, a.views,
      c.name AS category_name, c.slug AS category_slug,
      CONCAT(u.first_name, ' ', u.last_name) AS author_name
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    INNER JOIN users u ON a.author_id = u.id
    WHERE c.slug = ? AND a.status = 'published'
    ORDER BY a.published_at DESC
    LIMIT ?
  `;
    const [rows] = await databasePool.query(query, [categorySlug, safeLimit]);
    return rows;
}

/**
 * Retrieves a single published article with author profile details by category
 * and article slugs.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @returns {Promise<object | null>} Full published article record or null.
 */
async function getArticleBySlugs(categorySlug, articleSlug) {
    const query = `
    SELECT
      a.id, a.title, a.slug, a.summary, a.content, a.cover_image, a.published_at, a.views,
      c.name                                                           AS category_name,
      c.slug                                                           AS category_slug,
      COALESCE(au.display_name, CONCAT(u.first_name, ' ', u.last_name)) AS author_name,
      au.bio                                                           AS author_bio,
      au.created_at                                                    AS author_created_at,
      u.avatar_url                                                     AS author_avatar
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    INNER JOIN users u ON a.author_id = u.id
    LEFT JOIN authors au ON a.author_id = au.user_id
    WHERE c.slug = ?
      AND a.slug = ?
      AND a.status = 'published'
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [categorySlug, articleSlug]);
    return rows[0] || null;
}

/**
 * Retrieves the numeric ID and title of a published article by category and
 * article slugs. Restricts lookup to `a.status = 'published'` so drafts/archived
 * articles cannot receive public interactions such as comments.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @returns {Promise<{ id: number, title: string } | null>} Article summary or null if not found.
 */
async function getArticleIdBySlugs(categorySlug, articleSlug) {
    const query = `
    SELECT a.id, a.title
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    WHERE c.slug = ?
      AND a.slug = ?
      AND a.status = 'published'
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [categorySlug, articleSlug]);
    return rows[0] || null;
}

module.exports = {
    getLatestArticles,
    getArticlesByCategory,
    getArticleBySlugs,
    getArticleIdBySlugs
};
