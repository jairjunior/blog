/* ************************************************************************** */
/*                   CANONICAL EDITORIAL URLS UNIT TESTS                      */
/* ************************************************************************** */
/* Verifies relative and absolute editorial URL builders and cover image path */
/* resolution across legacy /img/ and structured /content/ assets.            */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    buildArticlePath,
    buildArticleUrl,
    buildCategoryPath,
    buildCategoryUrl,
    buildTagPath,
    buildTagUrl,
    buildArticleCoverPath,
    buildArticleCoverUrl
} = require('../../src/utils/editorialUrls');

describe('editorialUrls.js — Canonical Editorial URLs & Cover Paths', () => {
    it('builds relative and absolute article, category, and tag URLs', () => {
        const origin = 'https://outofbounds.com.br';

        assert.equal(
            buildArticlePath('engenharia-de-software', 'stack-e-heap'),
            '/artigos/engenharia-de-software/stack-e-heap'
        );
        assert.equal(
            buildArticlePath('engenharia-de-software', 'stack-e-heap', 'comments'),
            '/artigos/engenharia-de-software/stack-e-heap#comments'
        );
        assert.equal(
            buildArticlePath('engenharia-de-software', 'stack-e-heap', '#comments'),
            '/artigos/engenharia-de-software/stack-e-heap#comments'
        );
        assert.equal(
            buildArticleUrl('engenharia-de-software', 'stack-e-heap', origin),
            'https://outofbounds.com.br/artigos/engenharia-de-software/stack-e-heap'
        );

        assert.equal(buildCategoryPath('ciberseguranca'), '/artigos/ciberseguranca');
        assert.equal(
            buildCategoryUrl('ciberseguranca', origin),
            'https://outofbounds.com.br/artigos/ciberseguranca'
        );

        assert.equal(buildTagPath('owasp'), '/artigos/tag/owasp');
        assert.equal(buildTagUrl('owasp', origin), 'https://outofbounds.com.br/artigos/tag/owasp');
    });

    it('resolves legacy /img/ filenames and structured /content/ cover paths safely', () => {
        const origin = 'https://outofbounds.com.br';

        assert.equal(buildArticleCoverPath(null), null);
        assert.equal(buildArticleCoverPath('   '), null);
        assert.equal(buildArticleCoverUrl(null, origin), '');

        assert.equal(buildArticleCoverPath('cover-1.webp'), '/img/cover-1.webp');
        assert.equal(
            buildArticleCoverUrl('cover-1.webp', origin),
            'https://outofbounds.com.br/img/cover-1.webp'
        );

        assert.equal(
            buildArticleCoverPath(
                '/content/ES-01-stack-e-heap/ES-01-stack-e-heap-cover-image.webp'
            ),
            '/content/ES-01-stack-e-heap/ES-01-stack-e-heap-cover-image.webp'
        );
        assert.equal(
            buildArticleCoverUrl(
                '/content/ES-01-stack-e-heap/ES-01-stack-e-heap-cover-image.webp',
                origin
            ),
            'https://outofbounds.com.br/content/ES-01-stack-e-heap/ES-01-stack-e-heap-cover-image.webp'
        );
    });
});
