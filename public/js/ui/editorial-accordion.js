/**
 * @fileoverview Accessible single-open editorial accordion controller.
 * Powers `[data-editorial-accordion]` article lists (e.g. Home "Últimos artigos"):
 * - Expanding an item via `[data-accordion-trigger]` automatically collapses any
 *   previously open sibling item within the same accordion container.
 * - Keeps `aria-expanded`, `aria-label`, `title`, `.is-open`, and panel `hidden`
 *   attributes synchronized for assistive technologies.
 * - Collapses an expanded item on `Escape` and restores focus to its trigger.
 */

/**
 * Synchronizes a single accordion item's DOM and ARIA state.
 *
 * @param {HTMLElement} item - Accordion list item (`[data-accordion-item]`).
 * @param {boolean} isOpen - Target expanded state.
 */
function setAccordionItemState(item, isOpen) {
    const trigger = item.querySelector('[data-accordion-trigger]');
    const panel = item.querySelector('[data-accordion-panel]');
    if (!trigger || !panel) return;

    const articleTitle = trigger.dataset.articleTitle || '';
    item.classList.toggle('is-open', isOpen);
    trigger.setAttribute('aria-expanded', String(isOpen));
    trigger.setAttribute('title', isOpen ? 'Ocultar detalhes' : 'Ver detalhes');

    if (articleTitle) {
        trigger.setAttribute(
            'aria-label',
            isOpen
                ? `Ocultar detalhes do artigo: ${articleTitle}`
                : `Ver detalhes do artigo: ${articleTitle}`
        );
    }

    if (isOpen) {
        panel.removeAttribute('hidden');
    } else {
        // Keep collapsed summaries discoverable via native Find-in-Page (degrades to plain hidden in Safari)
        panel.setAttribute('hidden', 'until-found');
    }
}

/**
 * Attaches click and keyboard listeners to a single `[data-editorial-accordion]` container.
 *
 * @param {HTMLElement} container - Accordion list container.
 */
function setupEditorialAccordion(container) {
    if (container.dataset.accordionBound === 'true') return;

    const items = Array.from(container.querySelectorAll('[data-accordion-item]'));
    if (items.length === 0) return;

    container.dataset.accordionBound = 'true';

    /**
     * Collapses every item inside this accordion except an optional excluded item.
     *
     * @param {HTMLElement|null} [exceptItem=null]
     */
    const collapseOthers = (exceptItem = null) => {
        items.forEach((item) => {
            if (item !== exceptItem) {
                setAccordionItemState(item, false);
            }
        });
    };

    items.forEach((item) => {
        const trigger = item.querySelector('[data-accordion-trigger]');
        if (!trigger) return;

        trigger.addEventListener('click', () => {
            const currentlyOpen = trigger.getAttribute('aria-expanded') === 'true';
            if (currentlyOpen) {
                setAccordionItemState(item, false);
            } else {
                collapseOthers(item);
                setAccordionItemState(item, true);
            }
        });

        item.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            if (trigger.getAttribute('aria-expanded') !== 'true') return;

            setAccordionItemState(item, false);
            trigger.focus();
        });

        // Mirror native Find-in-Page (`hidden="until-found"`) reveals into ARIA & exclusive state
        const panel = item.querySelector('[data-accordion-panel]');
        if (panel) {
            panel.addEventListener('beforematch', () => {
                collapseOthers(item);
                setAccordionItemState(item, true);
            });
        }
    });
}

/**
 * Initializes all `[data-editorial-accordion]` containers within `root`.
 *
 * @param {Document|HTMLElement} [root=document] - Search root for accordion lists.
 */
export function initEditorialAccordions(root = document) {
    const containers = root.querySelectorAll('[data-editorial-accordion]');
    containers.forEach((container) => {
        setupEditorialAccordion(container);
    });
}
