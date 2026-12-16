/**
 * @fileoverview Light/Dark Theme Controller (OS-first with localStorage override).
 *
 * Manages `<html data-theme="light|dark">` across all pages of outOfBounds:
 * - Respects OS `prefers-color-scheme` automatically until the user explicitly toggles
 * - Persists manual selection in `localStorage` (`oob-theme`) — 100% stateless
 * - Syncs all `[data-theme-toggle]` controls (top bar + mobile drawer + auth header),
 *   updating `aria-pressed`, `aria-label`, `title`, and drawer text labels dynamically
 * - Listens to live OS theme changes (when no manual override is saved) and
 *   cross-tab `storage` events so open tabs stay visually synchronized.
 */

export const THEME_STORAGE_KEY = 'oob-theme';
const VALID_THEMES = new Set(['light', 'dark']);

/**
 * Reads the persisted user theme preference from `localStorage`, if valid.
 *
 * @returns {'light' | 'dark' | null} Stored theme or `null` when following OS.
 */
export function getStoredTheme() {
    try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        return VALID_THEMES.has(stored) ? stored : null;
    } catch {
        return null;
    }
}

/**
 * Persists a validated theme choice to `localStorage` without throwing in
 * restricted/private browsing contexts.
 *
 * @param {'light' | 'dark'} theme - Theme to persist.
 */
export function persistTheme(theme) {
    if (!VALID_THEMES.has(theme)) return;
    try {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // Ignore storage quota or private-mode security errors
    }
}

/**
 * Detects the operating system's preferred color scheme.
 *
 * @returns {'light' | 'dark'} Current OS color scheme.
 */
export function getSystemTheme() {
    if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
        return 'dark';
    }
    return 'light';
}

/**
 * Resolves the effective theme (stored user preference takes priority over OS).
 *
 * @returns {'light' | 'dark'} Effective theme to apply.
 */
export function resolveTheme() {
    return getStoredTheme() || getSystemTheme();
}

/**
 * Synchronizes ARIA attributes, tooltips, and optional text labels on all
 * `[data-theme-toggle]` buttons inside `root`.
 *
 * @param {'light' | 'dark'} theme - Currently active theme.
 * @param {Document | HTMLElement} [root=document] - Scope to query buttons.
 */
export function syncThemeToggleButtons(theme, root = document) {
    const isDark = theme === 'dark';
    const nextActionLabel = isDark ? 'Ativar modo claro' : 'Ativar modo escuro';
    const drawerText = isDark ? 'Modo claro' : 'Modo escuro';

    root.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
        btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        btn.setAttribute('aria-label', nextActionLabel);
        btn.setAttribute('title', nextActionLabel);

        const labelEl = btn.querySelector('[data-theme-toggle-label]');
        if (labelEl) {
            labelEl.textContent = drawerText;
        }
    });
}

/**
 * Applies `theme` to `<html data-theme="...">` and updates all toggle buttons.
 *
 * @param {'light' | 'dark'} theme - Target theme.
 * @param {{ persist?: boolean, root?: Document | HTMLElement }} [options={}]
 * @returns {'light' | 'dark'} Applied theme.
 */
export function applyTheme(theme, { persist = false, root = document } = {}) {
    const safeTheme = VALID_THEMES.has(theme) ? theme : 'light';
    document.documentElement.setAttribute('data-theme', safeTheme);

    if (persist) {
        persistTheme(safeTheme);
    }

    syncThemeToggleButtons(safeTheme, root);
    return safeTheme;
}

/**
 * Toggles between `'light'` and `'dark'` and persists the explicit user choice.
 *
 * @param {Document | HTMLElement} [root=document] - Scope containing toggle buttons.
 * @returns {'light' | 'dark'} Newly active theme.
 */
export function toggleTheme(root = document) {
    const current = document.documentElement.getAttribute('data-theme') || resolveTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    return applyTheme(next, { persist: true, root });
}

/**
 * Initializes all `[data-theme-toggle]` buttons within `root`, binds OS color
 * scheme change tracking (when no manual preference is saved), and keeps theme
 * synchronized across browser tabs.
 *
 * @param {Document | HTMLElement} [root=document] - Scope to initialize.
 */
export function initThemeToggle(root = document) {
    applyTheme(resolveTheme(), { persist: false, root });

    root.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
        if (btn.dataset.themeBound === 'true') return;
        btn.dataset.themeBound = 'true';
        btn.addEventListener('click', () => {
            toggleTheme(root);
        });
    });

    if (typeof window !== 'undefined' && !window.__oobThemeListenersBound) {
        window.__oobThemeListenersBound = true;

        if (typeof window.matchMedia === 'function') {
            const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
            const handleOsChange = (event) => {
                // Only follow OS changes automatically if the user has not saved a manual override
                if (!getStoredTheme()) {
                    applyTheme(event.matches ? 'dark' : 'light', { persist: false });
                }
            };
            if (typeof darkQuery.addEventListener === 'function') {
                darkQuery.addEventListener('change', handleOsChange);
            }
        }

        window.addEventListener('storage', (event) => {
            if (event.key === THEME_STORAGE_KEY) {
                applyTheme(resolveTheme(), { persist: false });
            }
        });
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => initThemeToggle(document));
    } else {
        initThemeToggle(document);
    }
}
