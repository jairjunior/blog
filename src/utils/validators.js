/******************************************************************************
 * @fileoverview Centralized Zero-Trust Input Validators & Zod Schemas
 *
 * Implements schema-based allowlist validation aligned with OWASP Input
 * Validation Cheat Sheet and OWASP ASVS (Section V5):
 * - Enforces runtime types and string trimming/normalization (anti-Type Confusion, CWE-20)
 * - Strips undeclared properties automatically (anti-Mass Assignment, CWE-915)
 * - Enforces server-side maximum lengths and bcrypt's 72-byte ceiling (CWE-400)
 * - Provides ReDoS-safe helpers for passwords, internal redirects (CWE-601),
 *   and LGPD-friendly email masking for audit logs
 *****************************************************************************/

const { z } = require('zod');
const { REACTION_TYPES } = require('../models/articleEngagementModel');

/**
 * Centralized server-side input limits aligned with frontend `maxlength`
 * constraints and cryptographic boundaries (e.g. bcrypt 72-byte limit).
 */
const INPUT_LIMITS = Object.freeze({
    EMAIL_MAX: 254,
    NAME_MIN: 2,
    NAME_MAX: 100,
    PASSWORD_MIN: 8,
    PASSWORD_MAX_BYTES: 72,
    SUBJECT_MIN: 3,
    SUBJECT_MAX: 150,
    CONTACT_MESSAGE_MIN: 10,
    CONTACT_MESSAGE_MAX: 3000,
    COMMENT_MIN: 1,
    COMMENT_MAX: 2000,
    SLUG_MAX: 160,
    REDIRECT_MAX: 2048,
    TOKEN_MAX: 1024
});

/** Linear-time email pattern matching frontend validation (`public/js/core/validators.js`). */
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/** Strict URL slug pattern (lowercase ASCII letters, digits, single hyphens). */
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Checks whether a string contains any ASCII control character (`0x00`–`0x1F` or `0x7F`).
 * Uses a linear char-code loop to avoid regex control-character lint violations and ReDoS.
 *
 * @param {string} value - String to inspect.
 * @returns {boolean} True when at least one control character is present.
 */
function hasControlChars(value) {
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code <= 0x1f || code === 0x7f) {
            return true;
        }
    }
    return false;
}

/**
 * Validates password complexity using linear checks (ReDoS-safe, CWE-1333):
 * - At least 8 characters and at most 72 UTF-8 bytes (bcrypt ceiling)
 * - No ASCII control characters
 * - At least 1 lowercase letter, 1 uppercase letter, 1 digit, and 1 symbol
 *
 * @param {unknown} password - Candidate raw password value.
 * @returns {boolean} True when password satisfies all strength and safety criteria.
 */
function isStrongPassword(password) {
    if (typeof password !== 'string') {
        return false;
    }
    if (password.length < INPUT_LIMITS.PASSWORD_MIN) {
        return false;
    }
    if (Buffer.byteLength(password, 'utf8') > INPUT_LIMITS.PASSWORD_MAX_BYTES) {
        return false;
    }
    if (hasControlChars(password)) {
        return false;
    }

    return (
        /[a-z]/.test(password) &&
        /[A-Z]/.test(password) &&
        /\d/.test(password) &&
        /[^A-Za-z0-9\s]/.test(password)
    );
}

/**
 * Validates that a redirect target is a safe relative internal path, blocking
 * external origins, protocol-relative URLs (`//`), backslashes (`\`), and
 * control characters (CWE-601 / Open Redirect).
 *
 * @param {unknown} url - Candidate redirect destination.
 * @returns {boolean} True only for safe relative internal paths.
 */
function isSafeInternalRedirect(url) {
    if (typeof url !== 'string' || url.length === 0 || url.length > INPUT_LIMITS.REDIRECT_MAX) {
        return false;
    }
    if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\')) {
        return false;
    }
    return !hasControlChars(url);
}

