/******************************************************************************
 * @fileoverview Article Persistence Model (MySQL)
 *
 * Encapsulates parameterized SQL queries for published articles (`articles` table):
 * - Enforces `a.status = 'published'` across all public read, listing, search,
 *   and ID lookups (never exposing `draft`, `scheduled`, or `archived` rows)
 * - Centralizes `PUBLISHED_ARTICLE_FROM` joins and `ARTICLE_SUMMARY_COLUMNS`
 * - Enforces explicit column projections and bounded `LIMIT`/`OFFSET` clauses (CWE-400)
 * - Uses strict allowlisted `ORDER BY` clauses for user-selected sort filters
 * - Exposes `createArticleModel(db)` for injectable persistence adapters
 *****************************************************************************/

const databasePool = require('../config/database');
const { clampLimit, clampOffset } = require('../utils/pagination');
const { NEGATIVE_REACTION_TYPE } = require('./articleEngagementModel');

const ARTICLE_SUMMARY_COLUMNS = `
      a.id, a.title, a.slug, a.summary, a.cover_image, a.published_at, a.views,
      c.name AS category_name, c.slug AS category_slug,
      COALESCE(au.display_name, CONCAT(u.first_name, ' ', u.last_name)) AS author_name,
      au.slug AS author_slug,
      (SELECT COUNT(*) FROM article_reactions ar WHERE ar.article_id = a.id) AS reaction_count,
      (SELECT COUNT(*) FROM comments cm WHERE cm.article_id = a.id) AS comment_count
`;

const PUBLISHED_ARTICLE_FROM = `
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    INNER JOIN users u ON a.author_id = u.id
    LEFT JOIN authors au ON a.author_id = au.user_id
`;

const SORT_ORDER_CLAUSES = Object.freeze({
    newest: 'a.published_at DESC, a.id DESC',
    oldest: 'a.published_at ASC, a.id ASC',
    views: 'a.views DESC, a.published_at DESC, a.id DESC',
    reactions: 'reaction_count DESC, a.published_at DESC, a.id DESC',
    comments: 'comment_count DESC, a.published_at DESC, a.id DESC'
});

/**
 * Escapes SQL `LIKE` wildcard characters (`\`, `%`, `_`) so user search input
 * matches literal characters safely when wrapped in `%...%`.
 *
 * @param {string} rawTerm - Trimmed search query string.
 * @returns {string} Escaped LIKE pattern value.
 */
function escapeSqlLikePattern(rawTerm) {
    return rawTerm.replace(/[\\%_]/g, '\\$&');
}

/**
 * Creates an article persistence adapter bound to the given database executor
 * (`db.query`), defaulting to the shared MySQL connection pool.
 *
 * @param {{ query: Function }} [db=databasePool] - Database query executor.
 * @returns {object} Article repository methods.
 */
