/******************************************************************************
 * @fileoverview Transactional & Contact Email Service (Nodemailer)
 *
 * Manages outbound SMTP delivery with:
 * - Centralized environment config (`EMAIL_FROM`, `CONTACT_RECIPIENT_EMAIL`, `APP_URL`)
 * - Explicit SMTP timeouts (`connectionTimeout`, `greetingTimeout`, `socketTimeout`)
 * - Dynamic TLS mode (`secure: port === 465`) supporting both SSL/TLS and STARTTLS (587)
 * - HTML escaping on all interpolated fields to prevent HTML Injection / XSS (CWE-79)
 * - Control-character stripping on headers to prevent SMTP Header Injection (CWE-93)
 * - Plain-text (`text`) fallbacks alongside HTML templates for deliverability
 * - Lazy transporter initialization and injection hooks for testability
 *****************************************************************************/

const nodemailer = require('nodemailer');
const env = require('../config/env');

const SMTP_TIMEOUTS = Object.freeze({
    CONNECTION_MS: 10_000,
    GREETING_MS: 10_000,
    SOCKET_MS: 15_000
});

/** @type {import('nodemailer').Transporter | null} */
let activeTransporter = null;

/**
 * Escapes HTML special characters to neutralize HTML Injection / XSS in email
 * templates (CWE-79).
 *
 * @param {unknown} value - Untrusted text to interpolate into HTML.
 * @returns {string} HTML-escaped string.
 */
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Strips CR, LF, and other ASCII control characters from header fields such as
 * `subject` and addresses to prevent SMTP Header Injection (CWE-93).
 *
 * @param {unknown} value - Raw header candidate value.
 * @returns {string} Single-line sanitized header value.
 */
function sanitizeHeaderValue(value) {
    const str = String(value ?? '');
    let output = '';

    for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        if (code === 0x0d || code === 0x0a || code === 0x09) {
            output += ' ';
        } else if (code >= 0x20 && code !== 0x7f) {
            output += str[i];
        }
    }

    return output.trim();
}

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
 * Sends a contact form submission to the configured site recipient using a
 * fixed platform `from` identity (preventing display-name spoofing) while
 * preserving the visitor's address in `replyTo`.
 *
 * @param {object} payload - Validated contact payload.
 * @param {string} payload.name - Visitor display name.
 * @param {string} payload.email - Visitor email address.
 * @param {string} payload.subject - Contact message subject.
 * @param {string} payload.message - Contact message body.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendContactEmail({ name, email, subject, message }) {
    const safeSubject = sanitizeHeaderValue(subject);
    const safeReplyTo = sanitizeHeaderValue(email);
    const safeNameHtml = escapeHtml(name);
    const safeEmailHtml = escapeHtml(email);
    const safeSubjectHtml = escapeHtml(safeSubject);
    const safeMessageHtml = escapeHtml(message);

    const mailOptions = {
        from: {
            name: 'outOfBounds — Contato',
            address: env.email.from
        },
        replyTo: safeReplyTo,
        to: env.email.contactRecipient,
        subject: `[outOfBounds] Formulário: ${safeSubject}`,
        text: `Nome: ${name}\nE-mail: ${email}\nAssunto: ${safeSubject}\n\nMensagem:\n${message}`,
        html: `
      <h3>Nova mensagem recebida em outOfBounds</h3>
      <p><strong>Nome:</strong> ${safeNameHtml}</p>
      <p><strong>E-mail:</strong> ${safeEmailHtml}</p>
      <p><strong>Assunto:</strong> ${safeSubjectHtml}</p>
      <hr />
      <p><strong>Mensagem:</strong></p>
      <p style="white-space: pre-wrap;">${safeMessageHtml}</p>
    `
    };

    return getTransporter().sendMail(mailOptions);
}

