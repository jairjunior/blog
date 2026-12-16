/* ************************************************************************** */
/*                   CLIENT HORIZONTAL CARD RAIL TESTS                        */
/* ************************************************************************** */
/* Verifies overflow detection (auto-hiding arrows), boundary disabled states */
/* at start/middle/end, and click-to-scroll behavior in horizontal-rail.js.   */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { setupJsdom } = require('../helpers/jsdomEnv');

const RAIL_MODULE_URL = pathToFileURL(
    path.resolve(__dirname, '../../public/js/ui/horizontal-rail.js')
).href;

const RAIL_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <div class="horizontal-rail-shell" data-horizontal-rail>
    <button id="prevBtn" type="button" class="horizontal-rail-btn is-hidden" data-rail-prev disabled></button>
    <div id="railTrack" data-rail-track>
      <article class="article-card"></article>
      <article class="article-card"></article>
      <article class="article-card"></article>
      <article class="article-card"></article>
      <article class="article-card"></article>
    </div>
    <button id="nextBtn" type="button" class="horizontal-rail-btn is-hidden" data-rail-next disabled></button>
  </div>
</body>
</html>`;

describe('client horizontal-rail.js — Horizontal Card Rail Controls', () => {
    let dom;
    let cleanup;
    let initHorizontalRails;
    let syncHorizontalRailControls;

    beforeEach(async () => {
        ({ dom, cleanup } = setupJsdom(RAIL_HTML));
        ({ initHorizontalRails, syncHorizontalRailControls } = await import(RAIL_MODULE_URL));
    });

    afterEach(() => {
        cleanup();
    });

    it('hides both arrows when all cards fit without horizontal overflow', () => {
        const { document } = dom.window;
        const track = document.getElementById('railTrack');
        const prevBtn = document.getElementById('prevBtn');
        const nextBtn = document.getElementById('nextBtn');

        Object.defineProperty(track, 'clientWidth', { value: 1000, configurable: true });
        Object.defineProperty(track, 'scrollWidth', { value: 1000, configurable: true });

        syncHorizontalRailControls(track, prevBtn, nextBtn);

        assert.equal(prevBtn.classList.contains('is-hidden'), true);
        assert.equal(nextBtn.classList.contains('is-hidden'), true);
        assert.equal(prevBtn.disabled, true);
        assert.equal(nextBtn.disabled, true);
    });

    it('shows arrows when overflow exists, disables edges at start/end, and scrolls on click', () => {
        const { document, Event } = dom.window;
        const track = document.getElementById('railTrack');
        const prevBtn = document.getElementById('prevBtn');
        const nextBtn = document.getElementById('nextBtn');

        let scrollLeftValue = 0;
        Object.defineProperty(track, 'clientWidth', { value: 1000, configurable: true });
        Object.defineProperty(track, 'scrollWidth', { value: 1260, configurable: true });
        Object.defineProperty(track, 'scrollLeft', {
            get: () => scrollLeftValue,
            set: (val) => {
                scrollLeftValue = Math.max(0, Math.min(260, val));
            },
            configurable: true
        });
        track.firstElementChild.getBoundingClientRect = () => ({ width: 240 });
        track.scrollBy = ({ left }) => {
            track.scrollLeft = scrollLeftValue + left;
        };

        initHorizontalRails(document);

        // Start boundary: prev disabled, next enabled
        assert.equal(prevBtn.classList.contains('is-hidden'), false);
        assert.equal(nextBtn.classList.contains('is-hidden'), false);
        assert.equal(prevBtn.disabled, true);
        assert.equal(nextBtn.disabled, false);

        // Click next -> scrolls forward to middle (240px)
        nextBtn.click();
        assert.equal(scrollLeftValue, 240);
        assert.equal(prevBtn.disabled, false);
        assert.equal(nextBtn.disabled, false);

        // Scroll to right end (260px) -> next disabled, prev enabled
        scrollLeftValue = 260;
        track.dispatchEvent(new Event('scroll'));
        assert.equal(prevBtn.disabled, false);
        assert.equal(nextBtn.disabled, true);
    });
});
