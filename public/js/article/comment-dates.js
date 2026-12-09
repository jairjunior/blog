/**
 * @fileoverview Local-timezone formatting for rendered comment timestamps and
 * accessible tap-to-toggle tooltip management for edited-comment badges.
 */

import { formatLocalDateTimePt } from '../core/formatters.js';
import { registerDismissable } from '../ui/dismissable.js';

/**
 * Formats all rendered `<time class="comment-date" datetime="...">` elements
 * and `.comment-edited-tooltip[data-edited-iso]` bubbles into the viewer's
 * local browser timezone (`DD/MM/YYYY às HH:mm`) with a full PT-BR title tooltip.
 */
export function formatLocalCommentDates() {
    const timeElements = document.querySelectorAll('time.comment-date[datetime]');
    timeElements.forEach((timeEl) => {
        const isoValue = timeEl.getAttribute('datetime');
        const formatted = formatLocalDateTimePt(isoValue);
        if (!formatted) return;

        timeEl.textContent = formatted;

        const date = new Date(isoValue);
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const fullDate = date.toLocaleDateString('pt-BR', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
        timeEl.setAttribute('title', `${fullDate} às ${hours}:${minutes}`);
    });

    const editedTooltips = document.querySelectorAll('.comment-edited-tooltip[data-edited-iso]');
    editedTooltips.forEach((tooltipEl) => {
        const formatted = formatLocalDateTimePt(tooltipEl.getAttribute('data-edited-iso'));
        if (formatted) {
            tooltipEl.textContent = `Editado em ${formatted}`;
        }
    });
}

/**
 * Enables tap-to-toggle support on `.comment-edited-badge` buttons so mobile
 * touch users can inspect the exact edit date/time without needing mouse hover.
 */
export function initEditedBadgeTooltips() {
    const wrappers = Array.from(document.querySelectorAll('.comment-edited-wrapper'));
    if (wrappers.length === 0) return;

    const getOpenWrapper = () =>
        wrappers.find((wrapper) => wrapper.classList.contains('is-tooltip-open')) || null;

    const closeAll = (exceptWrapper = null) => {
        wrappers.forEach((wrapper) => {
            if (wrapper === exceptWrapper) return;
            wrapper.classList.remove('is-tooltip-open');
            const badgeBtn = wrapper.querySelector('.comment-edited-badge');
            if (badgeBtn) badgeBtn.setAttribute('aria-expanded', 'false');
        });
    };

    wrappers.forEach((wrapper) => {
        const badgeBtn = wrapper.querySelector('.comment-edited-badge');
        if (!badgeBtn) return;

        badgeBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            const willOpen = !wrapper.classList.contains('is-tooltip-open');
            closeAll(wrapper);
            wrapper.classList.toggle('is-tooltip-open', willOpen);
            badgeBtn.setAttribute('aria-expanded', String(willOpen));
        });
    });

    registerDismissable({
        isOpen: () => getOpenWrapper() !== null,
        containsTarget: (target) => Boolean(target?.closest?.('.comment-edited-wrapper')),
        onDismiss: () => closeAll()
    });
}
