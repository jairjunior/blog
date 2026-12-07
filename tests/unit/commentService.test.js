/******************************************************************************
 * @fileoverview Unit Tests for Comment Domain Service (`src/services/commentService.js`)
 *
 * Uses `mock.method()` to isolate `articleModel` and `commentModel`. Verifies
 * published-article lookup safety (no crash on null), exact 120-second cooldown
 * boundary behavior, and successful comment creation returning `commentId`.
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const articleModel = require('../../src/models/articleModel');
const commentModel = require('../../src/models/commentModel');
const commentService = require('../../src/services/commentService');

describe('commentService.js — Comment Submission & Cooldown Rules', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    describe('checkCommentCooldown()', () => {
        it('allows commenting when user has no previous comment on the article', async () => {
            mock.method(commentModel, 'getLastCommentTimeByUser', async () => []);

            const result = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(result, { allowed: true });
        });

        it('enforces the exact 120-second boundary (119s blocked with 1s left; 120s allowed)', async () => {
            // 119 seconds elapsed -> blocked with 1 second remaining
            mock.method(commentModel, 'getLastCommentTimeByUser', async () => [
                { seconds_elapsed: 119 }
            ]);
            const blocked = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(blocked, { allowed: false, remainingSeconds: 1 });
            mock.restoreAll();

            // 120 seconds elapsed -> allowed
            mock.method(commentModel, 'getLastCommentTimeByUser', async () => [
                { seconds_elapsed: 120 }
            ]);
            const allowed = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(allowed, { allowed: true });
        });
    });

    describe('submitComment()', () => {
        it('returns article_not_found cleanly when article does not exist or is unpublished', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => null);
            const createSpy = mock.method(commentModel, 'createComment', async () => 1);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'draft-post',
                userId: 5,
                commentContent: 'Ótimo conteúdo!'
            });

            assert.deepEqual(result, { status: 'article_not_found' });
            assert.equal(createSpy.mock.callCount(), 0);
        });

        it('returns cooldown without inserting comment when cooldown window is active', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42 }));
            mock.method(commentModel, 'getLastCommentTimeByUser', async () => [
                { seconds_elapsed: 45 }
            ]);
            const createSpy = mock.method(commentModel, 'createComment', async () => 1);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                commentContent: 'Segundo comentário rápido'
            });

            assert.deepEqual(result, {
                status: 'cooldown',
                remainingSeconds: 75,
                postId: 42
            });
            assert.equal(createSpy.mock.callCount(), 0);
        });

        it('creates comment and returns commentId and postId when allowed', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42 }));
            mock.method(commentModel, 'getLastCommentTimeByUser', async () => []);
            const createSpy = mock.method(commentModel, 'createComment', async () => 777);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                commentContent: 'Excelente explicação!'
            });

            assert.deepEqual(result, {
                status: 'created',
                commentId: 777,
                postId: 42
            });
            assert.equal(createSpy.mock.callCount(), 1);
            assert.deepEqual(createSpy.mock.calls[0].arguments, [42, 5, 'Excelente explicação!']);
        });
    });
});
