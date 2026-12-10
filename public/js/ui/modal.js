/**
 * @fileoverview Accessible modal dialog controller.
 * Standardizes opening, closing (Escape key and backdrop click), background inert
 * locking, scroll locking, and focus management across all site modals (WCAG).
 */

/* ==========================================================================
 * Background Inert & Scroll Locking
 * ========================================================================== */

/**
 * Toggles the inert attribute across top-level page landmarks outside the active
 * modal and applies body.modal-open to prevent background scrolling.
 *
 * @param {boolean} shouldLock - Whether page landmarks should be locked.
 * @param {object} [options] - Optional custom background element list.
 * @param {Element[]} [options.backgroundElements] - Explicit landmarks to toggle inert on.
 */
export function setPageBackgroundInert(shouldLock, { backgroundElements } = {}) {
    const targets =
        backgroundElements ||
        [
            document.querySelector('header.site-header'),
            document.querySelector('body main'),
            document.querySelector('footer.site-footer')
        ].filter(Boolean);

    targets.forEach((section) => {
        section.inert = shouldLock;
    });

    document.body.classList.toggle('modal-open', shouldLock);
}

/* ==========================================================================
 * Reusable Modal Controller Factory
 * ========================================================================== */

/**
 * Creates an accessible modal controller driven by a CSS open-state class.
 *
 * @param {object} config - Modal configuration options.
 * @param {HTMLElement} config.modalEl - Root overlay element of the modal.
 * @param {string} [config.openClass='is-open'] - CSS class toggled when open.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.initialFocusEl] - Target focused on open.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.returnFocusEl] - Target focused on close.
 * @param {() => Element[]} [config.getBackgroundElements] - Custom landmark resolver for inert locking.
 * @param {() => void} [config.onOpen] - Hook invoked when opening the modal.
 * @param {() => void} [config.onClose] - Hook invoked when closing the modal (e.g., clearing fields).
 * @param {() => boolean} [config.canClose] - Optional guard returning false to prevent closing (e.g., while an API call is in flight).
 * @param {number} [config.focusDelayMs=0] - Delay before focusing initialFocusEl after CSS transitions start.
 * @returns {{ open: (triggerElement?: Element | null) => void, close: (opts?: { restoreFocus?: boolean }) => void, isOpen: () => boolean, destroy: () => void }}
 */
export function createModalController({
    modalEl,
    openClass = 'is-open',
    initialFocusEl = null,
    returnFocusEl = null,
    getBackgroundElements = null,
    onOpen = null,
    onClose = null,
    canClose = null,
    focusDelayMs = 0
}) {
    let lastTriggerEl = null;
    let focusTimerId = null;

    // Initialize modal as hidden and inert for keyboard and screen-reader users
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.inert = true;

    const resolveElement = (elOrFn) => (typeof elOrFn === 'function' ? elOrFn() : elOrFn);
    const isOpen = () => modalEl.classList.contains(openClass);

    /**
     * Opens the modal, locks background landmarks, and focuses the initial target.
     *
     * @param {Element | null} [triggerElement=null] - Element that triggered the modal.
     */
    const open = (triggerElement = null) => {
        if (triggerElement) {
            lastTriggerEl = triggerElement;
        }
        if (typeof onOpen === 'function') {
            onOpen();
        }

        setPageBackgroundInert(true, {
            backgroundElements:
                typeof getBackgroundElements === 'function' ? getBackgroundElements() : undefined
        });

        modalEl.classList.add(openClass);
        modalEl.setAttribute('aria-hidden', 'false');
        modalEl.inert = false;

        if (focusTimerId !== null) {
            clearTimeout(focusTimerId);
            focusTimerId = null;
        }

        const targetFocus = resolveElement(initialFocusEl);
        if (targetFocus) {
            if (focusDelayMs > 0) {
                focusTimerId = setTimeout(() => {
                    focusTimerId = null;
                    if (isOpen()) {
                        targetFocus.focus();
                    }
                }, focusDelayMs);
            } else {
                targetFocus.focus();
            }
        }
    };

    /**
     * Closes the modal, unlocks background landmarks, and optionally restores focus.
     *
     * @param {object} [options] - Closing behavior options.
     * @param {boolean} [options.restoreFocus=false] - Whether to return focus to the trigger.
     * @param {boolean} [options.force=false] - Bypass `canClose` guard (used internally after completion).
     */
    const close = ({ restoreFocus = false, force = false } = {}) => {
        if (!isOpen()) return;
        if (!force && typeof canClose === 'function' && !canClose()) return;

        if (focusTimerId !== null) {
            clearTimeout(focusTimerId);
            focusTimerId = null;
        }

        if (typeof onClose === 'function') {
            onClose();
        }

        // Unlock background landmarks first so focus can move cleanly outside the modal
        // before applying `inert` / `aria-hidden="true"` (prevents Chrome WAI-ARIA warning).
        setPageBackgroundInert(false, {
            backgroundElements:
                typeof getBackgroundElements === 'function' ? getBackgroundElements() : undefined
        });

        if (restoreFocus) {
            const targetReturnFocus = resolveElement(returnFocusEl) || lastTriggerEl;
            if (targetReturnFocus && typeof targetReturnFocus.focus === 'function') {
                targetReturnFocus.focus();
            }
            lastTriggerEl = null;
        }

        // Guarantee no descendant inside `modalEl` retains focus before hiding from AT
        if (
            document.activeElement instanceof HTMLElement &&
            modalEl.contains(document.activeElement)
        ) {
            document.activeElement.blur();
        }

        modalEl.classList.remove(openClass);
        modalEl.inert = true;
        modalEl.setAttribute('aria-hidden', 'true');
    };

    // Close on backdrop click
    const handleBackdropClick = (event) => {
        if (event.target === modalEl) {
            close({ restoreFocus: true });
        }
    };
    modalEl.addEventListener('click', handleBackdropClick);

    // Close on Escape key while open
    const handleDocumentKeydown = (event) => {
        if (event.key === 'Escape' && isOpen()) {
            close({ restoreFocus: true });
        }
    };
    document.addEventListener('keydown', handleDocumentKeydown);

    /**
     * Detaches modal event listeners and cancels pending focus timers.
     */
    const destroy = () => {
        if (focusTimerId !== null) {
            clearTimeout(focusTimerId);
            focusTimerId = null;
        }
        modalEl.removeEventListener('click', handleBackdropClick);
        document.removeEventListener('keydown', handleDocumentKeydown);
    };

    return { open, close, isOpen, destroy };
}
