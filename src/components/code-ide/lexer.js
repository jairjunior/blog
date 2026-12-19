/******************************************************************************
 * @fileoverview Portable Code-IDE Component — Linear Single-Pass Lexer
 *
 * Zero-dependency, O(n) single-pass syntax highlighter immune to ReDoS.
 * Decodes HTML entities from raw `<code>` blocks, emits strictly HTML-escaped
 * `<span class="code-ide-tok-*">` tokens (CWE-79 XSS-safe), and splits output
 * cleanly into per-line HTML strings so line numbers never leak into copied text.
 *****************************************************************************/

/**
 * Escapes HTML special characters to guarantee XSS-safe output (CWE-79).
 *
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Decodes common HTML entities found inside editorial `<code>` blocks so the
 * lexer operates on true source characters before re-escaping each token.
 *
 * @param {string} value
 * @returns {string}
 */
function decodeHtmlEntities(value) {
    return String(value)
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&amp;/g, '&');
}

/**
 * Wraps a raw token slice in a semantic highlight span, splitting across
 * newlines so every rendered line remains self-contained and valid HTML.
 *
 * @param {string} text - Raw token text.
 * @param {string | null} tokenClass - Semantic token suffix (e.g. `'kw'`, `'cmt'`), or `null` for plain.
 * @param {string[]} lines - Accumulator array of rendered line HTML strings.
 */
function emitToken(text, tokenClass, lines) {
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i += 1) {
        if (i > 0) {
            lines.push('');
        }
        const chunk = parts[i];
        if (!chunk) continue;
        const escaped = escapeHtml(chunk);
        lines[lines.length - 1] += tokenClass
            ? `<span class="code-ide-tok-${tokenClass}">${escaped}</span>`
            : escaped;
    }
}

function isIdentStart(ch) {
    return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}

function isIdentChar(ch) {
    return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch) {
    return ch >= '0' && ch <= '9';
}

function isHexChar(ch) {
    return isDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F') || ch === '_';
}

/**
 * Tokenizes general programming languages (Java, JS/TS, C/C++, C#, Python,
 * Go, Rust, SQL, Bash, CSS) in a single O(n) pass.
 *
 * @param {string} code
 * @param {object} langSpec
 * @returns {string[]}
 */
