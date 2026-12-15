/* ************************************************************************** */
/*                   IN-MEMORY EDITORIAL & ACTIVITY ADAPTER                   */
/* ************************************************************************** */
/* Local-substitutable in-memory persistence adapter implementing the exact   */
/* contracts of articleModel, articleEngagementModel, commentModel,           */
/* categoryModel, and tagModel for fast, mock-free domain service tests.      */
/* ************************************************************************** */

const {
    REACTION_TYPES,
    NEGATIVE_REACTION_TYPE,
    createEmptyReactionCounts
} = require('../../src/models/articleEngagementModel');
const { formatCommentAuthorName } = require('../../src/models/commentModel');

/**
 * Creates an isolated in-memory editorial persistence store implementing the
 * MySQL model interfaces so domain services can be exercised end-to-end
 * without SQL mocking or database I/O.
 *
 * @param {object} [seed] - Initial records and controllable clock.
 * @param {object[]} [seed.articles=[]] - Initial article rows.
 * @param {object[]} [seed.users=[]] - Initial user rows (`id`, `first_name`, `last_name`, `avatar_url`).
 * @param {object[]} [seed.categories=[]] - Initial category rows (`slug`, `name`).
 * @param {object[]} [seed.tags=[]] - Initial tag rows (`id`, `slug`, `name`).
 * @param {() => number} [seed.nowFn=() => Date.now()] - Controllable clock in ms.
 */
