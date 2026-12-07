/******************************************************************************
 * @fileoverview Structured Application & Security Audit Logger (OWASP A09)
 *
 * Centralizes server logging with:
 * - POSIX stream separation (`stderr` for ERROR/BLOCK/WARN; `stdout` for AUDIT/INFO)
 * - Dual output formats (`json` for production SIEM/log shippers, `pretty` for local dev)
 * - Full CWE-117 Log Injection neutralization (ANSI escape sequences & control chars)
 * - Automatic sensitive-key redaction (`password`, `token`, `secret`, `cookie`, etc.)
 * - Structured `Error` preservation (`name`, `message`, `code`, `sqlState`, `stack`)
 * - Request forensic context extraction (`requestId`, `ip`, `method`, `path`, `userAgent`, `userId`)
 *****************************************************************************/

const path = require('path');
const env = require('../config/env');

/** Numeric threshold map for `LOG_LEVEL` filtering (lower = higher severity). */
const LOG_LEVEL_WEIGHT = Object.freeze({
    error: 0,
    warn: 1,
    info: 2,
    debug: 3
});

/** Lowercase key substrings that must always be redacted in log metadata. */
const SENSITIVE_KEY_PATTERNS = Object.freeze([
    'password',
    'passwd',
    'pass',
    'pwd',
    'token',
    'jwt',
    'secret',
    'authorization',
    'cookie',
    'apikey',
    'api_key'
]);

/**
 * Strips ANSI escape sequences and ASCII control characters (`0x00`–`0x1F`, `0x7F`)
 * to prevent Log Injection and terminal spoofing (CWE-117) without regex backtracking.
 *
 * @param {unknown} value - Untrusted input value to sanitize.
 * @returns {string} Sanitized single-line string safe for log emission.
 */
function sanitizeForLog(value) {
    if (typeof value !== 'string') {
        return String(value ?? '');
    }

    let output = '';
    let i = 0;

    while (i < value.length) {
        const code = value.charCodeAt(i);

        // Strip ANSI CSI escape sequences: ESC '[' ... final byte (0x40-0x7E)
        if (code === 0x1b && value.charCodeAt(i + 1) === 0x5b) {
            i += 2;
            while (i < value.length) {
                const seqCode = value.charCodeAt(i);
                i += 1;
                if (seqCode >= 0x40 && seqCode <= 0x7e) {
                    break;
                }
            }
            continue;
        }

        // Replace CR, LF, and TAB with a single space; drop other ASCII control chars
        if (code === 0x0d || code === 0x0a || code === 0x09) {
            output += ' ';
        } else if (code >= 0x20 && code !== 0x7f) {
            output += value[i];
        }

        i += 1;
    }

    return output;
}

/**
 * Checks whether a metadata key name matches a sensitive field pattern.
 *
 * @param {string} key - Property name to inspect.
 * @returns {boolean} True when the property value must be redacted.
 */
