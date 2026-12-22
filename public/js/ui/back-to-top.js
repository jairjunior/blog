/**
 * @fileoverview Accessible floating Back-to-Top shortcut controller.
 * Reveals `#backToTopBtn` after scrolling past 320px, dims to translucent idle
 * state when static while boosting to full opacity on scroll/hover/focus,
 * triggers a one-shot bottom-of-page bounce animation (deferring the idle
 * fade timer until the bounce completes), honors `prefers-reduced-motion`,
 * and returns keyboard focus to the top of the page.
 */

const SCROLL_THRESHOLD_PX = 320;
const HIDE_TRANSITION_MS = 180;
const SCROLL_IDLE_DELAY_MS = 1000;
const BOUNCE_DURATION_MS = 500;
const BOTTOM_TOLERANCE_PX = 4;
const BOTTOM_HYSTERESIS_PX = 40;

/**
 * Checks whether the user prefers reduced motion.
 * @returns {boolean}
 */
function prefersReducedMotion() {
    return (
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

/**
 * Computes current vertical scroll offset and distance to the document bottom.
 * @returns {{ scrollY: number, maxScrollY: number, distanceFromBottom: number }}
 */
function getScrollMetrics() {
    const doc = document.documentElement;
    const scrollY = window.scrollY || window.pageYOffset || (doc ? doc.scrollTop : 0) || 0;
    const viewportHeight = window.innerHeight || (doc ? doc.clientHeight : 0) || 0;
    const scrollHeight = Math.max(
        doc ? doc.scrollHeight : 0,
        document.body ? document.body.scrollHeight : 0
    );
    const maxScrollY = Math.max(0, scrollHeight - viewportHeight);
    const distanceFromBottom = maxScrollY - scrollY;
    return { scrollY, maxScrollY, distanceFromBottom };
}

/**
 * Moves keyboard focus to the top `<header>` (or `document.body`) without
 * triggering a visual scroll jump or revealing the `.skip-link` banner.
 */
function focusPageTop() {
    const target = document.querySelector('header') || document.body;
    if (!target || typeof target.focus !== 'function') return;

    const hadTabIndex = target.hasAttribute('tabindex');
    if (!hadTabIndex) {
        target.setAttribute('tabindex', '-1');
        target.addEventListener(
            'blur',
            () => {
                target.removeAttribute('tabindex');
            },
            { once: true }
        );
    }

    target.focus({ preventScroll: true });
}

/**
 * Initializes the floating Back-to-Top button when `#backToTopBtn` is present.
 * @returns {{ update: (options?: { fromScroll?: boolean }) => void, destroy: () => void } | null}
 */
export function initBackToTop() {
    const button = document.getElementById('backToTopBtn');
    if (!button) return null;

    let rafId = 0;
    let hideTimer = 0;
    let idleTimer = 0;
    let bounceTimer = 0;
    let isVisible = false;
    let isBouncing = false;
    let hasBouncedAtBottom = false;

    /** Schedules returning to the translucent idle state after scrolling stops. */
    const scheduleIdleFade = () => {
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => {
            button.classList.remove('is-scrolling');
        }, SCROLL_IDLE_DELAY_MS);
    };

    /** Ends the bottom-of-page bounce state and begins the idle countdown. */
    const finishBounce = () => {
        if (!isBouncing) return;
        window.clearTimeout(bounceTimer);
        bounceTimer = 0;
        isBouncing = false;
        button.classList.remove('is-bouncing');
        if (isVisible) {
            scheduleIdleFade();
        }
    };

    /** Triggers a single physical bounce when scroll arrives at the page bottom. */
    const triggerBottomBounce = () => {
        if (prefersReducedMotion()) return;

        window.clearTimeout(bounceTimer);
        window.clearTimeout(idleTimer);
        isBouncing = true;
        button.classList.add('is-scrolling');
        button.classList.remove('is-bouncing');
        // Force reflow so rapid re-entries replay the CSS keyframe animation cleanly.
        void button.offsetWidth;
        button.classList.add('is-bouncing');
        bounceTimer = window.setTimeout(finishBounce, BOUNCE_DURATION_MS);
    };

    /**
     * Synchronizes button visibility, active scroll opacity, and bottom bounce
     * state with the current scroll position.
     * @param {{ fromScroll?: boolean }} [options]
     */
    const update = ({ fromScroll = false } = {}) => {
        rafId = 0;
        const { scrollY, maxScrollY, distanceFromBottom } = getScrollMetrics();
        const shouldShow = scrollY > SCROLL_THRESHOLD_PX;

        if (!shouldShow) {
            hasBouncedAtBottom = false;
            window.clearTimeout(idleTimer);
            window.clearTimeout(bounceTimer);
            bounceTimer = 0;
            isBouncing = false;
            button.classList.remove('is-scrolling', 'is-bouncing');

            if (!isVisible) return;
            isVisible = false;
            window.clearTimeout(hideTimer);
            button.classList.remove('is-visible');

            if (prefersReducedMotion()) {
                button.hidden = true;
                return;
            }

            hideTimer = window.setTimeout(() => {
                if (!isVisible) {
                    button.hidden = true;
                }
            }, HIDE_TRANSITION_MS);
            return;
        }

        if (!isVisible) {
            isVisible = true;
            window.clearTimeout(hideTimer);
            button.hidden = false;
            // Force next frame so CSS opacity/transform transitions from hidden -> visible.
            window.requestAnimationFrame(() => {
                if (isVisible) {
                    button.classList.add('is-visible');
                }
            });
        }

        if (distanceFromBottom > BOTTOM_HYSTERESIS_PX) {
            hasBouncedAtBottom = false;
        }

        if (!fromScroll) {
            // Avoid an unprompted bounce if the page is restored directly at the bottom.
            if (maxScrollY > SCROLL_THRESHOLD_PX && distanceFromBottom <= BOTTOM_TOLERANCE_PX) {
                hasBouncedAtBottom = true;
            }
            return;
        }

        button.classList.add('is-scrolling');

        const hitBottom =
            !hasBouncedAtBottom &&
            maxScrollY > SCROLL_THRESHOLD_PX &&
            distanceFromBottom <= BOTTOM_TOLERANCE_PX;

        if (hitBottom) {
            hasBouncedAtBottom = true;
            triggerBottomBounce();
        } else if (!isBouncing) {
            scheduleIdleFade();
        }
    };

    /** Throttles scroll updates to one check per animation frame. */
    const onScroll = () => {
        if (rafId) return;
        rafId = window.requestAnimationFrame(() => update({ fromScroll: true }));
    };

    /** Ends bounce immediately when CSS keyframe animation finishes. */
    const onAnimationEnd = (event) => {
        if (event.animationName === 'backToTopBounce') {
            finishBounce();
        }
    };

    /** Scrolls to the top of the document and restores keyboard focus if needed. */
    const onClick = (event) => {
        const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
        window.scrollTo({ top: 0, behavior });

        // `event.detail === 0` identifies keyboard activation (Enter/Space).
        if (event.detail === 0) {
            focusPageTop();
        }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    button.addEventListener('animationend', onAnimationEnd);
    button.addEventListener('click', onClick);
    update({ fromScroll: false });

    return {
        update,
        destroy: () => {
            window.removeEventListener('scroll', onScroll);
            button.removeEventListener('animationend', onAnimationEnd);
            button.removeEventListener('click', onClick);
            if (rafId) window.cancelAnimationFrame(rafId);
            window.clearTimeout(hideTimer);
            window.clearTimeout(idleTimer);
            window.clearTimeout(bounceTimer);
        }
    };
}