function tokenizeCode(code, langSpec) {
    const lines = [''];
    const len = code.length;
    const { commentStyle, keywords, types, booleans, caseInsensitiveKeywords, mode } = langSpec;
    let i = 0;

    while (i < len) {
        const ch = code[i];
        const next = code[i + 1] || '';

        // 1. Line comments: `//`, `#` (Python/Bash/YAML), `--` (SQL)
        if (
            (commentStyle === 'c' && ch === '/' && next === '/') ||
            (commentStyle === 'sql' && ch === '-' && next === '-') ||
            (commentStyle === 'hash' && ch === '#')
        ) {
            let end = code.indexOf('\n', i);
            if (end === -1) end = len;
            emitToken(code.slice(i, end), 'cmt', lines);
            i = end;
            continue;
        }

        // 2. Block comments: `/* ... */`
        if ((commentStyle === 'c' || commentStyle === 'sql') && ch === '/' && next === '*') {
            const closeIdx = code.indexOf('*/', i + 2);
            const end = closeIdx === -1 ? len : closeIdx + 2;
            emitToken(code.slice(i, end), 'cmt', lines);
            i = end;
            continue;
        }

        // 3. C/C++ preprocessor directives (`#include`, `#define`)
        if (commentStyle === 'c' && ch === '#' && (langSpec.id === 'c' || langSpec.id === 'cpp')) {
            let end = i + 1;
            while (end < len && isIdentChar(code[end])) end += 1;
            emitToken(code.slice(i, end), 'ann', lines);
            i = end;
            continue;
        }

        // 4. Annotations / Decorators / CSS at-rules (`@Override`, `@media`)
        if (ch === '@' && isIdentStart(next)) {
            let end = i + 2;
            while (end < len && (isIdentChar(code[end]) || code[end] === '-')) end += 1;
            emitToken(code.slice(i, end), 'ann', lines);
            i = end;
            continue;
        }

        // 5. Quoted strings (`"..."`, `'...'`, `` `...` ``)
        if (ch === '"' || ch === "'" || ch === '`') {
            const quote = ch;
            let end = i + 1;
            while (end < len) {
                if (code[end] === '\\' && end + 1 < len) {
                    end += 2;
                    continue;
                }
                if (code[end] === quote) {
                    end += 1;
                    break;
                }
                if (quote !== '`' && code[end] === '\n') {
                    break;
                }
                end += 1;
            }
            emitToken(code.slice(i, end), 'str', lines);
            i = end;
            continue;
        }

        // 6. Numbers (hex, binary, decimal, float, underscore separators)
        if (isDigit(ch)) {
            let end = i + 1;
            if (ch === '0' && (next === 'x' || next === 'X' || next === 'b' || next === 'B')) {
                end += 1;
                while (end < len && isHexChar(code[end])) end += 1;
            } else {
                while (end < len && (isDigit(code[end]) || code[end] === '_')) end += 1;
                if (code[end] === '.' && isDigit(code[end + 1] || '')) {
                    end += 1;
                    while (end < len && (isDigit(code[end]) || code[end] === '_')) end += 1;
                }
                if (
                    (code[end] === 'e' || code[end] === 'E') &&
                    (isDigit(code[end + 1] || '') ||
                        ((code[end + 1] === '+' || code[end + 1] === '-') &&
                            isDigit(code[end + 2] || '')))
                ) {
                    end += 2;
                    while (end < len && isDigit(code[end])) end += 1;
                }
                if (end < len && /[fFdDlLuU]/.test(code[end])) {
                    end += 1;
                }
            }
            emitToken(code.slice(i, end), 'num', lines);
            i = end;
            continue;
        }

        // 7. Identifiers, keywords, types, booleans, and function calls
        if (isIdentStart(ch) || (mode === 'css' && ch === '-' && next === '-')) {
            let end = i + 1;
            while (end < len && (isIdentChar(code[end]) || (mode === 'css' && code[end] === '-'))) {
                end += 1;
            }
            const word = code.slice(i, end);
            const lookup = caseInsensitiveKeywords ? word.toUpperCase() : word;

            // Peek ahead (skipping spaces) to detect function calls `foo(` or CSS properties `color:`
            let peek = end;
            while (peek < len && (code[peek] === ' ' || code[peek] === '\t')) peek += 1;

            let tokenClass = null;
            if (booleans && booleans.has(lookup)) {
                tokenClass = 'num';
            } else if (keywords && keywords.has(lookup)) {
                tokenClass = 'kw';
            } else if (types && types.has(lookup)) {
                tokenClass = 'type';
            } else if (mode === 'css' && code[peek] === ':') {
                tokenClass = 'prop';
            } else if (code[peek] === '(') {
                tokenClass = 'fn';
            } else if (
                mode === 'code' &&
                word.length > 1 &&
                word[0] >= 'A' &&
                word[0] <= 'Z' &&
                /[a-z]/.test(word)
            ) {
                tokenClass = 'type';
            }

            emitToken(word, tokenClass, lines);
            i = end;
            continue;
        }

        // 8. Plain character (operators, punctuation, whitespace, newlines)
        emitToken(ch, null, lines);
        i += 1;
    }

    return lines;
}

/**
 * Tokenizes JSON with distinct property keys, string values, numbers, and booleans.
 *
 * @param {string} code
 * @returns {string[]}
 */
function tokenizeJson(code) {
    const lines = [''];
    const len = code.length;
    let i = 0;

    while (i < len) {
        const ch = code[i];

        if (ch === '"') {
            let end = i + 1;
            while (end < len) {
                if (code[end] === '\\' && end + 1 < len) {
                    end += 2;
                    continue;
                }
                if (code[end] === '"') {
                    end += 1;
                    break;
                }
                end += 1;
            }
            let peek = end;
            while (peek < len && (code[peek] === ' ' || code[peek] === '\t')) peek += 1;
            const isPropertyKey = code[peek] === ':';
            emitToken(code.slice(i, end), isPropertyKey ? 'prop' : 'str', lines);
            i = end;
            continue;
        }

        if (isDigit(ch) || (ch === '-' && isDigit(code[i + 1] || ''))) {
            let end = i + 1;
            while (end < len && /[0-9.eE+-]/.test(code[end])) end += 1;
            emitToken(code.slice(i, end), 'num', lines);
            i = end;
            continue;
        }

        if (isIdentStart(ch)) {
            let end = i + 1;
            while (end < len && isIdentChar(code[end])) end += 1;
            const word = code.slice(i, end);
            const isLiteral = word === 'true' || word === 'false' || word === 'null';
            emitToken(word, isLiteral ? 'num' : null, lines);
            i = end;
            continue;
        }

        emitToken(ch, null, lines);
        i += 1;
    }

    return lines;
}

/**
 * Tokenizes HTML/XML markup (`<!-- comments -->`, `<tag attr="val">`).
 *
 * @param {string} code
 * @returns {string[]}
 */
