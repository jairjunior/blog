/**
 * @fileoverview Global header search modal (`#searchModal`) controller.
 * Synchronizes `aria-expanded` across both guest and authenticated trigger
 * buttons and delegates focus trapping/dismissal to `createModalController`.
 */

import { createModalController } from '../ui/modal.js';

/**
 * Initializes the global search modal via the shared modal controller.
 *
 * @param {object} [options] - Coordination callbacks.
 * @param {() => void} [options.onBeforeOpen] - Hook run immediately before opening.
 * @returns {{ isOpen: () => boolean }} Minimal state query API.
 */
export function initSearchModal({ onBeforeOpen = () => {} } = {}) {
    const searchTriggers = [
        document.getElementById('topSearchBtnLoggedUser'),
        document.getElementById('topSearchBtnNoUser')
    ].filter(Boolean);

    const searchModal = document.getElementById('searchModal');
    const searchCloseBtn = document.getElementById('searchCloseBtn');
    const searchModalInput = document.getElementById('searchModalInput');

    if (searchTriggers.length === 0 || !searchModal) {
        return { isOpen: () => false };
    }

    /**
     * Synchronizes `aria-expanded` across both guest and authenticated search triggers.
     *
     * @param {boolean} isExpanded - Current open state of `#searchModal`.
     */
    const syncTriggerExpanded = (isExpanded) => {
        searchTriggers.forEach((btn) => {
            btn.setAttribute('aria-expanded', String(isExpanded));
        });
    };

    const modalController = createModalController({
        modalEl: searchModal,
        openClass: 'is-open',
        initialFocusEl: searchModalInput,
        focusDelayMs: 80,
        onOpen: () => {
            onBeforeOpen();
            syncTriggerExpanded(true);
        },
        onClose: () => {
            syncTriggerExpanded(false);
        }
    });

    searchTriggers.forEach((triggerBtn) => {
        triggerBtn.addEventListener('click', (event) => {
            event.preventDefault();
            modalController.open(triggerBtn);
        });
    });

    if (searchCloseBtn) {
        searchCloseBtn.addEventListener('click', () =>
            modalController.close({ restoreFocus: true })
        );
    }

    return {
        isOpen: () => modalController.isOpen()
    };
}
