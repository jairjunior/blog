/**
 * @fileoverview Lightweight native emoji picker popover for comment composers
 * and inline comment editors, supporting cursor-accurate insertion, `maxLength`
 * enforcement, and accessible dismissal via `registerDismissable`.
 */

import { registerDismissable } from '../ui/dismissable.js';

const COMMENT_EMOJIS = [
    '👍',
    '👏',
    '🔥',
    '🚀',
    '💡',
    '❤️',
    '😄',
    '😊',
    '🤔',
    '😅',
    '🤯',
    '👀',
    '🙌',
    '🎉',
    '💪',
    '🤝',
    '🙏',
    '😎',
    '💻',
    '🐛',
    '🔧',
    '⚙️',
    '🔐',
    '🛡️',
    '📚',
    '⚡',
    '✅',
    '❌\uFE0F',
    '⚠️',
    '📌',
    '🧠',
    '🧪',
    '📝',
    '🎯',
    '☕',
    '🌟'
];

/**
 * Positions an open emoji popover above its trigger button (falling back below
 * if near the top edge) when CSS Anchor Positioning is unsupported.
 *
 * @param {HTMLElement} buttonEl - Trigger button element.
 * @param {HTMLElement} popoverEl - Open popover element.
 */
function positionEmojiPopoverFallback(buttonEl, popoverEl) {
    const margin = 12;
    const gap = 8;
    const btnRect = buttonEl.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = btnRect.left;
    left = Math.max(margin, Math.min(left, viewportW - popRect.width - margin));

    let top = btnRect.top - popRect.height - gap;
    if (top < margin) {
        top = Math.min(viewportH - popRect.height - margin, btnRect.bottom + gap);
    }

    popoverEl.style.inset = 'auto';
    popoverEl.style.margin = '0';
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
}

/**
 * Initializes the lightweight native emoji picker popover bound to a textarea.
 * Uses native `popover="auto"` when supported for top-layer promotion and
 * light-dismiss, falling back gracefully in environments without `showPopover`.
 *
 * @param {object} config - Picker DOM references.
 * @param {HTMLButtonElement | null} config.buttonEl - Toggle button element.
 * @param {HTMLElement | null} config.popoverEl - Popover container.
 * @param {HTMLTextAreaElement | null} config.textareaEl - Target comment textarea.
 * @returns {() => void} Cleanup callback removing listeners.
 */
