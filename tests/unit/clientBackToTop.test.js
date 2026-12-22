/**
 * @file Unit tests for the floating Back-to-Top shortcut (`public/js/ui/back-to-top.js`).
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { setupJsdom } = require('../helpers/jsdomEnv');

const MODULE_URL = pathToFileURL(path.resolve(__dirname, '../../public/js/ui/back-to-top.js')).href;

describe('client back-to-top shortcut (public/js/ui/back-to-top.js)', () => {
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

    it('returns null gracefully when #backToTopBtn is absent', async () => {
        const { cleanup } = setupJsdom('<!DOCTYPE html><html lang="pt-BR"><body></body></html>');
        cleanupDom = cleanup;

        const { initBackToTop } = await import(MODULE_URL);
        assert.equal(initBackToTop(), null);
    });

    it('reveals after 320px scroll, manages idle opacity, bounces once at bottom, and scrolls smoothly on click', async (t) => {
        const { dom, cleanup } = setupJsdom(`<!DOCTYPE html><html lang="pt-BR"><body>
            <header>Header</header>
            <button type="button" id="backToTopBtn" hidden>Topo</button>
        </body></html>`);
        cleanupDom = cleanup;

        let scrollYValue = 0;
        Object.defineProperty(global.window, 'scrollY', {
            configurable: true,
            get: () => scrollYValue
        });
        Object.defineProperty(global.window, 'innerHeight', {
            configurable: true,
            get: () => 800
        });
        Object.defineProperty(dom.window.document.documentElement, 'scrollHeight', {
            configurable: true,
            get: () => 2000
        });

        const scrollCalls = [];
        global.window.scrollTo = (options) => {
            scrollCalls.push(options);
        };
        global.window.matchMedia = () => ({ matches: false });
        global.window.requestAnimationFrame = (cb) => {
            cb();
            return 1;
        };

        t.mock.timers.enable({ apis: ['setTimeout'] });

        const { initBackToTop } = await import(MODULE_URL);
        controller = initBackToTop();
        const button = dom.window.document.getElementById('backToTopBtn');

        // Initially hidden at scrollY = 0
        assert.equal(button.hidden, true);
        assert.equal(button.classList.contains('is-visible'), false);

        // Still hidden at exact threshold (320px)
        scrollYValue = 320;
        controller.update({ fromScroll: true });
        assert.equal(button.hidden, true);

        // Visible above 320px and highlighted during scroll
        scrollYValue = 321;
        controller.update({ fromScroll: true });
        assert.equal(button.hidden, false);
        assert.equal(button.classList.contains('is-visible'), true);
        assert.equal(button.classList.contains('is-scrolling'), true);
        assert.equal(button.classList.contains('is-bouncing'), false);

        // Returns to idle translucent state 1000ms after scrolling stops
        t.mock.timers.tick(999);
        assert.equal(button.classList.contains('is-scrolling'), true);
        t.mock.timers.tick(1);
        assert.equal(button.classList.contains('is-scrolling'), false);

        // Hitting the bottom (maxScrollY = 1200) triggers bounce and keeps full opacity
        scrollYValue = 1198;
        controller.update({ fromScroll: true });
        assert.equal(button.classList.contains('is-bouncing'), true);
        assert.equal(button.classList.contains('is-scrolling'), true);

        // Idle countdown must NOT expire while bounce animation is still in progress
        t.mock.timers.tick(499);
        assert.equal(button.classList.contains('is-bouncing'), true);
        assert.equal(button.classList.contains('is-scrolling'), true);

        // At 500ms bounce ends and the 1000ms idle countdown begins
        t.mock.timers.tick(1);
        assert.equal(button.classList.contains('is-bouncing'), false);
        assert.equal(button.classList.contains('is-scrolling'), true);

        t.mock.timers.tick(999);
        assert.equal(button.classList.contains('is-scrolling'), true);
        t.mock.timers.tick(1);
        assert.equal(button.classList.contains('is-scrolling'), false);

        // Small overscroll/jitter within 40px hysteresis does not re-trigger bounce
        scrollYValue = 1170;
        controller.update({ fromScroll: true });
        scrollYValue = 1200;
        controller.update({ fromScroll: true });
        assert.equal(button.classList.contains('is-bouncing'), false);

        // Scrolling above hysteresis (>40px from bottom) and returning re-arms bounce
        scrollYValue = 1100;
        controller.update({ fromScroll: true });
        scrollYValue = 1200;
        controller.update({ fromScroll: true });
        assert.equal(button.classList.contains('is-bouncing'), true);
        t.mock.timers.tick(500);
        assert.equal(button.classList.contains('is-bouncing'), false);

        // Keyboard click (detail === 0) scrolls smoothly and focuses <header>
        const keyClick = new dom.window.MouseEvent('click', { bubbles: true, detail: 0 });
        button.dispatchEvent(keyClick);
        assert.deepEqual(scrollCalls[0], { top: 0, behavior: 'smooth' });
        assert.equal(dom.window.document.activeElement.tagName, 'HEADER');

        // Respects prefers-reduced-motion: reduce (auto scroll, no bounce)
        global.window.matchMedia = () => ({ matches: true });
        scrollYValue = 1000;
        controller.update({ fromScroll: true });
        scrollYValue = 1200;
        controller.update({ fromScroll: true });
        assert.equal(button.classList.contains('is-bouncing'), false);

        const mouseClick = new dom.window.MouseEvent('click', { bubbles: true, detail: 1 });
        button.dispatchEvent(mouseClick);
        assert.deepEqual(scrollCalls[1], { top: 0, behavior: 'auto' });

        // Hides immediately when reduced motion is active and scroll returns <= 320px
        scrollYValue = 100;
        controller.update({ fromScroll: true });
        assert.equal(button.classList.contains('is-visible'), false);
        assert.equal(button.hidden, true);
    });
});
