/* ************************************************************************** */
/*                   JSDOM TEST ENVIRONMENT HELPER                            */
/* ************************************************************************** */
/* Sets up and tears down a clean jsdom browser global environment for unit   */
/* testing client-side ES modules under node:test.                            */
/* ************************************************************************** */

const { JSDOM } = require('jsdom');

const GLOBAL_KEYS = [
    'window',
    'document',
    'CustomEvent',
    'Event',
    'HTMLElement',
    'Node',
    'DOMParser',
    'location',
    'CSS'
];

/**
 * Mounts a fresh JSDOM instance onto `globalThis` and returns a teardown handle.
 *
 * @param {string} html - Initial document HTML markup.
 * @param {object} [options] - Optional JSDOM configuration.
 * @param {string} [options.url='http://localhost:3000/'] - Simulated page URL.
 * @returns {{ dom: JSDOM, cleanup: () => void }} Active JSDOM handle and cleanup function.
 */
function setupJsdom(html, { url = 'http://localhost:3000/' } = {}) {
    const dom = new JSDOM(html, { url });
    const previous = {};

    for (const key of GLOBAL_KEYS) {
        previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    }

    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.CustomEvent = dom.window.CustomEvent;
    globalThis.Event = dom.window.Event;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Node = dom.window.Node;
    globalThis.DOMParser = dom.window.DOMParser;
    globalThis.location = dom.window.location;
    globalThis.CSS = {
        escape: (value) => String(value).replace(/([^\w-])/g, '\\$1')
    };

    const cleanup = () => {
        dom.window.close();
        for (const key of GLOBAL_KEYS) {
            if (previous[key]) {
                Object.defineProperty(globalThis, key, previous[key]);
            } else {
                delete globalThis[key];
            }
        }
    };

    return { dom, cleanup };
}

/**
 * Creates a mock `fetch` response object compatible with `public/js/core/http.js`.
 *
 * @param {number} status - HTTP status code.
 * @param {object} payload - JSON response payload.
 * @returns {object} Minimal Fetch Response double.
 */
function createJsonResponse(status, payload) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: {
            get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : null)
        },
        json: async () => payload
    };
}

/**
 * Flushes pending microtasks and macrotasks so async DOM event handlers settle.
 *
 * @returns {Promise<void>}
 */
function flushAsync() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

module.exports = {
    setupJsdom,
    createJsonResponse,
    flushAsync
};
