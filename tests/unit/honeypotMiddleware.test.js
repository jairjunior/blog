/******************************************************************************
 * @fileoverview Unit Tests for `src/middlewares/honeypotMiddleware.js`
 *
 * Validates `isHoneypotTriggered()` (clean empty/whitespace inputs vs. filled
 * strings and non-string type confusion) and `createHoneypotGuard()` (pass-through
 * vs. silent rejection with catalogued security warning logs).
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const logger = require('../../src/utils/logger');
const {
    HONEYPOT_FIELD_NAME,
    isHoneypotTriggered,
    createHoneypotGuard
} = require('../../src/middlewares/honeypotMiddleware');

describe('honeypotMiddleware.js — Anti-Bot Trap Validation', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    describe('isHoneypotTriggered()', () => {
        it('returns false when body is missing, empty, or honeypot field is blank/whitespace', () => {
            assert.equal(isHoneypotTriggered(undefined), false);
            assert.equal(isHoneypotTriggered(null), false);
            assert.equal(isHoneypotTriggered({}), false);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: undefined }), false);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: null }), false);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: '' }), false);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: '   \t\n ' }), false);
        });

        it('returns true when honeypot field contains non-empty text or unexpected non-string types', () => {
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: 'spam-bot' }), true);
            assert.equal(
                isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: '  http://spam.tld  ' }),
                true
            );
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: ['bot'] }), true);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: 12345 }), true);
            assert.equal(isHoneypotTriggered({ [HONEYPOT_FIELD_NAME]: true }), true);
        });
    });

    describe('createHoneypotGuard()', () => {
        it('calls next() without writing a response when honeypot field is empty', () => {
            const guard = createHoneypotGuard({
                eventName: 'AUTH_WARN_ANTIBOT_TRIGGERED',
                status: 200,
                body: { success: true }
            });

            let nextCalled = false;
            let statusCalled = false;
            const req = { body: { [HONEYPOT_FIELD_NAME]: '' }, originalUrl: '/api/auth/login' };
            const res = {
                status() {
                    statusCalled = true;
                    return this;
                },
                json() {
                    return this;
                }
            };

            guard(req, res, () => {
                nextCalled = true;
            });

            assert.equal(nextCalled, true);
            assert.equal(statusCalled, false);
        });

        it('blocks the request, emits warning log, and returns configured status/body when triggered', () => {
            const warnSpy = mock.method(logger, 'printConsoleWarning', () => {});

            const expectedBody = { success: true, messageEn: 'Silent discard.' };
            const guard = createHoneypotGuard({
                eventName: 'CONTACT_WARN_ANTIBOT_TRIGGERED',
                status: 200,
                body: expectedBody
            });

            let nextCalled = false;
            let capturedStatus = null;
            let capturedJson = null;

            const req = {
                body: { [HONEYPOT_FIELD_NAME]: '555-BOT-FAX' },
                originalUrl: '/api/contact',
                method: 'POST',
                ip: '127.0.0.1',
                id: 'req-hp-1',
                get: () => 'BotAgent/1.0'
            };
            const res = {
                status(code) {
                    capturedStatus = code;
                    return this;
                },
                json(payload) {
                    capturedJson = payload;
                    return this;
                }
            };

            guard(req, res, () => {
                nextCalled = true;
            });

            assert.equal(nextCalled, false);
            assert.equal(capturedStatus, 200);
            assert.deepEqual(capturedJson, expectedBody);
            assert.equal(warnSpy.mock.callCount(), 1);
            assert.equal(warnSpy.mock.calls[0].arguments[0], 'CONTACT_WARN_ANTIBOT_TRIGGERED');
            assert.equal(warnSpy.mock.calls[0].arguments[2], req);
        });
    });
});
