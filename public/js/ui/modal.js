/**
 * @fileoverview Accessible modal dialog controller powered by native `<dialog>`.
 * Uses `HTMLDialogElement.showModal()` for top-layer promotion, native inert
 * background containment, `Escape` / back-gesture dismissal, and focus return,
 * with progressive-enhancement fallbacks for `closedby="any"` (Safari),
 * top-layer exit transitions (`data-closing`), and non-`<dialog>` test fixtures.
 */

/* ==========================================================================
 * Top-Layer Exit Animation Support Detection
 * ========================================================================== */

let cachedDisplayTransitionSupport;

/**
 * Probes whether the current browser actually animates discrete `display`
 * transitions (`transition-behavior: allow-discrete`). Firefox 129+ parses the
 * declaration without transitioning `display`, so a live computed-style probe
 * is required.
 *
 * @returns {boolean} True when discrete `display` transitions are active.
 */
function canTransitionDisplay() {
    if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
    if (
        typeof window === 'undefined' ||
        !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
        !document.body
    ) {
        return false;
    }

    const probe = document.createElement('div');
    // Use CSSOM setProperty() instead of cssText to stay compliant with strict CSP (style-src-attr 'none')
    probe.style.setProperty('transition', 'display 1s allow-discrete', 'important');
    probe.style.setProperty('display', 'block');
    document.body.appendChild(probe);
    // Force initial style resolution before toggling display to none
    void getComputedStyle(probe).display;
    probe.style.setProperty('display', 'none');
    cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
    probe.remove();
    return cachedDisplayTransitionSupport;
}

/**
 * Checks whether native CSS top-layer exit animations (`overlay` + discrete
 * `display` transitions) are supported without needing a `data-closing` hook.
 *
 * @returns {boolean} True when native top-layer exit animations work.
 */
function supportsTopLayerExit() {
    return (
        typeof window !== 'undefined' &&
        Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
        canTransitionDisplay()
    );
}

/**
 * Tests whether a pointer event occurred outside a `<dialog>` bounding box.
 * Used as the progressive-enhancement fallback when `closedby="any"` is not
 * natively supported (Safari).
 *
 * @param {PointerEvent} event - Pointer event fired on the `<dialog>`.
 * @param {HTMLDialogElement} dialog - Target `<dialog>` element.
 * @returns {boolean} True when the pointer coordinates lie outside the box.
 */
function isPointerOutsideDialog(event, dialog) {
    const rect = dialog.getBoundingClientRect();
    return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
    );
}

/**
 * Closes a native `<dialog>`, running the `data-closing` exit animation wait
 * on browsers that lack native `overlay` + discrete `display` transitions.
 *
 * @param {HTMLDialogElement} dialog - Open `<dialog>` element.
 * @returns {Promise<void>}
 */
async function closeNativeDialogWithAnimation(dialog) {
    if (!dialog.open) return;

    if (!supportsTopLayerExit() && typeof dialog.getAnimations === 'function') {
        dialog.setAttribute('data-closing', '');
        const animations = dialog.getAnimations({ subtree: true });
        if (animations.length > 0) {
            await Promise.race([
                Promise.allSettled(animations.map((animation) => animation.finished)),
                new Promise((resolve) => setTimeout(resolve, 600))
            ]);
        }
        if (!dialog.hasAttribute('data-closing')) return;
        dialog.removeAttribute('data-closing');
    }

    if (dialog.open) {
        dialog.close();
    }
}

/* ==========================================================================
 * Legacy Background Inert Helper (Used by Non-`<dialog>` Fallbacks & Drawer)
 * ========================================================================== */

/**
 * Toggles the `inert` attribute across top-level page landmarks outside an
 * overlay element when native `<dialog>.showModal()` is unavailable.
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
}

/* ==========================================================================
 * Reusable Modal Controller Factory
 * ========================================================================== */

