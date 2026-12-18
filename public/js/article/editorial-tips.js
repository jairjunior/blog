/**
 * @fileoverview Accessible inline editorial tooltip controller (`<editorial-tip>`).
 * Progressively enhances `<editorial-tip text="..." kind="concept|acronym|sarcasm">`
 * tags inside `.article-body`:
 * - Uses a single shared floating `role="tooltip"` popover attached to `document.body`
 *   so tooltips are never clipped by container overflow or narrow mobile viewports.
 * - Populates all content strictly via `textContent` (CWE-79 XSS-safe).
 * - Supports pointer hover (hover-capable devices), keyboard (`Tab`, `Enter`, `Space`,
 *   `Escape`), and touch tap toggling with outside-click and scroll dismissal.
 */

const POPOVER_ID = 'editorial-tip-popover';
const VIEWPORT_MARGIN_PX = 12;
const POPOVER_OFFSET_PX = 8;
const HIDE_DELAY_MS = 120;

const KIND_LABELS = Object.freeze({
    concept: 'Conceito',
    acronym: 'Sigla',
    explanation: 'Explicação',
    'author-note': 'Nota do autor',
    sarcasm: 'Nota irônica',
    article: 'Mais detalhes sobre esse tema em:'
});

/**
 * Validates that an internal article href starts strictly with `/artigos/` (CWE-601/CWE-79).
 *
 * @param {string | null} rawHref
 * @returns {string} Safe internal path or empty string.
 */
function sanitizeArticleHref(rawHref) {
    const trimmed = typeof rawHref === 'string' ? rawHref.trim() : '';
    return trimmed.startsWith('/artigos/') ? trimmed : '';
}

/**
 * Validates that an internal article cover path starts strictly with `/content/` or `/img/`.
 *
 * @param {string | null} rawCover
 * @returns {string} Safe internal asset path or empty string.
 */
function sanitizeCoverPath(rawCover) {
    const trimmed = typeof rawCover === 'string' ? rawCover.trim() : '';
    return trimmed.startsWith('/content/') || trimmed.startsWith('/img/') ? trimmed : '';
}

/**
 * Matches only attribute-free inline formatting tags (`<em>`, `<strong>`, `<code>`)
 * and their closing counterparts. Any other tag or tag with attributes is ignored
 * and rendered as literal text (CWE-79 XSS protection).
 */
const SAFE_INLINE_TAG_RE = /<(\/)?(em|strong|code)>/gi;

/**
 * Renders tooltip copy into `targetEl` using only `createTextNode` and an explicit
 * allowlist of attribute-free inline elements (`em`, `strong`, `code`). Never uses
 * `innerHTML` (CWE-79).
 *
 * @param {HTMLElement} targetEl - Popover text container.
 * @param {string} rawText - Raw string from the `text` attribute.
 * @param {Document} doc - Owner document.
 */
function renderSafeTipContent(targetEl, rawText, doc) {
    targetEl.replaceChildren();

    const fragment = doc.createDocumentFragment();
    const stack = [{ tag: null, node: fragment }];
    let lastIndex = 0;

    SAFE_INLINE_TAG_RE.lastIndex = 0;
    let match = SAFE_INLINE_TAG_RE.exec(rawText);

    while (match !== null) {
        if (match.index > lastIndex) {
            stack[stack.length - 1].node.appendChild(
                doc.createTextNode(rawText.slice(lastIndex, match.index))
            );
        }

        const isClosing = Boolean(match[1]);
        const tagName = match[2].toLowerCase();

        if (!isClosing) {
            const el = doc.createElement(tagName);
            stack[stack.length - 1].node.appendChild(el);
            stack.push({ tag: tagName, node: el });
        } else if (stack.length > 1 && stack[stack.length - 1].tag === tagName) {
            stack.pop();
        } else {
            // Unmatched closing tag stays literal text
            stack[stack.length - 1].node.appendChild(doc.createTextNode(match[0]));
        }

        lastIndex = SAFE_INLINE_TAG_RE.lastIndex;
        match = SAFE_INLINE_TAG_RE.exec(rawText);
    }

    if (lastIndex < rawText.length) {
        stack[stack.length - 1].node.appendChild(doc.createTextNode(rawText.slice(lastIndex)));
    }

    targetEl.appendChild(fragment);
}

