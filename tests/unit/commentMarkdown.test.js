/******************************************************************************
 * @fileoverview Unit Tests for `src/utils/commentMarkdown.js`
 *
 * Verifies:
 * - Safe inline Markdown (`**bold**`, `*italic*`, `_italic_`, `~~strike~~`, `` `code` ``)
 * - Preservation of `snake_case` identifiers and literal markers inside backticks
 * - Block elements (`> blockquote`, `- ` / `* ` lists, paragraphs, line breaks)
 * - Native Unicode emoji preservation (`🚀`, `🔥`, `👏`)
 * - Strict XSS / HTML Injection prevention (CWE-79) and no arbitrary link rendering
 * - Friendly PT-BR comment date formatting (`DD/MM/YYYY às HH:mm`)
 *****************************************************************************/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    renderSafeCommentMarkdown,
    formatCommentDatePt
} = require('../../src/utils/commentMarkdown');

describe('commentMarkdown.js — Safe Comment Markdown & Friendly Dates', () => {
    describe('renderSafeCommentMarkdown()', () => {
        it('renders bold, italic, strikethrough, and inline code while preserving snake_case', () => {
            const input =
                'Texto **negrito**, *itálico*, _outro itálico_, ~~tachado~~, `const x = 1` e `foo_bar_baz` com var_name_ok.';
            const html = renderSafeCommentMarkdown(input);

            assert.equal(
                html,
                '<p>Texto <strong>negrito</strong>, <em>itálico</em>, <em>outro itálico</em>, <s>tachado</s>, <code>const x = 1</code> e <code>foo_bar_baz</code> com var_name_ok.</p>'
            );
        });

        it('shields Markdown syntax inside inline code spans from unintended formatting', () => {
            const html = renderSafeCommentMarkdown('Use `**literal**` e `~~raw~~` no código.');
            assert.equal(
                html,
                '<p>Use <code>**literal**</code> e <code>~~raw~~</code> no código.</p>'
            );
        });

        it('renders blockquotes, bullet lists, paragraphs, and native Unicode emojis', () => {
            const input = [
                'Ótimo artigo! 🚀🔥',
                '',
                '> Primeira linha citada',
                '> Segunda linha com **destaque**',
                '',
                '- Item um 👏',
                '* Item dois com `código`'
            ].join('\n');

            const html = renderSafeCommentMarkdown(input);
            assert.equal(
                html,
                '<p>Ótimo artigo! 🚀🔥</p><blockquote><p>Primeira linha citada<br>Segunda linha com <strong>destaque</strong></p></blockquote><ul><li>Item um 👏</li><li>Item dois com <code>código</code></li></ul>'
            );
        });

        it('neutralizes XSS / HTML injection and refuses to render arbitrary links (CWE-79)', () => {
            const malicious = [
                '<script>alert("xss")</script>',
                '**<img src=x onerror=alert(1)>**',
                `[clique](${'javascript'}:alert(1))`
            ].join('\n');

            const html = renderSafeCommentMarkdown(malicious);

            assert.equal(html.includes('<script>'), false);
            assert.equal(html.includes('<img '), false);
            assert.equal(html.includes('<a '), false);
            assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
            assert.ok(html.includes('<strong>&lt;img src=x onerror=alert(1)&gt;</strong>'));
        });

        it('returns empty string safely for blank or non-string inputs', () => {
            assert.equal(renderSafeCommentMarkdown(''), '');
            assert.equal(renderSafeCommentMarkdown('   \n  '), '');
            assert.equal(renderSafeCommentMarkdown(null), '');
            assert.equal(renderSafeCommentMarkdown(undefined), '');
        });
    });

    describe('formatCommentDatePt()', () => {
        it('formats valid Date instances into concise DD/MM/YYYY às HH:mm plus full tooltip and ISO', () => {
            const sample = new Date(2026, 11, 7, 9, 5, 0); // 07/12/2026 09:05 local
            const result = formatCommentDatePt(sample);

            assert.equal(result.formatted, '07/12/2026 às 09:05');
            assert.ok(result.full.includes('2026'));
            assert.ok(result.full.includes('09:05'));
            assert.equal(result.iso, sample.toISOString());
        });

        it('returns empty fields safely when date input is invalid', () => {
            assert.deepEqual(formatCommentDatePt('not-a-date'), {
                formatted: '',
                full: '',
                iso: ''
            });
        });
    });
});
