/**
 * @fileoverview Accessible Horizontal Card Rail Controller.
 *
 * Powers horizontally scrollable card strips (`[data-horizontal-rail]`) with
 * edge navigation arrows (`[data-rail-prev]`, `[data-rail-next]`):
 * - Automatically hides arrows when all cards already fit without horizontal overflow
 * - Disables the left/right arrow when the track reaches either boundary
 * - Scrolls smoothly by one card width + gap per click (respecting `prefers-reduced-motion`)
 */

const EDGE_EPSILON_PX = 2;

/**
 * Computes the horizontal step distance for a single card click based on the
 * first card's rendered width plus the track's column gap.
 *
 * @param {HTMLElement} track - Scrollable card track element.
 * @returns {number} Distance in pixels to scroll per arrow click.
 */
function getCardScrollStep(track) {
    const firstCard = track.firstElementChild;
    if (!firstCard) {
        return Math.max(240, Math.round(track.clientWidth * 0.5));
    }

    const cardWidth = firstCard.getBoundingClientRect().width || firstCard.offsetWidth || 260;
    const computedStyle = window.getComputedStyle(track);
    const gap = Number.parseFloat(computedStyle.columnGap || computedStyle.gap || '0') || 0;
    return Math.round(cardWidth + gap);
}

/**
 * Synchronizes arrow visibility (hidden when no overflow) and boundary
 * `disabled` states for a single horizontal card rail.
 *
 * @param {HTMLElement} track - Scrollable card track.
 * @param {HTMLButtonElement} prevBtn - Left arrow button.
 * @param {HTMLButtonElement} nextBtn - Right arrow button.
 */
export function syncHorizontalRailControls(track, prevBtn, nextBtn) {
    const maxScrollLeft = Math.max(0, track.scrollWidth - track.clientWidth);
    const hasOverflow = maxScrollLeft > EDGE_EPSILON_PX;

    prevBtn.classList.toggle('is-hidden', !hasOverflow);
    nextBtn.classList.toggle('is-hidden', !hasOverflow);

    if (!hasOverflow) {
        prevBtn.disabled = true;
        nextBtn.disabled = true;
        return;
    }

    prevBtn.disabled = track.scrollLeft <= EDGE_EPSILON_PX;
    nextBtn.disabled = track.scrollLeft >= maxScrollLeft - EDGE_EPSILON_PX;
}

/**
 * Initializes all `[data-horizontal-rail]` components inside `root`.
 *
 * @param {Document | HTMLElement} [root=document] - Scope to query rails.
 */
export function initHorizontalRails(root = document) {
    const rails = root.querySelectorAll('[data-horizontal-rail]');

    rails.forEach((rail) => {
        if (rail.dataset.railBound === 'true') return;

        const track = rail.querySelector('[data-rail-track]');
        const prevBtn = rail.querySelector('[data-rail-prev]');
        const nextBtn = rail.querySelector('[data-rail-next]');
        if (!track || !prevBtn || !nextBtn) return;

        rail.dataset.railBound = 'true';

        const sync = () => syncHorizontalRailControls(track, prevBtn, nextBtn);

        const scrollByDirection = (direction) => {
            const prefersReducedMotion =
                typeof window.matchMedia === 'function' &&
                window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const distance = getCardScrollStep(track) * direction;

            if (typeof track.scrollBy === 'function') {
                track.scrollBy({
                    left: distance,
                    behavior: prefersReducedMotion ? 'auto' : 'smooth'
                });
            } else {
                track.scrollLeft += distance;
            }
            sync();
        };

        prevBtn.addEventListener('click', () => scrollByDirection(-1));
        nextBtn.addEventListener('click', () => scrollByDirection(1));
        track.addEventListener('scroll', sync, { passive: true });
        window.addEventListener('resize', sync, { passive: true });

        if (typeof window.ResizeObserver === 'function') {
            const observer = new window.ResizeObserver(sync);
            observer.observe(track);
        }

        sync();
    });
}
