/**
 * @fileoverview Dynamic Table of Contents generator, scrollspy controller,
 * and snappy smooth-scroll handler for article reading pages. Builds unique
 * heading anchors for `h2`/`h3` sections, tracks the currently visible section
 * via `IntersectionObserver`, and animates in-page anchor navigation cleanly.
 */

const MIN_SCROLL_DURATION_MS = 180;
const MAX_SCROLL_DURATION_MS = 340;
const SCROLL_DURATION_PER_PX = 0.18;
const DEFAULT_SCROLL_OFFSET_PX = 24;

let activeScrollFrameId = null;

/**
 * Cancels any in-flight smooth scroll animation so manual user input
 * immediately regains control.
 */
function cancelSmoothScroll() {
    if (activeScrollFrameId !== null) {
        window.cancelAnimationFrame(activeScrollFrameId);
        activeScrollFrameId = null;
    }
}

/**
 * Scrolls the viewport to `targetEl` with a fast, agile ease-out animation
 * (180–340ms), honoring CSS `scroll-margin-top` and `prefers-reduced-motion`.
 *
 * @param {HTMLElement} targetEl - Destination element inside the article.
 */
function smoothScrollToTarget(targetEl) {
    if (!targetEl) return;

    cancelSmoothScroll();

    const computedMarginTop = Number.parseFloat(window.getComputedStyle(targetEl).scrollMarginTop);
    const offsetTop = Number.isFinite(computedMarginTop)
        ? computedMarginTop
        : DEFAULT_SCROLL_OFFSET_PX;

    const startY = window.scrollY;
    const rawTargetY = startY + targetEl.getBoundingClientRect().top - offsetTop;
    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.min(Math.max(0, rawTargetY), maxScrollY);
    const delta = targetY - startY;

    if (Math.abs(delta) < 1) return;

    const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof window.requestAnimationFrame !== 'function') {
        window.scrollTo(0, targetY);
        return;
    }

    const duration = Math.min(
        MAX_SCROLL_DURATION_MS,
        Math.max(MIN_SCROLL_DURATION_MS, Math.abs(delta) * SCROLL_DURATION_PER_PX)
    );
    const startTime = performance.now();

    const abortOnUserInput = () => {
        cancelSmoothScroll();
        cleanupAbortListeners();
    };

    const cleanupAbortListeners = () => {
        window.removeEventListener('wheel', abortOnUserInput);
        window.removeEventListener('touchstart', abortOnUserInput);
        window.removeEventListener('keydown', abortOnUserInput);
    };

    window.addEventListener('wheel', abortOnUserInput, { passive: true, once: true });
    window.addEventListener('touchstart', abortOnUserInput, { passive: true, once: true });
    window.addEventListener('keydown', abortOnUserInput, { passive: true, once: true });

    const step = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        // Agile cubic ease-out: fast initial response with soft landing
        const eased = 1 - (1 - progress) ** 3;
        window.scrollTo(0, startY + delta * eased);

        if (progress < 1) {
            activeScrollFrameId = window.requestAnimationFrame(step);
        } else {
            activeScrollFrameId = null;
            cleanupAbortListeners();
        }
    };

    activeScrollFrameId = window.requestAnimationFrame(step);
}

/**
 * Intercepts clicks on in-page hash links (`href="#..."`) inside `container`
 * and scrolls smoothly and quickly to the matching target element.
 *
 * @param {HTMLElement} container - Container element to bind delegated click handling on.
 * @param {(targetId: string) => void} [onNavigate] - Optional callback invoked with target ID.
 */