/**
 * Returns `url` if it is a safe internal redirect path; otherwise returns `fallback`.
 *
 * @param {unknown} url - Candidate redirect target.
 * @param {string} [fallback='/'] - Safe default path.
 * @returns {string} Guaranteed safe internal redirect path.
 */
function getSafeRedirectTarget(url, fallback = '/') {
    return isSafeInternalRedirect(url) ? url : fallback;
}

/**
 * Partially masks an email address for forensic logs to minimize PII exposure (LGPD).
 * Example: `"jair.junior@outofbounds.com.br"` -> `"ja***@outofbounds.com.br"`.
 *
 * @param {unknown} email - Email address to mask.
 * @returns {string} Masked email or `"[unknown-email]"` if invalid.
 */
function maskEmail(email) {
    if (typeof email !== 'string') {
        return '[unknown-email]';
    }
    const trimmed = email.trim().toLowerCase();
    const atIndex = trimmed.indexOf('@');
    if (atIndex <= 0 || atIndex === trimmed.length - 1) {
        return '[unknown-email]';
    }

    const localPart = trimmed.slice(0, atIndex);
    const domainPart = trimmed.slice(atIndex + 1);
    const visiblePrefix = localPart.length > 2 ? localPart.slice(0, 2) : '';
    return `${visiblePrefix}***@${domainPart}`;
}

/* ==========================================================================
 * Reusable Primitive Schemas
 * ========================================================================== */

const emailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Invalid email format.')
    .max(INPUT_LIMITS.EMAIL_MAX, 'Email exceeds maximum length.')
    .regex(EMAIL_REGEX, 'Invalid email format.');

const strongPasswordSchema = z
    .string()
    .min(INPUT_LIMITS.PASSWORD_MIN, 'Password does not meet minimum length.')
    .refine(
        (pwd) => Buffer.byteLength(pwd, 'utf8') <= INPUT_LIMITS.PASSWORD_MAX_BYTES,
        'Password exceeds maximum allowed length.'
    )
    .refine(isStrongPassword, 'Password does not meet complexity requirements.');

const loginPasswordSchema = z
    .string()
    .min(1, 'Password is required.')
    .refine(
        (pwd) => Buffer.byteLength(pwd, 'utf8') <= INPUT_LIMITS.PASSWORD_MAX_BYTES,
        'Password exceeds maximum allowed length.'
    );

const personNameSchema = z
    .string()
    .trim()
    .min(INPUT_LIMITS.NAME_MIN, 'Name is too short.')
    .max(INPUT_LIMITS.NAME_MAX, 'Name exceeds maximum length.')
    .refine((val) => !hasControlChars(val), 'Name contains invalid characters.');

const slugSchema = z
    .string()
    .trim()
    .min(1)
    .max(INPUT_LIMITS.SLUG_MAX)
    .regex(SLUG_REGEX, 'Invalid slug format.');

/**
 * Strictly parses a positive integer ID from route params or numeric input,
 * rejecting partial parses such as `"1abc"`, floats, zero, or negative numbers.
 */
const positiveIntIdSchema = z.union([
    z.number().int().positive(),
    z
        .string()
        .trim()
        .regex(/^[1-9]\d{0,14}$/, 'ID must be a positive integer.')
        .transform((val) => Number(val))
]);

/* ==========================================================================
 * Endpoint Payload Schemas (strip undeclared keys by default — CWE-915)
 * ========================================================================== */

const registerSchema = z.object({
    email: emailSchema,
    firstName: personNameSchema,
    lastName: personNameSchema,
    password: strongPasswordSchema
});

const loginSchema = z.object({
    email: emailSchema,
    password: loginPasswordSchema,
    redirectTo: z.string().max(INPUT_LIMITS.REDIRECT_MAX).optional()
});

const forgotPasswordSchema = z.object({
    email: emailSchema
});

const resetPasswordSchema = z.object({
    resetToken: z.string().trim().min(1).max(INPUT_LIMITS.TOKEN_MAX),
    password: strongPasswordSchema
});