export function initEmojiPicker({ buttonEl, popoverEl, textareaEl }) {
    if (!buttonEl || !popoverEl || !textareaEl) return () => {};

    const supportsNativePopover =
        typeof HTMLElement !== 'undefined' &&
        'showPopover' in HTMLElement.prototype &&
        popoverEl.hasAttribute('popover');

    const supportsAnchorPositioning = Boolean(
        typeof CSS !== 'undefined' && CSS.supports?.('position-area', 'block-start')
    );

    const openPopoverFallback = () => {
        popoverEl.classList.remove('hidden');
        popoverEl.setAttribute('aria-hidden', 'false');
        buttonEl.setAttribute('aria-expanded', 'true');
    };

    const closePopover = (restoreButtonFocus = false) => {
        if (supportsNativePopover) {
            if (popoverEl.matches(':popover-open')) {
                popoverEl.hidePopover();
            }
            if (restoreButtonFocus) {
                buttonEl.focus();
            }
            return;
        }

        if (popoverEl.classList.contains('hidden')) return;
        popoverEl.classList.add('hidden');
        popoverEl.setAttribute('aria-hidden', 'true');
        buttonEl.setAttribute('aria-expanded', 'false');
        if (restoreButtonFocus) {
            buttonEl.focus();
        }
    };

    const fragment = document.createDocumentFragment();
    COMMENT_EMOJIS.forEach((emoji) => {
        const optionBtn = document.createElement('button');
        optionBtn.type = 'button';
        optionBtn.className = 'emoji-option';
        optionBtn.textContent = emoji;
        optionBtn.setAttribute('aria-label', `Inserir emoji ${emoji}`);

        optionBtn.addEventListener('click', () => {
            const start = textareaEl.selectionStart ?? textareaEl.value.length;
            const end = textareaEl.selectionEnd ?? textareaEl.value.length;
            const currentValue = textareaEl.value;
            const maxLen = textareaEl.maxLength > 0 ? textareaEl.maxLength : Infinity;

            const nextValue = currentValue.slice(0, start) + emoji + currentValue.slice(end);
            if (nextValue.length <= maxLen) {
                textareaEl.value = nextValue;
                const nextCaret = start + emoji.length;
                textareaEl.setSelectionRange(nextCaret, nextCaret);
                textareaEl.dispatchEvent(new Event('input', { bubbles: true }));
            }

            closePopover(false);
            textareaEl.focus();
        });

        fragment.appendChild(optionBtn);
    });
    popoverEl.appendChild(fragment);

    if (supportsNativePopover) {
        const handleToggle = (event) => {
            const isOpen = event.newState === 'open';
            buttonEl.setAttribute('aria-expanded', String(isOpen));
            if (isOpen && !supportsAnchorPositioning) {
                positionEmojiPopoverFallback(buttonEl, popoverEl);
            }
        };

        const repositionIfOpen = () => {
            if (!supportsAnchorPositioning && popoverEl.matches(':popover-open')) {
                positionEmojiPopoverFallback(buttonEl, popoverEl);
            }
        };

        popoverEl.addEventListener('toggle', handleToggle);
        if (!supportsAnchorPositioning) {
            window.addEventListener('resize', repositionIfOpen, { passive: true });
            window.addEventListener('scroll', repositionIfOpen, { passive: true });
        }

        return () => {
            popoverEl.removeEventListener('toggle', handleToggle);
            if (!supportsAnchorPositioning) {
                window.removeEventListener('resize', repositionIfOpen);
                window.removeEventListener('scroll', repositionIfOpen);
            }
        };
    }

    /* Fallback for environments without native Popover API (e.g., jsdom) */
    popoverEl.classList.add('hidden');
    popoverEl.setAttribute('aria-hidden', 'true');

    const handleButtonClick = (event) => {
        event.stopPropagation();
        if (popoverEl.classList.contains('hidden')) {
            openPopoverFallback();
        } else {
            closePopover(false);
        }
    };

    buttonEl.addEventListener('click', handleButtonClick);

    const destroyDismissable = registerDismissable({
        isOpen: () => !popoverEl.classList.contains('hidden'),
        containsTarget: (target) => popoverEl.contains(target) || buttonEl.contains(target),
        onDismiss: ({ restoreFocus }) => closePopover(restoreFocus)
    });

    return () => {
        buttonEl.removeEventListener('click', handleButtonClick);
        destroyDismissable();
    };
}

/**
 * Builds the smiley SVG icon used inside dynamically mounted inline comment
 * editor emoji toggle buttons (zero `innerHTML`).
 *
 * @returns {SVGSVGElement} Accessible decorative SVG icon.
 */
export function createEmojiIconSvg() {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const circle = document.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');

    const smile = document.createElementNS(svgNs, 'path');
    smile.setAttribute('d', 'M8 14s1.5 2 4 2 4-2 4-2');

    const leftEye = document.createElementNS(svgNs, 'line');
    leftEye.setAttribute('x1', '9');
    leftEye.setAttribute('y1', '9');
    leftEye.setAttribute('x2', '9.01');
    leftEye.setAttribute('y2', '9');

    const rightEye = document.createElementNS(svgNs, 'line');
    rightEye.setAttribute('x1', '15');
    rightEye.setAttribute('y1', '9');
    rightEye.setAttribute('x2', '15.01');
    rightEye.setAttribute('y2', '9');

    svg.append(circle, smile, leftEye, rightEye);
    return svg;
}
