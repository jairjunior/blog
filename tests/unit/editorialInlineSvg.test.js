/**
 * @file Unit tests for the editorial inline SVG hydrator (`src/utils/editorialInlineSvg.js`).
 *
 * Verifies path-traversal confinement (CWE-22), safe SVG normalization
 * (XML prolog stripping, `<script>`/event-handler rejection, accessible
 * fallback `aria-label`), and fail-open behavior on missing files.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    resolveSafeContentSvgPath,
    normalizeInlineSvgMarkup,
    hydrateEditorialInlineSvgs
} = require('../../src/utils/editorialInlineSvg');

describe('editorialInlineSvg.js — Editorial Inline SVG Hydrator', () => {
    let tempContentRoot;

    before(() => {
        tempContentRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oob-inline-svg-'));
        fs.mkdirSync(path.join(tempContentRoot, 'demo'), { recursive: true });
        fs.writeFileSync(
            path.join(tempContentRoot, 'demo', 'bench.svg'),
            '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path stroke="var(--text-primary, #111827)" d="M0 0L10 10"/></svg>',
            'utf8'
        );
        fs.writeFileSync(
            path.join(tempContentRoot, 'demo', 'unsafe.svg'),
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
            'utf8'
        );
    });

    after(() => {
        fs.rmSync(tempContentRoot, { recursive: true, force: true });
    });

    it('resolves valid /content/*.svg paths strictly inside contentRoot', () => {
        const resolved = resolveSafeContentSvgPath('/content/demo/bench.svg', tempContentRoot);
        assert.equal(resolved, path.join(tempContentRoot, 'demo', 'bench.svg'));
    });

    it('rejects path traversal, non-SVG extensions, and external URLs', () => {
        assert.equal(resolveSafeContentSvgPath('/content/../secret.svg', tempContentRoot), null);
        assert.equal(resolveSafeContentSvgPath('/content/demo/photo.webp', tempContentRoot), null);
        assert.equal(resolveSafeContentSvgPath('https://evil.test/x.svg', tempContentRoot), null);
        assert.equal(resolveSafeContentSvgPath('/content/demo/bench.svg\0', tempContentRoot), null);
    });

    it('strips XML prolog and injects role and aria-label when missing', () => {
        const normalized = normalizeInlineSvgMarkup(
            '<?xml version="1.0"?><svg viewBox="0 0 10 10"><rect /></svg>',
            'Diagrama de pilha'
        );
        assert.equal(
            normalized,
            '<svg viewBox="0 0 10 10" role="img" aria-label="Diagrama de pilha"><rect /></svg>'
        );
    });

    it('rejects SVG containing <script> or inline event handlers', () => {
        assert.equal(normalizeInlineSvgMarkup('<svg><script>alert(1)</script></svg>'), null);
        assert.equal(normalizeInlineSvgMarkup('<svg onload="alert(1)"><rect /></svg>'), null);
    });

    it('replaces <img data-inline-svg> with inline <svg> while leaving regular <img> untouched', () => {
        const html = [
            '<figure class="article-figure">',
            '<img src="/content/demo/bench.svg" alt="Bancada" data-inline-svg>',
            '<img src="/content/demo/bench.svg" alt="Static diagram">',
            '</figure>'
        ].join('');

        const result = hydrateEditorialInlineSvgs(html, { contentRoot: tempContentRoot });

        assert.ok(result.includes('stroke="var(--text-primary, #111827)"'));
        assert.ok(result.includes('aria-label="Bancada"'));
        assert.ok(result.includes('<img src="/content/demo/bench.svg" alt="Static diagram">'));
    });

    it('fails open and reports warning when SVG is missing or unsafe', () => {
        const warnings = [];
        const missingImg = '<img src="/content/demo/nope.svg" alt="Missing" data-inline-svg>';
        const unsafeImg = '<img src="/content/demo/unsafe.svg" alt="Unsafe" data-inline-svg>';

        const result = hydrateEditorialInlineSvgs(`${missingImg}${unsafeImg}`, {
            contentRoot: tempContentRoot,
            onMissingSvg: (src) => warnings.push(src)
        });

        assert.equal(result, `${missingImg}${unsafeImg}`);
        assert.deepEqual(warnings, ['/content/demo/nope.svg', '/content/demo/unsafe.svg']);
    });

    it('preserves viewBox aspect ratio when only width or only height is set on <img data-inline-svg>', () => {
        fs.writeFileSync(
            path.join(tempContentRoot, 'demo', 'rect.svg'),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><rect /></svg>',
            'utf8'
        );

        const byWidth = hydrateEditorialInlineSvgs(
            '<img src="/content/demo/rect.svg" width="120" data-inline-svg>',
            { contentRoot: tempContentRoot }
        );
        assert.ok(byWidth.includes('width="120" height="60" data-explicit-size="true"'));

        const byHeight = hydrateEditorialInlineSvgs(
            '<img src="/content/demo/rect.svg" height="40" data-inline-svg>',
            { contentRoot: tempContentRoot }
        );
        assert.ok(byHeight.includes('width="80" height="40" data-explicit-size="true"'));
    });
});
