/******************************************************************************
 * @fileoverview Centralized Fail-Fast Environment Configuration (12-Factor App)
 *
 * Loads `.env` once at startup, validates all required and optional environment
 * variables against a strict Zod schema, and exports an immutable typed config
 * object. Terminates the process immediately on invalid configuration without
 * leaking secret values in logs.
 *****************************************************************************/

require('dotenv').config();

const { z } = require('zod');

/**
 * Validates that a string is an HTTP or HTTPS URL without throwing.
 *
 * @param {string} value - Candidate URL string.
 * @returns {boolean} True if valid http/https URL.
 */
function isHttpUrl(value) {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * Parses a comma-separated list of CORS origins and validates that none use
 * the wildcard `*` (forbidden with `credentials: true`) and all are valid
 * HTTP(S) origins.
 *
 * @param {string} rawOrigins - Comma-separated origins string.
 * @returns {string[] | null} Normalized origin list, or null if invalid.
 */
function parseCorsOrigins(rawOrigins) {
    const parts = rawOrigins
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

    if (parts.length === 0) {
        return null;
    }

    const normalized = [];
    for (const part of parts) {
        if (part === '*' || !isHttpUrl(part)) {
            return null;
        }
        normalized.push(new URL(part).origin);
    }
    return normalized;
}

/**
 * Helper schema for optional strings that treat empty/whitespace-only env vars
 * as undefined so defaults can apply cleanly.
 */
const optionalTrimmedString = z
    .string()
    .trim()
    .transform((val) => (val === '' ? undefined : val))
    .optional();

/**
 * Raw environment variable schema validated at boot (Zero Trust / OWASP ASVS V5).
 */
const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        APP_URL: optionalTrimmedString,
        CORS_ORIGIN: optionalTrimmedString,
        TRUST_PROXY: optionalTrimmedString,

        JWT_SECRET: z.string().trim().min(1, 'JWT_SECRET is required and cannot be empty.'),

        DB_HOST: z.string().trim().min(1).default('127.0.0.1'),
        DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
        DB_USER: z.string().trim().min(1, 'DB_USER is required.'),
        DB_PASSWORD: z.string().default(''),
        DB_NAME: z.string().trim().min(1, 'DB_NAME is required.'),
        DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),

        EMAIL_HOST: optionalTrimmedString,
        EMAIL_PORT: z.coerce.number().int().min(1).max(65535).default(465),
        EMAIL_USER: optionalTrimmedString,
        EMAIL_PASS: optionalTrimmedString,
        EMAIL_FROM: optionalTrimmedString,
        CONTACT_RECIPIENT_EMAIL: optionalTrimmedString,
        ADMIN_NOTIFICATION_EMAIL: optionalTrimmedString,

        LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
        LOG_FORMAT: z.enum(['pretty', 'json']).optional(),

        COMMENT_BLOCKLIST_PATH: optionalTrimmedString,
        AVATARS_DIR: optionalTrimmedString,
        EDITORIAL_PREVIEW: optionalTrimmedString
    })
    .superRefine((data, ctx) => {
        const isProd = data.NODE_ENV === 'production';

        // Require strong JWT secret (>= 32 chars) in production
        if (isProd && data.JWT_SECRET.length < 32) {
            ctx.addIssue({
                code: 'custom',
                path: ['JWT_SECRET'],
                message: 'JWT_SECRET must be at least 32 characters in production.'
            });
        }

        // Require explicit APP_URL in production; validate format whenever provided
        if (isProd && !data.APP_URL) {
            ctx.addIssue({
                code: 'custom',
                path: ['APP_URL'],
                message: 'APP_URL is required in production.'
            });
        } else if (data.APP_URL && !isHttpUrl(data.APP_URL)) {
            ctx.addIssue({
                code: 'custom',
                path: ['APP_URL'],
                message: 'APP_URL must be a valid http:// or https:// URL.'
            });
        }

        // Validate CORS_ORIGIN if provided (no wildcard allowed)
        if (data.CORS_ORIGIN && !parseCorsOrigins(data.CORS_ORIGIN)) {
            ctx.addIssue({
                code: 'custom',
                path: ['CORS_ORIGIN'],
                message: 'CORS_ORIGIN must contain valid http(s) origins and never "*".'
            });
        }

        // Require SMTP credentials in production
        if (isProd) {
            for (const key of ['EMAIL_HOST', 'EMAIL_USER', 'EMAIL_PASS']) {
                if (!data[key]) {
                    ctx.addIssue({
                        code: 'custom',
                        path: [key],
                        message: `${key} is required in production.`
                    });
                }
            }
        }
    });