function bindSmoothAnchorLinks(container, onNavigate) {
    container.addEventListener('click', (event) => {
        if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
        ) {
            return;
        }
        const anchor = event.target.closest('a[href^="#"]');
        if (!anchor) return;

        const rawHash = anchor.getAttribute('href') || '';
        const targetId = rawHash.slice(1);
        if (!targetId) return;

        let decodedId;
        try {
            decodedId = decodeURIComponent(targetId);
        } catch {
            return;
        }

        const targetEl = document.getElementById(decodedId);
        if (!targetEl) return;

        event.preventDefault();
        if (typeof onNavigate === 'function') {
            onNavigate(targetEl.id);
        }
        smoothScrollToTarget(targetEl);

        if (window.history && typeof window.history.replaceState === 'function') {
            window.history.replaceState(null, '', `#${encodeURIComponent(targetEl.id)}`);
        }
    });
}

/**
 * Builds a clean, collision-free anchor slug from heading text for the
 * Table of Contents (`id` attribute).
 *
 * @param {string} rawText - Heading text content.
 * @param {Set<string>} usedIds - Already allocated heading IDs.
 * @param {number} index - Fallback numeric suffix.
 * @returns {string} Unique heading anchor ID.
 */
function buildUniqueHeadingId(rawText, usedIds, index) {
    const base =
        String(rawText || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .slice(0, 60) || `secao-${index + 1}`;

    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }
    usedIds.add(candidate);
    return candidate;
}

/**
 * Generates the dynamic Table of Contents from `.article-body h2, h3` headings,
 * attaches an `IntersectionObserver` scrollspy highlighting the section currently
 * in view, and enables snappy smooth scrolling for both TOC and in-page links.
 */
export function initArticleToc() {
    const articleBody = document.querySelector('.article-body');
    if (articleBody) {
        bindSmoothAnchorLinks(articleBody);
    }

    const tocContainer = document.getElementById('articleToc');
    const tocList = document.getElementById('articleTocList');
    if (!articleBody || !tocContainer || !tocList) return;

    const headings = Array.from(articleBody.querySelectorAll('h2, h3')).filter(
        (el) => el.textContent && el.textContent.trim().length > 0
    );

    if (headings.length < 2) {
        tocContainer.classList.add('hidden');
        return;
    }

    const usedIds = new Set();
    const linkById = new Map();
    const fragment = document.createDocumentFragment();

    headings.forEach((heading, index) => {
        if (!heading.id) {
            heading.id = buildUniqueHeadingId(heading.textContent, usedIds, index);
        } else {
            usedIds.add(heading.id);
        }

        const item = document.createElement('li');
        item.className = `article-toc-item article-toc-item--${heading.tagName.toLowerCase()}`;

        const link = document.createElement('a');
        link.className = 'article-toc-link';
        link.href = `#${heading.id}`;
        link.textContent = heading.textContent.trim();
        link.dataset.headingId = heading.id;

        item.appendChild(link);
        fragment.appendChild(item);
        linkById.set(heading.id, link);
    });

    tocList.textContent = '';
    tocList.appendChild(fragment);
    tocContainer.classList.remove('hidden');

    // Collapse TOC by default on narrow viewports so reading starts immediately
    const tocDetails = tocContainer.querySelector('.article-toc-details');
    if (tocDetails && window.matchMedia('(max-width: 1179px)').matches) {
        tocDetails.open = false;
    }

    const setActiveHeading = (activeId) => {
        linkById.forEach((linkEl, id) => {
            const isMatch = id === activeId;
            linkEl.classList.toggle('is-active', isMatch);
            if (isMatch) {
                linkEl.setAttribute('aria-current', 'location');
            } else {
                linkEl.removeAttribute('aria-current');
            }
        });
    };

    setActiveHeading(headings[0].id);

    // Highlight clicked TOC item immediately and glide swiftly to the target heading
    bindSmoothAnchorLinks(tocList, (targetId) => {
        setActiveHeading(targetId);
    });

    if (typeof window.IntersectionObserver === 'function') {
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible.length > 0) {
                    setActiveHeading(visible[0].target.id);
                }
            },
            { rootMargin: '-16px 0px -65% 0px', threshold: 0 }
        );

        headings.forEach((heading) => observer.observe(heading));
    }
}
