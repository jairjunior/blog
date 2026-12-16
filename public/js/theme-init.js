/**
 * @fileoverview Pre-paint theme bootstrap (anti-FOUC, CSP-safe `script-src 'self'`).
 *
 * Runs synchronously in `<head>` before `tokens.css` paints to apply the stored
 * `localStorage` preference (`oob-theme`) or fall back to the OS color scheme
 * (`prefers-color-scheme: dark`), preventing any light-to-dark flash on navigation.
 */
(function bootstrapTheme() {
    const THEME_KEY = 'oob-theme';
    let theme = 'light';

    try {
        const stored = window.localStorage.getItem(THEME_KEY);
        if (stored === 'dark' || stored === 'light') {
            theme = stored;
        } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
            theme = 'dark';
        }
    } catch {
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
            theme = 'dark';
        }
    }

    document.documentElement.setAttribute('data-theme', theme);
})();
