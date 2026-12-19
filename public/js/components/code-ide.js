/**
 * @fileoverview Portable Code-IDE Component — Client Interaction Controller
 *
 * Self-contained, zero-dependency browser controller for `.code-ide` frames:
 * - WAI-ARIA Tabs switching (click + Left/Right/Home/End keyboard navigation)
 *   synchronizing active panel, top-bar language badge, status bar metadata,
 *   and copy/line-number action states.
 * - Horizontal tab rail overflow arrows (`‹` / `›`) shown automatically only
 *   when tabs exceed the header width.
 * - Verified-only line-number toggle (lines ON by default) and active-tab
 *   clipboard copy (extracts clean source text without line numbers).
 * - Shared upward auth popover (`role="status"`) with personalized PT-BR
 *   prompts matching the article engagement tone when guests or unverified
 *   users click gated controls.
 */

const POPOVER_ID = 'code-ide-auth-popover';
const VIEWPORT_MARGIN_PX = 12;
const POPOVER_OFFSET_PX = 10;
const COPY_FEEDBACK_MS = 2000;
const RAIL_SCROLL_STEP_PX = 180;

/**
 * Formats PT-BR line count label (`1 linha` vs `12 linhas`).
 *
 * @param {number} count
 * @returns {string}
 */
function formatLineCount(count) {
    return count === 1 ? '1 linha' : `${count} linhas`;
}

/**
 * Validates that an auth navigation URL is a safe internal relative path.
 *
 * @param {string} rawUrl
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeInternalHref(rawUrl, fallback) {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    return trimmed.startsWith('/') && !trimmed.startsWith('//') ? trimmed : fallback;
}

/**
 * Creates or reuses the single shared upward auth popover attached to `doc.body`.
 *
 * @param {Document} doc
 * @returns {HTMLElement}
 */
function getOrCreateAuthPopover(doc) {
    let popover = doc.getElementById(POPOVER_ID);
    if (popover) return popover;

    popover = doc.createElement('div');
    popover.id = POPOVER_ID;
    popover.className = 'code-ide-popover';
    popover.setAttribute('role', 'status');
    popover.setAttribute('aria-live', 'polite');
    popover.setAttribute('hidden', '');
    doc.body.appendChild(popover);
    return popover;
}

/**
 * Populates the upward auth popover safely via DOM nodes (zero `innerHTML`, CWE-79).
 *
 * @param {HTMLElement} popoverEl
 * @param {string} authState - `'guest'` or `'unverified'`.
 * @param {string} loginUrl
 * @param {string} verifyUrl
 * @param {string} actionPhrase - e.g. `'copiar este código'`.
 * @param {Document} doc
 */
function populateAuthPopover(popoverEl, authState, loginUrl, verifyUrl, actionPhrase, doc) {
    popoverEl.replaceChildren();
    const link = doc.createElement('a');

    if (authState === 'unverified') {
        link.href = sanitizeInternalHref(verifyUrl, '/informacoes-para-verificar-conta');
        link.textContent = 'verifique seu e-mail';
        popoverEl.append('Confirme sua conta (', link, `) para ${actionPhrase}.`);
    } else {
        link.href = sanitizeInternalHref(loginUrl, '/login');
        link.textContent = 'Faça login';
        popoverEl.append(link, ` para ${actionPhrase}.`);
    }
}

/**
 * Positions the auth popover preferentially ABOVE `anchorEl`, flipping below
 * only if there is insufficient room above, and clamping horizontally inside
 * the viewport.
 *
 * @param {HTMLElement} anchorEl
 * @param {HTMLElement} popoverEl
 * @param {Window} win
 */
function positionPopoverAbove(anchorEl, popoverEl, win) {
    const anchorRect = anchorEl.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const viewportW = win.innerWidth || 1024;
    const viewportH = win.innerHeight || 768;

    const anchorCenterX = anchorRect.left + anchorRect.width / 2;
    const unclampedLeft = anchorCenterX - popRect.width / 2;
    const left = Math.max(
        VIEWPORT_MARGIN_PX,
        Math.min(unclampedLeft, viewportW - popRect.width - VIEWPORT_MARGIN_PX)
    );

    const spaceAbove = anchorRect.top - VIEWPORT_MARGIN_PX;
    const neededHeight = popRect.height + POPOVER_OFFSET_PX;
    let top;
    let placement = 'top';

    if (spaceAbove >= neededHeight) {
        top = anchorRect.top - popRect.height - POPOVER_OFFSET_PX;
    } else {
        placement = 'bottom';
        top = Math.min(
            anchorRect.bottom + POPOVER_OFFSET_PX,
            viewportH - popRect.height - VIEWPORT_MARGIN_PX
        );
    }

    const arrowX = Math.max(14, Math.min(anchorCenterX - left, popRect.width - 14));
    popoverEl.dataset.placement = placement;
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
    popoverEl.style.setProperty('--code-ide-arrow-x', `${Math.round(arrowX)}px`);
}

