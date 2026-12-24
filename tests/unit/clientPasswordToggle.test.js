/**
 * @file Unit tests for the password visibility toggle (`public/js/ui/password-toggle.js`).
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { setupJsdom } = require('../helpers/jsdomEnv');

const MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/ui/password-toggle.js')
).href;

describe('client password visibility toggle (public/js/ui/password-toggle.js)', () => {
    let cleanupDom = null;
    let controller = null;

    afterEach(() => {
        if (controller) {
            controller.destroy();
            controller = null;
        }
        if (cleanupDom) {
            cleanupDom();
            cleanupDom = null;
        }
    });

    it('toggles input type, SVG icon via DOM APIs, and ARIA state idempotently', async () => {
        const { dom, cleanup } = setupJsdom(`<!DOCTYPE html><html lang="pt-BR"><body>
            <div class="password-wrapper">
                <input id="pwd" type="password" value="Secret123!">
                <button type="button" class="btn-toggle-password" aria-label="Visualizar senha" title="Visualizar senha">
                    <svg aria-hidden="true"></svg>
                </button>
            </div>
        </body></html>`);
        cleanupDom = cleanup;

        const { initPasswordVisibilityToggles } = await import(MODULE_URL);
        controller = initPasswordVisibilityToggles(dom.window.document);
        // Calling twice verifies idempotency via dataset.toggleBound
        initPasswordVisibilityToggles(dom.window.document);

        const input = dom.window.document.getElementById('pwd');
        const button = dom.window.document.querySelector('button.btn-toggle-password');

        assert.equal(button.getAttribute('aria-pressed'), 'false');
        assert.equal(button.dataset.toggleBound, 'true');

        button.click();
        assert.equal(input.type, 'text');
        assert.equal(button.getAttribute('aria-pressed'), 'true');
        assert.equal(button.getAttribute('aria-label'), 'Ocultar senha');
        assert.equal(button.getAttribute('title'), 'Ocultar senha');
        assert.equal(button.querySelector('svg')?.getAttribute('aria-hidden'), 'true');

        button.click();
        assert.equal(input.type, 'password');
        assert.equal(button.getAttribute('aria-pressed'), 'false');
        assert.equal(button.getAttribute('aria-label'), 'Visualizar senha');

        controller.destroy();
        assert.equal(button.dataset.toggleBound, undefined);
        button.click();
        assert.equal(input.type, 'password');

        // Re-initializing after destroy should re-bind cleanly
        controller = initPasswordVisibilityToggles(dom.window.document);
        assert.equal(button.dataset.toggleBound, 'true');
        button.click();
        assert.equal(input.type, 'text');
    });
});
