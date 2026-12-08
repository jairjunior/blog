/******************************************************************************
 * @fileoverview Lexical Comment Filter (Private Blocklist — ReDoS-Safe)
 *
 * Pre-publication moderation filter enforcing `docs/product/business-rules.md` Section 3.3:
 * - Loads blocked words and phrases from a private, gitignored plain-text file
 *   configured via `COMMENT_BLOCKLIST_PATH` (default: `config/comment-blocklist.txt`)
 * - Normalizes diacritics (NFD), case, basic leetspeak substitutions, and
 *   excessive repeated characters in linear time O(n) (CWE-1333 ReDoS-safe)
 * - Matches strictly on whole-word and exact-phrase boundaries to prevent
 *   Scunthorpe-style false positives on technical vocabulary
 * - Supports dependency injection (`setBlocklistTerms` / `compileBlocklist`)
 *   for deterministic, offline unit and integration testing
 *****************************************************************************/

const fs = require('node:fs');
const path = require('node:path');
const env = require('../config/env');

const PROJECT_ROOT = path.resolve(__dirname, '../..');

const LEETSPEAK_MAP = Object.freeze({
    '@': 'a',
    $: 's',
    0: 'o',
    1: 'i',
    3: 'e',
    4: 'a',
    5: 's',
    7: 't'
});

/**
 * Strips Unicode diacritics and lowercases input text in linear time.
 *
 * @param {string} value - Raw text string.
 * @returns {string} Lowercased ASCII-folded string.
 */
function foldDiacritics(value) {
    return String(value)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Applies common leetspeak character substitutions (`4->a`, `3->e`, `0->o`, etc.)
 * to catch basic obfuscation attempts.
 *
 * @param {string} value - Lowercased, diacritic-folded string.
 * @returns {string} Leetspeak-decoded string.
 */
function decodeLeetspeak(value) {
    let result = '';
    for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        result += LEETSPEAK_MAP[ch] || ch;
    }
    return result;
}

/**
 * Generates candidate token forms to counter stretched-letter evasions
 * (e.g., `"merdaaaa"` -> `"merda"`, `"porraaaa"` -> `"porra"`) while
 * preserving legitimate double-letter words (avoiding turning `"ass"` into `"as"`).
 *
 * @param {string} token - Single normalized alphanumeric token.
 * @returns {string[]} Distinct candidate token strings to match against the blocklist.
 */
function expandTokenCandidates(token) {
    const candidates = new Set([token]);

    const collapsedSingle = token.replace(/(.)\1{2,}/g, '$1');
    const collapsedDouble = token.replace(/(.)\1{2,}/g, '$1$1');
    candidates.add(collapsedSingle);
    candidates.add(collapsedDouble);

    const decoded = decodeLeetspeak(token);
    if (decoded !== token) {
        candidates.add(decoded);
        candidates.add(decoded.replace(/(.)\1{2,}/g, '$1'));
        candidates.add(decoded.replace(/(.)\1{2,}/g, '$1$1'));
    }

    return Array.from(candidates);
}

/**
 * Splits folded text into whole-word tokens preserving `@` and `$` inside
 * words so leetspeak tokens like `b@stard` or `$hit` remain intact.
 *
 * @param {string} text - Raw input text.
 * @returns {string[]} Normalized token array.
 */
function tokenize(text) {
    const folded = foldDiacritics(text);
    return folded.split(/[^a-z0-9@$]+/).filter(Boolean);
}

/**
 * Compiles a list of raw blocked words and multi-word phrases into an indexed
 * structure (`words` Set + `phrases` array) for fast O(n) evaluation.
 *
 * @param {string[]} rawTerms - Array of blocked words or phrases.
 * @returns {{ words: Set<string>, phrases: string[] }} Compiled blocklist.
 */
