/**
 * @fileoverview Global site header entry point.
 * Coordinates responsive navigation controls rendered by `partials/header.ejs`:
 * mobile drawer, article accordion, category dock, auth button tooltips,
 * profile dropdown, global search modal, and left reader activity drawer.
 */

import { initHeaderNavigation } from './header/navigation.js';
import { initSearchModal } from './header/search-modal.js';
import { initSearchFormValidation } from './header/search-validation.js';
import { initProfileDropdown } from './header/profile-dropdown.js';
import { initAccountDrawer } from './header/account-drawer.js';
import { initAuthButtonsTooltip, highlightActiveCategory } from './header/nav-utils.js';
import { initHorizontalRails } from './ui/horizontal-rail.js';
import { initEditorialAccordions } from './ui/editorial-accordion.js';
import { initBackToTop } from './ui/back-to-top.js';

document.addEventListener('DOMContentLoaded', () => {
    const DESKTOP_BREAKPOINT = 1032;
    const EXPANDED_AUTH_BTN_BREAKPOINT = 1350;
    const desktopMediaQuery = window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT}px)`);
    const expandedAuthBtnMediaQuery = window.matchMedia(
        `(min-width: ${EXPANDED_AUTH_BTN_BREAKPOINT}px)`
    );

    const profileController = initProfileDropdown();
    let navController = { closeAll: () => {} };
    let accountDrawerController = { isOpen: () => false, close: () => {} };

    const searchModalController = initSearchModal({
        onBeforeOpen: () => {
            profileController.close();
            navController.closeAll();
            accountDrawerController.close();
        }
    });

    accountDrawerController = initAccountDrawer({
        onBeforeOpen: () => {
            profileController.close();
            navController.closeAll();
        }
    });

    navController = initHeaderNavigation(desktopMediaQuery, {
        isSearchModalOpen: () => searchModalController.isOpen() || accountDrawerController.isOpen(),
        onBeforeOpenDrawer: () => {
            profileController.close();
            accountDrawerController.close();
        }
    });

    initSearchFormValidation();
    initAuthButtonsTooltip(expandedAuthBtnMediaQuery);
    highlightActiveCategory();
    initHorizontalRails();
    initEditorialAccordions();
    initBackToTop();
});