/**
 * Creates an accessible modal controller backed by native `<dialog>` when
 * available (`showModal()`), falling back gracefully for non-`<dialog>`
 * elements or test environments without `HTMLDialogElement.prototype.showModal`.
 *
 * @param {object} config - Modal configuration options.
 * @param {HTMLElement} config.modalEl - Root `<dialog>` (or fallback overlay) element.
 * @param {string} [config.openClass='is-open'] - CSS class toggled in non-native fallback mode.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.initialFocusEl] - Target focused on open.
 * @param {HTMLElement | (() => HTMLElement | null)} [config.returnFocusEl] - Explicit focus target on close.
 * @param {() => Element[]} [config.getBackgroundElements] - Custom landmark resolver (fallback mode only).
 * @param {() => void} [config.onOpen] - Hook invoked when opening the modal.
 * @param {() => void} [config.onClose] - Hook invoked when closing the modal.
 * @param {() => boolean} [config.canClose] - Optional guard returning false to prevent closing.
 * @param {number} [config.focusDelayMs=0] - Delay before focusing `initialFocusEl`.
 * @returns {{ open: (triggerElement?: Element | null) => void, close: (opts?: { restoreFocus?: boolean, force?: boolean }) => void, isOpen: () => boolean, destroy: () => void }}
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
    const isNativeDialog =
        typeof HTMLDialogElement !== 'undefined' &&
        modalEl instanceof HTMLDialogElement &&
        typeof modalEl.showModal === 'function';

    let lastTriggerEl = null;
    let focusTimerId = null;

    const resolveElement = (elOrFn) => (typeof elOrFn === 'function' ? elOrFn() : elOrFn);
    const isOpen = isNativeDialog
        ? () => modalEl.open && !modalEl.hasAttribute('data-closing')
        : () => modalEl.classList.contains(openClass);

    const scheduleInitialFocus = () => {
        if (focusTimerId !== null) {
            clearTimeout(focusTimerId);
            focusTimerId = null;
        }

        const targetFocus = resolveElement(initialFocusEl);
        if (!targetFocus) return;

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
    };

    /* ----------------------------------------------------------------------
     * Native `<dialog>` Implementation
     * ---------------------------------------------------------------------- */
    if (isNativeDialog) {
        let shouldRestoreExplicitFocus = false;

        const open = (triggerElement = null) => {
            if (triggerElement) {
                lastTriggerEl = triggerElement;
            }
            if (typeof onOpen === 'function') {
                onOpen();
            }

            modalEl.removeAttribute('data-closing');
            if (!modalEl.open) {
                modalEl.showModal();
            }

            scheduleInitialFocus();
        };

        const close = ({ restoreFocus = false, force = false } = {}) => {
            if (!isOpen()) return;
            if (!force && typeof canClose === 'function' && !canClose()) return;

            if (focusTimerId !== null) {
                clearTimeout(focusTimerId);
                focusTimerId = null;
            }

            shouldRestoreExplicitFocus = restoreFocus;
            void closeNativeDialogWithAnimation(modalEl);
        };

        // Guard native Esc / back-gesture / requestClose against dirty or in-flight state
        const handleCancel = (event) => {
            if (typeof canClose === 'function' && !canClose()) {
                event.preventDefault();
                return;
            }
            if (!supportsTopLayerExit()) {
                event.preventDefault();
                close({ restoreFocus: true });
            }
        };

        // Reset stale `returnValue` and run cleanup hooks whenever the dialog closes
        const handleClose = () => {
            if (focusTimerId !== null) {
                clearTimeout(focusTimerId);
                focusTimerId = null;
            }

            modalEl.removeAttribute('data-closing');
            modalEl.returnValue = '';

            if (typeof onClose === 'function') {
                onClose();
            }

            if (shouldRestoreExplicitFocus) {
                const targetReturnFocus = resolveElement(returnFocusEl) || lastTriggerEl;
                if (targetReturnFocus && typeof targetReturnFocus.focus === 'function') {
                    targetReturnFocus.focus();
                }
            }
            shouldRestoreExplicitFocus = false;
            lastTriggerEl = null;
        };

        modalEl.addEventListener('cancel', handleCancel);
        modalEl.addEventListener('close', handleClose);

        // Progressive-enhancement fallback for `closedby="any"` where unsupported (Safari)
        const needsClosedByFallback =
            !('closedBy' in HTMLDialogElement.prototype) &&
            modalEl.getAttribute('closedby') === 'any';

        let pressedOutside = false;
        const handlePointerDown = (event) => {
            pressedOutside = isPointerOutsideDialog(event, modalEl);
        };
        const handlePointerUp = (event) => {
            if (pressedOutside && isPointerOutsideDialog(event, modalEl)) {
                close({ restoreFocus: true });
            }
            pressedOutside = false;
        };

        if (needsClosedByFallback) {
            modalEl.addEventListener('pointerdown', handlePointerDown);
            modalEl.addEventListener('pointerup', handlePointerUp);
        }

        const destroy = () => {
            if (focusTimerId !== null) {
                clearTimeout(focusTimerId);
                focusTimerId = null;
            }
            modalEl.removeEventListener('cancel', handleCancel);
            modalEl.removeEventListener('close', handleClose);
            if (needsClosedByFallback) {
                modalEl.removeEventListener('pointerdown', handlePointerDown);
                modalEl.removeEventListener('pointerup', handlePointerUp);
            }
        };

        return { open, close, isOpen, destroy };
    }

    /* ----------------------------------------------------------------------
     * Fallback Implementation (Non-`<dialog>` Fixtures / jsdom Environments)
     * ---------------------------------------------------------------------- */
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.inert = true;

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
        scheduleInitialFocus();
    };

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

    const handleDocumentKeydown = (event) => {
        if (event.key === 'Escape' && isOpen()) {
            close({ restoreFocus: true });
        }
    };
    document.addEventListener('keydown', handleDocumentKeydown);

    const destroy = () => {
        if (focusTimerId !== null) {
            clearTimeout(focusTimerId);
            focusTimerId = null;
        }
        document.removeEventListener('keydown', handleDocumentKeydown);
    };

    return { open, close, isOpen, destroy };
}
