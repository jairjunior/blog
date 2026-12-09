/******************************************************************************
 * @fileoverview Unit Tests for Article Engagement Service
 * (`src/services/articleEngagementService.js`)
 *
 * Isolates `articleModel` and `articleEngagementModel` via `mock.method()` to
 * verify:
 * - Single-reaction-per-user-per-article lifecycle (add, replace, toggle off)
 * - Published-article lookup guard (`article_not_found`)
 * - Idempotent bookmark save/unsave state transitions
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const articleModel = require('../../src/models/articleModel');
const articleEngagementModel = require('../../src/models/articleEngagementModel');
const articleEngagementService = require('../../src/services/articleEngagementService');

describe('articleEngagementService.js — Reactions & Saved Articles', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    it('returns article_not_found when toggling a reaction on a missing or draft article', async () => {
        mock.method(articleModel, 'getArticleIdBySlugs', async () => null);
        const upsertSpy = mock.method(articleEngagementModel, 'upsertReaction', async () => true);

        const result = await articleEngagementService.toggleArticleReaction({
            categorySlug: 'ciberseguranca',
            articleSlug: 'draft-article',
            userId: 10,
            reactionType: 'like'
        });

        assert.deepEqual(result, { status: 'article_not_found' });
        assert.equal(upsertSpy.mock.callCount(), 0);
    });

    it('adds, replaces, and removes a single reaction per user per article', async () => {
        mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42, title: 'Artigo' }));

        // 1. Add reaction when none exists
        mock.method(articleEngagementModel, 'getUserReaction', async () => null);
        const upsertSpy = mock.method(articleEngagementModel, 'upsertReaction', async () => true);
        mock.method(articleEngagementModel, 'getReactionSummary', async () => ({
            counts: { ...articleEngagementModel.createEmptyReactionCounts(), rocket: 1 },
            totalReactions: 1,
            userReaction: 'rocket'
        }));

        const added = await articleEngagementService.toggleArticleReaction({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'solid-express',
            userId: 10,
            reactionType: 'rocket'
        });
        assert.equal(added.status, 'ok');
        assert.equal(added.action, 'added');
        assert.equal(added.userReaction, 'rocket');
        assert.equal(upsertSpy.mock.callCount(), 1);
        mock.restoreAll();

        // 2. Replace reaction when clicking a different type
        mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42, title: 'Artigo' }));
        mock.method(articleEngagementModel, 'getUserReaction', async () => 'rocket');
        const replaceSpy = mock.method(articleEngagementModel, 'upsertReaction', async () => true);
        mock.method(articleEngagementModel, 'getReactionSummary', async () => ({
            counts: { ...articleEngagementModel.createEmptyReactionCounts(), fire: 1 },
            totalReactions: 1,
            userReaction: 'fire'
        }));

        const updated = await articleEngagementService.toggleArticleReaction({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'solid-express',
            userId: 10,
            reactionType: 'fire'
        });
        assert.equal(updated.action, 'updated');
        assert.equal(updated.userReaction, 'fire');
        assert.equal(replaceSpy.mock.callCount(), 1);
        mock.restoreAll();

        // 3. Remove reaction when clicking the same active type
        mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42, title: 'Artigo' }));
        mock.method(articleEngagementModel, 'getUserReaction', async () => 'fire');
        const deleteSpy = mock.method(articleEngagementModel, 'deleteReaction', async () => true);
        mock.method(articleEngagementModel, 'getReactionSummary', async () => ({
            counts: articleEngagementModel.createEmptyReactionCounts(),
            totalReactions: 0,
            userReaction: null
        }));

        const removed = await articleEngagementService.toggleArticleReaction({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'solid-express',
            userId: 10,
            reactionType: 'fire'
        });
        assert.equal(removed.action, 'removed');
        assert.equal(removed.userReaction, null);
        assert.equal(deleteSpy.mock.callCount(), 1);
    });

    it('saves and unsaves published articles idempotently and returns article_not_found otherwise', async () => {
        mock.method(articleModel, 'getArticleIdBySlugs', async () => null);
        const missing = await articleEngagementService.setArticleSavedState({
            categorySlug: 'ciberseguranca',
            articleSlug: 'inexistente',
            userId: 10,
            saved: true
        });
        assert.deepEqual(missing, { status: 'article_not_found' });
        mock.restoreAll();

        mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42, title: 'Artigo' }));
        const saveSpy = mock.method(articleEngagementModel, 'saveArticle', async () => true);
        const unsaveSpy = mock.method(articleEngagementModel, 'unsaveArticle', async () => true);

        const savedRes = await articleEngagementService.setArticleSavedState({
            categorySlug: 'ciberseguranca',
            articleSlug: 'csp-guide',
            userId: 10,
            saved: true
        });
        assert.deepEqual(savedRes, { status: 'ok', articleId: 42, saved: true });
        assert.equal(saveSpy.mock.callCount(), 1);

        const unsavedRes = await articleEngagementService.setArticleSavedState({
            categorySlug: 'ciberseguranca',
            articleSlug: 'csp-guide',
            userId: 10,
            saved: false
        });
        assert.deepEqual(unsavedRes, { status: 'ok', articleId: 42, saved: false });
        assert.equal(unsaveSpy.mock.callCount(), 1);
    });
});
