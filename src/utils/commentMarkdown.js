/******************************************************************************
 * @fileoverview Safe Comment Markdown Renderer & Friendly Date Formatter
 *
 * Converts raw user-authored comment text into restricted, XSS-safe HTML (CWE-79)
 * without external dependencies:
 * - Escapes 100% of raw HTML entities (`&`, `<`, `>`, `"`, `'`) BEFORE parsing
 * - Supports strictly a safe Markdown subset:
 *   - `**bold**` -> `<strong>`
 *   - `*italic*` and word-bounded `_italic_` -> `<em>` (preserves `snake_case`)
 *   - `~~strikethrough~~` -> `<s>`
 *   - `` `inline code` `` -> `<code>` (shields inner characters from formatting)
 *   - `> quote` -> `<blockquote>`
 *   - `- item` / `* item` -> `<ul><li>`
 * - Preserves native Unicode emojis intact and ignores raw HTML / arbitrary links
 * - Formats comment timestamps into concise PT-BR display strings (`DD/MM/YYYY às HH:mm`)
 *****************************************************************************/

/**
 * Escapes all HTML special characters to neutralize XSS / HTML Injection (CWE-79).
 *
 * @param {unknown} value - Raw text input.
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
 * Applies inline Markdown transformations (`code`, `bold`, `strikethrough`,
 * `italic`) to a single ALREADY HTML-ESCAPED line.
 *
 * Inline code spans are extracted into placeholders first so markers inside
 * backticks (e.g. `` `foo_bar` `` or `` `**raw**` ``) are rendered literally.
 *
 * @param {string} escapedLine - Single line that has already passed `escapeHtml`.
 * @returns {string} Line with safe inline HTML tags.
 */
function formatInlineMarkdown(escapedLine) {
    const codeSpans = [];

    // 1. Shield inline `code` spans before running emphasis/strikethrough rules
    let formatted = escapedLine.replace(/`([^`\n]+)`/g, (_match, codeContent) => {
        const index = codeSpans.length;
        codeSpans.push(`<code>${codeContent}</code>`);
        return `\uE000CODE${index}\uE000`;
    });

    // 2. Bold: **text**
    formatted = formatted.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');

    // 3. Strikethrough: ~~text~~
    formatted = formatted.replace(/~~([^~\n]+?)~~/g, '<s>$1</s>');

    // 4. Italic with asterisks: *text* (single asterisk, not adjacent to another *)
    formatted = formatted.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');

    // 5. Italic with underscores: _text_ (bounded by non-word chars to preserve snake_case)
    formatted = formatted.replace(/(^|[^\w])_([^_\n]+?)_(?=$|[^\w])/g, '$1<em>$2</em>');

    // 6. Restore shielded <code> spans
    formatted = formatted.replace(/\uE000CODE(\d+)\uE000/g, (_match, idx) => {
        return codeSpans[Number(idx)] || '';
    });

    return formatted;
}

/**
 * Renders raw comment text into safe, structured HTML (`<p>`, `<blockquote>`,
 * `<ul><li>`, `<strong>`, `<em>`, `<s>`, `<code>`).
 *
 * @param {unknown} rawText - Raw comment content stored in MySQL.
 * @returns {string} Sanitized HTML ready for rendering inside `.comment-markdown`.
 */
function renderSafeCommentMarkdown(rawText) {
    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
        return '';
    }

    const escaped = escapeHtml(rawText.replace(/\r\n?/g, '\n'));
    const lines = escaped.split('\n');
    const htmlBlocks = [];

    let i = 0;
    while (i < lines.length) {
        const line = lines[i];

        // Skip blank separator lines
        if (line.trim() === '') {
            i += 1;
            continue;
        }

        // Blockquote block: consecutive lines starting with `>` (escaped as `&gt;`)
        if (/^\s{0,2}&gt;(?:\s|$)/.test(line)) {
            const quoteLines = [];
            while (i < lines.length && /^\s{0,2}&gt;(?:\s|$)/.test(lines[i])) {
                const content = lines[i].replace(/^\s{0,2}&gt;\s?/, '');
                quoteLines.push(formatInlineMarkdown(content));
                i += 1;
            }
            htmlBlocks.push(`<blockquote><p>${quoteLines.join('<br>')}</p></blockquote>`);
            continue;
        }

        // Unordered list block: consecutive lines starting with `- ` or `* `
        if (/^\s{0,2}[-*]\s+/.test(line)) {
            const listItems = [];
            while (i < lines.length && /^\s{0,2}[-*]\s+/.test(lines[i])) {
                const itemText = lines[i].replace(/^\s{0,2}[-*]\s+/, '');
                listItems.push(`<li>${formatInlineMarkdown(itemText)}</li>`);
                i += 1;
            }
            htmlBlocks.push(`<ul>${listItems.join('')}</ul>`);
            continue;
        }

        // Paragraph block: consecutive normal lines until a blank line, quote, or list
        const paragraphLines = [];
        while (
            i < lines.length &&
            lines[i].trim() !== '' &&
            !/^\s{0,2}&gt;(?:\s|$)/.test(lines[i]) &&
            !/^\s{0,2}[-*]\s+/.test(lines[i])
        ) {
            paragraphLines.push(formatInlineMarkdown(lines[i]));
            i += 1;
        }
        htmlBlocks.push(`<p>${paragraphLines.join('<br>')}</p>`);
    }

    return htmlBlocks.join('');
}

/**
 * Formats a comment creation timestamp into a concise, human-friendly PT-BR
 * representation (`DD/MM/YYYY às HH:mm`) plus full tooltip and ISO metadata.
 *
 * @param {Date | string | number} dateInput - Comment `created_at` value from MySQL.
 * @returns {{ formatted: string, full: string, iso: string }} Friendly date representations.
 */
function formatCommentDatePt(dateInput) {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(date.getTime())) {
        return { formatted: '', full: '', iso: '' };
    }

    const pad = (num) => String(num).padStart(2, '0');
    const day = pad(date.getDate());
    const month = pad(date.getMonth() + 1);
    const year = date.getFullYear();
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());

    const formatted = `${day}/${month}/${year} às ${hours}:${minutes}`;
    const fullDate = date.toLocaleDateString('pt-BR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    const full = `${fullDate} às ${hours}:${minutes}`;

    return {
        formatted,
        full,
        iso: date.toISOString()
    };
}

module.exports = {
    escapeHtml,
    formatInlineMarkdown,
    renderSafeCommentMarkdown,
    formatCommentDatePt
};
