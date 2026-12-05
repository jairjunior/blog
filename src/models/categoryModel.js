/******************************************************************************
 * @fileoverview Category Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries against the `categories` table using
 * explicit column projections (zero `SELECT *`).
 *****************************************************************************/

const databasePool = require('../config/database');

/**
 * Retrieves a single category record by its URL slug.
 *
 * @param {string} categorySlug - Category URL slug.
 * @returns {Promise<{ id: number, name: string, slug: string, description: string } | null>}
 */
async function getCategoryBySlug(categorySlug) {
    const query = 'SELECT id, name, slug, description FROM categories WHERE slug = ? LIMIT 1';
    const [rows] = await databasePool.query(query, [categorySlug]);
    return rows[0] || null;
}

module.exports = {
    getCategoryBySlug
};
