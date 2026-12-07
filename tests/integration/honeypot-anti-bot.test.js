/******************************************************************************
 * @fileoverview Integration Tests for Anti-Bot Honeypot Across Public Forms & APIs
 *
 * Verifies via `supertest` against `createApp()` that:
 * - All 4 public SSR forms (`/login`, `/cadastrar`, `/recuperar-senha`, `/contato`)
 *   render the reusable off-screen honeypot partial (`companyFax`).
 * - Populating `companyFax` on all 4 POST endpoints silently discards or
 *   generically rejects bot submissions before touching MySQL, bcrypt, or SMTP.
 * - Submitting an empty `companyFax` allows legitimate requests through normally.
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../app');
const userModel = require('../../src/models/userModel');
const emailService = require('../../src/services/emailService');
const { HONEYPOT_FIELD_NAME } = require('../../src/middlewares/honeypotMiddleware');

const SAME_ORIGIN = 'http://localhost:3000';

describe('Integration: Anti-Bot Honeypot (SSR Views & Public APIs)', () => {
    afterEach(() => {
        mock.restoreAll();
        emailService.setTransporter(null);
    });

    it('renders the off-screen honeypot partial in /login, /cadastrar, /recuperar-senha, and /contato', async () => {
        const app = createApp();
        const routes = ['/login', '/cadastrar', '/recuperar-senha', '/contato'];

        for (const route of routes) {
            const res = await request(app).get(route);
            assert.equal(res.status, 200, `Expected 200 on ${route}`);
            assert.ok(
                res.text.includes('class="form-aux-field"'),
                `Expected .form-aux-field container on ${route}`
            );
            assert.ok(
                res.text.includes(`name="${HONEYPOT_FIELD_NAME}"`),
                `Expected name="${HONEYPOT_FIELD_NAME}" input on ${route}`
            );
            assert.ok(res.text.includes('maxlength="100"'), `Expected maxlength="100" on ${route}`);
            assert.ok(res.text.includes('tabindex="-1"'), `Expected tabindex="-1" on ${route}`);
            assert.ok(
                res.text.includes('aria-hidden="true"'),
                `Expected aria-hidden="true" on ${route}`
            );
        }
    });

    it('silently discards POST /api/auth/register when honeypot is populated (no DB, no email, no authToken)', async () => {
        const app = createApp();
        const createUserSpy = mock.method(userModel, 'createUser', async () => {
            throw new Error('userModel.createUser must not be called for honeypot bots');
        });
        const emailSpy = mock.method(emailService, 'sendNewUserVerificationEmail', async () => {
            throw new Error('emailService must not be called for honeypot bots');
        });

        const res = await request(app)
            .post('/api/auth/register')
            .set('Origin', SAME_ORIGIN)
            .send({
                firstName: 'Bot',
                lastName: 'Spammer',
                email: 'bot@spam.test',
                password: 'Strong+Password=2026',
                [HONEYPOT_FIELD_NAME]: '11-9999-0000'
            });

        assert.equal(res.status, 201);
        assert.equal(res.body.success, true);
        assert.equal(res.body.redirectUrl, '/informacoes-para-verificar-conta');
        assert.equal(res.headers['set-cookie'], undefined);
        assert.equal(createUserSpy.mock.callCount(), 0);
        assert.equal(emailSpy.mock.callCount(), 0);
    });

    it('rejects POST /api/auth/login with generic 401 when honeypot is populated (no DB lookup)', async () => {
        const app = createApp();
        const lookupSpy = mock.method(userModel, 'getUserByEmail', async () => {
            throw new Error('userModel.getUserByEmail must not be called for honeypot bots');
        });

        const res = await request(app)
            .post('/api/auth/login')
            .set('Origin', SAME_ORIGIN)
            .send({
                email: 'reader@test.local',
                password: 'Strong+Password=2026',
                [HONEYPOT_FIELD_NAME]: 'filled-by-bot'
            });

        assert.equal(res.status, 401);
        assert.equal(res.body.success, false);
        assert.equal(res.headers['set-cookie'], undefined);
        assert.equal(lookupSpy.mock.callCount(), 0);
    });

    it('silently discards POST /api/auth/forgot-password when honeypot is populated (no DB, no SMTP)', async () => {
        const app = createApp();
        const lookupSpy = mock.method(userModel, 'getUserByEmail', async () => {
            throw new Error('userModel.getUserByEmail must not be called for honeypot bots');
        });
        const emailSpy = mock.method(emailService, 'sendResetPasswordEmail', async () => {
            throw new Error('emailService must not be called for honeypot bots');
        });

        const res = await request(app)
            .post('/api/auth/forgot-password')
            .set('Origin', SAME_ORIGIN)
            .send({
                email: 'reader@test.local',
                [HONEYPOT_FIELD_NAME]: 'bot-value'
            });

        assert.equal(res.status, 200);
        assert.equal(res.body.success, true);
        assert.equal(lookupSpy.mock.callCount(), 0);
        assert.equal(emailSpy.mock.callCount(), 0);
    });

    it('silently discards POST /api/contact when honeypot is populated, and allows empty honeypot normally', async () => {
        const app = createApp();
        const sentEmails = [];
        emailService.setTransporter({
            sendMail: async (mail) => {
                sentEmails.push(mail);
            }
        });

        const botRes = await request(app)
            .post('/api/contact')
            .set('Origin', SAME_ORIGIN)
            .send({
                name: 'Spam Bot',
                email: 'spam@bot.test',
                subject: 'Contato profissional',
                message: 'Buy crypto now!',
                [HONEYPOT_FIELD_NAME]: 'http://evil.tld'
            });

        assert.equal(botRes.status, 200);
        assert.equal(botRes.body.success, true);
        assert.equal(sentEmails.length, 0);

        const humanRes = await request(app)
            .post('/api/contact')
            .set('Origin', SAME_ORIGIN)
            .send({
                name: 'Ana Leitora',
                email: 'ana@test.local',
                subject: 'Contato profissional',
                message: 'Mensagem legítima de teste.',
                [HONEYPOT_FIELD_NAME]: ''
            });

        assert.equal(humanRes.status, 200);
        assert.equal(humanRes.body.success, true);
        assert.equal(sentEmails.length, 1);
    });
});
