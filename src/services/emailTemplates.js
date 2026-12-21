/******************************************************************************
 * @fileoverview Pure Transactional & Notification Email Templates
 *
 * I/O-free HTML + plain-text email builders in the official Transformative Teal
 * palette (`#1d5b68`). All untrusted values are escaped via `escapeHtml` (CWE-79)
 * and header values are stripped of control chars via `sanitizeHeaderValue` (CWE-93).
 *****************************************************************************/

const { escapeHtml } = require('../utils/htmlUtils');
const { normalizeContactMessage } = require('../utils/validators');

const EMAIL_PALETTE = Object.freeze({
    ACCENT_PRIMARY: '#1d5b68',
    ACCENT_PRIMARY_DARK: '#15454f',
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

/* ==========================================================================
 * Shared Email Layout & Reusable Building Blocks
 * ========================================================================== */

/**
 * Renders a centered Transformative Teal primary CTA button table block.
 *
 * @param {string} hrefHtml - Pre-escaped target URL.
 * @param {string} label - Plain button label.
 * @param {{ marginBottom?: string, padding?: string, fontSize?: string }} [style] - Optional spacing overrides.
 * @returns {string} HTML fragment.
 */
function renderCtaButton(
    hrefHtml,
    label,
    { marginBottom = '24px', padding = '14px 28px', fontSize = '15px' } = {}
) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 ${marginBottom} 0;">
        <tr>
          <td align="center">
            <a href="${hrefHtml}" style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; color: #ffffff; font-size: ${fontSize}; font-weight: 700; text-decoration: none; padding: ${padding}; border-radius: 8px;">${escapeHtml(label)}</a>
          </td>
        </tr>
      </table>`;
}

/**
 * Renders a copy-paste fallback URL box below action CTAs.
 *
 * @param {string} urlHtml - Pre-escaped absolute URL.
 * @returns {string} HTML fragment.
 */
function renderFallbackLinkBox(urlHtml) {
    return `<div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
        <p style="margin: 0 0 6px 0; font-size: 12px; color: ${EMAIL_PALETTE.TEXT_MUTED};">Ou copie e cole este link no seu navegador:</p>
        <p style="margin: 0; font-size: 12px; word-break: break-all;">
          <a href="${urlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: underline;">${urlHtml}</a>
        </p>
      </div>`;
}

/**
 * Renders a semantic warning callout box (e.g., 24h or 15min link expiry).
 *
 * @param {string} strongText - Bold lead sentence.
 * @param {string} restText - Supporting explanation text.
 * @returns {string} HTML fragment.
 */
function renderWarningCallout(strongText, restText) {
    return `<div style="background-color: ${EMAIL_PALETTE.WARNING_BG}; border: 1px solid ${EMAIL_PALETTE.WARNING_BORDER}; border-radius: 8px; padding: 12px 16px; font-size: 13px; line-height: 1.5; color: ${EMAIL_PALETTE.WARNING_TEXT};">
        <strong>${escapeHtml(strongText)}</strong> ${escapeHtml(restText)}
      </div>`;
}

/**
 * Renders a key-value metadata summary card.
 *
 * @param {Array<{ label: string, valueHtml: string }>} rows - Pre-escaped key-value rows.
 * @returns {string} HTML fragment.
 */
function renderMetadataCard(rows) {
    const itemsHtml = rows
        .map((row, index) => {
            const margin = index === rows.length - 1 ? '0' : '0 0 6px 0';
            return `<p style="margin: ${margin};"><strong style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY};">${escapeHtml(row.label)}:</strong> ${row.valueHtml}</p>`;
        })
        .join('\n            ');

    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border: 1px solid ${EMAIL_PALETTE.BORDER_SUBTLE}; border-radius: 8px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 14px 18px; font-size: 14px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_PRIMARY};">
            ${itemsHtml}
          </td>
        </tr>
      </table>`;
}

/**
 * Escapes untrusted plain text and converts LF line breaks to `<br>` for
 * consistent paragraph rendering across all email clients.
 *
 * @param {string} value - Plain text input.
 * @returns {string} HTML-safe string with `<br>` line breaks.
 */
function formatMultilineHtml(value) {
    return escapeHtml(String(value ?? '').replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');
}

/**
 * Renders a left-accented quoted message block preserving line breaks.
 *
 * @param {string} heading - Uppercase section heading.
 * @param {string} contentHtml - Pre-escaped message body.
 * @param {string} [marginBottom='0'] - Optional bottom margin.
 * @returns {string} HTML fragment.
 */
function renderQuotedBlock(heading, contentHtml, marginBottom = '0') {
    return `<p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: ${EMAIL_PALETTE.TEXT_MUTED};">${escapeHtml(heading)}</p>
      <div style="background-color: ${EMAIL_PALETTE.SURFACE_SUBTLE}; border-left: 4px solid ${EMAIL_PALETTE.ACCENT_PRIMARY}; border-radius: 0 8px 8px 0; padding: 16px 18px; margin-bottom: ${marginBottom}; font-size: 15px; line-height: 1.65; color: ${EMAIL_PALETTE.TEXT_PRIMARY};">${contentHtml}</div>`;
}

/**
 * Renders the shared responsive HTML email shell in the official outOfBounds
 * Transformative Teal palette (`#1d5b68`).
 *
 * @param {object} config - Layout slots (bodyHtml must contain pre-escaped values).
 * @param {string} config.appUrl - Trusted canonical application URL.
 * @param {string} config.preheader - Hidden preview snippet shown in inbox lists.
 * @param {string} config.badge - Short category badge rendered in the header.
 * @param {string} config.title - Main card heading.
 * @param {string} config.bodyHtml - Main card body markup (HTML-safe).
 * @param {string} [config.footerNote=''] - Optional contextual footer disclaimer.
 * @returns {string} Complete HTML document string.
 */
