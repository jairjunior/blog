/* ************************************************************************** */
/*                PASSWORD & IDENTITY UTILITIES UNIT TESTS                    */
/* ************************************************************************** */
/* Verifies unified bcrypt cost (12), constant-time verification, null-hash   */
/* handling (SSO-ready), and canonical camelCase/snake_case session mapping.  */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

const {
    BCRYPT_SALT_ROUNDS,
    hashPassword,
    verifyPassword,
    verifyPasswordConstantTime
} = require('../../src/utils/passwordUtils');
const {
    toSessionUser,
    signSessionToken,
    verifySessionToken,
    buildVerificationUrl,
    buildPasswordResetUrl
} = require('../../src/utils/authUtils');

describe('passwordUtils.js — Unified Bcrypt Credentials', () => {
    it('hashes passwords strictly with canonical cost 12 and verifies matches', async () => {
        assert.equal(BCRYPT_SALT_ROUNDS, 12);
        const hash = await hashPassword('SenhaForte!2026');
        assert.equal(bcrypt.getRounds(hash), 12);

        assert.equal(await verifyPassword('SenhaForte!2026', hash), true);
        assert.equal(await verifyPassword('SenhaErrada!2026', hash), false);
    });

    it('safely returns false for null/empty hashes (SSO-only accounts) without throwing', async () => {
        assert.equal(await verifyPassword('qualquer', null), false);
        assert.equal(await verifyPassword('qualquer', undefined), false);
        assert.equal(await verifyPassword('qualquer', ''), false);

        assert.equal(await verifyPasswordConstantTime('qualquer', null), false);
        assert.equal(await verifyPasswordConstantTime('qualquer', ''), false);
    });

    it('verifyPasswordConstantTime returns true only when storedHash matches', async () => {
        const hash = await hashPassword('SegredoSeguro#99');
        assert.equal(await verifyPasswordConstantTime('SegredoSeguro#99', hash), true);
        assert.equal(await verifyPasswordConstantTime('OutraSenha#99', hash), false);
    });
});

describe('authUtils.js — Canonical Session Identity & Trusted Action URLs', () => {
    it('toSessionUser and signSessionToken accept both camelCase domain objects and snake_case DB rows', () => {
        const camelUser = {
            id: 7,
            email: 'ana@outofbounds.com.br',
            firstName: 'Ana',
            lastName: 'Silva',
            avatarUrl: 'preset-woman.webp',
            role: 'reader',
            isVerified: true
        };
        const snakeRow = {
            id: 7,
            email: 'ana@outofbounds.com.br',
            first_name: 'Ana',
            last_name: 'Silva',
            avatar_url: 'preset-woman.webp',
            role: 'reader',
            is_verified: 1
        };

        assert.deepEqual(toSessionUser(camelUser), toSessionUser(snakeRow));

        const decoded = verifySessionToken(signSessionToken(camelUser));
        assert.equal(decoded.id, 7);
        assert.equal(decoded.firstName, 'Ana');
        assert.equal(decoded.lastName, 'Silva');
        assert.equal(decoded.avatarUrl, 'preset-woman.webp');
        assert.equal(decoded.isVerified, true);
    });

    it('buildVerificationUrl and buildPasswordResetUrl construct trusted encoded URLs', () => {
        const verifyUrl = buildVerificationUrl('tok+1/2');
        const resetUrl = buildPasswordResetUrl('rst+3/4');

        assert.match(verifyUrl, /\/verificar-conta\?verificationToken=tok%2B1%2F2$/);
        assert.match(resetUrl, /\/alterar-senha\?resetToken=rst%2B3%2F4$/);
    });
});