/**
 * Normalizes the optional `kind` attribute against the strict allowlist.
 * Omitting `kind` defaults to `'concept'`; any unrecognized explicit value
 * returns `null` so the tag degrades cleanly to plain prose.
 *
 * @param {string | null} rawKind - Value from the `kind` HTML attribute.
 * @returns {string | null} Normalized kind key, or `null` when invalid.
 */
function normalizeTipKind(rawKind) {
    if (rawKind === null || rawKind === undefined) return 'concept';
    const normalized = typeof rawKind === 'string' ? rawKind.trim().toLowerCase() : '';
    if (!normalized) return 'concept';
    if (normalized === 'article') return null;
    return Object.prototype.hasOwnProperty.call(KIND_LABELS, normalized) ? normalized : null;
}

/**
 * Creates or reuses the single shared floating tooltip popover in `doc.body`.
 *
 * @param {Document} doc
 * @returns {{ root: HTMLElement, kindEl: HTMLElement, textEl: HTMLElement, articleCardEl: HTMLAnchorElement, articleCoverEl: HTMLImageElement, articleCategoryEl: HTMLElement, articleTitleEl: HTMLElement }}
 */
function ensurePopover(doc) {
    let root = doc.getElementById(POPOVER_ID);
    if (!root) {
        root = doc.createElement('div');
        root.id = POPOVER_ID;
        root.className = 'editorial-tip-popover';
        root.setAttribute('role', 'tooltip');
        root.setAttribute('hidden', '');

        const header = doc.createElement('div');
        header.className = 'editorial-tip-popover-header';

        const kindEl = doc.createElement('span');
        kindEl.className = 'editorial-tip-popover-kind';
        header.appendChild(kindEl);

        const textEl = doc.createElement('p');
        textEl.className = 'editorial-tip-popover-text';

        const articleCardEl = doc.createElement('a');
        articleCardEl.className = 'editorial-tip-article-card';
        articleCardEl.setAttribute('target', '_blank');
        articleCardEl.setAttribute('rel', 'noopener noreferrer');
        articleCardEl.setAttribute('hidden', '');

        const articleCoverEl = doc.createElement('img');
        articleCoverEl.className = 'editorial-tip-article-cover';
        articleCoverEl.setAttribute('alt', '');
        articleCoverEl.setAttribute('loading', 'lazy');
        articleCoverEl.setAttribute('decoding', 'async');
        articleCoverEl.setAttribute('width', '320');
        articleCoverEl.setAttribute('height', '180');
        articleCoverEl.setAttribute('hidden', '');

        const articleMetaEl = doc.createElement('div');
        articleMetaEl.className = 'editorial-tip-article-meta';

        const articleCategoryEl = doc.createElement('span');
        articleCategoryEl.className = 'editorial-tip-article-category';
        articleCategoryEl.setAttribute('hidden', '');

        const articleTitleEl = doc.createElement('span');
        articleTitleEl.className = 'editorial-tip-article-title';

        articleMetaEl.appendChild(articleCategoryEl);
        articleMetaEl.appendChild(articleTitleEl);
        articleCardEl.appendChild(articleCoverEl);
        articleCardEl.appendChild(articleMetaEl);

        root.appendChild(header);
        root.appendChild(textEl);
        root.appendChild(articleCardEl);
        doc.body.appendChild(root);
    }

    return {
        root,
        kindEl: root.querySelector('.editorial-tip-popover-kind'),
        textEl: root.querySelector('.editorial-tip-popover-text'),
        articleCardEl: root.querySelector('.editorial-tip-article-card'),
        articleCoverEl: root.querySelector('.editorial-tip-article-cover'),
        articleCategoryEl: root.querySelector('.editorial-tip-article-category'),
        articleTitleEl: root.querySelector('.editorial-tip-article-title')
    };
}

/**
 * Positions the floating popover above (or below, when near top) the active trigger,
 * clamping horizontally within the viewport so it never overflows on 375px screens.
 *
 * @param {HTMLElement} trigger
 * @param {HTMLElement} popoverEl
 * @param {Window} win
 */
