/* ************************************************************************** */
/*                   CLIENT LIGHT/DARK THEME CONTROLLER TESTS                 */
/* ************************************************************************** */
/* Verifies pre-paint theme-init.js (anti-FOUC, OS fallback, localStorage)    */
/* and public/js/ui/theme.js (sync across header/drawer buttons & OS change). */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { setupJsdom } = require('../helpers/jsdomEnv');

const THEME_INIT_SOURCE = fs.readFileSync(
    path.resolve(__dirname, '../../public/js/theme-init.js'),
    'utf8'
);
const THEME_MODULE_URL = pathToFileURL(path.resolve(__dirname, '../../public/js/ui/theme.js')).href;

const PAGE_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <button id="headerThemeToggleBtn" type="button" data-theme-toggle aria-pressed="false" aria-label="Ativar modo escuro" title="Ativar modo escuro"></button>
  <button id="mobileThemeToggleBtn" type="button" data-theme-toggle aria-pressed="false" aria-label="Ativar modo escuro" title="Ativar modo escuro">
    <span data-theme-toggle-label>Modo escuro</span>
  </button>
</body>
</html>`;

describe('client theme-init.js & ui/theme.js — OS-First Theme & Persistence', () => {
    let dom;
    let cleanup;
    let themeModule;
    let osPrefersDark;
    let mediaChangeListeners;

    beforeEach(async () => {
        osPrefersDark = false;
        mediaChangeListeners = [];
        ({ dom, cleanup } = setupJsdom(PAGE_HTML));

        dom.window.matchMedia = () => ({
            get matches() {
                return osPrefersDark;
            },
            addEventListener: (_event, cb) => {
                mediaChangeListeners.push(cb);
            }
        });

        themeModule = await import(`${THEME_MODULE_URL}?t=${Date.now()}_${Math.random()}`);
    });

    afterEach(() => {
        cleanup();
    });

    it('theme-init.js applies OS dark theme when no stored preference exists and honors stored overrides', () => {
        const runBootstrap = () =>
            vm.runInNewContext(THEME_INIT_SOURCE, {
                window: dom.window,
                document: dom.window.document
            });

        osPrefersDark = true;
        runBootstrap();
        assert.equal(dom.window.document.documentElement.getAttribute('data-theme'), 'dark');

        // Explicit stored 'light' overrides OS dark
        dom.window.localStorage.setItem('oob-theme', 'light');
        runBootstrap();
        assert.equal(dom.window.document.documentElement.getAttribute('data-theme'), 'light');

        // Corrupted stored value falls back cleanly to OS preference
        dom.window.localStorage.setItem('oob-theme', 'neon-invalid');
        runBootstrap();
        assert.equal(dom.window.document.documentElement.getAttribute('data-theme'), 'dark');
    });

    it('follows OS on first visit without persisting, then syncs all toggle buttons and persists on click', () => {
        const { document } = dom.window;
        const headerBtn = document.getElementById('headerThemeToggleBtn');
        const mobileBtn = document.getElementById('mobileThemeToggleBtn');
        const mobileLabel = mobileBtn.querySelector('[data-theme-toggle-label]');

        osPrefersDark = true;
        themeModule.initThemeToggle(document);

        // Followed OS dark automatically, nothing persisted yet
        assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
        assert.equal(dom.window.localStorage.getItem('oob-theme'), null);
        assert.equal(headerBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(headerBtn.getAttribute('aria-label'), 'Ativar modo claro');
        assert.equal(mobileLabel.textContent, 'Modo claro');

        // Live OS change to light updates automatically since no manual override exists
        osPrefersDark = false;
        mediaChangeListeners.forEach((cb) => cb({ matches: false }));
        assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
        assert.equal(mobileLabel.textContent, 'Modo escuro');

        // Clicking mobile drawer button switches to dark, persists, and syncs header button too
        mobileBtn.click();
        assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
        assert.equal(dom.window.localStorage.getItem('oob-theme'), 'dark');
        assert.equal(headerBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(mobileBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(mobileLabel.textContent, 'Modo claro');

        // Subsequent OS change must NOT overwrite the user's explicit choice
        mediaChangeListeners.forEach((cb) => cb({ matches: false }));
        assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    });
});
