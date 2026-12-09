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

const EMAIL_PALETTE = Object.freeze({
    ACCENT_PRIMARY: '#1d5b68',
    ACCENT_PRIMARY_DARK: '#15454f',
    ACCENT_SOFT: '#eef7f9',
    SURFACE_OUTER: '#f1f5f9',
    SURFACE_CARD: '#ffffff',
    SURFACE_SUBTLE: '#f8fafc',
    TEXT_PRIMARY: '#111827',
    TEXT_SECONDARY: '#334155',
    TEXT_MUTED: '#64748b',
    BORDER_SUBTLE: '#e2e8f0',
    WARNING_BG: '#fffbeb',
    WARNING_BORDER: '#fde68a',
    WARNING_TEXT: '#92400e'
});

/**
 * Renders the shared responsive HTML email shell in the official outOfBounds
 * Transformative Teal palette (`#1d5b68`). Uses table-based layout and inline
 * styles for consistent rendering across Gmail, Outlook, Apple Mail, and mobile.
 *
 * @param {object} config - Layout slots (all dynamic text must be pre-escaped).
 * @param {string} config.preheader - Hidden preview snippet shown in inbox lists.
 * @param {string} config.badge - Short category badge rendered in the header.
 * @param {string} config.title - Main card heading (HTML-safe).
 * @param {string} config.bodyHtml - Main card body markup (HTML-safe).
 * @param {string} [config.footerNote] - Optional contextual footer disclaimer.
 * @returns {string} Complete HTML document string.
 */
