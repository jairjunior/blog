/******************************************************************************
 * @fileoverview Transactional & Contact Email Service (Nodemailer)
 *
 * Manages outbound SMTP transport lifecycle and dispatches messages rendered by
 * `src/services/emailTemplates.js`:
 * - Centralized environment config (`EMAIL_FROM`, `CONTACT_RECIPIENT_EMAIL`, `APP_URL`)
 * - Explicit SMTP timeouts (`connectionTimeout`, `greetingTimeout`, `socketTimeout`)
 * - Dynamic TLS mode (`secure: port === 465`) supporting SSL/TLS and STARTTLS (587)
 * - Lazy transporter initialization and injection hooks for offline testing
 *****************************************************************************/

const nodemailer = require('nodemailer');
const env = require('../config/env');
const { escapeHtml } = require('../utils/htmlUtils');
const {
    sanitizeHeaderValue,
    buildContactEmail,
    buildVerificationEmail,
    buildPasswordResetEmail,
    buildNewCommentNotificationEmail,
    buildPasswordChangedEmail
} = require('./emailTemplates');

const SMTP_TIMEOUTS = Object.freeze({
    CONNECTION_MS: 10_000,
    GREETING_MS: 10_000,
    SOCKET_MS: 15_000
});

/** @type {import('nodemailer').Transporter | null} */
let activeTransporter = null;

/**
 * Lazily creates and caches the Nodemailer SMTP transporter with explicit
 * timeouts and port-aware TLS configuration (`465` = implicit TLS, `587` = STARTTLS).
 *
 * @returns {import('nodemailer').Transporter} Configured Nodemailer transporter.
 */
function getTransporter() {
    if (!activeTransporter) {
        activeTransporter = nodemailer.createTransport({
            host: env.email.host,
            port: env.email.port,
            secure: env.email.port === 465,
            connectionTimeout: SMTP_TIMEOUTS.CONNECTION_MS,
            greetingTimeout: SMTP_TIMEOUTS.GREETING_MS,
            socketTimeout: SMTP_TIMEOUTS.SOCKET_MS,
            auth: {
                user: env.email.user,
                pass: env.email.pass
            }
        });
    }
    return activeTransporter;
}

/**
 * Replaces the active transporter instance (intended for unit/integration tests).
 * Passing `null` resets to lazy default creation.
 *
 * @param {import('nodemailer').Transporter | null} customTransporter - Mock or custom transporter.
 */
function setTransporter(customTransporter) {
    activeTransporter = customTransporter;
}

/**
 * Closes the active transporter if it exposes a `close()` method (used during
 * graceful shutdown).
 */
function closeTransporter() {
    if (activeTransporter && typeof activeTransporter.close === 'function') {
        activeTransporter.close();
    }
    activeTransporter = null;
}

/**
 * Sends a contact form submission using a fixed platform `from` identity while
 * preserving the visitor's sanitized address in `replyTo`.
 *
 * @param {{ name: string, email: string, subject: string, message: string }} payload
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendContactEmail({ name, email, subject, message }) {
    const rendered = buildContactEmail({ appUrl: env.appUrl, name, email, subject, message });

    return getTransporter().sendMail({
        from: { name: 'outOfBounds — Contato', address: env.email.from },
        replyTo: rendered.replyTo,
        to: env.email.contactRecipient,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html
    });
}

/**
 * Sends the 24-hour account email verification message.
 *
 * @param {string} email - Recipient email address.
 * @param {string} userName - User's full display name.
 * @param {string} verificationUrl - Absolute verification URL built from `env.appUrl`.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendNewUserVerificationEmail(email, userName, verificationUrl) {
    const rendered = buildVerificationEmail({ appUrl: env.appUrl, userName, verificationUrl });

    return getTransporter().sendMail({
        from: { name: 'outOfBounds', address: env.email.from },
        to: sanitizeHeaderValue(email),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html
    });
}

/**
 * Sends the 15-minute single-use password recovery email.
 *
 * @param {string} email - Recipient email address.
 * @param {string} userName - User's full display name.
 * @param {string} resetUrl - Absolute password reset URL built from `env.appUrl`.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendResetPasswordEmail(email, userName, resetUrl) {
    const rendered = buildPasswordResetEmail({ appUrl: env.appUrl, userName, resetUrl });

    return getTransporter().sendMail({
        from: { name: 'outOfBounds', address: env.email.from },
        to: sanitizeHeaderValue(email),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html
    });
}

/**
 * Sends an admin activity alert email whenever a new comment is published.
 *
 * @param {object} payload - Comment notification details.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendNewCommentNotificationEmail(payload) {
    const rendered = buildNewCommentNotificationEmail({ appUrl: env.appUrl, ...payload });

    return getTransporter().sendMail({
        from: { name: 'outOfBounds — Comentários', address: env.email.from },
        to: sanitizeHeaderValue(env.email.adminNotification),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html
    });
}

/**
 * Sends a security alert email after a user changes their account password.
 *
 * @param {string} email - Recipient email address.
 * @param {string} userName - User's display name.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendPasswordChangedEmail(email, userName) {
    const rendered = buildPasswordChangedEmail({ appUrl: env.appUrl, userName });

    return getTransporter().sendMail({
        from: { name: 'outOfBounds — Segurança', address: env.email.from },
        to: sanitizeHeaderValue(email),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html
    });
}

module.exports = {
    escapeHtml,
    sanitizeHeaderValue,
    setTransporter,
    closeTransporter,
    sendContactEmail,
    sendNewUserVerificationEmail,
    sendResetPasswordEmail,
    sendNewCommentNotificationEmail,
    sendPasswordChangedEmail
};