const resendVerificationSchema = z.object({
    email: emailSchema
});

/**
 * Normalizes contact message line endings (`CRLF`/`CR` -> `LF`), strips
 * whitespace-only blank lines, collapses 3+ consecutive line breaks into at most
 * 2 (`\n\n`), and trims outer whitespace.
 *
 * @param {string} value - Raw contact message string.
 * @returns {string} Normalized message text.
 */
function normalizeContactMessage(value) {
    return value
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const contactSchema = z.object({
    name: personNameSchema,
    email: emailSchema,
    subject: z
        .string()
        .trim()
        .min(INPUT_LIMITS.SUBJECT_MIN, 'Subject is too short.')
        .max(INPUT_LIMITS.SUBJECT_MAX, 'Subject exceeds maximum length.')
        .refine((val) => !hasControlChars(val), 'Subject contains invalid characters.'),
    message: z
        .string()
        .transform(normalizeContactMessage)
        .pipe(
            z
                .string()
                .min(INPUT_LIMITS.CONTACT_MESSAGE_MIN, 'Message is too short.')
                .max(INPUT_LIMITS.CONTACT_MESSAGE_MAX, 'Message exceeds maximum length.')
        )
});

const commentSchema = z.object({
    commentContent: z
        .string()
        .trim()
        .min(INPUT_LIMITS.COMMENT_MIN, 'Comment cannot be empty.')
        .max(INPUT_LIMITS.COMMENT_MAX, 'Comment exceeds maximum length.')
});

const updateUserSchema = z.object({
    first_name: personNameSchema,
    last_name: personNameSchema,
    email: emailSchema
});

const articleReactionSchema = z.object({
    reactionType: z.enum(REACTION_TYPES)
});

const accountProfileUpdateSchema = z.object({
    firstName: personNameSchema,
    lastName: personNameSchema,
    email: emailSchema,
    currentPassword: loginPasswordSchema.optional()
});

const accountPasswordChangeSchema = z
    .object({
        currentPassword: loginPasswordSchema,
        newPassword: strongPasswordSchema,
        confirmPassword: z.string().min(1, 'Password confirmation is required.')
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
        path: ['confirmPassword'],
        message: 'New password confirmation does not match.'
    });

const accountPresetAvatarSchema = z.object({
    presetFilename: z.string().trim().min(1).max(80)
});

const accountDeleteSchema = z.object({
    currentPassword: loginPasswordSchema,
    confirmationText: z.string().trim().min(1, 'Confirmation text is required.').max(64)
});

const ACCOUNT_PAGE_SIZES = Object.freeze([5, 10, 20]);
const ACCOUNT_REACTION_FILTERS = Object.freeze(['positive', 'all', ...REACTION_TYPES]);

const accountActivityQuerySchema = z.object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce
        .number()
        .int()
        .refine((val) => ACCOUNT_PAGE_SIZES.includes(val), {
            message: 'Limit must be 5, 10, or 20.'
        })
        .default(5),
    filter: z.enum(ACCOUNT_REACTION_FILTERS).default('positive')
});

module.exports = {
    INPUT_LIMITS,
    EMAIL_REGEX,
    SLUG_REGEX,
    hasControlChars,
    isStrongPassword,
    isSafeInternalRedirect,
    getSafeRedirectTarget,
    maskEmail,
    normalizeContactMessage,
    emailSchema,
    strongPasswordSchema,
    slugSchema,
    positiveIntIdSchema,
    registerSchema,
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    resendVerificationSchema,
    contactSchema,
    commentSchema,
    updateUserSchema,
    articleReactionSchema,
    ACCOUNT_PAGE_SIZES,
    ACCOUNT_REACTION_FILTERS,
    accountProfileUpdateSchema,
    accountPasswordChangeSchema,
    accountPresetAvatarSchema,
    accountDeleteSchema,
    accountActivityQuerySchema
};