function tokenizeMarkup(code) {
    const lines = [''];
    const len = code.length;
    let i = 0;

    while (i < len) {
        if (code.startsWith('<!--', i)) {
            const closeIdx = code.indexOf('-->', i + 4);
            const end = closeIdx === -1 ? len : closeIdx + 3;
            emitToken(code.slice(i, end), 'cmt', lines);
            i = end;
            continue;
        }

        if (code[i] === '<' && (isIdentStart(code[i + 1] || '') || code[i + 1] === '/')) {
            const closeIdx = code.indexOf('>', i + 1);
            const end = closeIdx === -1 ? len : closeIdx + 1;
            const tagSlice = code.slice(i, end);

            // Highlight tag name, attributes, and quoted attribute values inside `<...>`
            let pos = 0;
            const tagMatch = /^<\/?[a-zA-Z][-a-zA-Z0-9:]*/.exec(tagSlice);
            if (tagMatch) {
                emitToken(tagMatch[0], 'tag', lines);
                pos = tagMatch[0].length;
            }
            while (pos < tagSlice.length) {
                const c = tagSlice[pos];
                if (c === '"' || c === "'") {
                    let sEnd = pos + 1;
                    while (sEnd < tagSlice.length && tagSlice[sEnd] !== c) sEnd += 1;
                    if (sEnd < tagSlice.length) sEnd += 1;
                    emitToken(tagSlice.slice(pos, sEnd), 'str', lines);
                    pos = sEnd;
                } else if (isIdentStart(c)) {
                    let aEnd = pos + 1;
                    while (
                        aEnd < tagSlice.length &&
                        (isIdentChar(tagSlice[aEnd]) ||
                            tagSlice[aEnd] === '-' ||
                            tagSlice[aEnd] === ':')
                    ) {
                        aEnd += 1;
                    }
                    emitToken(tagSlice.slice(pos, aEnd), 'attr', lines);
                    pos = aEnd;
                } else {
                    emitToken(c, c === '>' || c === '/' ? 'tag' : null, lines);
                    pos += 1;
                }
            }
            i = end;
            continue;
        }

        emitToken(code[i], null, lines);
        i += 1;
    }

    return lines;
}

/**
 * Tokenizes YAML (`# comments`, `key: value`, strings, numbers, booleans).
 *
 * @param {string} code
 * @returns {string[]}
 */
function tokenizeYaml(code) {
    const rawLines = code.split('\n');
    return rawLines.map((rawLine) => {
        const lineAcc = [''];
        const trimmed = rawLine.trimStart();
        if (trimmed.startsWith('#')) {
            emitToken(rawLine, 'cmt', lineAcc);
            return lineAcc[0];
        }

        const keyMatch = /^(\s*(?:-\s+)?)([a-zA-Z0-9_.-]+)(\s*:)(.*)$/.exec(rawLine);
        if (keyMatch) {
            emitToken(keyMatch[1], null, lineAcc);
            emitToken(keyMatch[2], 'prop', lineAcc);
            emitToken(keyMatch[3], null, lineAcc);
            const rest = keyMatch[4];
            if (rest) {
                const subLines = tokenizeCode(rest, {
                    commentStyle: 'hash',
                    mode: 'code',
                    keywords: new Set([]),
                    types: new Set([]),
                    booleans: new Set(['true', 'false', 'null', 'yes', 'no'])
                });
                lineAcc[0] += subLines[0];
            }
            return lineAcc[0];
        }

        emitToken(rawLine, null, lineAcc);
        return lineAcc[0];
    });
}

/**
 * Highlights raw (or HTML-entity-encoded) source code according to `langSpec`,
 * returning an array of XSS-safe HTML strings (one entry per source line).
 *
 * @param {string} rawCode - Raw inner contents of a `<code>` element.
 * @param {object} langSpec - Language specification from `resolveLanguageSpec()`.
 * @returns {string[]} Highlighted HTML lines.
 */
function highlightCodeLines(rawCode, langSpec) {
    const decoded = decodeHtmlEntities(String(rawCode || ''))
        .replace(/\r\n?/g, '\n')
        .replace(/^\n/, '')
        .replace(/\n$/, '');

    if (!decoded) {
        return [''];
    }

    switch (langSpec.mode) {
        case 'json':
            return tokenizeJson(decoded);
        case 'markup':
            return tokenizeMarkup(decoded);
        case 'yaml':
            return tokenizeYaml(decoded);
        case 'plain':
            return decoded.split('\n').map((line) => escapeHtml(line));
        default:
            return tokenizeCode(decoded, langSpec);
    }
}

module.exports = {
    escapeHtml,
    decodeHtmlEntities,
    highlightCodeLines
};