/**
 * Validates `process.env` and builds the frozen application config object.
 * Fails fast with `CONFIG_ERROR_MISSING_ENV` without logging secret values.
 *
 * @param {NodeJS.ProcessEnv} [rawEnv=process.env] - Environment source.
 * @returns {Readonly<object>} Validated, immutable application configuration.
 */
function loadEnvConfig(rawEnv = process.env) {
    const parsed = envSchema.safeParse(rawEnv);

    if (!parsed.success) {
        const invalidFields = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
            .join(' | ');

        console.error(
            `[${new Date().toISOString()}] CONFIG_ERROR_MISSING_ENV Invalid environment configuration: ${invalidFields}`
        );
        process.exit(1);
    }

    const data = parsed.data;
    const isProduction = data.NODE_ENV === 'production';
    const appUrl = (data.APP_URL || `http://localhost:${data.PORT}`).replace(/\/+$/, '');
    const appOrigin = new URL(appUrl).origin;
    const corsOrigins = data.CORS_ORIGIN ? parseCorsOrigins(data.CORS_ORIGIN) : [appOrigin];

    const trustProxy =
        data.TRUST_PROXY !== undefined
            ? data.TRUST_PROXY === 'true' || data.TRUST_PROXY === '1'
            : isProduction;

    const editorialPreview =
        data.NODE_ENV === 'development' &&
        (data.EDITORIAL_PREVIEW === 'true' || data.EDITORIAL_PREVIEW === '1');

    return Object.freeze({
        nodeEnv: data.NODE_ENV,
        isProduction,
        editorialPreview,
        port: data.PORT,
        appUrl,
        appOrigin,
        corsOrigins: Object.freeze(corsOrigins),
        trustProxy,
        jwtSecret: data.JWT_SECRET,
        db: Object.freeze({
            host: data.DB_HOST,
            port: data.DB_PORT,
            user: data.DB_USER,
            password: data.DB_PASSWORD,
            name: data.DB_NAME,
            connectionLimit: data.DB_CONNECTION_LIMIT
        }),
        email: Object.freeze({
            host: data.EMAIL_HOST || '',
            port: data.EMAIL_PORT,
            user: data.EMAIL_USER || '',
            pass: data.EMAIL_PASS || '',
            from: data.EMAIL_FROM || data.EMAIL_USER || '',
            contactRecipient: data.CONTACT_RECIPIENT_EMAIL || data.EMAIL_USER || '',
            adminNotification:
                data.ADMIN_NOTIFICATION_EMAIL ||
                data.CONTACT_RECIPIENT_EMAIL ||
                data.EMAIL_USER ||
                ''
        }),
        log: Object.freeze({
            level: data.LOG_LEVEL,
            format: data.LOG_FORMAT || (isProduction ? 'json' : 'pretty')
        }),
        comments: Object.freeze({
            blocklistPath: data.COMMENT_BLOCKLIST_PATH || 'config/comment-blocklist.txt'
        }),
        storage: Object.freeze({
            avatarsDir: data.AVATARS_DIR || 'storage/avatars'
        })
    });
}

const env = loadEnvConfig();

module.exports = env;
