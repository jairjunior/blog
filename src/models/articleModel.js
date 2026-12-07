/******************************************************************************
 * @fileoverview Article Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries for published articles (`posts` table):
 * - Enforces `p.status = 'published'` across all public read and ID lookups
 *   (preventing comments or reads against `draft`, `scheduled`, or `archived` posts)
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
      p.title, p.slug, p.summary, p.cover_image, p.published_at,
      c.name AS category_name, c.slug AS category_slug,
      CONCAT(u.first_name, ' ', u.last_name) AS author_name
    FROM posts p
    INNER JOIN categories c ON p.category_id = c.id
    INNER JOIN users u ON p.author_id = u.id
    WHERE p.status = 'published'
    ORDER BY p.published_at DESC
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
      p.title, p.slug, p.summary, p.cover_image, p.published_at,
      c.name AS category_name, c.slug AS category_slug,
      CONCAT(u.first_name, ' ', u.last_name) AS author_name
    FROM posts p
    INNER JOIN categories c ON p.category_id = c.id
    INNER JOIN users u ON p.author_id = u.id
    WHERE c.slug = ? AND p.status = 'published'
    ORDER BY p.published_at DESC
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
      p.id, p.title, p.slug, p.summary, p.content, p.cover_image, p.published_at,
      c.name          AS category_name,
      c.slug          AS category_slug,
      a.display_name  AS author_name,
      a.bio           AS author_bio,
      a.created_at    AS author_created_at,
      u.avatar_url    AS author_avatar
    FROM posts p
    INNER JOIN categories c ON p.category_id = c.id
    INNER JOIN authors a ON p.author_id = a.user_id
    INNER JOIN users u ON u.id = a.user_id
    WHERE c.slug = ?
      AND p.slug = ?
      AND p.status = 'published'
    LIMIT 1
  `;
    const [rows] = await databasePool.query(query, [categorySlug, articleSlug]);
    return rows[0] || null;
}

/**
 * Retrieves the numeric ID and title of a published article by category and
 * article slugs. Restricts lookup to `p.status = 'published'` so drafts/archived
 * posts cannot receive public interactions such as comments.
 *
 * @param {string} categorySlug - Category URL slug.
 * @param {string} articleSlug - Article URL slug.
 * @returns {Promise<{ id: number, title: string } | null>} Article summary or null if not found.
 */
async function getArticleIdBySlugs(categorySlug, articleSlug) {
    const query = `
    SELECT p.id, p.title
    FROM posts p
    INNER JOIN categories c ON p.category_id = c.id
    WHERE c.slug = ?
      AND p.slug = ?
      AND p.status = 'published'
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
