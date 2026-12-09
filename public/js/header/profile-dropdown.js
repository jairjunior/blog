/**
 * @fileoverview Authenticated user profile dropdown (`#profileDropdown`) controller.
 * Manages toggle clicks, inert state, and accessible outside-click/Escape dismissal.
 */

import { registerDismissable } from '../ui/dismissable.js';

/**
 * Initializes the user profile menu dropdown, handling toggle clicks,
 * outside clicks, Escape dismissal, and inert state.
 *
 * @returns {{ close: () => void }} Controller for coordinated dismissal by sibling menus.
 */
export function initProfileDropdown() {
    const profileToggleBtn = document.getElementById('profileToggleBtn');
    const dropdownMenu = document.getElementById('profileDropdown');

    if (!profileToggleBtn || !dropdownMenu) {
        return { close: () => {} };
    }

    dropdownMenu.inert = true;

    /**
     * Updates open/closed classes, inert state, and optional focus restoration.
     *
     * @param {boolean} shouldOpen - Target open state.
     * @param {object} [options] - Focus options.
     * @param {boolean} [options.restoreFocus=false] - Whether to focus `profileToggleBtn` on close.
     */
    const setDropdownState = (shouldOpen, { restoreFocus = false } = {}) => {
        dropdownMenu.classList.toggle('is-open', shouldOpen);
        dropdownMenu.inert = !shouldOpen;
        profileToggleBtn.setAttribute('aria-expanded', String(shouldOpen));

        if (!shouldOpen && restoreFocus) {
            profileToggleBtn.focus();
        }
    };

    profileToggleBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const isCurrentlyOpen = dropdownMenu.classList.contains('is-open');
        setDropdownState(!isCurrentlyOpen);
    });

    registerDismissable({
        isOpen: () => dropdownMenu.classList.contains('is-open'),
        containsTarget: (target) =>
            dropdownMenu.contains(target) || profileToggleBtn.contains(target),
        onDismiss: ({ restoreFocus }) => setDropdownState(false, { restoreFocus })
    });

    return {
        close: () => setDropdownState(false)
    };
}
