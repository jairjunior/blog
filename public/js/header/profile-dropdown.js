/**
 * @fileoverview Authenticated user profile dropdown (`#profileDropdown`) controller.
 * Uses the native Popover API (`popover="auto"`) for top-layer promotion,
 * light-dismiss, and Escape handling, with CSS Anchor Positioning where
 * supported, a viewport-clamped fallback with safe 16px margins, and dynamic
 * `--profile-arrow-x` tracking so the pointer notch always aligns with the avatar.
 */

import { registerDismissable } from '../ui/dismissable.js';

const VIEWPORT_MARGIN_PX = 16;
const TRIGGER_GAP_PX = 14;

/**
 * Updates `--profile-arrow-x` on `popoverEl` so its top notch points directly
 * at the horizontal center of `triggerEl` regardless of viewport clamping.
 *
 * @param {HTMLElement} triggerEl - Profile toggle button.
 * @param {HTMLElement} popoverEl - Open dropdown popover element.
 */
function syncDropdownArrow(triggerEl, popoverEl) {
    const triggerRect = triggerEl.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    if (popRect.width <= 0) return;

    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const rawArrowX = triggerCenterX - popRect.left;
    const clampedArrowX = Math.max(18, Math.min(popRect.width - 18, rawArrowX));
    popoverEl.style.setProperty('--profile-arrow-x', `${Math.round(clampedArrowX)}px`);
}

/**
 * Positions a fixed popover element right-aligned below its trigger button,
 * clamped within 16px viewport margins (fallback when CSS Anchor Positioning
 * is unavailable, e.g., Firefox).
 *
 * @param {HTMLElement} triggerEl - Trigger button element.
 * @param {HTMLElement} popoverEl - Open popover element.
 */
function positionDropdownFallback(triggerEl, popoverEl) {
    const triggerRect = triggerEl.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = triggerRect.right - popRect.width;
    left = Math.max(
        VIEWPORT_MARGIN_PX,
        Math.min(left, viewportW - popRect.width - VIEWPORT_MARGIN_PX)
    );

    let top = triggerRect.bottom + TRIGGER_GAP_PX;
    if (top + popRect.height > viewportH - VIEWPORT_MARGIN_PX) {
        top = Math.max(VIEWPORT_MARGIN_PX, triggerRect.top - popRect.height - TRIGGER_GAP_PX);
    }

    popoverEl.style.setProperty('position-area', 'none');
    popoverEl.style.setProperty('position-try-fallbacks', 'none');
    popoverEl.style.inset = 'auto';
    popoverEl.style.margin = '0';
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
}

/**
 * Initializes the user profile menu dropdown, synchronizing `aria-expanded`
 * with native `popover="auto"` state (or falling back to class-based toggling
 * in environments without `HTMLElement.prototype.showPopover`).
 *
 * @returns {{ close: () => void }} Controller for coordinated dismissal by sibling menus.
 */
export function initProfileDropdown() {
    const profileToggleBtn = document.getElementById('profileToggleBtn');
    const dropdownMenu = document.getElementById('profileDropdown');

    if (!profileToggleBtn || !dropdownMenu) {
        return { close: () => {} };
    }

    const supportsNativePopover =
        typeof HTMLElement !== 'undefined' &&
        'showPopover' in HTMLElement.prototype &&
        dropdownMenu.hasAttribute('popover');

    if (supportsNativePopover) {
        const supportsAnchorPositioning = Boolean(
            typeof CSS !== 'undefined' && CSS.supports?.('position-area', 'block-end')
        );

        const syncPositionAndArrow = () => {
            if (!dropdownMenu.matches(':popover-open')) return;

            // Always reset inline overrides first so consecutive open/close cycles are deterministic
            dropdownMenu.style.removeProperty('position-area');
            dropdownMenu.style.removeProperty('position-try-fallbacks');
            dropdownMenu.style.removeProperty('left');
            dropdownMenu.style.removeProperty('top');
            dropdownMenu.style.removeProperty('inset');
            dropdownMenu.style.removeProperty('margin');

            if (!supportsAnchorPositioning) {
                positionDropdownFallback(profileToggleBtn, dropdownMenu);
            } else {
                // Clamp within 16px edges and keep anchored near the avatar when fallbacks drift on <375px
                const triggerRect = profileToggleBtn.getBoundingClientRect();
                const popRect = dropdownMenu.getBoundingClientRect();
                const viewportW = window.innerWidth;
                const driftedFromTrigger =
                    popRect.top > triggerRect.bottom + TRIGGER_GAP_PX + 12 ||
                    (popRect.bottom < triggerRect.top &&
                        triggerRect.top - popRect.bottom > TRIGGER_GAP_PX + 12);

                if (
                    popRect.left < VIEWPORT_MARGIN_PX ||
                    popRect.right > viewportW - VIEWPORT_MARGIN_PX ||
                    driftedFromTrigger
                ) {
                    positionDropdownFallback(profileToggleBtn, dropdownMenu);
                }
            }
            syncDropdownArrow(profileToggleBtn, dropdownMenu);
        };

        dropdownMenu.addEventListener('toggle', (event) => {
            const isOpen = event.newState === 'open';
            profileToggleBtn.setAttribute('aria-expanded', String(isOpen));
            if (isOpen) {
                syncPositionAndArrow();
            }
        });

        window.addEventListener('resize', syncPositionAndArrow, { passive: true });
        window.addEventListener('scroll', syncPositionAndArrow, { passive: true });

        return {
            close: () => {
                if (dropdownMenu.matches(':popover-open')) {
                    dropdownMenu.hidePopover();
                }
            }
        };
    }

    /* Fallback for environments without native Popover API (e.g., jsdom) */
    dropdownMenu.inert = true;

    const setDropdownState = (shouldOpen, { restoreFocus = false } = {}) => {
        dropdownMenu.classList.toggle('is-open', shouldOpen);
        dropdownMenu.inert = !shouldOpen;
        profileToggleBtn.setAttribute('aria-expanded', String(shouldOpen));

        if (shouldOpen) {
            syncDropdownArrow(profileToggleBtn, dropdownMenu);
        } else if (restoreFocus) {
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
