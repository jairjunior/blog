/**
 * @fileoverview Primary header navigation, mobile lateral drawer, mobile
 * articles accordion, retractable category dock, and background inert/blur
 * locking for `<main>` and `<footer>`.
 */

/**
 * Initializes the main navigation bar (`#mainNavBar`), mobile drawer,
 * mobile articles accordion, category dock (`#categoryDock`), and background
 * inert + blur locking on `<main>` and `<footer>`.
 *
 * @param {MediaQueryList} desktopMediaQuery - Media query matching desktop (>= 1032px).
 * @param {object} [callbacks] - Decoupled coordination hooks for sibling header widgets.
 * @param {() => boolean} [callbacks.isSearchModalOpen] - Checks whether `#searchModal` is open.
 * @param {() => void} [callbacks.onBeforeOpenDrawer] - Invoked before opening the mobile drawer.
 * @returns {{ closeAll: () => void }} Controller exposing coordinated menu dismissal.
 */
export function initHeaderNavigation(
    desktopMediaQuery,
    { isSearchModalOpen = () => false, onBeforeOpenDrawer = () => {} } = {}
) {
    const mainNavBar = document.getElementById('mainNavBar');
    const burgerButton = document.getElementById('burgerButton');
    const articlesToggleButton = document.getElementById('articlesToggleButton');
    const mobileArticlesSubmenu = document.getElementById('mobileArticlesSubmenu');
    const articlesChevron = articlesToggleButton?.querySelector('.main-navbar-button-chevron');

    const categoryDock = document.getElementById('categoryDock');
    const categoryNavbar = document.getElementById('categoryNavbar');
    const categoryNavbarContent = document.getElementById('categoryNavbarContent');
    const categoryToggleBtn = document.getElementById('categoryToggleBtn');

    const inertTargets = document.querySelectorAll('[data-drawer-inert-target]');
    const mainElement = document.querySelector('main');
    const footerElement = document.querySelector('footer.site-footer');

    if (!mainNavBar || !burgerButton || !articlesToggleButton) {
        return { closeAll: () => {} };
    }

    /**
     * Returns the first focusable control inside the mobile drawer.
     *
     * @returns {HTMLElement | null}
     */
    const getFirstDrawerFocusable = () =>
        mainNavBar.querySelector('a[href], button:not([disabled]), input:not([disabled])');

    /**
     * Applies or removes blur(2px) and inert state on `<main>` and `<footer>`.
     * Preserves inert locking when the global search modal remains open.
     *
     * @param {boolean} isLocked - Whether drawer/dock overlay is active.
     */
    const setPageContentLocked = (isLocked) => {
        const effectiveInert = isLocked || isSearchModalOpen();

        if (mainElement) {
            mainElement.inert = effectiveInert;
            mainElement.classList.toggle('is-blurred', isLocked);
        }
        if (footerElement) {
            footerElement.inert = effectiveInert;
            footerElement.classList.toggle('is-blurred', isLocked);
        }
    };

    /**
     * Toggles the mobile articles accordion submenu inside the lateral drawer.
     *
     * @param {boolean} shouldOpen - Target open state.
     */
    const setMobileSubmenuState = (shouldOpen) => {
        if (!mobileArticlesSubmenu) return;

        mobileArticlesSubmenu.hidden = !shouldOpen;
        mobileArticlesSubmenu.inert = !shouldOpen;

        if (!desktopMediaQuery.matches) {
            articlesToggleButton.setAttribute('aria-expanded', String(shouldOpen));
            if (articlesChevron) {
                articlesChevron.classList.toggle('rotate-upwards', shouldOpen);
            }
        }
    };

    /**
     * Toggles the sliding category dock (`#categoryDock`) and manages focus/ARIA.
     *
     * @param {boolean} shouldOpen - Target open state.
     * @param {object} [options] - Focus restoration options.
     * @param {boolean} [options.restoreFocus=false] - Whether to return focus to the trigger.
     */
    const setCategoryDockState = (shouldOpen, { restoreFocus = false } = {}) => {
        if (!categoryDock || !categoryNavbar || !categoryNavbarContent) return;

        categoryDock.classList.toggle('is-open', shouldOpen);
        categoryNavbarContent.inert = !shouldOpen;

        if (categoryToggleBtn) {
            const label = shouldOpen ? 'Fechar menu de categorias' : 'Abrir menu de categorias';
            categoryToggleBtn.setAttribute('aria-expanded', String(shouldOpen));
            categoryToggleBtn.setAttribute('aria-label', label);
            categoryToggleBtn.setAttribute('title', label);
        }

        // On desktop, the "Artigos" nav button acts as the primary dock trigger
        if (desktopMediaQuery.matches) {
            articlesToggleButton.setAttribute('aria-expanded', String(shouldOpen));
            if (articlesChevron) {
                articlesChevron.classList.toggle('rotate-upwards', shouldOpen);
            }
        }

        const isDrawerOpen = mainNavBar.classList.contains('is-open');
        setPageContentLocked(shouldOpen || isDrawerOpen);

        if (shouldOpen) {
            const firstCategoryLink = categoryNavbarContent.querySelector('a[href]');
            if (firstCategoryLink) firstCategoryLink.focus();
        } else if (restoreFocus) {
            if (desktopMediaQuery.matches) {
                articlesToggleButton.focus();
            } else if (categoryToggleBtn) {
                categoryToggleBtn.focus();
            }
        }
    };

    /**
     * Toggles the mobile lateral navigation drawer (`#mainNavBar`) and locks
     * background landmarks while open.
     *
     * @param {boolean} shouldOpen - Target open state.
     * @param {object} [options] - Focus restoration options.
     * @param {boolean} [options.restoreFocus=true] - Whether to return focus to burgerButton.
     */
    const setMobileDrawerState = (shouldOpen, { restoreFocus = true } = {}) => {
        // Never keep the mobile drawer open across desktop breakpoints
        if (desktopMediaQuery.matches && shouldOpen) return;

        if (shouldOpen && categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false);
        }
        if (shouldOpen) {
            onBeforeOpenDrawer();
        }

        mainNavBar.classList.toggle('is-open', shouldOpen);
        mainNavBar.inert = desktopMediaQuery.matches ? false : !shouldOpen;

        inertTargets.forEach((element) => {
            element.inert = !desktopMediaQuery.matches && shouldOpen;
        });

        const isDockOpen = Boolean(categoryDock?.classList.contains('is-open'));
        setPageContentLocked(shouldOpen || isDockOpen);
        document.body.classList.toggle('drawer-open', shouldOpen);

        burgerButton.classList.toggle('is-open', shouldOpen);
        const burgerLabel = shouldOpen ? 'Fechar menu principal' : 'Abrir menu principal';
        burgerButton.setAttribute('aria-label', burgerLabel);
        burgerButton.setAttribute('title', burgerLabel);
        burgerButton.setAttribute('aria-expanded', String(shouldOpen));

        if (!shouldOpen) {
            setMobileSubmenuState(false);
        }

        if (shouldOpen) {
            const firstFocusable = getFirstDrawerFocusable();
            if (firstFocusable) firstFocusable.focus();
        } else if (restoreFocus && !desktopMediaQuery.matches) {
            burgerButton.focus();
        }
    };

    /**
     * Resets transient menu states and synchronizes inert/ARIA attributes
     * whenever the viewport crosses the 1032px breakpoint.
     */
    const syncViewportState = () => {
        const isDesktop = desktopMediaQuery.matches;

        setMobileDrawerState(false, { restoreFocus: false });
        setCategoryDockState(false);
        setMobileSubmenuState(false);

        if (isDesktop) {
            mainNavBar.inert = false;
            if (!isSearchModalOpen()) {
                inertTargets.forEach((element) => {
                    element.inert = false;
                });
            }
            if (categoryToggleBtn) categoryToggleBtn.inert = true;
            articlesToggleButton.setAttribute('aria-controls', 'categoryNavbar');
            articlesToggleButton.setAttribute('aria-expanded', 'false');
        } else {
            mainNavBar.inert = true;
            if (categoryToggleBtn) categoryToggleBtn.inert = false;
            articlesToggleButton.setAttribute('aria-controls', 'mobileArticlesSubmenu');
            articlesToggleButton.setAttribute('aria-expanded', 'false');
        }

        if (categoryNavbarContent) {
            categoryNavbarContent.inert = true;
        }
        if (mobileArticlesSubmenu) {
            mobileArticlesSubmenu.inert = true;
        }
    };

    syncViewportState();
    desktopMediaQuery.addEventListener('change', syncViewportState);

    burgerButton.addEventListener('click', (event) => {
        event.stopPropagation();
        const isCurrentlyOpen = mainNavBar.classList.contains('is-open');
        setMobileDrawerState(!isCurrentlyOpen, { restoreFocus: isCurrentlyOpen });
    });

    articlesToggleButton.addEventListener('click', (event) => {
        event.stopPropagation();

        if (desktopMediaQuery.matches) {
            const isDockOpen = Boolean(categoryDock?.classList.contains('is-open'));
            setCategoryDockState(!isDockOpen, { restoreFocus: isDockOpen });
        } else if (mobileArticlesSubmenu) {
            const isSubmenuOpen = !mobileArticlesSubmenu.hidden;
            setMobileSubmenuState(!isSubmenuOpen);
        }
    });

    if (categoryToggleBtn && categoryDock) {
        categoryToggleBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            if (desktopMediaQuery.matches) return;

            const isDockOpen = categoryDock.classList.contains('is-open');
            setCategoryDockState(!isDockOpen, { restoreFocus: isDockOpen });
        });
    }

    // Close drawer or category dock when clicking outside
    document.addEventListener('click', (event) => {
        if (!desktopMediaQuery.matches && mainNavBar.classList.contains('is-open')) {
            if (!mainNavBar.contains(event.target) && !burgerButton.contains(event.target)) {
                setMobileDrawerState(false, { restoreFocus: false });
            }
        }

        if (categoryDock?.classList.contains('is-open')) {
            const clickedInsideDock = categoryDock.contains(event.target);
            const clickedArticlesBtn = articlesToggleButton.contains(event.target);
            if (!clickedInsideDock && !clickedArticlesBtn) {
                setCategoryDockState(false, { restoreFocus: false });
            }
        }
    });

    // Close drawer or category dock on Escape
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;

        if (!desktopMediaQuery.matches && mainNavBar.classList.contains('is-open')) {
            setMobileDrawerState(false, { restoreFocus: true });
            return;
        }

        if (categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false, { restoreFocus: true });
        }
    });

    /**
     * Closes both the mobile drawer and the category dock cleanly (used when
     * sibling overlays such as `#searchModal` open to prevent inert conflicts).
     */
    const closeAll = () => {
        if (!desktopMediaQuery.matches && mainNavBar.classList.contains('is-open')) {
            setMobileDrawerState(false, { restoreFocus: false });
        }
        if (categoryDock?.classList.contains('is-open')) {
            setCategoryDockState(false, { restoreFocus: false });
        }
    };

    return { closeAll };
}
