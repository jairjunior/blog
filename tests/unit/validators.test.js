/******************************************************************************
 * @fileoverview Unit Tests for Zero-Trust Validators (`src/utils/validators.js`)
 *
 * Verifies Zod schema allowlisting (anti-Mass Assignment, CWE-915), runtime
 * type enforcement (CWE-20), bcrypt's 72-byte ceiling (CWE-400), strict ID
 * parsing, internal redirect safety (CWE-601), and LGPD email masking.
 *****************************************************************************/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    INPUT_LIMITS,
    hasControlChars,
    isStrongPassword,
    isSafeInternalRedirect,
    getSafeRedirectTarget,
    maskEmail,
    positiveIntIdSchema,
    slugSchema,
    registerSchema,
    loginSchema,
    contactSchema,
    commentSchema,
    updateUserSchema
} = require('../../src/utils/validators');

describe('validators.js — Zero-Trust Input Validation & Helpers', () => {
    describe('isStrongPassword()', () => {
        it('accepts strong passwords including password-manager symbols', () => {
            assert.equal(isStrongPassword('Strong+Password=123'), true);
            assert.equal(isStrongPassword('Aa1@5678'), true);
            assert.equal(isStrongPassword('My/Pass(2026)~^'), true);
        });

        it('rejects passwords missing required character classes or below min length', () => {
            assert.equal(isStrongPassword('Aa1!567'), false); // 7 chars
            assert.equal(isStrongPassword('alllowercase1!'), false); // no uppercase
            assert.equal(isStrongPassword('ALLUPPERCASE1!'), false); // no lowercase
            assert.equal(isStrongPassword('NoDigitsHere!!'), false); // no digit
            assert.equal(isStrongPassword('NoSymbols12345'), false); // no symbol
            assert.equal(isStrongPassword(12345678), false); // non-string
        });

        it('enforces the 72-byte UTF-8 bcrypt ceiling including multibyte characters', () => {
            // 4 ASCII bytes + 68 ASCII bytes = 72 bytes (allowed)
            const exact72Ascii = 'Aa1!' + 'x'.repeat(68);
            assert.equal(Buffer.byteLength(exact72Ascii, 'utf8'), 72);
            assert.equal(isStrongPassword(exact72Ascii), true);

            // 73 ASCII bytes (rejected)
            const over72Ascii = 'Aa1!' + 'x'.repeat(69);
            assert.equal(isStrongPassword(over72Ascii), false);

            // Multibyte UTF-8: 'ç' is 2 bytes -> 4 + (35 * 2) = 74 bytes (> 72, rejected)
            const multibyteOver72 = 'Aa1!' + 'ç'.repeat(35);
            assert.equal(multibyteOver72.length, 39);
            assert.equal(Buffer.byteLength(multibyteOver72, 'utf8'), 74);
            assert.equal(isStrongPassword(multibyteOver72), false);
        });

        it('rejects passwords containing ASCII control characters', () => {
            assert.equal(isStrongPassword('Strong1!\nPass'), false);
            assert.equal(isStrongPassword('Strong1!\x00Pass'), false);
        });
    });

    describe('hasControlChars()', () => {
        it('detects control bytes and allows printable Unicode text', () => {
            assert.equal(hasControlChars('Olá, outOfBounds!'), false);
            assert.equal(hasControlChars('line1\r\nline2'), true);
            assert.equal(hasControlChars('null\x00byte'), true);
            assert.equal(hasControlChars('del\x7fchar'), true);
        });
    });

    describe('isSafeInternalRedirect() & getSafeRedirectTarget()', () => {
        it('allows clean internal relative paths with query strings', () => {
            assert.equal(isSafeInternalRedirect('/'), true);
            assert.equal(isSafeInternalRedirect('/artigos/ciberseguranca?page=2'), true);
            assert.equal(getSafeRedirectTarget('/sobre', '/'), '/sobre');
        });

        it('blocks external URLs, protocol-relative URLs, backslashes, and control chars (CWE-601)', () => {
            assert.equal(isSafeInternalRedirect('https://evil.example/phish'), false);
            assert.equal(isSafeInternalRedirect('//evil.example/phish'), false);
            assert.equal(isSafeInternalRedirect('/\\evil.example'), false);
            assert.equal(isSafeInternalRedirect('/ok\r\nSet-Cookie: a=1'), false);
            assert.equal(isSafeInternalRedirect(''), false);
            assert.equal(isSafeInternalRedirect(null), false);
            assert.equal(getSafeRedirectTarget('//evil.example', '/'), '/');
        });
    });

    describe('maskEmail() (LGPD)', () => {
        it('masks local parts while preserving domain for forensic usefulness', () => {
            assert.equal(
                maskEmail('  Jair.Junior@OutOfBounds.com.br '),
                'ja***@outofbounds.com.br'
            );
            assert.equal(maskEmail('ab@example.com'), '***@example.com');
            assert.equal(maskEmail('a@example.com'), '***@example.com');
        });

        it('returns placeholder for invalid or non-string emails', () => {
            assert.equal(maskEmail('not-an-email'), '[unknown-email]');
            assert.equal(maskEmail(''), '[unknown-email]');
            assert.equal(maskEmail(null), '[unknown-email]');
        });
    });

    describe('positiveIntIdSchema & slugSchema', () => {
        it('parses strict positive integers and rejects partial parses like "1abc"', () => {
            assert.equal(positiveIntIdSchema.safeParse('42').data, 42);
            assert.equal(positiveIntIdSchema.safeParse(7).data, 7);

            assert.equal(positiveIntIdSchema.safeParse('1abc').success, false);
            assert.equal(positiveIntIdSchema.safeParse('0').success, false);
            assert.equal(positiveIntIdSchema.safeParse('-5').success, false);
            assert.equal(positiveIntIdSchema.safeParse('1.5').success, false);
            assert.equal(positiveIntIdSchema.safeParse(null).success, false);
        });

        it('validates lowercase hyphenated slugs and rejects traversal/special chars', () => {
            assert.equal(slugSchema.safeParse('engenharia-de-software').success, true);
            assert.equal(slugSchema.safeParse('../etc/passwd').success, false);
            assert.equal(slugSchema.safeParse('Invalid_Slug').success, false);
        });
    });

    describe('Zod Payload Schemas (CWE-20, CWE-400, CWE-915)', () => {
        it('registerSchema normalizes inputs and strips undeclared privileged keys (Mass Assignment)', () => {
            // Arrange
            const untrustedBody = {
                email: '  Reader@OutOfBounds.com.br  ',
                firstName: '  Maria  ',
                lastName: '  Silva  ',
                password: 'Strong+Password=2026',
                role: 'admin',
                is_verified: true
            };

            // Act
            const parsed = registerSchema.safeParse(untrustedBody);

            // Assert
            assert.equal(parsed.success, true);
            assert.deepEqual(parsed.data, {
                email: 'reader@outofbounds.com.br',
                firstName: 'Maria',
                lastName: 'Silva',
                password: 'Strong+Password=2026'
            });
            assert.equal('role' in parsed.data, false);
            assert.equal('is_verified' in parsed.data, false);
        });

        it('loginSchema rejects type confusion payloads without throwing (CWE-20)', () => {
            assert.equal(
                loginSchema.safeParse({ email: ['a@b.com'], password: 'abc' }).success,
                false
            );
            assert.equal(loginSchema.safeParse(undefined).success, false);
            assert.equal(
                loginSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(73) }).success,
                false
            );
        });

        it('contactSchema rejects whitespace-only fields and oversized messages', () => {
            assert.equal(
                contactSchema.safeParse({
                    name: '   ',
                    email: 'ana@test.com',
                    subject: 'Assunto',
                    message: 'Mensagem longa o suficiente.'
                }).success,
                false
            );

            assert.equal(
                contactSchema.safeParse({
                    name: 'Ana Silva',
                    email: 'ana@test.com',
                    subject: 'Dúvida técnica',
                    message: 'x'.repeat(INPUT_LIMITS.CONTACT_MESSAGE_MAX + 1)
                }).success,
                false
            );

            // Caps consecutive line breaks at 2 (CRLF/blank-space lines normalized before min length)
            const parsedWithBreaks = contactSchema.safeParse({
                name: 'Ana Silva',
                email: 'ana@test.com',
                subject: 'Dúvida técnica',
                message: 'Primeiro parágrafo.\r\n   \r\n\r\n\r\nSegundo parágrafo.'
            });
            assert.equal(parsedWithBreaks.success, true);
            assert.equal(
                parsedWithBreaks.data.message,
                'Primeiro parágrafo.\n\nSegundo parágrafo.'
            );

            assert.equal(
                contactSchema.safeParse({
                    name: 'Ana Silva',
                    email: 'ana@test.com',
                    subject: 'Dúvida técnica',
                    message: 'Oi\n\n\n\n\n\n\n\n\n'
                }).success,
                false
            );
        });

        it('commentSchema trims content and enforces max length', () => {
            const ok = commentSchema.safeParse({ commentContent: '  Ótimo artigo!  ' });
            assert.equal(ok.success, true);
            assert.equal(ok.data.commentContent, 'Ótimo artigo!');

            assert.equal(commentSchema.safeParse({ commentContent: '   ' }).success, false);
            assert.equal(
                commentSchema.safeParse({
                    commentContent: 'a'.repeat(INPUT_LIMITS.COMMENT_MAX + 1)
                }).success,
                false
            );
        });

        it('updateUserSchema strips privileged fields like role and password', () => {
            const parsed = updateUserSchema.safeParse({
                first_name: '  João ',
                last_name: ' Souza ',
                email: 'JOAO@EXAMPLE.COM',
                role: 'admin',
                password: 'hacked'
            });

            assert.equal(parsed.success, true);
            assert.deepEqual(parsed.data, {
                first_name: 'João',
                last_name: 'Souza',
                email: 'joao@example.com'
            });
        });
    });
});