function createArticleModel(db = databasePool) {
    /**
     * Retrieves the most recent published articles across all categories.
     *
     * @param {number} [numberOfArticles=18] - Maximum number of articles (1–100).
     * @returns {Promise<object[]>} Published article summary records.
     */
    async function getLatestArticles(numberOfArticles = 18) {
        const safeLimit = clampLimit(numberOfArticles, 18);
        const query = `
    SELECT ${ARTICLE_SUMMARY_COLUMNS}
    ${PUBLISHED_ARTICLE_FROM}
    WHERE a.status = 'published'
    ORDER BY a.published_at DESC, a.id DESC
    LIMIT ?
  `;
        const [rows] = await db.query(query, [safeLimit]);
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
    SELECT ${ARTICLE_SUMMARY_COLUMNS}
    ${PUBLISHED_ARTICLE_FROM}
    WHERE c.slug = ? AND a.status = 'published'
    ORDER BY a.published_at DESC, a.id DESC
    LIMIT ?
  `;
        const [rows] = await db.query(query, [categorySlug, safeLimit]);
        return rows;
    }

    /**
     * Retrieves the most-viewed published articles globally or within a category.
     *
     * @param {{ categorySlug?: string | null, limit?: number }} [options]
     * @returns {Promise<object[]>} Popular article summaries ordered by `views DESC`.
     */
    async function getPopularArticles({ categorySlug = null, limit = 4 } = {}) {
        const safeLimit = clampLimit(limit, 4);
        const params = [];
        let categoryClause = '';

        if (categorySlug) {
            categoryClause = 'AND c.slug = ?';
            params.push(categorySlug);
        }

        params.push(safeLimit);

        const query = `
    SELECT ${ARTICLE_SUMMARY_COLUMNS}
    ${PUBLISHED_ARTICLE_FROM}
    WHERE a.status = 'published'
      ${categoryClause}
    ORDER BY a.views DESC, a.published_at DESC, a.id DESC
    LIMIT ?
  `;
        const [rows] = await db.query(query, params);
        return rows;
    }

    /**
     * Retrieves top-engaged published articles ranked by positive reader engagement
     * (non-dislike reactions + weighted comments), falling back to views and recency.
     *
     * @param {{ categorySlug?: string | null, limit?: number }} [options]
     * @returns {Promise<object[]>} Top-engaged article summaries.
     */
    async function getTopEngagedArticles({ categorySlug = null, limit = 4 } = {}) {
        const safeLimit = clampLimit(limit, 4);
        const params = [NEGATIVE_REACTION_TYPE];
        let categoryClause = '';

        if (categorySlug) {
            categoryClause = 'AND c.slug = ?';
            params.push(categorySlug);
        }

        params.push(safeLimit);

        const query = `
    SELECT ${ARTICLE_SUMMARY_COLUMNS},
      (
        (SELECT COUNT(*) FROM article_reactions ar_pos WHERE ar_pos.article_id = a.id AND ar_pos.reaction_type <> ?)
        + ((SELECT COUNT(*) FROM comments cm_eng WHERE cm_eng.article_id = a.id) * 2)
      ) AS engagement_score
    ${PUBLISHED_ARTICLE_FROM}
    WHERE a.status = 'published'
      ${categoryClause}
    ORDER BY engagement_score DESC, a.views DESC, a.published_at DESC, a.id DESC
    LIMIT ?
  `;
        const [rows] = await db.query(query, params);
        return rows;
    }

    /**
     * Lists published authors (globally or within a category) for the filter dropdown.
     *
     * @param {{ categorySlug?: string | null }} [options]
     * @returns {Promise<Array<{ slug: string, display_name: string, article_count: number }>>}
     */
    async function getPublishedAuthors({ categorySlug = null } = {}) {
        const params = [];
        let categoryClause = '';

        if (categorySlug) {
            categoryClause = 'AND c.slug = ?';
            params.push(categorySlug);
        }

        const query = `
    SELECT
      au.slug AS slug,
      COALESCE(au.display_name, CONCAT(u.first_name, ' ', u.last_name)) AS display_name,
      COUNT(a.id) AS article_count
    FROM articles a
    INNER JOIN categories c ON a.category_id = c.id
    INNER JOIN users u ON a.author_id = u.id
    INNER JOIN authors au ON a.author_id = au.user_id
    WHERE a.status = 'published'
      ${categoryClause}
    GROUP BY au.user_id, au.slug, au.display_name, u.first_name, u.last_name
    ORDER BY display_name ASC
  `;
        const [rows] = await db.query(query, params);
        return rows;
    }

    /**
     * Lists published articles with combinable filters (category, tag, author, search
     * term), allowlisted sort criteria, and bounded pagination.
     *
     * @param {object} [options]
     * @param {string | null} [options.categorySlug=null]
     * @param {string | null} [options.tagSlug=null]
     * @param {string | null} [options.authorSlug=null]
     * @param {string | null} [options.searchQuery=null]
     * @param {string} [options.sort='newest']
     * @param {number} [options.limit=9]
     * @param {number} [options.offset=0]
     * @returns {Promise<{ items: object[], total: number }>}
     */
    async function listFilteredArticles({
        categorySlug = null,
        tagSlug = null,
        authorSlug = null,
        searchQuery = null,
        sort = 'newest',
        limit = 9,
        offset = 0
    } = {}) {
        const safeLimit = clampLimit(limit, 9);
        const safeOffset = clampOffset(offset);
        const orderByClause = SORT_ORDER_CLAUSES[sort] || SORT_ORDER_CLAUSES.newest;

        const whereClauses = ["a.status = 'published'"];
        const filterParams = [];

        if (categorySlug) {
            whereClauses.push('c.slug = ?');
            filterParams.push(categorySlug);
        }

        if (authorSlug) {
            whereClauses.push('au.slug = ?');
            filterParams.push(authorSlug);
        }

        if (tagSlug) {
            whereClauses.push(
                'EXISTS (SELECT 1 FROM article_tags at_f INNER JOIN tags t_f ON t_f.id = at_f.tag_id WHERE at_f.article_id = a.id AND t_f.slug = ?)'
            );
            filterParams.push(tagSlug);
        }

        if (searchQuery) {
            const likePattern = `%${escapeSqlLikePattern(searchQuery)}%`;
            whereClauses.push(`(
            a.title LIKE ? ESCAPE '\\\\'
            OR a.summary LIKE ? ESCAPE '\\\\'
            OR a.content LIKE ? ESCAPE '\\\\'
            OR EXISTS (
                SELECT 1
                FROM article_tags at_s
                INNER JOIN tags t_s ON t_s.id = at_s.tag_id
                WHERE at_s.article_id = a.id
                  AND (t_s.name LIKE ? ESCAPE '\\\\' OR t_s.slug LIKE ? ESCAPE '\\\\')
            )
        )`);
            filterParams.push(likePattern, likePattern, likePattern, likePattern, likePattern);
        }

        const whereSql = whereClauses.join('\n      AND ');

        const countQuery = `
    SELECT COUNT(*) AS total
    ${PUBLISHED_ARTICLE_FROM}
    WHERE ${whereSql}
  `;

        const listQuery = `
    SELECT ${ARTICLE_SUMMARY_COLUMNS}
    ${PUBLISHED_ARTICLE_FROM}
    WHERE ${whereSql}
    ORDER BY ${orderByClause}
    LIMIT ? OFFSET ?
  `;

        const [[countRows], [itemRows]] = await Promise.all([
            db.query(countQuery, filterParams),
            db.query(listQuery, [...filterParams, safeLimit, safeOffset])
        ]);

        const total = Number(countRows[0]?.total || 0);
        return { items: itemRows, total };
    }

    /**
     * Atomically increments the view counter of a published article.
     *
     * @param {number} articleId - Numeric article ID.
     * @returns {Promise<number>} Number of affected rows.
     */
    async function incrementArticleViews(articleId) {
        const query = `
    UPDATE articles
    SET views = views + 1
    WHERE id = ?
      AND status = 'published'
    LIMIT 1
  `;
        const [result] = await db.query(query, [articleId]);
        return result?.affectedRows || 0;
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
      a.id, a.title, a.slug, a.summary, a.content, a.cover_image, a.published_at, a.updated_at, a.views,
      c.name                                                           AS category_name,
      c.slug                                                           AS category_slug,
      COALESCE(au.display_name, CONCAT(u.first_name, ' ', u.last_name)) AS author_name,
      au.slug                                                          AS author_slug,
      au.bio                                                           AS author_bio,
      au.created_at                                                    AS author_created_at,
      u.avatar_url                                                     AS author_avatar
    ${PUBLISHED_ARTICLE_FROM}
    WHERE c.slug = ?
      AND a.slug = ?
      AND a.status = 'published'
    LIMIT 1
  `;
        const [rows] = await db.query(query, [categorySlug, articleSlug]);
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
        const [rows] = await db.query(query, [categorySlug, articleSlug]);
        return rows[0] || null;
    }

    /**
     * Batch-fetches `id` and `content` for a list of published article IDs in a
     * single parameterized query (prevents N+1 lookups when hydrating reading-time
     * metrics across Home showcase sections).
     *
     * @param {number[]} articleIds - Candidate published article IDs.
     * @returns {Promise<Map<number, string>>} Map of article ID to raw HTML content.
     */
    async function getArticleContentsByIds(articleIds) {
        if (!Array.isArray(articleIds) || articleIds.length === 0) {
            return new Map();
        }
        const uniqueIds = Array.from(
            new Set(
                articleIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
            )
        );
        if (uniqueIds.length === 0) {
            return new Map();
        }
        const placeholders = uniqueIds.map(() => '?').join(', ');
        const query = `
    SELECT id, content
    FROM articles
    WHERE id IN (${placeholders})
      AND status = 'published'
  `;
        const [rows] = await db.query(query, uniqueIds);
        const contentsById = new Map();
        for (const row of rows) {
            if (row && typeof row.content === 'string') {
                contentsById.set(Number(row.id), row.content);
            }
        }
        return contentsById;
    }

    /**
     * Batch-fetches lightweight preview metadata (`slug`, `title`, `cover_image`,
     * `category_slug`, `category_name`) for published articles referenced by
     * `<editorial-tip article="slug">` tags in a single parameterized query.
     *
     * @param {string[]} slugs - Candidate article slugs.
     * @returns {Promise<Map<string, object>>} Map of article slug to preview metadata.
     */
    async function getArticlePreviewsBySlugs(slugs) {
        if (!Array.isArray(slugs) || slugs.length === 0) {
            return new Map();
        }
        const uniqueSlugs = Array.from(
            new Set(
                slugs
                    .filter((s) => typeof s === 'string')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean)
            )
        );
        if (uniqueSlugs.length === 0) {
            return new Map();
        }

        const placeholders = uniqueSlugs.map(() => '?').join(', ');
        const query = `
    SELECT a.slug, a.title, a.cover_image, c.slug AS category_slug, c.name AS category_name
    FROM articles a
    JOIN categories c ON a.category_id = c.id
    WHERE a.slug IN (${placeholders})
      AND a.status = 'published'
  `;
        const [rows] = await db.query(query, uniqueSlugs);
        const previewsBySlug = new Map();
        for (const row of rows) {
            if (row && row.slug) {
                previewsBySlug.set(String(row.slug).toLowerCase(), row);
            }
        }
        return previewsBySlug;
    }

    return {
        getLatestArticles,
        getArticlesByCategory,
        getPopularArticles,
        getTopEngagedArticles,
        getPublishedAuthors,
        listFilteredArticles,
        incrementArticleViews,
        getArticleBySlugs,
        getArticleIdBySlugs,
        getArticleContentsByIds,
        getArticlePreviewsBySlugs
    };
}

const defaultArticleModel = createArticleModel();

module.exports = {
    SORT_ORDER_CLAUSES,
    PUBLISHED_ARTICLE_FROM,
    escapeSqlLikePattern,
    createArticleModel,
    ...defaultArticleModel
};