function positionPopover(trigger, popoverEl, win) {
    const triggerRect = trigger.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const viewportWidth = win.innerWidth || 0;
    const viewportHeight = win.innerHeight || 0;

    // Prefer placing above the trigger; flip below if insufficient space above
    let placement = 'top';
    let top = triggerRect.top - popRect.height - POPOVER_OFFSET_PX;
    if (top < VIEWPORT_MARGIN_PX) {
        placement = 'bottom';
        top = Math.min(
            triggerRect.bottom + POPOVER_OFFSET_PX,
            Math.max(VIEWPORT_MARGIN_PX, viewportHeight - popRect.height - VIEWPORT_MARGIN_PX)
        );
    }

    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const centeredLeft = triggerCenterX - popRect.width / 2;
    const maxLeft = Math.max(
        VIEWPORT_MARGIN_PX,
        viewportWidth - popRect.width - VIEWPORT_MARGIN_PX
    );
    const left = Math.min(Math.max(VIEWPORT_MARGIN_PX, centeredLeft), maxLeft);
    const arrowX = Math.min(Math.max(18, triggerCenterX - left), Math.max(18, popRect.width - 18));

    popoverEl.dataset.placement = placement;
    popoverEl.style.top = `${Math.round(top)}px`;
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.setProperty('--tip-arrow-x', `${Math.round(arrowX)}px`);
}

/**
 * Initializes all `<editorial-tip>` elements within `.article-body` (idempotent).
 *
 * @param {Document} [doc=document]
 */
