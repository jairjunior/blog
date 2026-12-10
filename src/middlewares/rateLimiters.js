/******************************************************************************
 * @fileoverview Centralized Rate Limiting Factory & Route Limiters
 *
 * Consolidates `express-rate-limit` configuration to mitigate brute force,
 * password spraying, SMTP flooding, and spam (CWE-307 / CWE-799 / CWE-20):
 * - Normalizes IPv6 addresses to `/56` prefixes via `ipKeyGenerator`
 * - Safely extracts optional email keys without crashing on missing/non-string bodies
 * - Emits structured `*_BLOCK_*` logs with LGPD-masked emails and accurate `Retry-After`
 * - Uses in-memory store for single-instance deployment; accepts a shared `store`
 *   (e.g. Redis via `REDIS_URL`) when scaling horizontally
 *****************************************************************************/

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { printRateLimitBlock } = require('../utils/logger');
const { maskEmail } = require('../utils/validators');

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Safely extracts and normalizes an email string from `req.body`, returning an
 * empty string if `req.body` is absent or `email` is not a string (CWE-20).
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {string} Trimmed lowercase email or empty string.
 */
function getSafeEmailFromBody(req) {
    return typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
}

/**
 * Returns an IPv6-safe normalized client IP key (`/56` subnet masking).
 *
 * @param {import('express').Request} req - Express request object.
 * @returns {string} Normalized IP key string.
 */
function getClientIpKey(req) {
    const rawIp = typeof req.ip === 'string' && req.ip ? req.ip : '127.0.0.1';
    return ipKeyGenerator(rawIp, 56);
}

/**
 * Creates a standardized Express rate-limiter middleware with forensic logging
 * and accurate `Retry-After` calculation.
 *
 * @param {object} config - Limiter configuration.
 * @param {number} config.windowMs - Time window in milliseconds.
 * @param {number} config.limit - Maximum allowed requests per key in the window.
 * @param {string} config.event - Official `*_BLOCK_*` event tag (`docs/architecture/logger-events.md`).
 * @param {boolean} [config.keyByEmail=false] - Combine normalized client IP with body email.
 * @param {boolean} [config.skipSuccessfulRequests=false] - Count only status >= 400 responses.
 * @param {object} config.message - JSON response payload sent on HTTP 429.
 * @param {object} [config.store] - Optional external store (e.g. RedisStore for multi-instance).
 * @returns {import('express').RequestHandler} Configured `express-rate-limit` middleware.
 */
function createRateLimiter({
    windowMs,
    limit,
    event,
    keyByEmail = false,
    skipSuccessfulRequests = false,
    message,
    store
}) {
    return rateLimit({
        windowMs,
        limit,
        legacyHeaders: false,
        standardHeaders: true,
        skipSuccessfulRequests,
        ...(store ? { store } : {}),
        keyGenerator: (req) => {
            const clientIp = getClientIpKey(req);
            if (!keyByEmail) {
                return clientIp;
            }
            const email = getSafeEmailFromBody(req);
            return `${clientIp}-${email}`;
        },
        handler: (req, res, _next, options) => {
            const clientIp = getClientIpKey(req);
            const rawEmail = getSafeEmailFromBody(req);
            const emailPart = rawEmail ? `, email: [${maskEmail(rawEmail)}]` : '';

            printRateLimitBlock(
                event,
                `Rate limit exceeded for IP: [${clientIp}]${emailPart}, route: [${req.originalUrl}]`,
                req
            );

            if (options.standardHeaders) {
                const resetTimeMs = req.rateLimit?.resetTime
                    ? new Date(req.rateLimit.resetTime).getTime()
                    : Date.now() + options.windowMs;
                const retryAfterSeconds = Math.max(1, Math.ceil((resetTimeMs - Date.now()) / 1000));
                res.setHeader('Retry-After', String(retryAfterSeconds));
            }

            return res.status(options.statusCode).json(options.message);
        },
        message
    });
}

