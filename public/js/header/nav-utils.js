/**
 * @fileoverview Header utility helpers for responsive auth button tooltips
 * and active category highlighting in desktop/mobile navigation menus.
 */

/**
 * Removes redundant title tooltips from "Criar Conta" and "Entrar" buttons
 * when their text labels are visible (>= 1350px), restoring them in icon-only mode.
 *
 * @param {MediaQueryList} expandedAuthBtnMediaQuery - Media query for >= 1350px.
 */
export function initAuthButtonsTooltip(expandedAuthBtnMediaQuery) {
    const authButtons = [
        document.getElementById('topCreateAccountBtn'),
        document.getElementById('topLoginBtn')
    ].filter(Boolean);

    if (authButtons.length === 0) return;

    /** Synchronizes button `title` attributes with the current breakpoint. */
    const syncAuthTooltips = () => {
        const isExpanded = expandedAuthBtnMediaQuery.matches;

        authButtons.forEach((button) => {
            const compactTitle = button.dataset.compactTitle || button.getAttribute('title');
            if (!compactTitle) return;

            if (isExpanded) {
                button.removeAttribute('title');
            } else {
                button.setAttribute('title', compactTitle);
            }
        });
    };

    syncAuthTooltips();
    expandedAuthBtnMediaQuery.addEventListener('change', syncAuthTooltips);
}

/**
 * Highlights the active category link in both the desktop dock and mobile
 * accordion submenu based on the current URL pathname.
 */
export function highlightActiveCategory() {
    const segments = window.location.pathname.split('/');
    const targetIndex = segments.indexOf('artigos');
    if (targetIndex === -1) return;

    const urlCategory = segments[targetIndex + 1] ? `/${segments[targetIndex + 1]}` : '';
    const targetHref = `/artigos${urlCategory}`;

    const categoryLinks = document.querySelectorAll(
        '.category-navbar li a, .mobile-articles-submenu li a'
    );
    categoryLinks.forEach((link) => {
        if (link.getAttribute('href') === targetHref) {
            link.closest('li')?.classList.add('active');
            link.setAttribute('aria-current', 'page');
        }
    });
}