export function initEditorialTips(doc = document) {
    const win = doc.defaultView || window;
    const articleBody = doc.querySelector('.article-body');
    if (!articleBody) return;

    const tipElements = Array.from(articleBody.querySelectorAll('editorial-tip')).filter((el) => {
        if (el.dataset.tipBound === 'true') return false;
        const hasText = (el.getAttribute('text') || '').trim().length > 0;
        const hasArticle =
            Boolean(sanitizeArticleHref(el.dataset.articleHref)) &&
            Boolean((el.dataset.articleTitle || '').trim());
        return hasText || hasArticle;
    });

    if (tipElements.length === 0) return;

    const popover = ensurePopover(doc);
    let activeTrigger = null;
    let hideTimer = null;
    let skipNextFocusOpen = false;

    const canHover = () =>
        typeof win.matchMedia === 'function' ? win.matchMedia('(hover: hover)').matches : true;

    const clearHideTimer = () => {
        if (hideTimer !== null) {
            win.clearTimeout(hideTimer);
            hideTimer = null;
        }
    };

    const closeTooltip = () => {
        clearHideTimer();
        if (activeTrigger) {
            activeTrigger.setAttribute('aria-expanded', 'false');
            activeTrigger.removeAttribute('aria-describedby');
            activeTrigger = null;
        }
        popover.root.classList.remove('is-visible');
        popover.root.setAttribute('hidden', '');
    };

    const openTooltip = (trigger) => {
        clearHideTimer();
        if (activeTrigger && activeTrigger !== trigger) {
            activeTrigger.setAttribute('aria-expanded', 'false');
            activeTrigger.removeAttribute('aria-describedby');
        }

        const kind = trigger.dataset.tipKind || 'concept';

        if (kind === 'article') {
            const href = sanitizeArticleHref(trigger.dataset.articleHref);
            const title = (trigger.dataset.articleTitle || '').trim();
            if (!href || !title) return;

            const category = (trigger.dataset.articleCategory || '').trim();
            const cover = sanitizeCoverPath(trigger.dataset.articleCover);

            popover.textEl.setAttribute('hidden', '');
            popover.articleCardEl.setAttribute('href', href);
            popover.articleTitleEl.textContent = title;

            if (category) {
                popover.articleCategoryEl.textContent = category;
                popover.articleCategoryEl.removeAttribute('hidden');
            } else {
                popover.articleCategoryEl.setAttribute('hidden', '');
            }

            if (cover) {
                popover.articleCoverEl.setAttribute('src', cover);
                popover.articleCoverEl.removeAttribute('hidden');
            } else {
                popover.articleCoverEl.removeAttribute('src');
                popover.articleCoverEl.setAttribute('hidden', '');
            }

            popover.articleCardEl.removeAttribute('hidden');
        } else {
            const text = (trigger.getAttribute('text') || '').trim();
            if (!text) return;

            popover.articleCardEl.setAttribute('hidden', '');
            popover.textEl.removeAttribute('hidden');
            renderSafeTipContent(popover.textEl, text, doc);
        }

        activeTrigger = trigger;
        trigger.setAttribute('aria-expanded', 'true');
        trigger.setAttribute('aria-describedby', POPOVER_ID);

        popover.root.dataset.tipKind = kind;
        popover.kindEl.textContent = KIND_LABELS[kind] || KIND_LABELS.concept;
        popover.root.removeAttribute('hidden');

        const schedulePosition = () => {
            if (activeTrigger !== trigger) return;
            positionPopover(trigger, popover.root, win);
            popover.root.classList.add('is-visible');
        };

        if (typeof win.requestAnimationFrame === 'function') {
            win.requestAnimationFrame(schedulePosition);
        } else {
            schedulePosition();
        }
    };

    const scheduleClose = () => {
        clearHideTimer();
        hideTimer = win.setTimeout(closeTooltip, HIDE_DELAY_MS);
    };

    // Keep tooltip open while pointer or keyboard focus moves onto the popover itself
    if (popover.root.dataset.tipPopoverBound !== 'true') {
        popover.root.dataset.tipPopoverBound = 'true';
        popover.root.addEventListener('mouseenter', clearHideTimer);
        popover.root.addEventListener('mouseleave', () => {
            if (canHover()) scheduleClose();
        });
        popover.root.addEventListener('focusin', clearHideTimer);
        popover.root.addEventListener('focusout', scheduleClose);
        popover.articleCardEl.addEventListener('click', closeTooltip);

        doc.addEventListener('click', (event) => {
            if (!activeTrigger) return;
            if (activeTrigger.contains(event.target) || popover.root.contains(event.target)) return;
            closeTooltip();
        });

        doc.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && activeTrigger) {
                const triggerToFocus = activeTrigger;
                closeTooltip();
                skipNextFocusOpen = true;
                triggerToFocus.focus();
            }
        });

        win.addEventListener('scroll', closeTooltip, { passive: true });
        win.addEventListener('resize', closeTooltip, { passive: true });
    }

    tipElements.forEach((tip) => {
        if (tip.dataset.tipInvalid === 'true') return;

        const isArticleTip =
            Boolean(sanitizeArticleHref(tip.dataset.articleHref)) &&
            Boolean((tip.dataset.articleTitle || '').trim());
        const kind = isArticleTip ? 'article' : normalizeTipKind(tip.getAttribute('kind'));
        if (!kind) return;

        tip.dataset.tipBound = 'true';
        tip.dataset.tipKind = kind;
        tip.setAttribute('tabindex', '0');
        tip.setAttribute('role', 'button');
        tip.setAttribute('aria-expanded', 'false');

        tip.addEventListener('pointerdown', () => {
            skipNextFocusOpen = true;
        });

        tip.addEventListener('mousedown', () => {
            skipNextFocusOpen = true;
        });

        tip.addEventListener('click', (event) => {
            event.preventDefault();
            skipNextFocusOpen = false;
            if (activeTrigger === tip) {
                closeTooltip();
            } else {
                openTooltip(tip);
            }
        });

        tip.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (activeTrigger === tip) {
                    closeTooltip();
                } else {
                    openTooltip(tip);
                }
            }
        });

        tip.addEventListener('mouseenter', () => {
            if (canHover()) openTooltip(tip);
        });

        tip.addEventListener('mouseleave', () => {
            if (canHover()) scheduleClose();
        });

        tip.addEventListener('focus', () => {
            if (skipNextFocusOpen) {
                skipNextFocusOpen = false;
                return;
            }
            openTooltip(tip);
        });

        tip.addEventListener('blur', () => {
            scheduleClose();
        });
    });
}