/**
 * Extracts clean raw source text from an unlocked `.code-ide-panel` without
 * including line numbers from `.code-ide-line-no`.
 *
 * @param {HTMLElement | null} panelEl
 * @returns {string}
 */
function extractPanelPlainCode(panelEl) {
    if (!panelEl || panelEl.dataset.locked === 'true') return '';
    const lineNodes = panelEl.querySelectorAll('.code-ide-line-code');
    if (lineNodes.length === 0) return '';
    return Array.from(lineNodes)
        .map((node) => {
            const text = node.textContent || '';
            return text === ' ' ? '' : text;
        })
        .join('\n');
}

/**
 * Copies `text` to the system clipboard using the async Clipboard API with a
 * safe legacy `execCommand('copy')` fallback.
 *
 * @param {string} text
 * @param {Document} doc
 * @param {Window} win
 * @returns {Promise<boolean>}
 */
async function copyTextToClipboard(text, doc, win) {
    if (
        win.navigator &&
        win.navigator.clipboard &&
        typeof win.navigator.clipboard.writeText === 'function'
    ) {
        try {
            await win.navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to legacy textarea fallback
        }
    }

    const textarea = doc.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    doc.body.appendChild(textarea);
    textarea.select();

    let copied;
    try {
        copied = doc.execCommand('copy');
    } catch {
        copied = false;
    } finally {
        textarea.remove();
    }
    return copied;
}

/**
 * Initializes all `.code-ide` components inside `root` idempotently.
 *
 * @param {Document | HTMLElement} [root=document]
 */