/* ==========================================================================
 * Authentication Rate Limiters
 * ========================================================================== */

/** Registration: max 3 attempts per IP per hour. */
const registerLimiter = createRateLimiter({
    windowMs: HOUR_MS,
    limit: 3,
    event: 'AUTH_BLOCK_REGISTER',
    message: {
        success: false,
        messageEn:
            'You have made too many register attempts.\nPlease wait 1 hour before trying again.',
        messagePt:
            'Você realizou muitas tentativas de cadastro.\nAguarde 1 hora para tentar novamente.'
    }
});

/** Login (IP ceiling): max 20 failed attempts per IP every 10 minutes (anti-password spraying). */
const loginIpLimiter = createRateLimiter({
    windowMs: 10 * MINUTE_MS,
    limit: 20,
    event: 'AUTH_BLOCK_LOGIN',
    skipSuccessfulRequests: true,
    message: {
        success: false,
        messageEn:
            'Too many unsuccessful login attempts from this network.\nPlease wait 10 minutes before trying again.',
        messagePt:
            'Muitas tentativas de login sem sucesso a partir desta rede.\nAguarde 10 minutos para tentar novamente.'
    }
});

/** Login (IP + email): max 5 failed attempts per IP+email every 10 minutes. */
const loginLimiter = createRateLimiter({
    windowMs: 10 * MINUTE_MS,
    limit: 5,
    event: 'AUTH_BLOCK_LOGIN',
    keyByEmail: true,
    skipSuccessfulRequests: true,
    message: {
        success: false,
        messageEn:
            'You have made too many unsuccessful login attempts.\nPlease wait 10 minutes before trying again, or reset your password.',
        messagePt:
            'Você realizou muitas tentativas de login sem sucesso.\nAguarde 10 minutos para tentar novamente ou faça o reset da sua senha.'
    }
});

/** Forgot password (IP ceiling): max 10 requests per IP every 15 minutes (anti-SMTP flooding). */
const forgotPasswordIpLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 10,
    event: 'AUTH_BLOCK_FORGOT_PASSWORD',
    message: {
        success: false,
        messageEn:
            'Too many password recovery requests from this address.\nPlease wait 15 minutes before trying again.',
        messagePt:
            'Muitas solicitações de recuperação de senha a partir deste endereço.\nAguarde 15 minutos antes de tentar novamente.'
    }
});

/** Forgot password (IP + email): max 1 request per IP+email every 5 minutes. */
const forgotPasswordLimiter = createRateLimiter({
    windowMs: 5 * MINUTE_MS,
    limit: 1,
    event: 'AUTH_BLOCK_FORGOT_PASSWORD',
    keyByEmail: true,
    message: {
        success: false,
        messageEn:
            "You can only submit a password recovery request once every 5 minutes.\nDon't forget to check your spam folder.",
        messagePt:
            'Você só pode realizar uma solicitação de recuperação de senha a cada 5 minutos.\nAntes de repetir, verifique a sua caixa de entrada e também a caixa de spam (lixo eletrônico).'
    }
});

/** Password reset submission: max 3 failed attempts per IP every 10 minutes. */
const resetPasswordLimiter = createRateLimiter({
    windowMs: 10 * MINUTE_MS,
    limit: 3,
    event: 'AUTH_BLOCK_RESET_PASSWORD',
    skipSuccessfulRequests: true,
    message: {
        success: false,
        messageEn:
            'Too many requests from this address.\nPlease wait 10 minutes before trying again.',
        messagePt:
            'Muitas solicitações feitas a partir deste endereço.\nPor favor, aguarde 10 minutos antes de tentar novamente.'
    }
});

/** Resend email verification: max 3 requests per IP every 10 minutes. */
const verificationEmailLimiter = createRateLimiter({
    windowMs: 10 * MINUTE_MS,
    limit: 3,
    event: 'AUTH_BLOCK_RESEND_VERIFICATION_EMAIL',
    message: {
        success: false,
        messageEn:
            'Too many requests from this address.\nPlease wait 10 minutes before trying again.',
        messagePt:
            'Muitas solicitações feitas a partir deste endereço.\nPor favor, aguarde 10 minutos antes de tentar novamente.'
    }
});