/**
 * Sends the 24-hour account email verification message with both HTML and
 * plain-text (`text`) representations.
 *
 * @param {string} email - Recipient email address.
 * @param {string} userName - User's full display name.
 * @param {string} verificationUrl - Absolute verification URL built from `env.appUrl`.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendNewUserVerificationEmail(email, userName, verificationUrl) {
    const displayName = userName || 'leitor(a)';
    const safeNameHtml = escapeHtml(displayName);
    const safeAppUrlHtml = escapeHtml(env.appUrl);
    const safeVerificationUrlHtml = escapeHtml(verificationUrl);

    const mailOptions = {
        from: {
            name: 'outOfBounds',
            address: env.email.from
        },
        to: sanitizeHeaderValue(email),
        subject: 'Confirmação de Cadastro - outOfBounds',
        text: [
            `Bem-vindo(a) ao outOfBounds!`,
            ``,
            `Olá, prezado(a) ${displayName}!`,
            `Recebemos o seu cadastro no site outOfBounds (${env.appUrl}).`,
            `Para ativar sua conta e liberar todos os recursos, acesse o link abaixo:`,
            verificationUrl,
            ``,
            `Este link expira em 24 horas. Se você não realizou este cadastro, ignore este e-mail.`
        ].join('\n'),
        html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #111827;">
        <h2 style="color: #2563eb;">Bem-vindo(a) ao outOfBounds!</h2>
        <p>Olá, prezado(a) ${safeNameHtml}!</p>
        <p>Recebemos o seu cadastro no site <a href="${safeAppUrlHtml}"><strong>outOfBounds</strong></a>. Para ativar a sua conta e liberar o acesso completo aos recursos, por favor confirme o seu e-mail clicando no botão abaixo:</p>
        <p style="text-align: center; margin: 30px 0;">
          <a href="${safeVerificationUrlHtml}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Confirmar Meu E-mail</a>
        </p>
        <p style="font-size: 0.85rem; color: #4b5563;">
          Ou copie e cole o seguinte link no seu navegador:<br>
          <a href="${safeVerificationUrlHtml}" style="color: #2563eb;">${safeVerificationUrlHtml}</a>
        </p>
        <p style="font-size: 0.85rem; color: #dc2626; margin-top: 20px;">
          ⚠️ <strong>Este link expira em 24 horas.</strong> Se você não realizou este cadastro, por favor ignore este e-mail.
        </p>
      </div>
    `
    };

    return getTransporter().sendMail(mailOptions);
}

/**
 * Sends the 15-minute single-use password recovery email with both HTML and
 * plain-text (`text`) representations.
 *
 * @param {string} email - Recipient email address.
 * @param {string} userName - User's full display name.
 * @param {string} resetUrl - Absolute password reset URL built from `env.appUrl`.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendResetPasswordEmail(email, userName, resetUrl) {
    const displayName = userName || 'leitor(a)';
    const safeNameHtml = escapeHtml(displayName);
    const safeAppUrlHtml = escapeHtml(env.appUrl);
    const safeResetUrlHtml = escapeHtml(resetUrl);

    const mailOptions = {
        from: {
            name: 'outOfBounds',
            address: env.email.from
        },
        to: sanitizeHeaderValue(email),
        subject: 'Redefinição de Senha - outOfBounds',
        text: [
            `Solicitação de Redefinição de Senha — outOfBounds`,
            ``,
            `Olá, prezado(a) ${displayName}!`,
            `Recebemos uma solicitação para redefinir a senha da sua conta no site outOfBounds (${env.appUrl}).`,
            `Para escolher uma nova senha, acesse o link abaixo:`,
            resetUrl,
            ``,
            `Este link expira em 15 minutos. Se você não solicitou a alteração de senha, ignore este e-mail.`
        ].join('\n'),
        html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #111827;">
        <h2 style="color: #2563eb;">Solicitação de Redefinição de Senha</h2>
        <p>Olá, prezado(a) ${safeNameHtml}!</p>
        <p>Recebemos uma solicitação para redefinir a senha da sua conta no site <a href="${safeAppUrlHtml}"><strong>outOfBounds</strong></a>.</p>
        <p>Para escolher uma nova senha, clique no botão abaixo:</p>
        <p style="text-align: center; margin: 30px 0;">
          <a href="${safeResetUrlHtml}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Redefinir Minha Senha</a>
        </p>
        <p style="font-size: 0.85rem; color: #4b5563;">
          Ou copie e cole o seguinte link no seu navegador:<br>
          <a href="${safeResetUrlHtml}" style="color: #2563eb;">${safeResetUrlHtml}</a>
        </p>
        <p style="font-size: 0.85rem; color: #dc2626; margin-top: 20px;">
          ⚠️ <strong>Este link expira em 15 minutos.</strong> Se você não solicitou a alteração de senha, ignore este e-mail.
        </p>
      </div>
    `
    };

    return getTransporter().sendMail(mailOptions);
}

/**
 * Sends a moderation/activity alert email to `ADMIN_NOTIFICATION_EMAIL` whenever
 * a new comment is published on an article. Uses a standardized subject prefix
 * (`[outOfBounds] Comentário: <Article Title>`) for mailbox filtering rules.
 *
 * @param {object} payload - Comment notification details.
 * @param {string} payload.articleTitle - Published article title.
 * @param {string} payload.articleUrl - Direct URL to the article built from `env.appUrl`.
 * @param {string} payload.authorName - Comment author's display name.
 * @param {string} payload.authorEmail - Comment author's email address.
 * @param {string} payload.commentContent - Raw comment text (HTML-escaped in template).
 * @param {number} payload.commentId - Newly created comment numeric ID.
 * @returns {Promise<object>} Nodemailer delivery result.
 */
