/******************************************************************************
 * @fileoverview Unit Tests for Article & Comment Persistence Models
 *
 * Isolates `databasePool.query` via `mock.method()` to verify Phase 4.2 SQL
 * schema contracts offline:
 * - Queries target `articles` and `comments.article_id` (never legacy `posts`/`post_id`)
 * - Public article lookups enforce `a.status = 'published'` and explicit columns (no `SELECT *`)
 * - `commentModel.getComments()` uses `LEFT JOIN users` with LGPD fallback (`Usuário removido`)
 * - Row limits are safely clamped to `1–100` (CWE-400)
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const databasePool = require('../../src/config/database');
const articleModel = require('../../src/models/articleModel');
const commentModel = require('../../src/models/commentModel');

describe('articleModel.js & commentModel.js — Phase 4.2 Schema Contracts', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    describe('articleModel.js', () => {
        it('queries the `articles` table (never `posts`), enforces published status, and clamps limits', async () => {
            const querySpy = mock.method(databasePool, 'query', async () => [[]]);

            await articleModel.getLatestArticles(999);
            await articleModel.getArticlesByCategory('ciberseguranca', -5);
            await articleModel.getArticleBySlugs('ciberseguranca', 'csp-level-3');
            await articleModel.getArticleIdBySlugs('ciberseguranca', 'csp-level-3');

            assert.equal(querySpy.mock.callCount(), 4);

            for (const call of querySpy.mock.calls) {
                const [sql] = call.arguments;
                assert.match(sql, /\bFROM articles a\b/);
                assert.doesNotMatch(sql, /\bposts\b/i);
                assert.doesNotMatch(sql, /SELECT \*/i);
                assert.match(sql, /a\.status = 'published'/);
            }

            // getArticleBySlugs uses LEFT JOIN authors as defense in depth
            assert.match(
                querySpy.mock.calls[2].arguments[0],
                /\bLEFT JOIN authors au ON a\.author_id = au\.user_id\b/
            );

            // Limit clamped to MAX_ARTICLES_LIMIT (100) and default (50) on invalid input
            assert.deepEqual(querySpy.mock.calls[0].arguments[1], [100]);
            assert.deepEqual(querySpy.mock.calls[1].arguments[1], ['ciberseguranca', 50]);
            assert.deepEqual(querySpy.mock.calls[2].arguments[1], [
                'ciberseguranca',
                'csp-level-3'
            ]);
            assert.deepEqual(querySpy.mock.calls[3].arguments[1], [
                'ciberseguranca',
                'csp-level-3'
            ]);
        });
    });

    describe('commentModel.js', () => {
        it('uses `article_id` (never `post_id`) across create, read, lookup, and cooldown queries', async () => {
            const querySpy = mock.method(databasePool, 'query', async (sql) => {
                if (sql.startsWith('INSERT')) {
                    return [{ affectedRows: 1, insertId: 91 }];
                }
                if (sql.includes('COUNT(*)')) {
                    return [[{ comment_count: 2, seconds_elapsed: 95 }]];
                }
                return [[]];
            });

            const insertedId = await commentModel.createComment(12, 7, 'Ótimo artigo!');
            await commentModel.getComments(12, 500);
            await commentModel.getCommentById(91);
            const activity = await commentModel.getUserCommentActivityOnArticle(12, 7);

            assert.equal(insertedId, 91);
            assert.deepEqual(activity, { commentCount: 2, secondsElapsed: 95 });
            assert.equal(querySpy.mock.callCount(), 4);

            for (const call of querySpy.mock.calls) {
                const [sql] = call.arguments;
                assert.match(sql, /\barticle_id\b/);
                assert.doesNotMatch(sql, /\bpost_id\b/i);
                assert.doesNotMatch(sql, /SELECT \*/i);
            }

            // getComments uses LEFT JOIN users + JS domain LGPD fallback and clamps limit to 100
            const getCommentsSql = querySpy.mock.calls[1].arguments[0];
            assert.match(getCommentsSql, /\bLEFT JOIN users u ON c\.user_id = u\.id\b/);
            assert.doesNotMatch(getCommentsSql, /'Usuário removido'/);
            assert.deepEqual(querySpy.mock.calls[1].arguments[1], [12, 100]);

            // Verify JS domain mapping resolves LGPD-anonymized authors cleanly
            assert.equal(
                commentModel.formatCommentAuthorName(null, null),
                commentModel.ANONYMIZED_AUTHOR_LABEL
            );
            assert.equal(commentModel.formatCommentAuthorName('Ana', 'Silva'), 'Ana Silva');
        });
    });
});