function createInMemoryEditorialStore({
    articles = [],
    users = [],
    categories = [],
    tags = [],
    nowFn = () => Date.now()
} = {}) {
    const articleRecords = articles.map((a) => ({
        status: 'published',
        views: 0,
        tags: [],
        ...a
    }));
    const userMap = new Map(users.map((u) => [u.id, { ...u }]));
    const reactionMap = new Map(); // `${articleId}:${userId}` -> { id, articleId, userId, reactionType, updatedAt }
    const savedMap = new Map(); // `${articleId}:${userId}` -> { articleId, userId, savedAt }
    const comments = [];
    let nextCommentId = 1;
    let nextReactionId = 1;

    const getPublishedArticles = () => articleRecords.filter((a) => a.status === 'published');

    const countReactions = (articleId, { positiveOnly = false } = {}) => {
        let total = 0;
        for (const r of reactionMap.values()) {
            if (r.articleId !== articleId) continue;
            if (positiveOnly && r.reactionType === NEGATIVE_REACTION_TYPE) continue;
            total += 1;
        }
        return total;
    };

    const countComments = (articleId) => comments.filter((c) => c.article_id === articleId).length;

    const toArticleSummary = (article) => ({
        id: article.id,
        title: article.title,
        slug: article.slug,
        summary: article.summary || '',
        cover_image: article.cover_image || null,
        published_at: article.published_at,
        views: article.views,
        category_name: article.category_name,
        category_slug: article.category_slug,
        author_name: article.author_name || 'Jair Junior',
        author_slug: article.author_slug || 'jair-junior',
        reaction_count: countReactions(article.id),
        comment_count: countComments(article.id)
    });

    const articleModel = {
        async getLatestArticles(limit = 18) {
            return getPublishedArticles()
                .sort(
                    (a, b) =>
                        new Date(b.published_at).getTime() - new Date(a.published_at).getTime() ||
                        b.id - a.id
                )
                .slice(0, limit)
                .map(toArticleSummary);
        },

        async getArticlesByCategory(categorySlug, limit = 50) {
            return getPublishedArticles()
                .filter((a) => a.category_slug === categorySlug)
                .sort(
                    (a, b) =>
                        new Date(b.published_at).getTime() - new Date(a.published_at).getTime() ||
                        b.id - a.id
                )
                .slice(0, limit)
                .map(toArticleSummary);
        },

        async getPopularArticles({ categorySlug = null, limit = 4 } = {}) {
            return getPublishedArticles()
                .filter((a) => !categorySlug || a.category_slug === categorySlug)
                .sort((a, b) => b.views - a.views || b.id - a.id)
                .slice(0, limit)
                .map(toArticleSummary);
        },

        async getRecommendedArticles({ categorySlug = null, limit = 4 } = {}) {
            return getPublishedArticles()
                .filter((a) => !categorySlug || a.category_slug === categorySlug)
                .map((a) => ({
                    article: a,
                    score: countReactions(a.id, { positiveOnly: true }) + countComments(a.id) * 2
                }))
                .sort((a, b) => b.score - a.score || b.article.views - a.article.views)
                .slice(0, limit)
                .map(({ article, score }) => ({
                    ...toArticleSummary(article),
                    engagement_score: score
                }));
        },

        async getPublishedAuthors({ categorySlug = null } = {}) {
            const bySlug = new Map();
            for (const a of getPublishedArticles()) {
                if (categorySlug && a.category_slug !== categorySlug) continue;
                const slug = a.author_slug || 'jair-junior';
                const current = bySlug.get(slug) || {
                    slug,
                    display_name: a.author_name || 'Jair Junior',
                    article_count: 0
                };
                current.article_count += 1;
                bySlug.set(slug, current);
            }
            return Array.from(bySlug.values()).sort((a, b) =>
                a.display_name.localeCompare(b.display_name)
            );
        },

        async listFilteredArticles({
            categorySlug = null,
            tagSlug = null,
            authorSlug = null,
            searchQuery = null,
            sort = 'newest',
            limit = 9,
            offset = 0
        } = {}) {
            const q = searchQuery ? searchQuery.toLowerCase() : null;
            const matched = getPublishedArticles().filter((a) => {
                if (categorySlug && a.category_slug !== categorySlug) return false;
                if (authorSlug && (a.author_slug || 'jair-junior') !== authorSlug) return false;
                if (tagSlug && !(a.tags || []).includes(tagSlug)) return false;
                if (q) {
                    const haystack =
                        `${a.title} ${a.summary || ''} ${a.content || ''}`.toLowerCase();
                    if (!haystack.includes(q)) return false;
                }
                return true;
            });

            const summaries = matched.map(toArticleSummary);
            summaries.sort((a, b) => {
                if (sort === 'oldest') {
                    return new Date(a.published_at) - new Date(b.published_at) || a.id - b.id;
                }
                if (sort === 'views') return b.views - a.views || b.id - a.id;
                if (sort === 'reactions') return b.reaction_count - a.reaction_count || b.id - a.id;
                if (sort === 'comments') return b.comment_count - a.comment_count || b.id - a.id;
                return new Date(b.published_at) - new Date(a.published_at) || b.id - a.id;
            });

            return {
                items: summaries.slice(offset, offset + limit),
                total: summaries.length
            };
        },

        async incrementArticleViews(articleId) {
            const target = getPublishedArticles().find((a) => a.id === articleId);
            if (!target) return 0;
            target.views += 1;
            return 1;
        },

        async getArticleBySlugs(categorySlug, articleSlug) {
            const found = getPublishedArticles().find(
                (a) => a.category_slug === categorySlug && a.slug === articleSlug
            );
            return found ? { ...found } : null;
        },

        async getArticleIdBySlugs(categorySlug, articleSlug) {
            const found = getPublishedArticles().find(
                (a) => a.category_slug === categorySlug && a.slug === articleSlug
            );
            return found ? { id: found.id, title: found.title } : null;
        }
    };

    const articleEngagementModel = {
        REACTION_TYPES,
        NEGATIVE_REACTION_TYPE,
        createEmptyReactionCounts,

        async getUserReaction(articleId, userId) {
            return reactionMap.get(`${articleId}:${userId}`)?.reactionType || null;
        },

        async getReactionSummary(articleId, userId = null) {
            const counts = createEmptyReactionCounts();
            let totalReactions = 0;
            for (const r of reactionMap.values()) {
                if (r.articleId !== articleId) continue;
                counts[r.reactionType] += 1;
                totalReactions += 1;
            }
            const userReaction = userId
                ? reactionMap.get(`${articleId}:${userId}`)?.reactionType || null
                : null;
            return { counts, totalReactions, userReaction };
        },

        async upsertReaction(articleId, userId, reactionType) {
            const key = `${articleId}:${userId}`;
            const existing = reactionMap.get(key);
            reactionMap.set(key, {
                id: existing ? existing.id : nextReactionId++,
                articleId,
                userId,
                reactionType,
                updatedAt: new Date(nowFn())
            });
            return true;
        },

        async deleteReaction(articleId, userId) {
            return reactionMap.delete(`${articleId}:${userId}`);
        },

        async isArticleSavedByUser(articleId, userId) {
            return savedMap.has(`${articleId}:${userId}`);
        },

        async saveArticle(articleId, userId) {
            const key = `${articleId}:${userId}`;
            if (!savedMap.has(key)) {
                savedMap.set(key, { articleId, userId, savedAt: new Date(nowFn()) });
            }
            return true;
        },

        async unsaveArticle(articleId, userId) {
            return savedMap.delete(`${articleId}:${userId}`);
        }
    };

    const commentModel = {
        async createComment(articleId, userId, content) {
            const id = nextCommentId++;
            comments.push({
                id,
                article_id: articleId,
                user_id: userId,
                content,
                created_at: new Date(nowFn()),
                updated_at: null
            });
            return id;
        },

        async getComments(articleId, limit = 20) {
            return comments
                .filter((c) => c.article_id === articleId)
                .sort((a, b) => a.created_at - b.created_at)
                .slice(0, limit)
                .map((c) => {
                    const user = c.user_id !== null ? userMap.get(c.user_id) : null;
                    return {
                        id: c.id,
                        user_id: c.user_id,
                        content: c.content,
                        created_at: c.created_at,
                        updated_at: c.updated_at,
                        avatar: user?.avatar_url || null,
                        user_name: formatCommentAuthorName(user?.first_name, user?.last_name)
                    };
                });
        },

        async getCommentById(commentId) {
            return comments.find((c) => c.id === commentId) || null;
        },

        async updateCommentContent(commentId, content) {
            const found = comments.find((c) => c.id === commentId);
            if (!found) return false;
            found.content = content;
            found.updated_at = new Date(nowFn());
            return true;
        },

        async deleteCommentById(commentId) {
            const idx = comments.findIndex((c) => c.id === commentId);
            if (idx === -1) return false;
            comments.splice(idx, 1);
            return true;
        },

        async getUserCommentActivityOnArticle(articleId, userId) {
            const userComments = comments.filter(
                (c) => c.article_id === articleId && c.user_id === userId
            );
            if (userComments.length === 0) {
                return { commentCount: 0, secondsElapsed: null };
            }
            const latestMs = Math.max(...userComments.map((c) => c.created_at.getTime()));
            const secondsElapsed = Math.floor((nowFn() - latestMs) / 1000);
            return { commentCount: userComments.length, secondsElapsed };
        }
    };

    const categoryModel = {
        async getAllCategories() {
            return categories.map((c) => ({ ...c }));
        }
    };

    const tagModel = {
        async getPopularTags(limit = 10) {
            return tags.slice(0, limit).map((t) => ({ ...t }));
        }
    };

    return {
        articleModel,
        articleEngagementModel,
        commentModel,
        categoryModel,
        tagModel,
        anonymizeUser(userId) {
            userMap.delete(userId);
            for (const c of comments) {
                if (c.user_id === userId) {
                    c.user_id = null;
                }
            }
        }
    };
}

module.exports = { createInMemoryEditorialStore };
