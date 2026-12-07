/******************************************************************************
 * @fileoverview Unit Tests for Structured Logger (`src/utils/logger.js`)
 *
 * Verifies CWE-117 Log Injection neutralization (ANSI + control characters),
 * POSIX stream separation (`stdout` vs. `stderr`), `Error` stack/code
 * serialization, forensic request extraction, and recursive secret redaction.
 *****************************************************************************/

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
    printConsoleError,
    printRateLimitBlock,
    printSecurityAudit,
    sanitizeForLog
} = require('../../src/utils/logger');

describe('logger.js — Structured Logging, CWE-117 & Secret Redaction', () => {
    let originalConsoleLog;
    let originalConsoleError;
    let stdoutEntries;
    let stderrEntries;

    beforeEach(() => {
        originalConsoleLog = console.log;
        originalConsoleError = console.error;
        stdoutEntries = [];
        stderrEntries = [];

        console.log = (line) => stdoutEntries.push(JSON.parse(line));
        console.error = (line) => stderrEntries.push(JSON.parse(line));
    });

    afterEach(() => {
        console.log = originalConsoleLog;
        console.error = originalConsoleError;
    });

    describe('sanitizeForLog() (CWE-117)', () => {
        it('strips ANSI CSI escape sequences and neutralizes CR/LF/TAB/NULL bytes', () => {
            const attackPayload = 'user\r\nFAKE_AUDIT\t\x1b[31mRED\x1b[0m\x00tail';
            const clean = sanitizeForLog(attackPayload);

            assert.equal(clean, 'user  FAKE_AUDIT REDtail');
            assert.equal(clean.includes('\r'), false);
            assert.equal(clean.includes('\n'), false);
            assert.equal(clean.includes('\x1b'), false);
        });
    });

    describe('JSON Output, Stream Separation & Forensic Extraction (OWASP A09)', () => {
        it('writes ERROR logs to stderr preserving Error.code, sqlState, stack, and req context', () => {
            // Arrange
            const dbErr = new Error('Connection lost');
            dbErr.code = 'ECONNREFUSED';
            dbErr.sqlState = '08S01';

            const fakeReq = {
                id: 'req-uuid-001',
                method: 'POST',
                originalUrl: '/api/auth/login',
                ip: '127.0.0.1',
                get: (header) => (header === 'user-agent' ? 'NodeTest/1.0' : undefined),
                res: { locals: { currentUser: { id: 99 } } }
            };

            // Act
            printConsoleError('DB_ERROR_CONNECTION_OR_QUERY', dbErr, fakeReq);

            // Assert
            assert.equal(stderrEntries.length, 1);
            assert.equal(stdoutEntries.length, 0);

            const entry = stderrEntries[0];
            assert.equal(entry.severity, 'ERROR');
            assert.equal(entry.event, 'DB_ERROR_CONNECTION_OR_QUERY');
            assert.equal(entry.requestId, 'req-uuid-001');
            assert.equal(entry.userId, 99);
            assert.equal(entry.http.method, 'POST');
            assert.equal(entry.http.path, '/api/auth/login');
            assert.equal(entry.error.code, 'ECONNREFUSED');
            assert.equal(entry.error.sqlState, '08S01');
            assert.ok(Array.isArray(entry.error.stack) && entry.error.stack.length > 0);
        });

        it('writes AUDIT logs to stdout and BLOCK logs to stderr', () => {
            printSecurityAudit('AUTH_AUDIT_LOGIN_SUCCESS', 'User logged in');
            printRateLimitBlock('AUTH_BLOCK_LOGIN', 'Rate limit exceeded');

            assert.equal(stdoutEntries.length, 1);
            assert.equal(stdoutEntries[0].severity, 'AUDIT');
            assert.equal(stderrEntries.length, 1);
            assert.equal(stderrEntries[0].severity, 'BLOCK');
        });

        it('recursively redacts sensitive metadata keys and handles circular objects safely', () => {
            const circular = { safeField: 'visible', password: 'plain-password' };
            circular.self = circular;

            printRateLimitBlock('AUTH_BLOCK_LOGIN', 'Blocked\r\nattempt', {
                authToken: 'jwt-value',
                nested: {
                    resetToken: 'reset-value',
                    apiKey: 'secret-key',
                    normalKey: 'ok'
                },
                circular
            });

            assert.equal(stderrEntries.length, 1);
            const meta = stderrEntries[0].meta;
            assert.equal(meta.authToken, '[REDACTED]');
            assert.equal(meta.nested.resetToken, '[REDACTED]');
            assert.equal(meta.nested.apiKey, '[REDACTED]');
            assert.equal(meta.nested.normalKey, 'ok');
            assert.equal(meta.circular.password, '[REDACTED]');
            assert.equal(meta.circular.safeField, 'visible');
            assert.equal(meta.circular.self, '[CIRCULAR]');
        });
    });
});