export function initCodeIdeComponents(root = document) {
    const doc = root.ownerDocument || root;
    const win = doc.defaultView || window;
    const frames = Array.from(root.querySelectorAll('.code-ide')).filter(
        (frame) => frame.dataset.codeIdeBound !== 'true'
    );

    if (frames.length === 0) return;

    const popover = getOrCreateAuthPopover(doc);
    let activePopoverAnchor = null;

    const closeAuthPopover = () => {
        if (!activePopoverAnchor) return;
        popover.classList.remove('is-visible');
        popover.setAttribute('hidden', '');
        activePopoverAnchor = null;
    };

    const showAuthPopover = (anchorEl, authState, loginUrl, verifyUrl, actionPhrase) => {
        if (activePopoverAnchor === anchorEl && !popover.hasAttribute('hidden')) {
            closeAuthPopover();
            return;
        }

        populateAuthPopover(popover, authState, loginUrl, verifyUrl, actionPhrase, doc);
        popover.removeAttribute('hidden');
        activePopoverAnchor = anchorEl;

        const place = () => {
            if (activePopoverAnchor !== anchorEl) return;
            positionPopoverAbove(anchorEl, popover, win);
            popover.classList.add('is-visible');
        };

        if (typeof win.requestAnimationFrame === 'function') {
            win.requestAnimationFrame(place);
        } else {
            place();
        }
    };

    if (popover.dataset.codeIdePopoverBound !== 'true') {
        popover.dataset.codeIdePopoverBound = 'true';

        doc.addEventListener('click', (event) => {
            if (!activePopoverAnchor) return;
            if (activePopoverAnchor.contains(event.target) || popover.contains(event.target)) {
                return;
            }
            closeAuthPopover();
        });

        doc.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && activePopoverAnchor) {
                const anchorToFocus = activePopoverAnchor;
                closeAuthPopover();
                anchorToFocus.focus();
            }
        });

        win.addEventListener('scroll', closeAuthPopover, { passive: true });
        win.addEventListener('resize', closeAuthPopover, { passive: true });
    }

    frames.forEach((frame) => {
        frame.dataset.codeIdeBound = 'true';

        const authState = frame.dataset.authState || 'guest';
        const isVerified = authState === 'verified';
        const loginUrl = frame.dataset.loginUrl || '/login';
        const verifyUrl = frame.dataset.verifyUrl || '/informacoes-para-verificar-conta';

        const tabsViewport = frame.querySelector('.code-ide-tabs-viewport');
        const prevRailBtn = frame.querySelector('.code-ide-rail-btn--prev');
        const nextRailBtn = frame.querySelector('.code-ide-rail-btn--next');
        const tabs = Array.from(frame.querySelectorAll('.code-ide-tab'));
        const panels = Array.from(frame.querySelectorAll('.code-ide-panel'));

        const langBadgeEl = frame.querySelector('.code-ide-lang-badge');
        const linesBtn = frame.querySelector('.code-ide-btn-lines');
        const copyBtn = frame.querySelector('.code-ide-btn-copy');
        const copyLabelEl = frame.querySelector('.code-ide-copy-label');
        const statusDotEl = frame.querySelector('.code-ide-status-dot');
        const statusModeEl = frame.querySelector('.code-ide-status-mode');
        const statusLinesEl = frame.querySelector('.code-ide-status-lines');
        const statusIndentEl = frame.querySelector('.code-ide-status-indent');
        const liveRegionEl = frame.querySelector('.code-ide-live-region');

        let activeIndex = Math.max(
            0,
            tabs.findIndex((t) => t.classList.contains('is-active'))
        );
        let copyResetTimer = null;

        const announce = (message) => {
            if (!liveRegionEl) return;
            liveRegionEl.textContent = '';
            liveRegionEl.textContent = message;
        };

        const resetCopyFeedback = () => {
            if (copyResetTimer !== null) {
                win.clearTimeout(copyResetTimer);
                copyResetTimer = null;
            }
            if (copyBtn) copyBtn.classList.remove('is-copied');
            if (copyLabelEl) copyLabelEl.textContent = 'Copiar';
        };

        const syncRailControls = () => {
            if (!tabsViewport || !prevRailBtn || !nextRailBtn) return;
            const maxScroll = Math.max(0, tabsViewport.scrollWidth - tabsViewport.clientWidth);
            const hasOverflow = maxScroll > 2;

            if (!hasOverflow) {
                prevRailBtn.setAttribute('hidden', '');
                nextRailBtn.setAttribute('hidden', '');
                return;
            }

            prevRailBtn.removeAttribute('hidden');
            nextRailBtn.removeAttribute('hidden');
            prevRailBtn.disabled = tabsViewport.scrollLeft <= 1;
            nextRailBtn.disabled = tabsViewport.scrollLeft >= maxScroll - 1;
        };

        const activateTab = (nextIndex, { focusTab = false } = {}) => {
            if (nextIndex < 0 || nextIndex >= tabs.length) return;
            activeIndex = nextIndex;
            closeAuthPopover();
            resetCopyFeedback();

            tabs.forEach((tabEl, idx) => {
                const isSelected = idx === activeIndex;
                tabEl.classList.toggle('is-active', isSelected);
                tabEl.setAttribute('aria-selected', isSelected ? 'true' : 'false');
                tabEl.setAttribute('tabindex', isSelected ? '0' : '-1');
            });

            panels.forEach((panelEl, idx) => {
                if (idx === activeIndex) {
                    panelEl.removeAttribute('hidden');
                } else {
                    panelEl.setAttribute('hidden', '');
                }
            });

            const activeTab = tabs[activeIndex];
            const isTabLocked = activeTab.dataset.locked === 'true';

            if (langBadgeEl) {
                const badgeText = activeTab.dataset.langBadge || 'CODE';
                const langLabel = activeTab.dataset.langLabel || badgeText;
                langBadgeEl.textContent = badgeText;
                langBadgeEl.setAttribute('aria-label', `Linguagem: ${langLabel}`);
            }

            if (statusDotEl) statusDotEl.classList.toggle('is-locked', isTabLocked);
            if (statusModeEl) {
                statusModeEl.textContent = isTabLocked ? 'Conteúdo bloqueado' : 'Somente leitura';
            }
            if (statusLinesEl) {
                const count = Number.parseInt(activeTab.dataset.lineCount || '1', 10) || 1;
                statusLinesEl.textContent = formatLineCount(count);
            }
            if (statusIndentEl && activeTab.dataset.indent) {
                statusIndentEl.textContent = activeTab.dataset.indent;
            }

            if (copyBtn) {
                const canCopyTab = isVerified && !isTabLocked;
                copyBtn.classList.toggle('is-gated', !canCopyTab);
                const label = canCopyTab
                    ? 'Copiar código da aba ativa'
                    : 'Copiar código (exclusivo para contas verificadas)';
                copyBtn.setAttribute('aria-label', label);
                copyBtn.title = label;
            }

            if (focusTab) {
                activeTab.focus();
            }

            if (typeof activeTab.scrollIntoView === 'function') {
                activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
            syncRailControls();
        };

        // Tab click & WAI-ARIA Tabs keyboard navigation
        tabs.forEach((tabEl, idx) => {
            tabEl.addEventListener('click', () => activateTab(idx));
            tabEl.addEventListener('keydown', (event) => {
                if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    activateTab((idx + 1) % tabs.length, { focusTab: true });
                } else if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    activateTab((idx - 1 + tabs.length) % tabs.length, { focusTab: true });
                } else if (event.key === 'Home') {
                    event.preventDefault();
                    activateTab(0, { focusTab: true });
                } else if (event.key === 'End') {
                    event.preventDefault();
                    activateTab(tabs.length - 1, { focusTab: true });
                }
            });
        });

        // Horizontal tab rail overflow buttons
        if (tabsViewport && prevRailBtn && nextRailBtn) {
            prevRailBtn.addEventListener('click', () => {
                tabsViewport.scrollBy({ left: -RAIL_SCROLL_STEP_PX, behavior: 'smooth' });
            });
            nextRailBtn.addEventListener('click', () => {
                tabsViewport.scrollBy({ left: RAIL_SCROLL_STEP_PX, behavior: 'smooth' });
            });
            tabsViewport.addEventListener('scroll', syncRailControls, { passive: true });
            win.addEventListener('resize', syncRailControls, { passive: true });

            if (typeof win.ResizeObserver === 'function') {
                const observer = new win.ResizeObserver(syncRailControls);
                observer.observe(tabsViewport);
            }
            syncRailControls();
        }

        // Line-number toggle (verified users only; lines ON by default)
        if (linesBtn) {
            linesBtn.addEventListener('click', () => {
                const activePanel = panels[activeIndex];
                const isTabLocked = activePanel?.dataset.locked === 'true';

                if (!isVerified || isTabLocked) {
                    showAuthPopover(
                        linesBtn,
                        authState,
                        loginUrl,
                        verifyUrl,
                        'ocultar ou exibir a numeração das linhas'
                    );
                    return;
                }

                const nextHidden = !frame.classList.contains('is-lines-hidden');
                frame.classList.toggle('is-lines-hidden', nextHidden);
                linesBtn.setAttribute('aria-pressed', nextHidden ? 'false' : 'true');
                const nextLabel = nextHidden
                    ? 'Exibir numeração das linhas'
                    : 'Ocultar numeração das linhas';
                linesBtn.setAttribute('aria-label', nextLabel);
                linesBtn.title = nextLabel;
                announce(
                    nextHidden ? 'Numeração de linhas ocultada.' : 'Numeração de linhas exibida.'
                );
            });
        }

        // Copy button (verified users only, synced with active unlocked tab)
        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const activePanel = panels[activeIndex];
                const isTabLocked = activePanel?.dataset.locked === 'true';

                if (!isVerified || isTabLocked) {
                    showAuthPopover(
                        copyBtn,
                        authState,
                        loginUrl,
                        verifyUrl,
                        isTabLocked ? 'desbloquear e copiar este código' : 'copiar este código'
                    );
                    return;
                }

                const plainCode = extractPanelPlainCode(activePanel);
                if (!plainCode) return;

                const copied = await copyTextToClipboard(plainCode, doc, win);
                if (!copied) return;

                resetCopyFeedback();
                copyBtn.classList.add('is-copied');
                if (copyLabelEl) copyLabelEl.textContent = 'Copiado!';
                announce('Código copiado para a área de transferência.');

                copyResetTimer = win.setTimeout(resetCopyFeedback, COPY_FEEDBACK_MS);
            });
        }
    });
}
