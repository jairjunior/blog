/******************************************************************************
 * @fileoverview Technical Article Reading Time Metric Utility
 *
 * Centralizes the canonical word-count and reading-time estimation rule for
 * outOfBounds technical articles. Uses 200 words per minute (WPM), calibrated
 * for dense software engineering / cybersecurity prose with code blocks and
 * architectural diagrams (lower than the 250 WPM fiction average).
 *****************************************************************************/

const TECHNICAL_READING_WPM = 200;
const MIN_READING_MINUTES = 1;

/**
 * Strips `<script>` / `<style>` blocks, HTML tags, and common entities from an
 * article HTML body and returns the number of readable words.
 *
 * @param {unknown} rawHtml - Article HTML content string.
 * @returns {number} Count of whitespace-delimited words.
 */
function countArticleWords(rawHtml) {
    if (typeof rawHtml !== 'string' || rawHtml.trim().length === 0) {
        return 0;
    }

    const plainText = rawHtml
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(?:nbsp|mdash|ndash|ldquo|rdquo|quot|amp|lt|gt|#\d+);/gi, ' ')
        .trim();

    if (!plainText) {
        return 0;
    }

    return plainText.split(/\s+/).filter(Boolean).length;
}

/**
 * Estimates reading time in whole minutes for a technical article HTML body.
 * Always returns at least 1 minute for non-empty content (or `null` when empty).
 *
 * @param {unknown} rawHtml - Article HTML content string.
 * @param {{ wordsPerMinute?: number }} [options={}]
 * @returns {number | null} Estimated reading time in minutes, or `null` if empty.
 */
function estimateReadingMinutes(rawHtml, { wordsPerMinute = TECHNICAL_READING_WPM } = {}) {
    const words = countArticleWords(rawHtml);
    if (words === 0) {
        return null;
    }
    const safeWpm =
        Number.isFinite(wordsPerMinute) && wordsPerMinute > 0
            ? wordsPerMinute
            : TECHNICAL_READING_WPM;
    return Math.max(MIN_READING_MINUTES, Math.ceil(words / safeWpm));
}

/**
 * Formats an estimated reading time in natural PT-BR (e.g., `"14 min de leitura"`).
 *
 * @param {number | null | undefined} minutes - Estimated minutes.
 * @returns {string} Formatted PT-BR label or `''` when unavailable.
 */
function formatReadingTime(minutes) {
    if (!Number.isFinite(minutes) || minutes < 1) {
        return '';
    }
    return `${Math.round(minutes)} min de leitura`;
}

module.exports = {
    TECHNICAL_READING_WPM,
    MIN_READING_MINUTES,
    countArticleWords,
    estimateReadingMinutes,
    formatReadingTime
};