function renderEmailLayout({ preheader, badge, title, bodyHtml, footerNote = '' }) {
    const safeAppUrl = escapeHtml(env.appUrl);
    const safePrivacyUrl = escapeHtml(`${env.appUrl}/privacidade`);
    const safeSecurityUrl = escapeHtml(`${env.appUrl}/seguranca`);
    const safePreheader = escapeHtml(preheader);
    const safeBadge = escapeHtml(badge);
    const safeFooterNote = footerNote
        ? `<p style="margin: 0 0 10px 0; font-size: 12px; line-height: 1.5; color: ${EMAIL_PALETTE.TEXT_MUTED};">${escapeHtml(footerNote)}</p>`
        : '';

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} — outOfBounds</title>
</head>
<body style="margin: 0; padding: 0; background-color: ${EMAIL_PALETTE.SURFACE_OUTER}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${EMAIL_PALETTE.TEXT_PRIMARY}; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">${safePreheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${EMAIL_PALETTE.SURFACE_OUTER}; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; background-color: ${EMAIL_PALETTE.SURFACE_CARD}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; padding: 26px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="vertical-align: middle;">
                    <a href="${safeAppUrl}" style="font-size: 22px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff; text-decoration: none;">outOfBounds</a>
                  </td>
                  <td align="right" style="vertical-align: middle;">
                    <span style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY_DARK}; color: #e2f5f8; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; padding: 5px 10px; border-radius: 999px;">${safeBadge}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px 32px;">
              <h1 style="margin: 0 0 18px 0; font-size: 22px; line-height: 1.3; font-weight: 700; color: ${EMAIL_PALETTE.TEXT_PRIMARY};">${escapeHtml(title)}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border-top: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; padding: 20px 32px; text-align: center;">
              ${safeFooterNote}
              <p style="margin: 0 0 6px 0; font-size: 12px; color: ${EMAIL_PALETTE.TEXT_MUTED};">
                <a href="${safeAppUrl}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: none; font-weight: 600;">outOfBounds</a>
                &nbsp;&middot;&nbsp;
                <a href="${safePrivacyUrl}" style="color: ${EMAIL_PALETTE.TEXT_MUTED}; text-decoration: underline;">Privacidade</a>
                &nbsp;&middot;&nbsp;
                <a href="${safeSecurityUrl}" style="color: ${EMAIL_PALETTE.TEXT_MUTED}; text-decoration: underline;">Segurança</a>
              </p>
              <p style="margin: 0; font-size: 11px; color: ${EMAIL_PALETTE.TEXT_MUTED};">&copy; ${new Date().getFullYear()} outOfBounds &mdash; Engenharia de Software, Cibersegurança e IA.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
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

    const bodyHtml = `
      <p style="margin: 0 0 18px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Você recebeu uma nova mensagem através do formulário de contato do <strong>outOfBounds</strong>.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 14px 18px; font-size: 14px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_PRIMARY};">
            <p style="margin: 0 0 6px 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">Nome:</strong> ${safeNameHtml}</p>
            <p style="margin: 0 0 6px 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">E-mail:</strong> <a href="mailto:${safeEmailHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: none;">${safeEmailHtml}</a></p>
            <p style="margin: 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">Assunto:</strong> ${safeSubjectHtml}</p>
          </td>
        </tr>
      </table>
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: ${EMAIL_PALETTE.TEXT_MUTED};">Mensagem</p>
      <div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border-left: 4px solid ${EMAIL_PALETTE.ACCENT_PRIMARY}; border-radius: 0 8px 8px 0; padding: 16px 18px; font-size: 15px; line-height: 1.65; color: ${EMAIL_PALETTE.TEXT_PRIMARY}; white-space: pre-wrap;">${safeMessageHtml}</div>
    `;

    const mailOptions = {
        from: {
            name: 'outOfBounds — Contato',
            address: env.email.from
        },
        replyTo: safeReplyTo,
        to: env.email.contactRecipient,
        subject: `[outOfBounds] Formulário: ${safeSubject}`,
        text: `Nome: ${name}\nE-mail: ${email}\nAssunto: ${safeSubject}\n\nMensagem:\n${message}`,
        html: renderEmailLayout({
            preheader: `Nova mensagem de ${name}: ${safeSubject}`,
            badge: 'Contato',
            title: 'Nova mensagem de contato',
            bodyHtml,
            footerNote: 'Responda diretamente a este e-mail para falar com o remetente.'
        })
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

    const bodyHtml = `
      <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Olá, <strong>${safeNameHtml}</strong>!
      </p>
      <p style="margin: 0 0 24px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Recebemos o seu cadastro no <a href="${safeAppUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; font-weight: 600; text-decoration: none;">outOfBounds</a>. Para ativar sua conta e liberar comentários, reações e artigos salvos, confirme seu endereço de e-mail clicando no botão abaixo:
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 24px 0;">
        <tr>
          <td align="center">
            <a href="${safeVerificationUrlHtml}" style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 8px;">Confirmar Meu E-mail</a>
          </td>
        </tr>
      </table>
      <div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
        <p style="margin: 0 0 6px 0; font-size: 12px; color: ${EMAIL_PALETTE.TEXT_MUTED};">Ou copie e cole este link no seu navegador:</p>
        <p style="margin: 0; font-size: 12px; word-break: break-all;">
          <a href="${safeVerificationUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: underline;">${safeVerificationUrlHtml}</a>
        </p>
      </div>
      <div style="background-color: ${EMAIL_PALETTE.WARNING_BG}; border: 1px solid ${EMAIL_PALETTE.WARNING_BORDER}; border-radius: 8px; padding: 12px 16px; font-size: 13px; line-height: 1.5; color: ${EMAIL_PALETTE.WARNING_TEXT};">
        <strong>Este link expira em 24 horas.</strong> Se você não realizou este cadastro, basta ignorar esta mensagem.
      </div>
    `;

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
        html: renderEmailLayout({
            preheader: 'Confirme seu e-mail para ativar sua conta no outOfBounds (expira em 24h).',
            badge: 'Cadastro',
            title: 'Bem-vindo(a) ao outOfBounds!',
            bodyHtml
        })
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

    const bodyHtml = `
      <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Olá, <strong>${safeNameHtml}</strong>!
      </p>
      <p style="margin: 0 0 24px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Recebemos uma solicitação para redefinir a senha da sua conta no <a href="${safeAppUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; font-weight: 600; text-decoration: none;">outOfBounds</a>. Para definir uma nova senha com segurança, clique no botão abaixo:
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 24px 0;">
        <tr>
          <td align="center">
            <a href="${safeResetUrlHtml}" style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 8px;">Redefinir Minha Senha</a>
          </td>
        </tr>
      </table>
      <div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
        <p style="margin: 0 0 6px 0; font-size: 12px; color: ${EMAIL_PALETTE.TEXT_MUTED};">Ou copie e cole este link no seu navegador:</p>
        <p style="margin: 0; font-size: 12px; word-break: break-all;">
          <a href="${safeResetUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: underline;">${safeResetUrlHtml}</a>
        </p>
      </div>
      <div style="background-color: ${EMAIL_PALETTE.WARNING_BG}; border: 1px solid ${EMAIL_PALETTE.WARNING_BORDER}; border-radius: 8px; padding: 12px 16px; font-size: 13px; line-height: 1.5; color: ${EMAIL_PALETTE.WARNING_TEXT};">
        <strong>Este link de uso único expira em 15 minutos.</strong> Se você não solicitou a redefinição, ignore este e-mail — sua senha permanecerá inalterada.
      </div>
    `;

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
        html: renderEmailLayout({
            preheader:
                'Link de uso único para redefinir sua senha no outOfBounds (expira em 15 min).',
            badge: 'Segurança',
            title: 'Redefinição de senha',
            bodyHtml
        })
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

    const bodyHtml = `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 14px 18px; font-size: 14px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_PRIMARY};">
            <p style="margin: 0 0 6px 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">Artigo:</strong> <a href="${safeArticleUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: none; font-weight: 600;">${safeTitleHtml}</a></p>
            <p style="margin: 0 0 6px 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">Comentário ID:</strong> #${safeCommentIdHtml}</p>
            <p style="margin: 0;"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">Autor:</strong> ${safeAuthorNameHtml} (${safeAuthorEmailHtml})</p>
          </td>
        </tr>
      </table>
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: ${EMAIL_PALETTE.TEXT_MUTED};">Conteúdo publicado</p>
      <div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border-left: 4px solid ${EMAIL_PALETTE.ACCENT_PRIMARY}; border-radius: 0 8px 8px 0; padding: 16px 18px; margin-bottom: 22px; font-size: 15px; line-height: 1.65; color: ${EMAIL_PALETTE.TEXT_PRIMARY}; white-space: pre-wrap;">${safeCommentHtml}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center">
            <a href="${safeArticleUrlHtml}#comments" style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px;">Ver Comentário no Artigo</a>
          </td>
        </tr>
      </table>
    `;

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
        html: renderEmailLayout({
            preheader: `Novo comentário de ${safeAuthorName} em "${safeTitle}".`,
            badge: 'Comentários',
            title: 'Novo comentário publicado',
            bodyHtml
        })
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
