/**
 * @file Unit tests for the centralized editorial glossary loader and SSR
 * `<editorial-tip>` hydrator (`src/utils/editorialGlossary.js`).
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
    GLOSSARY_PATH,
    GLOSSARY_TEXT_LIMITS,
    normalizeGlossaryKey,
    validateGlossaryEntryText,
    buildGlossaryIndex,
    hydrateEditorialTipsHtml,
    extractEditorialTipArticleSlugs,
    hydrateEditorialTipArticlesHtml
} = require('../../src/utils/editorialGlossary');

describe('editorialGlossary.js — Centralized Editorial Glossary & SSR Hydration', () => {
    it('keeps src/data/editorial-glossary.json valid, well-formed, and sorted alphabetically', () => {
        const raw = JSON.parse(fs.readFileSync(GLOSSARY_PATH, 'utf8'));
        const keys = Object.keys(raw);
        const sorted = [...keys].sort((a, b) => a.localeCompare(b));

        assert.deepEqual(keys, sorted, 'glossary keys should remain in alphabetical order');
        assert.ok(keys.length > 0);

        for (const [key, entry] of Object.entries(raw)) {
            assert.equal(typeof entry, 'object', `entry "${key}" must be an object`);
            const hasAcronym = typeof entry.acronym === 'string' && entry.acronym.trim().length > 0;
            const hasConcept = typeof entry.concept === 'string' && entry.concept.trim().length > 0;
            assert.ok(
                hasAcronym || hasConcept,
                `entry "${key}" must define a non-empty "acronym" or "concept"`
            );
            if (hasAcronym) {
                const check = validateGlossaryEntryText(entry.acronym);
                assert.equal(
                    check.valid,
                    true,
                    `entry "${key}.acronym" exceeds limits: ${check.violations.join(', ')}`
                );
            }
            if (hasConcept) {
                const check = validateGlossaryEntryText(entry.concept);
                assert.equal(
                    check.valid,
                    true,
                    `entry "${key}.concept" exceeds limits: ${check.violations.join(', ')}`
                );
            }
            if (entry.aliases !== undefined) {
                assert.ok(
                    Array.isArray(entry.aliases) &&
                        entry.aliases.every((a) => typeof a === 'string' && a.trim().length > 0),
                    `entry "${key}" aliases must be an array of non-empty strings`
                );
            }
        }
    });

    it('normalizes accents, casing, and whitespace consistently', () => {
        assert.equal(normalizeGlossaryKey('memória RAM'), 'memoria-ram');
        assert.equal(normalizeGlossaryKey('  API  '), 'api');
        assert.equal(normalizeGlossaryKey('JVM'), 'jvm');
    });

    it('hydrates acronym vs concept (default when kind omitted), supports aliases, overrides, and graceful fallbacks', () => {
        const glossary = buildGlossaryIndex({
            api: {
                acronym: '<em>Application Programming Interface</em>.',
                concept: 'Contrato padronizado entre sistemas.'
            },
            'memoria-ram': {
                aliases: ['ram'],
                acronym: '<em>Random Access Memory</em>.',
                concept: 'Memória principal e volátil.'
            },
            thread: {
                concept: 'Menor unidade de execução.'
            }
        });
        const missingTerms = [];

        const inputHtml = [
            '<p><editorial-tip term="memória RAM" kind="acronym">RAM</editorial-tip></p>',
            '<p><editorial-tip term="ram" kind="concept">memória RAM</editorial-tip></p>',
            '<p><editorial-tip term="thread">thread</editorial-tip></p>',
            '<p><editorial-tip term="thread" kind="acronym">thread</editorial-tip></p>',
            '<p><editorial-tip term="api" text="Override pontual">API</editorial-tip></p>',
            '<p><editorial-tip term="closure">closure</editorial-tip></p>'
        ].join('\n');

        const output = hydrateEditorialTipsHtml(inputHtml, glossary, {
            onMissingTerm: (term) => missingTerms.push(term)
        });

        assert.match(
            output,
            /<editorial-tip term="memória RAM" kind="acronym" text="&lt;em&gt;Random Access Memory&lt;\/em&gt;\.">RAM<\/editorial-tip>/
        );
        assert.match(
            output,
            /<editorial-tip term="ram" kind="concept" text="Memória principal e volátil\.">memória RAM<\/editorial-tip>/
        );
        assert.match(
            output,
            /<editorial-tip term="thread" text="Menor unidade de execução\.">thread<\/editorial-tip>/
        );
        assert.match(
            output,
            /<editorial-tip term="thread" kind="acronym" text="Menor unidade de execução\.">thread<\/editorial-tip>/
        );
        assert.match(
            output,
            /<editorial-tip term="api" text="Override pontual">API<\/editorial-tip>/
        );
        assert.match(output, /<editorial-tip term="closure">closure<\/editorial-tip>/);
        assert.deepEqual(missingTerms, ['closure']);
    });

    it('extracts unique article slugs and hydrates <editorial-tip article="slug"> with canonical links and covers', () => {
        const html = [
            '<p>Veja <editorial-tip article="cliente-servidor">cliente-servidor</editorial-tip>.</p>',
            '<p>Repete <editorial-tip article="cliente-servidor">aqui</editorial-tip> e <editorial-tip article="nao-publicado">draft</editorial-tip>.</p>',
            '<p>Ignora inválido <editorial-tip article="../bad">bad</editorial-tip>.</p>'
        ].join('\n');

        assert.deepEqual(extractEditorialTipArticleSlugs(html), [
            'cliente-servidor',
            'nao-publicado'
        ]);

        const previewsBySlug = new Map([
            [
                'cliente-servidor',
                {
                    slug: 'cliente-servidor',
                    title: 'Arquitetura Cliente-Servidor',
                    cover_image: '/content/ES-02/cover.webp',
                    category_slug: 'engenharia-de-software',
                    category_name: 'Engenharia de Software'
                }
            ]
        ]);
        const missing = [];
        const hydrated = hydrateEditorialTipArticlesHtml(html, previewsBySlug, {
            onMissingArticle: (slug) => missing.push(slug)
        });

        assert.match(
            hydrated,
            /data-article-href="\/artigos\/engenharia-de-software\/cliente-servidor"/
        );
        assert.match(hydrated, /data-article-title="Arquitetura Cliente-Servidor"/);
        assert.match(hydrated, /data-article-category="Engenharia de Software"/);
        assert.match(hydrated, /data-article-cover="\/content\/ES-02\/cover\.webp"/);
        assert.deepEqual(missing, ['nao-publicado', '../bad']);
    });

    it('enforces glossary maxChars limit on visible text (ignoring inline HTML tags)', () => {
        const taggedShort = '<strong>Stack</strong> e <em>Heap</em> em <code>RAM</code>.';
        const shortCheck = validateGlossaryEntryText(taggedShort);
        assert.equal(shortCheck.valid, true);
        assert.equal(shortCheck.metrics.chars, 'Stack e Heap em RAM.'.length);

        const tooLong = 'a'.repeat(GLOSSARY_TEXT_LIMITS.maxChars + 1);
        const charFail = validateGlossaryEntryText(tooLong);
        assert.equal(charFail.valid, false);
        assert.match(charFail.violations[0], /chars 331\/330/);
    });

    it('degrades <editorial-tip> with an invalid kind to plain prose and invokes onInvalidKind', () => {
        const glossary = buildGlossaryIndex({
            api: {
                acronym: 'Application Programming Interface',
                concept: 'Contrato de comunicação.'
            }
        });
        const invalidKinds = [];
        const html = [
            '<p><editorial-tip term="api" kind="invalido">API</editorial-tip></p>',
            '<p><editorial-tip kind="foo" text="Texto qualquer">Termo</editorial-tip></p>'
        ].join('\n');

        const output = hydrateEditorialTipsHtml(html, glossary, {
            onInvalidKind: (kind) => invalidKinds.push(kind)
        });

        assert.deepEqual(invalidKinds, ['invalido', 'foo']);
        assert.ok(output.includes('<editorial-tip data-tip-invalid="true">API</editorial-tip>'));
        assert.ok(output.includes('<editorial-tip data-tip-invalid="true">Termo</editorial-tip>'));
        assert.ok(!output.includes('Contrato de comunicação.'));
        assert.ok(!output.includes('Texto qualquer'));
    });
});