function compileBlocklist(rawTerms = []) {
    const words = new Set();
    const phrasesSet = new Set();

    for (const rawTerm of rawTerms) {
        if (typeof rawTerm !== 'string') continue;
        const trimmed = rawTerm.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        const tokens = tokenize(trimmed).map((token) =>
            decodeLeetspeak(token).replace(/(.)\1{2,}/g, '$1')
        );
        if (tokens.length === 0) continue;

        if (tokens.length === 1) {
            words.add(tokens[0]);
        } else {
            phrasesSet.add(tokens.join(' '));
        }
    }

    return {
        words,
        phrases: Array.from(phrasesSet)
    };
}

/**
 * Parses a plain-text blocklist file (one term or phrase per line, `#` comments
 * supported) and returns a compiled blocklist. Fails open with an empty list if
 * the file does not exist so CI and fresh environments stay resilient.
 *
 * @param {string} filePath - Relative (to project root) or absolute file path.
 * @returns {{ words: Set<string>, phrases: string[] }} Compiled blocklist.
 */
function loadBlocklistFromFile(filePath) {
    if (!filePath || typeof filePath !== 'string') {
        return compileBlocklist([]);
    }

    const resolvedPath = path.isAbsolute(filePath)
        ? filePath
        : path.resolve(PROJECT_ROOT, filePath);

    if (!fs.existsSync(resolvedPath)) {
        return compileBlocklist([]);
    }

    const content = fs.readFileSync(resolvedPath, 'utf8');
    return compileBlocklist(content.split(/\r?\n/));
}

let cachedBlocklist = null;

/**
 * Lazily loads and caches the active runtime blocklist from disk.
 *
 * @returns {{ words: Set<string>, phrases: string[] }} Active compiled blocklist.
 */
function getActiveBlocklist() {
    if (!cachedBlocklist) {
        cachedBlocklist = loadBlocklistFromFile(env.comments.blocklistPath);
    }
    return cachedBlocklist;
}

/**
 * Overrides or resets the cached runtime blocklist (used in unit/integration tests
 * to inject controlled synthetic terms without storing profanity in Git).
 *
 * @param {string[] | null} terms - Array of terms to compile, or `null` to reset cache.
 */
function setBlocklistTerms(terms) {
    cachedBlocklist = terms === null ? null : compileBlocklist(terms);
}

/**
 * Checks whether the provided comment text contains any blocked word or phrase
 * according to whole-word and exact-phrase boundary matching.
 *
 * @param {string} text - Comment content to inspect.
 * @param {{ words: Set<string>, phrases: string[] }} [customBlocklist] - Optional explicit compiled blocklist.
 * @returns {boolean} True if at least one blocked term or phrase is detected.
 */
function containsBlockedTerms(text, customBlocklist) {
    if (typeof text !== 'string' || text.trim().length === 0) {
        return false;
    }

    const blocklist = customBlocklist || getActiveBlocklist();
    if (blocklist.words.size === 0 && blocklist.phrases.length === 0) {
        return false;
    }

    const rawTokens = tokenize(text);
    if (rawTokens.length === 0) {
        return false;
    }

    // 1. Check single-word blocklist against each token and its obfuscation variants
    for (const rawToken of rawTokens) {
        const candidates = expandTokenCandidates(rawToken);
        for (const candidate of candidates) {
            if (blocklist.words.has(candidate)) {
                return true;
            }
        }
    }

    // 2. Check multi-word phrases against normalized space-delimited token streams
    if (blocklist.phrases.length > 0) {
        const normalizedSingle = ` ${rawTokens
            .map((t) => decodeLeetspeak(t).replace(/(.)\1{2,}/g, '$1'))
            .join(' ')} `;
        const normalizedDouble = ` ${rawTokens
            .map((t) => decodeLeetspeak(t).replace(/(.)\1{2,}/g, '$1$1'))
            .join(' ')} `;

        for (const phrase of blocklist.phrases) {
            const boundedPhrase = ` ${phrase} `;
            if (
                normalizedSingle.includes(boundedPhrase) ||
                normalizedDouble.includes(boundedPhrase)
            ) {
                return true;
            }
        }
    }

    return false;
}

module.exports = {
    foldDiacritics,
    decodeLeetspeak,
    compileBlocklist,
    loadBlocklistFromFile,
    getActiveBlocklist,
    setBlocklistTerms,
    containsBlockedTerms
};
