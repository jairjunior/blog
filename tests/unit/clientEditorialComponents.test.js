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
            assert.ok(dom.window.customElements.get('mem-stack-overflow'));
            assert.ok(dom.window.customElements.get('mem-heap-fragmentacao'));
            assert.ok(dom.window.customElements.get('mem-calculadora-pedido'));

            // 1. Mount and interact with <mem-stack-overflow>
            const stackEl = dom.window.document.createElement('mem-stack-overflow');
            dom.window.document.body.appendChild(stackEl);
            assert.equal(stackEl.shadowRoot.adoptedStyleSheets.length, 2);
            assert.equal(stackEl.shadowRoot.querySelector('style'), null);
            stackEl.shadowRoot.getElementById('btn-step').click();
            assert.equal(
                stackEl.shadowRoot.getElementById('count-val').textContent,
                '1 / 7 (sim.)'
            );

            // 2. Mount and interact with <mem-heap-fragmentacao>
            const heapEl = dom.window.document.createElement('mem-heap-fragmentacao');
            dom.window.document.body.appendChild(heapEl);
            assert.equal(heapEl.shadowRoot.adoptedStyleSheets.length, 2);
            assert.equal(heapEl.shadowRoot.querySelector('style'), null);
            assert.equal(
                heapEl.shadowRoot
                    .getElementById('free-merged')
                    .classList.contains('is-initially-hidden'),
                true
            );
            heapEl.shadowRoot.getElementById('btn-compact').click();
            assert.equal(heapEl.shadowRoot.getElementById('max-contig').textContent, '300 MB');

            // 3. Mount and interact with <mem-calculadora-pedido>
            const calcEl = dom.window.document.createElement('mem-calculadora-pedido');
            dom.window.document.body.appendChild(calcEl);
            assert.equal(calcEl.shadowRoot.adoptedStyleSheets.length, 2);
            assert.equal(calcEl.shadowRoot.querySelector('style'), null);
            calcEl.shadowRoot.getElementById('btn-next').click();
            assert.equal(
                calcEl.shadowRoot.getElementById('step-counter').textContent,
                'Passo 1 / 7'
            );
        } finally {
            dom.window.close();
        }
    });
});
