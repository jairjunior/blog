/**
 * @fileoverview Shared outside-click and Escape-key dismissal controller.
 * Standardizes accessible popover/dropdown dismissal across header menus,
 * emoji pickers, and edited-comment tooltips without duplicating document listeners.
 */

/**
 * Registers global `click` (outside) and `keydown` (`Escape`) dismissal handlers
 * for a toggleable UI widget.
 *
 * @param {object} config - Dismissable widget hooks.
 * @param {() => boolean} config.isOpen - Returns true when the widget is currently open.
 * @param {(target: EventTarget | null) => boolean} config.containsTarget - Returns true if click target is inside widget/trigger.
 * @param {(options: { restoreFocus: boolean }) => void} config.onDismiss - Called when dismissed.
 * @returns {() => void} Cleanup function removing both document listeners.
 */
export function registerDismissable({ isOpen, containsTarget, onDismiss }) {
    const handleDocumentClick = (event) => {
        if (!isOpen()) return;
        if (!containsTarget(event.target)) {
            onDismiss({ restoreFocus: false });
        }
    };

    const handleDocumentKeydown = (event) => {
        if (event.key === 'Escape' && isOpen()) {
            onDismiss({ restoreFocus: true });
        }
    };

    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleDocumentKeydown);

    return () => {
        document.removeEventListener('click', handleDocumentClick);
        document.removeEventListener('keydown', handleDocumentKeydown);
    };
}
