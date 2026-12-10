/******************************************************************************
 * @fileoverview Unit Tests — Reader Account Domain Service (`accountService.js`)
 *
 * Verifies profile & password-gated email updates, password change anti-reuse
 * rules, LGPD self-service account deletion protection for admin/authors,
 * confirmation phrase enforcement, and paginated reader activity formatting.
 *****************************************************************************/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const accountService = require('../../src/services/accountService');
const userModel = require('../../src/models/userModel');
const articleEngagementModel = require('../../src/models/articleEngagementModel');
const commentModel = require('../../src/models/commentModel');

describe('accountService.js — Account Lifecycle & Activity Domain Rules', () => {
    it('allows name-only updates without password and enforces currentPassword + uniqueness when email changes', async (t) => {
        const passwordHash = await bcrypt.hash('CurrentPass1!', 4);
        const storedUser = {
            id: 42,
            email: 'reader@example.com',
            first_name: 'Ana',
            last_name: 'Silva',
            password: passwordHash,
            avatar_url: null,
            role: 'reader',
            is_verified: 1
        };

        t.mock.method(userModel, 'getUserById', async () => storedUser);
        t.mock.method(userModel, 'getUserByEmail', async (email) =>
            email === 'taken@example.com' ? { id: 99, email } : null
        );
        const updateSpy = t.mock.method(userModel, 'updateUserProfileById', async () => ({
            affectedRows: 1
        }));
        t.mock.method(userModel, 'getPublicUserById', async () => ({
            id: 42,
            email: 'new@example.com',
            first_name: 'Ana',
            last_name: 'Costa',
            avatar_url: null,
            role: 'reader',
            is_verified: 0
        }));

        // 1. Name-only change requires no password
        const nameOnly = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Costa',
            email: 'reader@example.com'
        });
        assert.equal(nameOnly.status, 'updated');
        assert.equal(nameOnly.emailChanged, false);

        // 2. Email change without currentPassword rejected
        const missingPwd = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Costa',
            email: 'new@example.com'
        });
        assert.equal(missingPwd.status, 'current_password_required');

        // 3. Email change with wrong currentPassword rejected
        const wrongPwd = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Costa',
            email: 'new@example.com',
            currentPassword: 'WrongPassword1!'
        });
        assert.equal(wrongPwd.status, 'invalid_password');

        // 4. Duplicate email rejected cleanly
        const duplicateEmail = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Costa',
            email: 'taken@example.com',
            currentPassword: 'CurrentPass1!'
        });
        assert.equal(duplicateEmail.status, 'email_in_use');

        // 5. Valid email change resets isVerified=false and generates verificationUrl
        const validEmailChange = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Costa',
            email: 'new@example.com',
            currentPassword: 'CurrentPass1!'
        });
        assert.equal(validEmailChange.status, 'updated');
        assert.equal(validEmailChange.emailChanged, true);
        assert.ok(validEmailChange.verificationUrl.includes('/verificar-conta?verificationToken='));
        assert.equal(updateSpy.mock.calls.at(-1).arguments[1].isVerified, false);
    });

    it('rejects wrong or reused password on changeAccountPassword and hashes new password', async (t) => {
        const passwordHash = await bcrypt.hash('OldStrong1!', 4);
        t.mock.method(userModel, 'getUserById', async () => ({
            id: 42,
            email: 'reader@example.com',
            first_name: 'Ana',
            last_name: 'Silva',
            password: passwordHash,
            role: 'reader',
            is_verified: 1
        }));
        t.mock.method(userModel, 'getPublicUserById', async () => ({
            id: 42,
            email: 'reader@example.com',
            first_name: 'Ana',
            last_name: 'Silva',
            role: 'reader',
            is_verified: 1
        }));
        const updatePwdSpy = t.mock.method(userModel, 'updatePasswordById', async () => ({
            affectedRows: 1
        }));

        const badCurrent = await accountService.changeAccountPassword(42, {
            currentPassword: 'Wrong1!',
            newPassword: 'NewStrong2!'
        });
        assert.equal(badCurrent.status, 'invalid_password');

        const samePwd = await accountService.changeAccountPassword(42, {
            currentPassword: 'OldStrong1!',
            newPassword: 'OldStrong1!'
        });
        assert.equal(samePwd.status, 'same_password');

        const okChange = await accountService.changeAccountPassword(42, {
            currentPassword: 'OldStrong1!',
            newPassword: 'NewStrong2!'
        });
        assert.equal(okChange.status, 'changed');
        assert.equal(updatePwdSpy.mock.callCount(), 1);
    });

    it('enforces confirmation phrase, blocks admin/authors, and deletes regular readers via transaction', async (t) => {
        const passwordHash = await bcrypt.hash('ReaderPass1!', 4);

        // Wrong phrase rejected immediately
        const wrongPhrase = await accountService.deleteAccount(10, {
            currentPassword: 'ReaderPass1!',
            confirmationText: 'out of bounds'
        });
        assert.equal(wrongPhrase.status, 'invalid_confirmation');

        // Admin blocked
        t.mock.method(userModel, 'getUserById', async (id) => {
            if (id === 1) {
                return { id: 1, role: 'admin', email: 'admin@example.com', password: passwordHash };
            }
            return {
                id,
                role: 'reader',
                email: 'reader@example.com',
                password: passwordHash,
                avatar_url: 'preset-default.webp'
            };
        });
        t.mock.method(userModel, 'isAuthorUser', async (id) => id === 2);
        const txSpy = t.mock.method(userModel, 'deleteUserAccountTransaction', async () => ({
            status: 'deleted'
        }));

        const adminRes = await accountService.deleteAccount(1, {
            currentPassword: 'ReaderPass1!',
            confirmationText: 'OUT OF BOUNDS'
        });
        assert.equal(adminRes.status, 'protected_account');
        assert.equal(adminRes.reason, 'admin');

        const authorRes = await accountService.deleteAccount(2, {
            currentPassword: 'ReaderPass1!',
            confirmationText: 'OUT OF BOUNDS'
        });
        assert.equal(authorRes.status, 'protected_account');
        assert.equal(authorRes.reason, 'author');

        const readerRes = await accountService.deleteAccount(10, {
            currentPassword: 'ReaderPass1!',
            confirmationText: 'OUT OF BOUNDS'
        });
        assert.equal(readerRes.status, 'deleted');
        assert.equal(txSpy.mock.callCount(), 1);
    });

    it('formats paginated saved articles, reacted articles, and comments cleanly', async (t) => {
        t.mock.method(articleEngagementModel, 'getUserSavedArticlesPaginated', async () => ({
            total: 1,
            items: [
                {
                    article_id: 7,
                    title: 'Arquitetura Limpa',
                    slug: 'arquitetura-limpa',
                    summary: 'Um guia direto sobre modularidade.',
                    cover_image: 'capa.webp',
                    category_name: 'Engenharia',
                    category_slug: 'engenharia',
                    saved_at: '2026-12-09T12:00:00Z'
                }
            ]
        }));
        t.mock.method(articleEngagementModel, 'getUserReactedArticlesPaginated', async () => ({
            total: 1,
            items: [
                {
                    article_id: 7,
                    title: 'Arquitetura Limpa',
                    slug: 'arquitetura-limpa',
                    summary: 'Resumo.',
                    cover_image: null,
                    category_name: 'Engenharia',
                    category_slug: 'engenharia',
                    reaction_type: 'rocket',
                    reacted_at: '2026-12-09T12:05:00Z'
                }
            ]
        }));
        t.mock.method(commentModel, 'getUserCommentsPaginated', async () => ({
            total: 1,
            items: [
                {
                    id: 55,
                    article_id: 7,
                    content: 'Excelente artigo técnico!',
                    created_at: '2026-12-09T12:00:00Z',
                    updated_at: '2026-12-09T12:10:00Z',
                    article_title: 'Arquitetura Limpa',
                    article_slug: 'arquitetura-limpa',
                    category_name: 'Engenharia',
                    category_slug: 'engenharia'
                }
            ]
        }));

        const saved = await accountService.getSavedArticles(10, { page: 1, limit: 5 });
        assert.equal(saved.items[0].articleUrl, '/artigos/engenharia/arquitetura-limpa');
        assert.equal(saved.pagination.totalPages, 1);

        const reacted = await accountService.getReactedArticles(10, {
            filter: 'positive',
            page: 1,
            limit: 5
        });
        assert.equal(reacted.items[0].reactionEmoji, '🚀');
        assert.equal(reacted.items[0].reactionLabel, 'Incrível');

        const comments = await accountService.getUserComments(10, { page: 1, limit: 5 });
        assert.equal(comments.items[0].isEdited, true);
        assert.equal(
            comments.items[0].articleUrl,
            '/artigos/engenharia/arquitetura-limpa#comments'
        );
    });

    it('restricts verified-only preset avatars to verified accounts while allowing basic presets', async (t) => {
        let currentIsVerified = 0;
        t.mock.method(userModel, 'getPublicUserById', async (id) => ({
            id,
            email: 'reader@example.com',
            first_name: 'Ana',
            last_name: 'Silva',
            avatar_url: null,
            role: 'reader',
            is_verified: currentIsVerified
        }));
        const updateSpy = t.mock.method(userModel, 'updateAvatarUrlById', async () => true);

        // Unverified user blocked from exclusive preset
        const blocked = await accountService.selectPresetAvatar(10, 'preset-astronaut.webp');
        assert.equal(blocked.status, 'verification_required');
        assert.equal(updateSpy.mock.callCount(), 0);

        // Unverified user allowed to pick a basic preset
        const basicOk = await accountService.selectPresetAvatar(10, 'preset-man.webp');
        assert.equal(basicOk.status, 'updated');
        assert.equal(basicOk.avatarUrl, '/media/avatars/preset-man.webp');
        assert.equal(updateSpy.mock.callCount(), 1);

        // Verified user allowed to pick an exclusive preset
        currentIsVerified = 1;
        const exclusiveOk = await accountService.selectPresetAvatar(10, 'preset-astronaut.webp');
        assert.equal(exclusiveOk.status, 'updated');
        assert.equal(exclusiveOk.avatarUrl, '/media/avatars/preset-astronaut.webp');
        assert.equal(updateSpy.mock.callCount(), 2);
    });

    it('converts concurrent ER_DUP_ENTRY on email update into email_in_use (CWE-362)', async (t) => {
        const passwordHash = await bcrypt.hash('CurrentPass1!', 4);
        t.mock.method(userModel, 'getUserById', async () => ({
            id: 42,
            email: 'ana@example.com',
            first_name: 'Ana',
            last_name: 'Silva',
            password: passwordHash,
            role: 'reader',
            is_verified: 1
        }));
        t.mock.method(userModel, 'getUserByEmail', async () => null);
        t.mock.method(userModel, 'updateUserProfileById', async () => {
            const dupErr = new Error('Duplicate entry');
            dupErr.code = 'ER_DUP_ENTRY';
            throw dupErr;
        });

        const res = await accountService.updateAccountProfile(42, {
            firstName: 'Ana',
            lastName: 'Silva',
            email: 'taken-concurrently@example.com',
            currentPassword: 'CurrentPass1!'
        });
        assert.equal(res.status, 'email_in_use');
    });
});