function isSensitiveKey(key) {
    const normalized = String(key).toLowerCase();
    return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

/**
 * Recursively sanitizes and redacts arbitrary metadata objects while protecting
 * against circular references and deep nesting.
 *
 * @param {unknown} value - Metadata value to sanitize.
 * @param {number} [depth=0] - Current recursion depth.
 * @param {WeakSet<object>} [seen=new WeakSet()] - Visited object references.
 * @returns {unknown} Redacted and log-safe representation.
 */
function redactAndSanitizeMeta(value, depth = 0, seen = new WeakSet()) {
    if (value === null || value === undefined) {
        return value;
    }
    if (typeof value === 'string') {
        return sanitizeForLog(value);
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }
    if (depth >= 4) {
        return '[TRUNCATED]';
    }
    if (Array.isArray(value)) {
        return value.slice(0, 20).map((item) => redactAndSanitizeMeta(item, depth + 1, seen));
    }
    if (typeof value === 'object') {
        if (seen.has(value)) {
            return '[CIRCULAR]';
        }
        seen.add(value);

        const safeObj = {};
        for (const [key, val] of Object.entries(value)) {
            if (isSensitiveKey(key)) {
                safeObj[key] = '[REDACTED]';
            } else {
                safeObj[key] = redactAndSanitizeMeta(val, depth + 1, seen);
            }
        }
        return safeObj;
    }
    return sanitizeForLog(String(value));
}

/**
 * Serializes an `Error` instance (or unknown thrown value) into a structured,
 * sanitized payload preserving diagnostic fields (`code`, `sqlState`, `stack`).
 *
 * @param {unknown} error - Thrown error or diagnostic message.
 * @returns {object} Structured error object safe for JSON or pretty output.
 */
function serializeError(error) {
    if (error instanceof Error) {
        const serialized = {
            name: sanitizeForLog(error.name || 'Error'),
            message: sanitizeForLog(error.message || 'Unknown error')
        };

        if (error.code !== undefined) {
            serialized.code = sanitizeForLog(String(error.code));
        }
        if (error.errno !== undefined) {
            serialized.errno = error.errno;
        }
        if (error.sqlState !== undefined) {
            serialized.sqlState = sanitizeForLog(String(error.sqlState));
        }
        if (typeof error.stack === 'string') {
            serialized.stack = error.stack
                .split('\n')
                .map((line) => sanitizeForLog(line).trim())
                .filter(Boolean);
        }
        return serialized;
    }

    return {
        name: 'Error',
        message: sanitizeForLog(error)
    };
}

/**
 * Detects whether a given object looks like an Express `req` instance.
 *
 * @param {unknown} candidate - Candidate context argument.
 * @returns {boolean} True when candidate resembles an HTTP request object.
 */
function isExpressRequest(candidate) {
    return Boolean(
        candidate &&
        typeof candidate === 'object' &&
        typeof candidate.method === 'string' &&
        (typeof candidate.originalUrl === 'string' || typeof candidate.url === 'string')
    );
}

/**
 * Extracts forensic HTTP and correlation metadata from an optional `context`
 * parameter (either an Express `req` directly or a `{ req, requestId, ... }` object).
 *
 * @param {object} [context] - Express request or custom metadata object.
 * @returns {{ requestId?: string, http?: object, userId?: number | string, meta?: object }}
 */
function extractForensicContext(context) {
    if (!context || typeof context !== 'object') {
        return {};
    }

    const req = isExpressRequest(context)
        ? context
        : isExpressRequest(context.req)
          ? context.req
          : null;

    const result = {};

    const requestId = req?.id || context.requestId;
    if (requestId) {
        result.requestId = sanitizeForLog(String(requestId));
    }

    if (req) {
        const userAgent =
            typeof req.get === 'function' ? req.get('user-agent') : req.headers?.['user-agent'];

        result.http = {
            method: sanitizeForLog(req.method),
            path: sanitizeForLog(req.originalUrl || req.url || ''),
            ip: sanitizeForLog(req.ip || 'N/A'),
            userAgent: sanitizeForLog(userAgent || 'N/A')
        };
    }

    const userId =
        context.userId !== undefined ? context.userId : req?.res?.locals?.currentUser?.id;
    if (userId !== undefined && userId !== null) {
        result.userId = userId;
    }

    // Extract remaining custom metadata keys (excluding raw req/res references)
    if (!isExpressRequest(context)) {
        const extraMeta = {};
        for (const [key, val] of Object.entries(context)) {
            if (key === 'req' || key === 'res' || key === 'requestId' || key === 'userId') {
                continue;
            }
            extraMeta[key] = val;
        }
        if (Object.keys(extraMeta).length > 0) {
            result.meta = redactAndSanitizeMeta(extraMeta);
        }
    }

    return result;
}

/**
 * Safely extracts caller file, function, and line number from a native V8 stack
 * trace for `pretty` development logs. Never throws even on shallow/anonymous frames.
 *
 * @returns {{ moduleName: string, functionName: string, lineNumber: string }}
 */
function getCallerInfoSafe() {
    const fallback = { moduleName: 'unknown', functionName: 'anonymous', lineNumber: '?' };

    try {
        const stackLines = (new Error().stack || '').split('\n').slice(1);
        const currentFile = __filename;

        // Locate the first stack frame outside this logger file
        const callerLine = stackLines.find(
            (line) => !line.includes(currentFile) && !line.includes('node:internal')
        );
        if (!callerLine) {
            return fallback;
        }

        const trimmed = callerLine.trim();
        const withFnMatch = trimmed.match(/^at\s+([^\s(]+)\s+\((.+):(\d+):\d+\)$/);
        const anonMatch = trimmed.match(/^at\s+(.+):(\d+):\d+$/);

        if (withFnMatch) {
            const rawFn = withFnMatch[1];
            const filePath = withFnMatch[2];
            const lineNumber = withFnMatch[3];
            return {
                moduleName: path.basename(filePath, path.extname(filePath)) || 'unknown',
                functionName: rawFn.split('.').at(-1) || 'anonymous',
                lineNumber
            };
        }

        if (anonMatch) {
            const filePath = anonMatch[1];
            const lineNumber = anonMatch[2];
            return {
                moduleName: path.basename(filePath, path.extname(filePath)) || 'unknown',
                functionName: 'anonymous',
                lineNumber
            };
        }

        return fallback;
    } catch {
        return fallback;
    }
}

/**
 * Determines whether a log entry should be emitted under the active `LOG_LEVEL`.
 * Security audit and rate-limit block events are always emitted regardless of level.
 *
 * @param {'error' | 'warn' | 'info' | 'debug'} level - Entry verbosity level.
 * @param {boolean} [alwaysEmit=false] - Bypass level filter for mandatory audit/block logs.
 * @returns {boolean} True if entry should be written.
 */
function shouldEmit(level, alwaysEmit = false) {
    if (alwaysEmit) {
        return true;
    }
    const configuredWeight = LOG_LEVEL_WEIGHT[env.log.level] ?? LOG_LEVEL_WEIGHT.info;
    const entryWeight = LOG_LEVEL_WEIGHT[level] ?? LOG_LEVEL_WEIGHT.info;
    return entryWeight <= configuredWeight;
}

/**
 * Core log dispatcher supporting both structured JSON (`production`) and
 * human-readable pretty output (`development`).
 *
 * @param {object} params - Log entry configuration.
 * @param {string} params.event - Official event tag (`{DOMAIN}_{LEVEL}_{EVENT}`).
 * @param {'ERROR' | 'BLOCK' | 'WARN' | 'AUDIT' | 'INFO'} params.severity - Severity label.
 * @param {'error' | 'warn' | 'info' | 'debug'} params.level - Verbosity threshold bucket.
 * @param {'stdout' | 'stderr'} params.stream - Target POSIX output stream.
 * @param {string} params.icon - Pretty-mode prefix icon.
 * @param {string} [params.message] - Sanitized descriptive message.
 * @param {object} [params.error] - Serialized error object.
 * @param {object} [params.context] - Optional Express `req` or custom metadata object.
 * @param {boolean} [params.alwaysEmit=false] - Force emission regardless of `LOG_LEVEL`.
 */
function writeLog({
    event,
    severity,
    level,
    stream,
    icon,
    message,
    error,
    context,
    alwaysEmit = false
}) {
    if (!shouldEmit(level, alwaysEmit)) {
        return;
    }

    const timestamp = new Date().toISOString();
    const safeEvent = sanitizeForLog(event || 'SYS_ERROR');
    const forensic = extractForensicContext(context);
    const output = stream === 'stderr' ? console.error : console.log;

    if (env.log.format === 'json') {
        const entry = {
            timestamp,
            severity,
            event: safeEvent,
            ...(forensic.requestId ? { requestId: forensic.requestId } : {}),
            ...(forensic.userId !== undefined ? { userId: forensic.userId } : {}),
            ...(message ? { message: sanitizeForLog(message) } : {}),
            ...(forensic.http ? { http: forensic.http } : {}),
            ...(error ? { error } : {}),
            ...(forensic.meta ? { meta: forensic.meta } : {})
        };
        output(JSON.stringify(entry));
        return;
    }

    // Pretty human-readable format for local development
    const { moduleName, functionName, lineNumber } = getCallerInfoSafe();
    const reqTag = forensic.requestId ? ` [req:${forensic.requestId}]` : '';

    output(
        `\n---------------------------------------------------------- ${severity} ----------------------------------------------------------`
    );
    output(
        `${icon} [${timestamp}]${reqTag} ${safeEvent} in ${moduleName}.${functionName}() at line ${lineNumber}.`
    );

    if (message) {
        output(`MESSAGE: ${sanitizeForLog(message)}`);
    }
    if (forensic.http) {
        output(
            `HTTP: ${forensic.http.method} ${forensic.http.path} | IP: ${forensic.http.ip}${
                forensic.userId !== undefined ? ` | UserID: ${forensic.userId}` : ''
            }`
        );
    }
    if (error) {
        const codePart = error.code ? ` (code: ${error.code})` : '';
        output(`ERROR: ${error.name}: ${error.message}${codePart}`);
        if (Array.isArray(error.stack) && error.stack.length > 0) {
            output(error.stack.join('\n'));
        }
    }
    if (forensic.meta) {
        output(`META: ${JSON.stringify(forensic.meta)}`);
    }

    output(
        `---------------------------------------------------------------------------------------------------------------------------`
    );
}

/**
 * Logs critical system/application errors to `stderr`, preserving `Error` stack
 * trace and driver error codes.
 *
 * @param {string} [event='SYS_ERROR_UNHANDLED_EXCEPTION'] - Official event identifier.
 * @param {unknown} error - Thrown `Error` instance or diagnostic message.
 * @param {object} [context] - Optional Express `req` or structured context metadata.
 */
function printConsoleError(event = 'SYS_ERROR_UNHANDLED_EXCEPTION', error, context) {
    writeLog({
        event,
        severity: 'ERROR',
        level: 'error',
        stream: 'stderr',
        icon: '❌ ',
        error: serializeError(error),
        context,
        alwaysEmit: true
    });
}

/**
 * Logs active security blocks (rate-limit or anti-bot triggers) to `stderr`.
 *
 * @param {string} event - Official `*_BLOCK_*` event identifier.
 * @param {string} message - Descriptive block message.
 * @param {object} [context] - Optional Express `req` or structured context metadata.
 */
function printRateLimitBlock(event, message, context) {
    writeLog({
        event,
        severity: 'BLOCK',
        level: 'warn',
        stream: 'stderr',
        icon: '🚨',
        message,
        context,
        alwaysEmit: true
    });
}

/**
 * Logs security warnings, failed auth attempts, and `401`/`403` events to `stderr`.
 *
 * @param {string} event - Official `*_WARN_*` event identifier.
 * @param {string} message - Descriptive warning message.
 * @param {object} [context] - Optional Express `req` or structured context metadata.
 */
function printConsoleWarning(event, message, context) {
    writeLog({
        event,
        severity: 'WARN',
        level: 'warn',
        stream: 'stderr',
        icon: '⚠️ ',
        message,
        context
    });
}

/**
 * Logs successful security-critical operations (auth, password changes, moderation)
 * to `stdout` for audit trails.
 *
 * @param {string} event - Official `*_AUDIT_*` event identifier.
 * @param {string} message - Descriptive audit message.
 * @param {object} [context] - Optional Express `req` or structured context metadata.
 */
function printSecurityAudit(event, message, context) {
    writeLog({
        event,
        severity: 'AUDIT',
        level: 'info',
        stream: 'stdout',
        icon: '🛡️ ',
        message,
        context,
        alwaysEmit: true
    });
}

/**
 * Logs operational lifecycle events (server start, graceful shutdown) to `stdout`.
 *
 * @param {string} event - Operational event identifier.
 * @param {string} message - Descriptive operational message.
 * @param {object} [context] - Optional structured metadata.
 */
function printInfo(event, message, context) {
    writeLog({
        event,
        severity: 'INFO',
        level: 'info',
        stream: 'stdout',
        icon: 'ℹ️ ',
        message,
        context
    });
}

module.exports = {
    printConsoleError,
    printRateLimitBlock,
    printConsoleWarning,
    printSecurityAudit,
    printInfo,
    sanitizeForLog
};
