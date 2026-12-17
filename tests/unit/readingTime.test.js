/* ************************************************************************** */
/*                   TECHNICAL READING TIME METRIC TESTS                      */
/* ************************************************************************** */
/* Verifies HTML/script stripping, word counting, 200 WPM technical reading   */
/* estimation, minimum 1-minute floor, and PT-BR formatting.                  */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    TECHNICAL_READING_WPM,
    countArticleWords,
    estimateReadingMinutes,
    formatReadingTime
} = require('../../src/utils/readingTime');

describe('readingTime.js — Technical Article Reading Time Metric', () => {
    it('strips HTML tags, script/style blocks, and entities before counting words', () => {
        const html = `
            <h2>1. Introdução</h2>
            <p>Stack &mdash; e <strong>Heap</strong> na memória RAM.</p>
            <script src="/content/ES-01-stack-e-heap/ES-01-animations.js" defer></script>
            <style>.ignored { color: red; }</style>
        `;
        // "1." "Introdução" "Stack" "e" "Heap" "na" "memória" "RAM." => 8 words
        assert.equal(countArticleWords(html), 8);
    });

    it('estimates reading minutes using 200 WPM technical calibration with 1-minute minimum', () => {
        assert.equal(TECHNICAL_READING_WPM, 200);
        assert.equal(estimateReadingMinutes(''), null);
        assert.equal(estimateReadingMinutes('<p>Texto curto.</p>'), 1);

        const words450 = `<p>${Array(450).fill('palavra').join(' ')}</p>`;
        // ceil(450 / 200) = 3
        assert.equal(estimateReadingMinutes(words450), 3);

        const words2600 = `<p>${Array(2600).fill('termo').join(' ')}</p>`;
        // ceil(2600 / 200) = 13
        assert.equal(estimateReadingMinutes(words2600), 13);
    });

    it('formats reading time cleanly in PT-BR', () => {
        assert.equal(formatReadingTime(14), '14 min de leitura');
        assert.equal(formatReadingTime(1), '1 min de leitura');
        assert.equal(formatReadingTime(null), '');
        assert.equal(formatReadingTime(0), '');
    });
});
