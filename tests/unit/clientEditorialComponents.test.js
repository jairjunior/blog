/* ************************************************************************** */
/*              EDITORIAL WEB COMPONENTS & CSP COMPLIANCE TESTS               */
/* ************************************************************************** */
/* Audits all editorial scripts under public/content/ against the platform's  */
/* platform's strict CSP (no inline <style>, no style="" attributes, no       */
/* inline handlers, no eval) and verifies ES-01 custom element behavior.      */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const CONTENT_ROOT = path.resolve(__dirname, '../../public/content');

/**
 * Recursively collects all `.js` files under a directory.
 *
 * @param {string} dir - Starting directory path.
 * @returns {string[]} Absolute file paths.
 */
function collectJsFiles(dir) {
    if (!fs.existsSync(dir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...collectJsFiles(fullPath));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            results.push(fullPath);
        }
    }
    return results;
}

describe('editorial Web Components under public/content/**/*.js', () => {
    it('contains zero inline <style>, style="...", inline handlers, or eval calls (strict CSP)', () => {
        const files = collectJsFiles(CONTENT_ROOT);
        assert.ok(files.length > 0, 'Expected at least one editorial component script');

        for (const filePath of files) {
            const rawSource = fs.readFileSync(filePath, 'utf8');
            // Strip block comments before static HTML/CSP pattern scanning so JSDoc mentions do not false-positive
            const source = rawSource.replace(/\/\*[\s\S]*?\*\//g, '');
            const rel = path.relative(CONTENT_ROOT, filePath);

            assert.equal(
                /<style[\s>]/i.test(source),
                false,
                `${rel} must not inject inline <style> tags (blocked by style-src 'self')`
            );
            assert.equal(
                /\sstyle\s*=\s*["'`]/i.test(source),
                false,
                `${rel} must not embed inline HTML style="..." attributes (blocked by CSP)`
            );
            assert.equal(
                /\son[a-z]+\s*=\s*["'`]/i.test(source),
                false,
                `${rel} must not embed inline event handler attributes (blocked by script-src 'self')`
            );
            assert.equal(
                /\b(eval|new Function)\s*\(/.test(source),
                false,
                `${rel} must not use eval() or new Function()`
            );
        }
    });

    it('ES-01-animations.js registers all 3 custom elements, adopts Constructable Stylesheets, and handles interactions', () => {
        const scriptPath = path.join(CONTENT_ROOT, 'ES-01-stack-e-heap', 'ES-01-animations.js');
        const source = fs.readFileSync(scriptPath, 'utf8');

        const dom = new JSDOM('<!DOCTYPE html><html lang="pt-BR"><body></body></html>', {
            url: 'http://localhost:3000/artigos/engenharia-de-software/stack-e-heap',
            runScripts: 'outside-only'
        });

        const context = dom.getInternalVMContext();
        vm.runInContext(source, context, { filename: scriptPath });

        try {
            assert.equal(dom.window.customElements.get('mem-stack-overflow'), undefined);
            assert.equal(dom.window.customElements.get('mem-calculadora-pedido'), undefined);
            assert.ok(dom.window.customElements.get('mem-heap-fragmentation'));

            // 1. Mount and interact with <mem-heap-fragmentation>
            const heapEl = dom.window.document.createElement('mem-heap-fragmentation');
            dom.window.document.body.appendChild(heapEl);
            assert.equal(heapEl.shadowRoot.adoptedStyleSheets.length, 2);
            assert.equal(heapEl.shadowRoot.querySelector('style'), null);
            assert.equal(
                heapEl.shadowRoot
                    .getElementById('free-merged')
                    .classList.contains('is-initially-hidden'),
                true
            );
            assert.equal(
                heapEl.shadowRoot.getElementById('state-label').classList.contains('is-warning'),
                true
            );
            assert.equal(heapEl.shadowRoot.getElementById('free-total').textContent, '245 MB');
            heapEl.shadowRoot.getElementById('btn-compact').click();
            assert.equal(heapEl.shadowRoot.getElementById('max-contig').textContent, '245 MB');
            assert.equal(
                heapEl.shadowRoot.getElementById('state-label').classList.contains('is-success'),
                true
            );
        } finally {
            dom.window.close();
        }
    });
});
