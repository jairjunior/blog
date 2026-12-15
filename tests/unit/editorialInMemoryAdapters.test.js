/* ************************************************************************** */
/*            EDITORIAL DUAL-ADAPTER BEHAVIORAL TESTS (ZERO SQL MOCKS)        */
/* ************************************************************************** */
/* Exercises articleEngagementService, commentService, and                    */
/* articleDiscoveryService against the local-substitutable in-memory store    */
/* without mock.method() or SQL string regexes.                               */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createInMemoryEditorialStore } = require('../helpers/inMemoryEditorialStore');
const { createArticleEngagementService } = require('../../src/services/articleEngagementService');
const { createCommentService } = require('../../src/services/commentService');
const { createArticleDiscoveryService } = require('../../src/services/articleDiscoveryService');

const SEED_ARTICLES = [
    {
        id: 1,
        title: 'Stack e Heap',
        slug: 'stack-e-heap',
        summary: 'Memória em processos modernos.',
        category_name: 'Engenharia de Software',
        category_slug: 'engenharia-de-software',
        author_name: 'Jair Junior',
        author_slug: 'jair-junior',
        published_at: '2026-12-10T10:00:00Z',
        views: 150,
        status: 'published',
        tags: ['memoria', 'arquitetura']
    },
    {
        id: 2,
        title: 'CSP Estrita',
        slug: 'csp-estrita',
        summary: 'Content Security Policy sem unsafe-inline.',
        category_name: 'Cibersegurança',
        category_slug: 'ciberseguranca',
        author_name: 'Ana Silva',
        author_slug: 'ana-silva',
        published_at: '2026-12-12T10:00:00Z',
        views: 40,
        status: 'published',
        tags: ['seguranca']
    },
    {
        id: 3,
        title: 'Rascunho Secreto',
        slug: 'rascunho-secreto',
        summary: 'Ainda não publicado.',
        category_name: 'Cibersegurança',
        category_slug: 'ciberseguranca',
        published_at: '2026-12-13T10:00:00Z',
        views: 0,
        status: 'draft'
    }
];

describe('Editorial Dual-Adapter Behavioral Suite (In-Memory Store)', () => {
    it('tracks reactions, bookmarks, and recommendation ranking excluding dislikes', async () => {
        const store = createInMemoryEditorialStore({ articles: SEED_ARTICLES });
        const engagement = createArticleEngagementService({
            articleModel: store.articleModel,
            articleEngagementModel: store.articleEngagementModel
        });
        const discovery = createArticleDiscoveryService({
            articleModel: store.articleModel,
            categoryModel: store.categoryModel,
            tagModel: store.tagModel
        });

        // Draft articles reject engagement cleanly
        const draftRes = await engagement.toggleArticleReaction({
            categorySlug: 'ciberseguranca',
            articleSlug: 'rascunho-secreto',
            userId: 10,
            reactionType: 'like'
        });
        assert.equal(draftRes.status, 'article_not_found');

        // User 10 gives dislike to article 1, while user 11 gives rocket to article 2
        await engagement.toggleArticleReaction({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'stack-e-heap',
            userId: 10,
            reactionType: 'dislike'
        });
        const added = await engagement.toggleArticleReaction({
            categorySlug: 'ciberseguranca',
            articleSlug: 'csp-estrita',
            userId: 11,
            reactionType: 'rocket'
        });
        assert.equal(added.action, 'added');
        assert.equal(added.counts.rocket, 1);

        // Recommended ranking excludes dislikes -> article 2 (1 positive) outranks article 1 (1 dislike)
        const home = await discovery.getHomeShowcaseData();
        assert.equal(home.recommendedArticles[0].slug, 'csp-estrita');

        // Bookmark toggle persists and reads back via SSR state
        await engagement.setArticleSavedState({
            categorySlug: 'ciberseguranca',
            articleSlug: 'csp-estrita',
            userId: 11,
            saved: true
        });
        const ssrState = await engagement.getArticleEngagementState(2, 11);
        assert.equal(ssrState.isSaved, true);
        assert.equal(ssrState.userReaction, 'rocket');
    });

    it('enforces progressive cooldown (120s -> 300s -> 3-cap) and LGPD anonymization end-to-end', async () => {
        let clockMs = Date.parse('2026-12-14T12:00:00Z');
        const store = createInMemoryEditorialStore({
            articles: SEED_ARTICLES,
            users: [{ id: 10, first_name: 'Carlos', last_name: 'Lima', avatar_url: null }],
            nowFn: () => clockMs
        });
        const commentService = createCommentService({
            articleModel: store.articleModel,
            commentModel: store.commentModel,
            emailService: { sendNewCommentNotificationEmail: async () => ({}) },
            lexicalFilter: { containsBlockedTerms: () => false }
        });

        const basePayload = {
            categorySlug: 'engenharia-de-software',
            articleSlug: 'stack-e-heap',
            userId: 10,
            authorName: 'Carlos Lima',
            authorEmail: 'carlos@test.local'
        };

        // 1st comment succeeds immediately
        const c1 = await commentService.submitComment({
            ...basePayload,
            commentContent: 'Primeiro'
        });
        assert.equal(c1.status, 'created');

        // 60s later -> blocked by 120s cooldown
        clockMs += 60 * 1000;
        const blocked1 = await commentService.submitComment({
            ...basePayload,
            commentContent: 'Cedo demais'
        });
        assert.equal(blocked1.status, 'cooldown');
        assert.equal(blocked1.remainingSeconds, 60);

        // 120s total -> 2nd comment succeeds
        clockMs += 60 * 1000;
        const c2 = await commentService.submitComment({
            ...basePayload,
            commentContent: 'Segundo'
        });
        assert.equal(c2.status, 'created');

        // 300s later -> 3rd comment succeeds
        clockMs += 300 * 1000;
        const c3 = await commentService.submitComment({
            ...basePayload,
            commentContent: 'Terceiro'
        });
        assert.equal(c3.status, 'created');

        // 4th comment -> permanently blocked by 3-comment cap
        clockMs += 600 * 1000;
        const capped = await commentService.submitComment({
            ...basePayload,
            commentContent: 'Quarto'
        });
        assert.equal(capped.status, 'limit_reached');

        // LGPD user deletion anonymizes existing comments in JS domain mapping
        store.anonymizeUser(10);
        const viewComments = await commentService.getArticleCommentsForView(1, null);
        assert.equal(viewComments.length, 3);
        assert.equal(viewComments[0].user_name, 'Usuário removido');
        assert.equal(viewComments[0].can_edit, false);
    });

    it('isolates discovery view deduplication per service instance and increments views cleanly', async () => {
        const store = createInMemoryEditorialStore({ articles: SEED_ARTICLES });
        const discoveryA = createArticleDiscoveryService({
            articleModel: store.articleModel,
            categoryModel: store.categoryModel,
            tagModel: store.tagModel
        });
        const discoveryB = createArticleDiscoveryService({
            articleModel: store.articleModel,
            categoryModel: store.categoryModel,
            tagModel: store.tagModel
        });

        assert.equal(await discoveryA.recordArticleView(2, '10.0.0.1'), true);
        assert.equal(await discoveryA.recordArticleView(2, '10.0.0.1'), false);
        // Separate instance has its own isolated dedup cache
        assert.equal(await discoveryB.recordArticleView(2, '10.0.0.1'), true);

        const article = await store.articleModel.getArticleBySlugs('ciberseguranca', 'csp-estrita');
        assert.equal(article.views, 42);
    });
});
