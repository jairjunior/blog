/******************************************************************************
 * @fileoverview Unit Tests for Email Service (`src/services/emailService.js`)
 *
 * Verifies HTML Injection escaping (CWE-79), SMTP Header Injection stripping
 * (CWE-93), fixed platform sender identity (`EMAIL_FROM`), recipient routing
 * (`CONTACT_RECIPIENT_EMAIL`), plain-text fallbacks, and `APP_URL` links
 * using an injected mock transporter (zero real network/SMTP calls).
 *****************************************************************************/

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const env = require('../../src/config/env');
const emailService = require('../../src/services/emailService');

describe('emailService.js — Email Security & Template Delivery', () => {
    let sentMessages;

    beforeEach(() => {
        sentMessages = [];
        emailService.setTransporter({
            sendMail: async (mailOptions) => {
                sentMessages.push(mailOptions);
                return { messageId: 'mock-msg-id' };
            },
            close: () => {}
        });
    });

    afterEach(() => {
        emailService.closeTransporter();
    });

    describe('escapeHtml() & sanitizeHeaderValue()', () => {
        it('escapes HTML special characters against XSS / HTML injection (CWE-79)', () => {
            const escaped = emailService.escapeHtml('<script>alert("x")</script> & \'y\'');
            assert.equal(
                escaped,
                '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'
            );
        });

        it('strips CR/LF and control characters from SMTP header values (CWE-93)', () => {
            const sanitized = emailService.sanitizeHeaderValue(
                'Hello\r\nBcc: evil@attacker.com\x00'
            );
            assert.equal(sanitized, 'Hello  Bcc: evil@attacker.com');
            assert.equal(sanitized.includes('\r'), false);
            assert.equal(sanitized.includes('\n'), false);
        });
    });

    describe('sendContactEmail()', () => {
        it('uses fixed platform sender, routes to CONTACT_RECIPIENT_EMAIL, and escapes HTML/headers', async () => {
            await emailService.sendContactEmail({
                name: '<b>Attacker</b> "Spoof"',
                email: 'visitor@example.com\r\nBcc: spy@evil.com',
                subject: 'Test\r\nCc: leak@evil.com',
                message: 'Click <img src=x onerror=alert(1)>'
            });

            assert.equal(sentMessages.length, 1);
            const mail = sentMessages[0];

            assert.deepEqual(mail.from, {
                name: 'outOfBounds — Contato',
                address: env.email.from
            });
            assert.equal(mail.to, env.email.contactRecipient);
            assert.equal(mail.subject.includes('\r'), false);
            assert.equal(mail.subject.includes('\n'), false);
            assert.equal(mail.replyTo.includes('\n'), false);
            assert.equal(mail.html.includes('<img '), false);
            assert.equal(mail.html.includes('<b>'), false);
            assert.ok(mail.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
            assert.ok(mail.text.includes('Nome:'));
        });

        it('collapses 3+ consecutive line breaks into at most 2 and renders <br> in HTML', async () => {
            await emailService.sendContactEmail({
                name: 'Ana',
                email: 'ana@example.com',
                subject: 'Parágrafos',
                message: 'Linha 1\n\n\n\nLinha 2\r\nLinha 3'
            });

            assert.equal(sentMessages.length, 1);
            const mail = sentMessages[0];

            assert.ok(mail.text.includes('Linha 1\n\nLinha 2\nLinha 3'));
            assert.ok(mail.html.includes('Linha 1<br><br>Linha 2<br>Linha 3'));
        });
    });

    describe('Transactional Auth Emails', () => {
        it('sendNewUserVerificationEmail() escapes userName, uses env.appUrl, and includes text fallback', async () => {
            const url = `${env.appUrl}/verificar-conta?verificationToken=tok123`;
            await emailService.sendNewUserVerificationEmail('u@test.local', '<em>Ana</em>', url);

            assert.equal(sentMessages.length, 1);
            const mail = sentMessages[0];

            assert.equal(mail.from.address, env.email.from);
            assert.equal(mail.to, 'u@test.local');
            assert.equal(mail.html.includes('<em>Ana</em>'), false);
            assert.ok(mail.html.includes('&lt;em&gt;Ana&lt;/em&gt;'));
            assert.ok(mail.html.includes('#1d5b68'));
            assert.equal(mail.html.includes('#2563eb'), false);
            assert.ok(mail.html.includes(env.appUrl));
            assert.ok(mail.text.includes(url));
            assert.ok(mail.text.includes('24 horas'));
        });

        it('sendResetPasswordEmail() escapes userName, uses env.appUrl, and includes 15-min text fallback', async () => {
            const url = `${env.appUrl}/alterar-senha?resetToken=rst123`;
            await emailService.sendResetPasswordEmail('u@test.local', '<a href="x">Bob</a>', url);

            assert.equal(sentMessages.length, 1);
            const mail = sentMessages[0];

            assert.equal(mail.html.includes('<a href="x">'), false);
            assert.ok(mail.html.includes('&lt;a href=&quot;x&quot;&gt;Bob&lt;/a&gt;'));
            assert.ok(mail.html.includes(env.appUrl));
            assert.ok(mail.text.includes(url));
            assert.ok(mail.text.includes('15 minutos'));
        });
    });

    describe('sendNewCommentNotificationEmail()', () => {
        it('routes to ADMIN_NOTIFICATION_EMAIL with standardized subject and escapes HTML/headers', async () => {
            const articleUrl = `${env.appUrl}/artigos/seguranca/csp-level-3`;
            await emailService.sendNewCommentNotificationEmail({
                articleTitle: 'CSP Level 3\r\nBcc: spy@evil.com',
                articleUrl,
                authorName: '<b>Carlos</b>',
                authorEmail: 'carlos@test.local',
                commentContent: 'Ótimo post! <script>alert(1)</script>',
                commentId: 99
            });

            assert.equal(sentMessages.length, 1);
            const mail = sentMessages[0];

            assert.deepEqual(mail.from, {
                name: 'outOfBounds — Comentários',
                address: env.email.from
            });
            assert.equal(mail.to, env.email.adminNotification);
            assert.equal(mail.subject, '[outOfBounds] Comentário: CSP Level 3  Bcc: spy@evil.com');
            assert.equal(mail.subject.includes('\r'), false);
            assert.equal(mail.subject.includes('\n'), false);
            assert.equal(mail.html.includes('<script>'), false);
            assert.equal(mail.html.includes('<b>Carlos</b>'), false);
            assert.ok(mail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
            assert.ok(mail.html.includes('#1d5b68'));
            assert.ok(mail.html.includes(`${env.appUrl}/privacidade`));
            assert.ok(mail.html.includes(articleUrl));
            assert.ok(mail.text.includes('#99'));
            assert.ok(mail.text.includes(articleUrl));
        });
    });
});