async function sendNewCommentNotificationEmail({
    articleTitle,
    articleUrl,
    authorName,
    authorEmail,
    commentContent,
    commentId
}) {
    const safeTitle = sanitizeHeaderValue(articleTitle || 'Artigo');
    const safeAuthorName = authorName || 'Leitor(a)';
    const safeAuthorEmail = authorEmail || 'N/A';

    const safeTitleHtml = escapeHtml(safeTitle);
    const safeArticleUrlHtml = escapeHtml(articleUrl);
    const safeAuthorNameHtml = escapeHtml(safeAuthorName);
    const safeAuthorEmailHtml = escapeHtml(safeAuthorEmail);
    const safeCommentHtml = escapeHtml(commentContent);
    const safeCommentIdHtml = escapeHtml(commentId);

    const mailOptions = {
        from: {
            name: 'outOfBounds — Comentários',
            address: env.email.from
        },
        to: sanitizeHeaderValue(env.email.adminNotification),
        subject: `[outOfBounds] Comentário: ${safeTitle}`,
        text: [
            `Novo comentário publicado em outOfBounds`,
            ``,
            `Artigo: ${safeTitle}`,
            `Link: ${articleUrl}`,
            `Comentário ID: #${commentId}`,
            `Autor: ${safeAuthorName} (${safeAuthorEmail})`,
            ``,
            `Conteúdo:`,
            `${commentContent}`
        ].join('\n'),
        html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #111827;">
        <h3 style="color: #2563eb;">Novo comentário publicado em outOfBounds</h3>
        <p><strong>Artigo:</strong> <a href="${safeArticleUrlHtml}">${safeTitleHtml}</a></p>
        <p><strong>Comentário ID:</strong> #${safeCommentIdHtml}</p>
        <p><strong>Autor:</strong> ${safeAuthorNameHtml} (${safeAuthorEmailHtml})</p>
        <hr />
        <p><strong>Conteúdo:</strong></p>
        <p style="white-space: pre-wrap;">${safeCommentHtml}</p>
      </div>
    `
    };

    return getTransporter().sendMail(mailOptions);
}

module.exports = {
    escapeHtml,
    sanitizeHeaderValue,
    setTransporter,
    closeTransporter,
    sendContactEmail,
    sendNewUserVerificationEmail,
    sendResetPasswordEmail,
    sendNewCommentNotificationEmail
};
