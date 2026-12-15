/* ************************************************************************** */
/*                   OUTCOME TRANSLATOR UNIT TESTS                            */
/* ************************************************************************** */
/* Verifies static and dynamic outcome mapping, optional forensic block/audit */
/* logging, response headers (Retry-After), and non-matching happy-path pass. */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { respondFromOutcome } = require('../../src/utils/outcomeTranslator');

function createMockRes() {
    const headers = {};
    const state = { statusCode: null, body: null, headers };
    return {
        state,
        setHeader(name, value) {
            headers[name] = value;
        },
        status(code) {
            state.statusCode = code;
            return this;
        },
        json(payload) {
            state.body = payload;
            return this;
        }
    };
}

describe('outcomeTranslator.js — Domain Outcome to HTTP Translation', () => {
    it('returns false without touching res when result.status is unmapped (happy path)', () => {
        const res = createMockRes();
        const handled = respondFromOutcome(
            {},
            res,
            { status: 'updated', data: { id: 1 } },
            {
                not_found: {
                    httpStatus: 404,
                    payload: { messageEn: 'Not found.', messagePt: 'Não encontrado.' }
                }
            }
        );

        assert.equal(handled, false);
        assert.equal(res.state.statusCode, null);
        assert.equal(res.state.body, null);
    });

    it('emits standardized error JSON for static mapped outcomes', () => {
        const res = createMockRes();
        const handled = respondFromOutcome(
            {},
            res,
            { status: 'email_in_use' },
            {
                email_in_use: {
                    httpStatus: 409,
                    payload: {
                        messageEn: 'Email already in use.',
                        messagePt: 'Este e-mail já está em uso.'
                    }
                }
            }
        );

        assert.equal(handled, true);
        assert.equal(res.state.statusCode, 409);
        assert.deepEqual(res.state.body, {
            success: false,
            messageEn: 'Email already in use.',
            messagePt: 'Este e-mail já está em uso.'
        });
    });

    it('supports dynamic resolver functions with headers (Retry-After) and block/audit metadata', () => {
        const res = createMockRes();
        const req = { method: 'POST', originalUrl: '/api/articles/a/b/comments', ip: '127.0.0.1' };
        const handled = respondFromOutcome(
            req,
            res,
            { status: 'cooldown', remainingSeconds: 95, articleId: 12 },
            {
                cooldown: (r) => ({
                    httpStatus: 429,
                    headers: { 'Retry-After': String(r.remainingSeconds) },
                    block: {
                        event: 'COMMENTS_BLOCK_COOLDOWN',
                        message: `Cooldown active (${r.remainingSeconds}s)`
                    },
                    payload: {
                        code: 'COMMENT_COOLDOWN',
                        remainingSeconds: r.remainingSeconds,
                        messageEn: 'Please wait.',
                        messagePt: 'Aguarde.'
                    }
                })
            }
        );

        assert.equal(handled, true);
        assert.equal(res.state.statusCode, 429);
        assert.equal(res.state.headers['Retry-After'], '95');
        assert.equal(res.state.body.code, 'COMMENT_COOLDOWN');
        assert.equal(res.state.body.remainingSeconds, 95);
    });

    it('safely ignores null/undefined results and inherited Object.prototype keys', () => {
        const res = createMockRes();
        assert.equal(respondFromOutcome({}, res, null, {}), false);
        assert.equal(respondFromOutcome({}, res, { status: 'toString' }, {}), false);
        assert.equal(res.state.statusCode, null);
    });
});
