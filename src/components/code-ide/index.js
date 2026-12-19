/******************************************************************************
 * @fileoverview Portable Code-IDE Component — Public SSR Entry Point
 *
 * Self-contained, zero-dependency VS Code-inspired syntax highlighting and
 * multi-tab code viewer for server-side HTML hydration.
 *****************************************************************************/

const { resolveLanguageSpec, LANGUAGES } = require('./languages');
const { highlightCodeLines } = require('./lexer');
const { hydrateCodeIdeHtml } = require('./renderer');

module.exports = {
    hydrateCodeIdeHtml,
    highlightCodeLines,
    resolveLanguageSpec,
    LANGUAGES
};
