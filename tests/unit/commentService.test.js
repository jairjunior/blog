/******************************************************************************
 * @fileoverview Unit Tests for Comment Domain Service (`src/services/commentService.js`)
 *
 * Uses `mock.method()` to isolate `articleModel` and `commentModel` and
 * `lexicalFilter.setBlocklistTerms()` for controlled synthetic moderation tests.
 * Verifies:
 * - Pre-publication lexical filtering before DB access or quota consumption
 * - Published-article lookup safety (no crash on null)
 * - Progressive cooldown boundaries: 1st -> 120s (2 min), 2nd -> 300s (5 min)
 * - Hard per-article cap: 3 comments maximum (`limit_reached`)
 * - Successful comment creation returning `commentId` and `articleId`
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const env = require('../../src/config/env');
const articleModel = require('../../src/models/articleModel');
const commentModel = require('../../src/models/commentModel');
const emailService = require('../../src/services/emailService');
const lexicalFilter = require('../../src/utils/lexicalFilter');
const commentService = require('../../src/services/commentService');

describe('commentService.js — Lexical Filter, Progressive Cooldown & 3-Comment Cap', () => {
    afterEach(() => {
        mock.restoreAll();
        lexicalFilter.setBlocklistTerms(null);
    });

    describe('checkCommentCooldown()', () => {
        it('allows commenting immediately when user has 0 comments on the article', async () => {
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 0,
                secondsElapsed: null
            }));

            const result = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(result, { allowed: true });
        });

        it('enforces 120s (2 min) cooldown after the 1st comment (119s blocked, 120s allowed)', async () => {
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 1,
                secondsElapsed: 119
            }));
            const blocked = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(blocked, {
                allowed: false,
                reason: 'cooldown',
                remainingSeconds: 1,
                requiredSeconds: 120
            });
            mock.restoreAll();

            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 1,
                secondsElapsed: 120
            }));
            const allowed = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(allowed, { allowed: true });
        });

        it('enforces 300s (5 min) cooldown after the 2nd comment (299s blocked, 300s allowed)', async () => {
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 2,
                secondsElapsed: 299
            }));
            const blocked = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(blocked, {
                allowed: false,
                reason: 'cooldown',
                remainingSeconds: 1,
                requiredSeconds: 300
            });
            mock.restoreAll();

            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 2,
                secondsElapsed: 300
            }));
            const allowed = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(allowed, { allowed: true });
        });

        it('blocks permanently once the user reaches 3 comments on the same article', async () => {
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 3,
                secondsElapsed: 86400
            }));

            const blocked = await commentService.checkCommentCooldown(10, 5);
            assert.deepEqual(blocked, {
                allowed: false,
                reason: 'limit_reached',
                maxComments: 3
            });
        });
    });

    describe('submitComment()', () => {
        it('rejects blocked lexical terms immediately without querying DB or inserting comment', async () => {
            lexicalFilter.setBlocklistTerms(['palavraproibida']);
            const articleSpy = mock.method(articleModel, 'getArticleIdBySlugs', async () => ({
                id: 42
            }));
            const createSpy = mock.method(commentModel, 'createComment', async () => 1);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                commentContent: 'Esse texto tem palavraproibida!'
            });

            assert.deepEqual(result, { status: 'blocked_lexical' });
            assert.equal(articleSpy.mock.callCount(), 0);
            assert.equal(createSpy.mock.callCount(), 0);
        });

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

        it('returns cooldown without inserting comment when progressive cooldown window is active', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42 }));
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 2,
                secondsElapsed: 120
            }));
            const createSpy = mock.method(commentModel, 'createComment', async () => 1);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                commentContent: 'Terceiro comentário antes dos 5 minutos'
            });

            assert.deepEqual(result, {
                status: 'cooldown',
                remainingSeconds: 180,
                requiredSeconds: 300,
                articleId: 42
            });
            assert.equal(createSpy.mock.callCount(), 0);
        });

        it('returns limit_reached without inserting comment when user already has 3 comments', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({ id: 42 }));
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 3,
                secondsElapsed: 9999
            }));
            const createSpy = mock.method(commentModel, 'createComment', async () => 1);

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                commentContent: 'Quarto comentário bloqueado'
            });

            assert.deepEqual(result, {
                status: 'limit_reached',
                maxComments: 3,
                articleId: 42
            });
            assert.equal(createSpy.mock.callCount(), 0);
        });

        it('creates comment, returns commentId/articleId, and dispatches admin email notification', async () => {
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({
                id: 42,
                title: 'Guia de CSP Level 3'
            }));
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 0,
                secondsElapsed: null
            }));
            const createSpy = mock.method(commentModel, 'createComment', async () => 777);
            const notifySpy = mock.method(
                emailService,
                'sendNewCommentNotificationEmail',
                async () => ({ messageId: 'ok' })
            );

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                authorName: 'Ana Silva',
                authorEmail: 'ana@test.local',
                commentContent: 'Excelente explicação!'
            });

            assert.deepEqual(result, {
                status: 'created',
                commentId: 777,
                articleId: 42,
                notificationFailed: false,
                notificationError: null
            });
            assert.equal(createSpy.mock.callCount(), 1);
            assert.deepEqual(createSpy.mock.calls[0].arguments, [42, 5, 'Excelente explicação!']);
            assert.equal(notifySpy.mock.callCount(), 1);
            assert.deepEqual(notifySpy.mock.calls[0].arguments[0], {
                articleTitle: 'Guia de CSP Level 3',
                articleUrl: `${env.appUrl}/artigos/ciberseguranca/csp-guide`,
                authorName: 'Ana Silva',
                authorEmail: 'ana@test.local',
                commentContent: 'Excelente explicação!',
                commentId: 777
            });
        });

        it('still succeeds (status created) when admin email notification fails (non-blocking SMTP)', async () => {
            const smtpError = new Error('SMTP connection timeout');
            mock.method(articleModel, 'getArticleIdBySlugs', async () => ({
                id: 42,
                title: 'Guia de CSP Level 3'
            }));
            mock.method(commentModel, 'getUserCommentActivityOnArticle', async () => ({
                commentCount: 0,
                secondsElapsed: null
            }));
            mock.method(commentModel, 'createComment', async () => 778);
            mock.method(emailService, 'sendNewCommentNotificationEmail', async () => {
                throw smtpError;
            });

            const result = await commentService.submitComment({
                categorySlug: 'ciberseguranca',
                articleSlug: 'csp-guide',
                userId: 5,
                authorName: 'Ana Silva',
                authorEmail: 'ana@test.local',
                commentContent: 'Comentário salvo mesmo sem SMTP.'
            });

            assert.equal(result.status, 'created');
            assert.equal(result.commentId, 778);
            assert.equal(result.articleId, 42);
            assert.equal(result.notificationFailed, true);
            assert.equal(result.notificationError, smtpError);
        });
    });

    describe('editComment()', () => {
        it('rejects blocked lexical terms before querying or updating the database', async () => {
            lexicalFilter.setBlocklistTerms(['palavraproibida']);
            const getSpy = mock.method(commentModel, 'getCommentById', async () => ({
                id: 50,
                article_id: 12,
                user_id: 5
            }));
            const updateSpy = mock.method(commentModel, 'updateCommentContent', async () => true);

            const result = await commentService.editComment({
                commentId: 50,
                userId: 5,
                commentContent: 'Editando com palavraproibida!'
            });

            assert.deepEqual(result, { status: 'blocked_lexical' });
            assert.equal(getSpy.mock.callCount(), 0);
            assert.equal(updateSpy.mock.callCount(), 0);
        });

        it('returns not_found when comment does not exist and forbidden on IDOR attempts', async () => {
            mock.method(commentModel, 'getCommentById', async () => null);
            const missing = await commentService.editComment({
                commentId: 999,
                userId: 5,
                commentContent: 'Texto válido'
            });
            assert.deepEqual(missing, { status: 'not_found' });
            mock.restoreAll();

            mock.method(commentModel, 'getCommentById', async () => ({
                id: 50,
                article_id: 12,
                user_id: 77
            }));
            const updateSpy = mock.method(commentModel, 'updateCommentContent', async () => true);
            const idor = await commentService.editComment({
                commentId: 50,
                userId: 5,
                commentContent: 'Tentando alterar comentário alheio'
            });
            assert.deepEqual(idor, { status: 'forbidden', articleId: 12, ownerId: 77 });
            assert.equal(updateSpy.mock.callCount(), 0);
        });

        it('updates content when caller is the author and does not send any email', async () => {
            mock.method(commentModel, 'getCommentById', async () => ({
                id: 50,
                article_id: 12,
                user_id: 5
            }));
            const updateSpy = mock.method(commentModel, 'updateCommentContent', async () => true);
            const emailSpy = mock.method(
                emailService,
                'sendNewCommentNotificationEmail',
                async () => {
                    throw new Error('Edit must never dispatch an email notification');
                }
            );

            const result = await commentService.editComment({
                commentId: 50,
                userId: 5,
                commentContent: 'Texto corrigido com **Markdown**!'
            });

            assert.deepEqual(result, { status: 'updated', commentId: 50, articleId: 12 });
            assert.equal(updateSpy.mock.callCount(), 1);
            assert.deepEqual(updateSpy.mock.calls[0].arguments, [
                50,
                'Texto corrigido com **Markdown**!'
            ]);
            assert.equal(emailSpy.mock.callCount(), 0);
        });
    });

    describe('deleteComment()', () => {
        it('returns not_found for missing comments and blocks non-admin IDOR attempts', async () => {
            mock.method(commentModel, 'getCommentById', async () => null);
            const missing = await commentService.deleteComment({
                commentId: 999,
                userId: 5,
                userRole: 'reader'
            });
            assert.deepEqual(missing, { status: 'not_found' });
            mock.restoreAll();

            mock.method(commentModel, 'getCommentById', async () => ({
                id: 50,
                article_id: 12,
                user_id: 77
            }));
            const deleteSpy = mock.method(commentModel, 'deleteCommentById', async () => true);
            const idor = await commentService.deleteComment({
                commentId: 50,
                userId: 5,
                userRole: 'reader'
            });
            assert.deepEqual(idor, { status: 'forbidden', articleId: 12, ownerId: 77 });
            assert.equal(deleteSpy.mock.callCount(), 0);
        });

        it('allows author and admin to delete comments without sending emails', async () => {
            const emailSpy = mock.method(
                emailService,
                'sendNewCommentNotificationEmail',
                async () => {
                    throw new Error('Delete must never dispatch an email notification');
                }
            );
            mock.method(commentModel, 'getCommentById', async () => ({
                id: 50,
                article_id: 12,
                user_id: 5
            }));
            const deleteSpy = mock.method(commentModel, 'deleteCommentById', async () => true);

            const byAuthor = await commentService.deleteComment({
                commentId: 50,
                userId: 5,
                userRole: 'reader'
            });
            assert.deepEqual(byAuthor, {
                status: 'deleted',
                commentId: 50,
                articleId: 12,
                deletedByAdmin: false
            });

            const byAdmin = await commentService.deleteComment({
                commentId: 50,
                userId: 1,
                userRole: 'admin'
            });
            assert.deepEqual(byAdmin, {
                status: 'deleted',
                commentId: 50,
                articleId: 12,
                deletedByAdmin: true
            });

            assert.equal(deleteSpy.mock.callCount(), 2);
            assert.equal(emailSpy.mock.callCount(), 0);
        });

        it('handles LGPD-anonymized comments (user_id: null) safely — blocks edits/reader delete, allows admin delete', async () => {
            mock.method(commentModel, 'getCommentById', async () => ({
                id: 51,
                article_id: 12,
                user_id: null
            }));
            const updateSpy = mock.method(commentModel, 'updateCommentContent', async () => true);
            const deleteSpy = mock.method(commentModel, 'deleteCommentById', async () => true);

            const editAttempt = await commentService.editComment({
                commentId: 51,
                userId: 1,
                commentContent: 'Tentando editar comentário anonimizado'
            });
            assert.deepEqual(editAttempt, { status: 'forbidden', articleId: 12, ownerId: null });
            assert.equal(updateSpy.mock.callCount(), 0);

            const readerDelete = await commentService.deleteComment({
                commentId: 51,
                userId: 5,
                userRole: 'reader'
            });
            assert.deepEqual(readerDelete, { status: 'forbidden', articleId: 12, ownerId: null });
            assert.equal(deleteSpy.mock.callCount(), 0);

            const adminDelete = await commentService.deleteComment({
                commentId: 51,
                userId: 1,
                userRole: 'admin'
            });
            assert.deepEqual(adminDelete, {
                status: 'deleted',
                commentId: 51,
                articleId: 12,
                deletedByAdmin: true
            });
            assert.equal(deleteSpy.mock.callCount(), 1);
        });
    });
});