function renderEmailLayout({ appUrl, preheader, badge, title, bodyHtml, footerNote = '' }) {
    const safeAppUrl = escapeHtml(appUrl);
    const safePrivacyUrl = escapeHtml(`${appUrl}/privacidade`);
    const safeSecurityUrl = escapeHtml(`${appUrl}/seguranca`);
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
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">${escapeHtml(preheader)}</div>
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
                    <span style="display: inline-block; background-color: ${EMAIL_PALETTE.ACCENT_PRIMARY_DARK}; color: #e2f5f8; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; padding: 5px 10px; border-radius: 999px;">${escapeHtml(badge)}</span>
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
              <p style="margin: 0; font-size: 11px; color: ${EMAIL_PALETTE.TEXT_MUTED};">&copy; ${new Date().getFullYear()} outOfBounds &mdash; Artigos Técnicos e Engenharia Aplicada</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/* ==========================================================================
 * Concrete Email Builders
 * ========================================================================== */

/**
 * Builds subject, plain-text, and HTML payloads for contact form submissions.
 */
function buildContactEmail({ appUrl, name, email, subject, message }) {
    const safeSubject = sanitizeHeaderValue(subject);
    const safeEmailHtml = escapeHtml(email);
    const normalizedMessage = normalizeContactMessage(String(message ?? ''));

    const bodyHtml = `
      <p style="margin: 0 0 18px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Você recebeu uma nova mensagem através do formulário de contato do <strong>outOfBounds</strong>.
      </p>
      ${renderMetadataCard([
          { label: 'Nome', valueHtml: escapeHtml(name) },
          {
              label: 'E-mail',
              valueHtml: `<a href="mailto:${safeEmailHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: none;">${safeEmailHtml}</a>`
          },
          { label: 'Assunto', valueHtml: escapeHtml(safeSubject) }
      ])}
      ${renderQuotedBlock('Mensagem', formatMultilineHtml(normalizedMessage))}
    `;

    return {
        subject: `[outOfBounds] Formulário: ${safeSubject}`,
        replyTo: sanitizeHeaderValue(email),
        text: `Nome: ${name}\nE-mail: ${email}\nAssunto: ${safeSubject}\n\nMensagem:\n${normalizedMessage}`,
        html: renderEmailLayout({
            appUrl,
            preheader: `Nova mensagem de ${name}: ${safeSubject}`,
            badge: 'Contato',
            title: 'Nova mensagem de contato',
            bodyHtml,
            footerNote: 'Responda diretamente a este e-mail para falar com o remetente.'
        })
    };
}

/**
 * Builds subject, plain-text, and HTML payloads for 24-hour account verification.
 */
function buildVerificationEmail({ appUrl, userName, verificationUrl }) {
    const displayName = userName || 'leitor(a)';
    const safeUrlHtml = escapeHtml(verificationUrl);

    const bodyHtml = `
      <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Olá, <strong>${escapeHtml(displayName)}</strong>!
      </p>
      <p style="margin: 0 0 24px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Recebemos o seu cadastro no <a href="${escapeHtml(appUrl)}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; font-weight: 600; text-decoration: none;">outOfBounds</a>. Para ativar sua conta e liberar comentários, reações e artigos salvos, confirme seu endereço de e-mail clicando no botão abaixo:
      </p>
      ${renderCtaButton(safeUrlHtml, 'Confirmar Meu E-mail')}
      ${renderFallbackLinkBox(safeUrlHtml)}
      ${renderWarningCallout('Este link expira em 24 horas.', 'Se você não realizou este cadastro, basta ignorar esta mensagem.')}
    `;

    return {
        subject: 'Confirmação de Cadastro - outOfBounds',
        text: [
            `Bem-vindo(a) ao outOfBounds!`,
            ``,
            `Olá, prezado(a) ${displayName}!`,
            `Recebemos o seu cadastro no site outOfBounds (${appUrl}).`,
            `Para ativar sua conta e liberar todos os recursos, acesse o link abaixo:`,
            verificationUrl,
            ``,
            `Este link expira em 24 horas. Se você não realizou este cadastro, ignore este e-mail.`
        ].join('\n'),
        html: renderEmailLayout({
            appUrl,
            preheader: 'Confirme seu e-mail para ativar sua conta no outOfBounds (expira em 24h).',
            badge: 'Cadastro',
            title: 'Bem-vindo(a) ao outOfBounds!',
            bodyHtml
        })
    };
}

/**
 * Builds subject, plain-text, and HTML payloads for 15-minute password recovery.
 */
function buildPasswordResetEmail({ appUrl, userName, resetUrl }) {
    const displayName = userName || 'leitor(a)';
    const safeUrlHtml = escapeHtml(resetUrl);

    const bodyHtml = `
      <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Olá, <strong>${escapeHtml(displayName)}</strong>!
      </p>
      <p style="margin: 0 0 24px 0; font-size: 15px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Recebemos uma solicitação para redefinir a senha da sua conta no <a href="${escapeHtml(appUrl)}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; font-weight: 600; text-decoration: none;">outOfBounds</a>. Para definir uma nova senha com segurança, clique no botão abaixo:
      </p>
      ${renderCtaButton(safeUrlHtml, 'Redefinir Minha Senha')}
      ${renderFallbackLinkBox(safeUrlHtml)}
      ${renderWarningCallout('Este link de uso único expira em 15 minutos.', 'Se você não solicitou a redefinição, ignore este e-mail — sua senha permanecerá inalterada.')}
    `;

    return {
        subject: 'Redefinição de Senha - outOfBounds',
        text: [
            `Solicitação de Redefinição de Senha — outOfBounds`,
            ``,
            `Olá, prezado(a) ${displayName}!`,
            `Recebemos uma solicitação para redefinir a senha da sua conta no site outOfBounds (${appUrl}).`,
            `Para escolher uma nova senha, acesse o link abaixo:`,
            resetUrl,
            ``,
            `Este link expira em 15 minutos. Se você não solicitou a alteração de senha, ignore este e-mail.`
        ].join('\n'),
        html: renderEmailLayout({
            appUrl,
            preheader:
                'Link de uso único para redefinir sua senha no outOfBounds (expira em 15 min).',
            badge: 'Recuperação de senha',
            title: 'Redefinição de senha',
            bodyHtml
        })
    };
}

/**
 * Builds subject, plain-text, and HTML payloads for admin comment alerts.
 */
function buildNewCommentNotificationEmail({
    appUrl,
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
    const safeArticleUrlHtml = escapeHtml(articleUrl);

    const bodyHtml = `
      ${renderMetadataCard([
          {
              label: 'Artigo',
              valueHtml: `<a href="${safeArticleUrlHtml}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: none; font-weight: 600;">${escapeHtml(safeTitle)}</a>`
          },
          { label: 'Comentário ID', valueHtml: `#${escapeHtml(commentId)}` },
          {
              label: 'Autor',
              valueHtml: `${escapeHtml(safeAuthorName)} (${escapeHtml(safeAuthorEmail)})`
          }
      ])}
      ${renderQuotedBlock('Conteúdo publicado', formatMultilineHtml(commentContent), '22px')}
      ${renderCtaButton(`${safeArticleUrlHtml}#comments`, 'Ver Comentário no Artigo', { marginBottom: '0', padding: '12px 24px', fontSize: '14px' })}
    `;

    return {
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
            appUrl,
            preheader: `Novo comentário de ${safeAuthorName} em "${safeTitle}".`,
            badge: 'Comentários',
            title: 'Novo comentário publicado',
            bodyHtml
        })
    };
}

/**
 * Builds the security notification email sent after a user changes their
 * account password from `/conta/informacoes`.
 *
 * @param {{ appUrl: string, userName: string }} params
 * @returns {{ subject: string, text: string, html: string }}
 */
function buildPasswordChangedEmail({ appUrl, userName }) {
    const safeName = userName || 'Leitor(a)';
    const recoveryUrl = `${appUrl}/recuperar-senha`;
    const contactUrl = `${appUrl}/contato`;

    const bodyHtml = `
      <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.65; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Olá, <strong style="color: ${EMAIL_PALETTE.TEXT_PRIMARY};">${escapeHtml(safeName)}</strong>.
      </p>
      <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 1.65; color: ${EMAIL_PALETTE.TEXT_SECONDARY};">
        Confirmamos que a senha da sua conta no <strong>outOfBounds</strong> foi alterada com sucesso. Se foi você quem realizou esta alteração, nenhuma ação adicional é necessária.
      </p>
      ${renderWarningCallout(
          'Não reconhece esta alteração?',
          'Recupere imediatamente o acesso à sua conta redefinindo sua senha e entre em contato conosco pela página de suporte.'
      )}
      <div style="height: 22px;"></div>
      ${renderCtaButton(escapeHtml(recoveryUrl), 'Recuperar minha conta', { marginBottom: '16px' })}
      <p style="margin: 0; font-size: 13px; line-height: 1.6; color: ${EMAIL_PALETTE.TEXT_MUTED}; text-align: center;">
        Precisa de ajuda? Fale conosco em
        <a href="${escapeHtml(contactUrl)}" style="color: ${EMAIL_PALETTE.ACCENT_PRIMARY}; text-decoration: underline;">${escapeHtml(contactUrl)}</a>.
      </p>
    `;

    return {
        subject: 'Alerta de segurança: sua senha foi alterada — outOfBounds',
        text: [
            `Olá, ${safeName}.`,
            ``,
            `Confirmamos que a senha da sua conta no outOfBounds foi alterada com sucesso.`,
            `Se foi você quem realizou esta alteração, nenhuma ação adicional é necessária.`,
            ``,
            `Não reconhece esta alteração? Redefina sua senha imediatamente em: ${recoveryUrl}`,
            `Ou fale conosco pela página de suporte: ${contactUrl}`
        ].join('\n'),
        html: renderEmailLayout({
            appUrl,
            preheader: 'A senha da sua conta no outOfBounds foi alterada.',
            badge: 'Segurança da conta',
            title: 'Sua senha foi alterada',
            bodyHtml,
            footerNote:
                'Este é um alerta automático de segurança enviado após alterações de credenciais.'
        })
    };
}

module.exports = {
    sanitizeHeaderValue,
    buildContactEmail,
    buildVerificationEmail,
    buildPasswordResetEmail,
    buildNewCommentNotificationEmail,
    buildPasswordChangedEmail
};
