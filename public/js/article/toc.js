/**
 * @fileoverview Dynamic Table of Contents generator and scrollspy controller
 * for article reading pages. Builds unique heading anchors for `h2`/`h3`
 * sections and tracks the currently visible section via `IntersectionObserver`.
 */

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
 * Generates the dynamic Table of Contents from `.article-body h2, h3` headings
 * and attaches an `IntersectionObserver` scrollspy highlighting the section
 * currently in view. Stays hidden when the article has fewer than 2 headings.
 */
export function initArticleToc() {
    const articleBody = document.querySelector('.article-body');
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

    // Highlight clicked TOC item immediately (also covers bottom-most headings that cannot scroll to top)
    tocList.addEventListener('click', (event) => {
        const clickedLink = event.target.closest('.article-toc-link');
        if (clickedLink && clickedLink.dataset.headingId) {
            setActiveHeading(clickedLink.dataset.headingId);
        }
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
