/**
 * @fileoverview Global site header entry point.
 * Coordinates responsive navigation controls rendered by `partials/header.ejs`:
 * mobile drawer, article accordion, category dock, auth button tooltips,
 * profile dropdown, and the global search modal.
 */

import { initHeaderNavigation } from './header/navigation.js';
import { initSearchModal } from './header/search-modal.js';
import { initProfileDropdown } from './header/profile-dropdown.js';
import { initAuthButtonsTooltip, highlightActiveCategory } from './header/nav-utils.js';

document.addEventListener('DOMContentLoaded', () => {
    const DESKTOP_BREAKPOINT = 1032;
    const EXPANDED_AUTH_BTN_BREAKPOINT = 1350;
    const desktopMediaQuery = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);
    const expandedAuthBtnMediaQuery = window.matchMedia(
        `(min-width: ${EXPANDED_AUTH_BTN_BREAKPOINT}px)`
    );

    const profileController = initProfileDropdown();
    let navController = { closeAll: () => {} };

    const searchModalController = initSearchModal({
        onBeforeOpen: () => {
            profileController.close();
            navController.closeAll();
        }
    });

    navController = initHeaderNavigation(desktopMediaQuery, {
        isSearchModalOpen: () => searchModalController.isOpen(),
        onBeforeOpenDrawer: () => profileController.close()
    });

    initAuthButtonsTooltip(expandedAuthBtnMediaQuery);
    highlightActiveCategory();
});