/** Verification link endpoint (`GET /verificar-conta`): max 10 hits per IP every 15 minutes. */
const verifyAccountLinkLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 10,
    event: 'AUTH_BLOCK_VERIFY_ACCOUNT_LINK',
    message: {
        success: false,
        messageEn: 'Too many verification attempts. Please wait 15 minutes before trying again.',
        messagePt: 'Muitas tentativas de verificação. Aguarde 15 minutos antes de tentar novamente.'
    }
});

/* ==========================================================================
 * Contact & Comment Rate Limiters
 * ========================================================================== */

/**
 * Contact form (`/api/contact`): max 2 messages per IP every 15 minutes,
 * strictly enforcing `docs/product/business-rules.md` (Section 4).
 */
const contactLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 2,
    event: 'CONTACT_BLOCK_RATE_LIMIT',
    message: {
        success: false,
        messageEn:
            'You have reached the limit of 2 contact messages every 15 minutes. Please wait before sending another.',
        messagePt:
            'Você atingiu o limite de 2 mensagens de contato a cada 15 minutos. Por favor, aguarde antes de enviar novamente.'
    }
});

/**
 * Comment submission edge anti-flood guard: max 30 requests per IP every 15 minutes.
 * Intentionally higher than per-article domain cooldown/caps so legitimate users
 * across multiple articles or shared networks hit domain rules first.
 */
const commentLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 30,
    event: 'COMMENTS_BLOCK_RATE_LIMIT',
    message: {
        success: false,
        messageEn: 'Too many comment submissions from this address. Please wait a few minutes.',
        messagePt: 'Muitos envios de comentários a partir deste endereço. Aguarde alguns minutos.'
    }
});

/**
 * Article engagement (reactions & bookmarks) anti-flood guard: max 60 requests
 * per IP every 15 minutes.
 */
const articleEngagementLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 60,
    event: 'ARTICLES_BLOCK_ENGAGEMENT_RATE_LIMIT',
    message: {
        success: false,
        messageEn: 'Too many interaction requests. Please wait a moment before trying again.',
        messagePt:
            'Muitas interações em pouco tempo. Aguarde um instante antes de tentar novamente.'
    }
});

/**
 * Reader account profile and avatar mutations: max 20 requests per IP every 15 minutes.
 */
const accountMutationLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 20,
    event: 'ACCOUNT_BLOCK_RATE_LIMIT',
    message: {
        success: false,
        messageEn: 'Too many account update attempts. Please wait a few minutes.',
        messagePt: 'Muitas alterações de conta em pouco tempo. Aguarde alguns minutos.'
    }
});

/**
 * Sensitive account security actions (password change & account deletion):
 * max 5 failed attempts per IP every 15 minutes (mitigates currentPassword brute force).
 */
const accountSecurityLimiter = createRateLimiter({
    windowMs: 15 * MINUTE_MS,
    limit: 5,
    skipSuccessfulRequests: true,
    event: 'ACCOUNT_BLOCK_SECURITY_RATE_LIMIT',
    message: {
        success: false,
        messageEn:
            'Too many failed security verification attempts. Please wait 15 minutes before trying again.',
        messagePt:
            'Muitas tentativas incorretas de confirmação de segurança. Aguarde 15 minutos antes de tentar novamente.'
    }
});

module.exports = {
    createRateLimiter,
    getSafeEmailFromBody,
    registerLimiter,
    loginIpLimiter,
    loginLimiter,
    forgotPasswordIpLimiter,
    forgotPasswordLimiter,
    resetPasswordLimiter,
    verificationEmailLimiter,
    verifyAccountLinkLimiter,
    contactLimiter,
    commentLimiter,
    articleEngagementLimiter,
    accountMutationLimiter,
    accountSecurityLimiter
};
