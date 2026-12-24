/**
 * @fileoverview Portable Markdown formatting toolbar for comment `<textarea>`
 * composers and inline comment editors.
 *
 * Supports the 6 comment Markdown actions allowed by the backend parser
 * (`bold`, `italic`, `strikethrough`, `code`, `quote`, `list`), keyboard
 * shortcuts (`Ctrl/Cmd+B`, `Ctrl/Cmd+I`, `Ctrl/Cmd+E`), progressive `focusgroup`
 * with a WAI-ARIA roving-tabindex fallback, and `maxLength`-safe selection
 * transforms with zero external dependencies.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Canonical action descriptors split into visual groups (`inline` styles and
 * `block` line prefixes) matching `src/utils/commentMarkdown.js`.
 */
export const MARKDOWN_TOOLBAR_GROUPS = [
    {
        ariaLabel: 'Estilos de texto',
        actions: [
            {
                id: 'bold',
                type: 'inline',
                marker: '**',
                placeholder: 'texto em negrito',
                icon: 'bold',
                label: 'Negrito',
                title: 'Negrito (Ctrl+B)',
                shortcutKey: 'b'
            },
            {
                id: 'italic',
                type: 'inline',
                marker: '*',
                placeholder: 'texto em itálico',
                icon: 'italic',
                label: 'Itálico',
                title: 'Itálico (Ctrl+I)',
                shortcutKey: 'i'
            },
            {
                id: 'strikethrough',
                type: 'inline',
                marker: '~~',
                placeholder: 'texto tachado',
                icon: 'strikethrough',
                label: 'Tachado',
                title: 'Tachado (~~texto~~)',
                shortcutKey: null
            },
            {
                id: 'code',
                type: 'inline',
                marker: '`',
                placeholder: 'código',
                icon: 'code',
                label: 'Código inline',
                title: 'Código inline (Ctrl+E)',
                shortcutKey: 'e'
            }
        ]
    },
    {
        ariaLabel: 'Blocos',
        actions: [
            {
                id: 'quote',
                type: 'block',
                prefix: '> ',
                matchRegex: /^\s{0,2}>\s?/,
                icon: 'quote',
                label: 'Citação',
                title: 'Citação (> texto)',
                shortcutKey: null
            },
            {
                id: 'list',
                type: 'block',
                prefix: '- ',
                matchRegex: /^\s{0,2}[-*]\s+/,
                icon: 'list-bullet',
                label: 'Lista com marcadores',
                title: 'Lista com marcadores (- item)',
                shortcutKey: null
            }
        ]
    }
];

const ACTIONS_BY_ID = new Map();
const SHORTCUT_TO_ACTION_ID = new Map();

MARKDOWN_TOOLBAR_GROUPS.forEach((group) => {
    group.actions.forEach((action) => {
        ACTIONS_BY_ID.set(action.id, action);
        if (action.shortcutKey) {
            SHORTCUT_TO_ACTION_ID.set(action.shortcutKey, action.id);
        }
    });
});

/* ==========================================================================
 * Pure Selection Transform Helpers
 * ========================================================================== */

/**
 * Counts contiguous identical characters stepping backward or forward from an index.
 * Used to distinguish `*italic*` (odd star count) from `**bold**` (count >= 2).
 *
 * @param {string} text - Full source text.
 * @param {number} index - Boundary position.
 * @param {string} ch - Character to count.
 * @param {-1 | 1} step - Search direction.
 * @returns {number} Number of contiguous matching characters.
 */
function countAdjacentChar(text, index, ch, step) {
    let count = 0;
    let cursor = step < 0 ? index - 1 : index;
    while (cursor >= 0 && cursor < text.length && text[cursor] === ch) {
        count += 1;
        cursor += step;
    }
    return count;
}

/**
 * Checks whether a marker encloses `core` externally at `(coreStart, coreEnd)`
 * while keeping single-asterisk italic distinct from double-asterisk bold.
 *
 * @param {string} value - Full textarea string.
 * @param {number} coreStart - Inclusive start of trimmed core selection.
 * @param {number} coreEnd - Exclusive end of trimmed core selection.
 * @param {string} marker - Markdown inline delimiter (`**`, `*`, `~~`, or `` ` ``).
 * @returns {boolean} True if outer markers match the target style.
 */
function hasOuterInlineMarker(value, coreStart, coreEnd, marker) {
    const mLen = marker.length;
    if (coreStart < mLen || coreEnd + mLen > value.length) return false;

    if (marker === '*') {
        const leftStars = countAdjacentChar(value, coreStart, '*', -1);
        const rightStars = countAdjacentChar(value, coreEnd, '*', 1);
        return leftStars % 2 === 1 && rightStars % 2 === 1;
    }

    if (marker === '**') {
        const leftStars = countAdjacentChar(value, coreStart, '*', -1);
        const rightStars = countAdjacentChar(value, coreEnd, '*', 1);
        return leftStars >= 2 && rightStars >= 2;
    }

    return (
        value.slice(coreStart - mLen, coreStart) === marker &&
        value.slice(coreEnd, coreEnd + mLen) === marker
    );
}

/**
 * Checks whether `core` itself begins and ends with its own inline marker pair.
 *
 * @param {string} core - Trimmed selected text.
 * @param {string} marker - Markdown inline delimiter.
 * @returns {boolean} True when `core` already contains wrapping markers.
 */
function hasInnerInlineMarker(core, marker) {
    const mLen = marker.length;
    if (core.length <= mLen * 2) return false;

    if (marker === '*') {
        const leftStars = countAdjacentChar(core, 0, '*', 1);
        const rightStars = countAdjacentChar(core, core.length, '*', -1);
        return leftStars % 2 === 1 && rightStars % 2 === 1;
    }

    if (marker === '**') {
        const leftStars = countAdjacentChar(core, 0, '*', 1);
        const rightStars = countAdjacentChar(core, core.length, '*', -1);
        return leftStars >= 2 && rightStars >= 2;
    }

    return core.startsWith(marker) && core.endsWith(marker);
}

/**
 * Computes a single-line inline transform result, supporting smart unwrap toggle
 * (both when markers sit outside or inside the selection) and leading/trailing
 * whitespace preservation outside the markers.
 *
 * @param {string} value - Full textarea string.
 * @param {number} start - Selection start index.
 * @param {number} end - Selection end index.
 * @param {{ marker: string, placeholder: string }} action - Inline action config.
 * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, selectionStart: number, selectionEnd: number }}
 */
function computeSingleLineInlineEdit(value, start, end, { marker, placeholder }) {
    const mLen = marker.length;
    const rawSelected = value.slice(start, end);

    if (start === end) {
        const replacement = `${marker}${placeholder}${marker}`;
        return {
            replaceStart: start,
            replaceEnd: end,
            replacement,
            selectionStart: start + mLen,
            selectionEnd: start + mLen + placeholder.length
        };
    }

    const leadingWs = rawSelected.match(/^[ \t]*/)[0];
    const trailingWs = rawSelected.match(/[ \t]*$/)[0];
    const coreStart = start + leadingWs.length;
    const coreEnd = end - trailingWs.length;
    const core = value.slice(coreStart, coreEnd);

    if (!core) {
        const replacement = `${marker}${placeholder}${marker}`;
        return {
            replaceStart: start,
            replaceEnd: end,
            replacement,
            selectionStart: start + mLen,
            selectionEnd: start + mLen + placeholder.length
        };
    }

    // 1. Selected text already wrapped immediately outside -> strip outer markers
    if (hasOuterInlineMarker(value, coreStart, coreEnd, marker)) {
        return {
            replaceStart: coreStart - mLen,
            replaceEnd: coreEnd + mLen,
            replacement: core,
            selectionStart: coreStart - mLen,
            selectionEnd: coreStart - mLen + core.length
        };
    }

    // 2. Selected text includes the markers -> strip inner markers
    if (hasInnerInlineMarker(core, marker)) {
        const unwrapped = core.slice(mLen, core.length - mLen);
        return {
            replaceStart: coreStart,
            replaceEnd: coreEnd,
            replacement: unwrapped,
            selectionStart: coreStart,
            selectionEnd: coreStart + unwrapped.length
        };
    }

    // 3. Otherwise wrap trimmed core while keeping surrounding spaces outside
    const replacement = `${leadingWs}${marker}${core}${marker}${trailingWs}`;
    const selectionStart = start + leadingWs.length + mLen;
    return {
        replaceStart: start,
        replaceEnd: end,
        replacement,
        selectionStart,
        selectionEnd: selectionStart + core.length
    };
}

/**
 * Computes an inline Markdown edit across a single-line or multi-line selection.
 * Because `commentMarkdown.js` matches inline rules per line, multi-line
 * selections apply or toggle markers per non-empty line.
 *
 * @param {string} value - Full textarea value.
 * @param {number} start - Selection start index.
 * @param {number} end - Selection end index.
 * @param {{ marker: string, placeholder: string }} action - Inline action descriptor.
 * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, selectionStart: number, selectionEnd: number }}
 */
export function computeInlineEdit(value, start, end, action) {
    const selected = value.slice(start, end);
    if (!selected.includes('\n')) {
        return computeSingleLineInlineEdit(value, start, end, action);
    }

    const { marker } = action;
    const mLen = marker.length;
    const lines = selected.split('\n');
    const nonEmptyTrimmed = lines
        .map((line) => line.trim())
        .filter((trimmed) => trimmed.length > 0);

    if (nonEmptyTrimmed.length === 0) {
        return computeSingleLineInlineEdit(value, start, start, action);
    }

    const allWrapped = nonEmptyTrimmed.every((trimmed) => hasInnerInlineMarker(trimmed, marker));
    const transformedLines = lines.map((line) => {
        const leadingWs = line.match(/^[ \t]*/)[0];
        const trailingWs = line.match(/[ \t]*$/)[0];
        const core = line.slice(leadingWs.length, line.length - trailingWs.length);
        if (!core) return line;

        if (allWrapped) {
            const unwrapped = core.slice(mLen, core.length - mLen);
            return `${leadingWs}${unwrapped}${trailingWs}`;
        }

        if (hasInnerInlineMarker(core, marker)) {
            return line;
        }

        return `${leadingWs}${marker}${core}${marker}${trailingWs}`;
    });

    const replacement = transformedLines.join('\n');
    return {
        replaceStart: start,
        replaceEnd: end,
        replacement,
        selectionStart: start,
        selectionEnd: start + replacement.length
    };
}

/**
 * Computes a block/line-prefix Markdown transform (`> ` quote or `- ` list).
 *
 * - Multi-line or expanded non-empty selection: toggles/adds prefix on every non-empty line.
 * - Collapsed cursor on an empty/prefix-only line: inserts or removes the prefix at line start.
 * - Collapsed cursor mid-line or end-of-line on filled text: inserts a new prefixed line below.
 *
 * @param {string} value - Full textarea value.
 * @param {number} start - Selection start index.
 * @param {number} end - Selection end index.
 * @param {{ prefix: string, matchRegex: RegExp }} action - Block action descriptor.
 * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, selectionStart: number, selectionEnd: number }}
 */
export function computeBlockEdit(value, start, end, { prefix, matchRegex }) {
    if (start === end) {
        const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const nextNewline = value.indexOf('\n', start);
        const lineEnd = nextNewline === -1 ? value.length : nextNewline;
        const currentLine = value.slice(lineStart, lineEnd);

        // Toggle off if the cursor sits on a line containing only the same prefix
        if (matchRegex.test(currentLine) && currentLine.replace(matchRegex, '').trim() === '') {
            return {
                replaceStart: lineStart,
                replaceEnd: lineEnd,
                replacement: '',
                selectionStart: lineStart,
                selectionEnd: lineStart
            };
        }

        // Empty line or cursor positioned at column 0: apply on the current line
        if (currentLine.trim() === '' || start === lineStart) {
            const cleanLine = currentLine.trim() === '' ? '' : currentLine.replace(matchRegex, '');
            const replacement = `${prefix}${cleanLine}`;
            const caret = lineStart + prefix.length;
            return {
                replaceStart: lineStart,
                replaceEnd: lineEnd,
                replacement,
                selectionStart: caret,
                selectionEnd: caret
            };
        }

        // Mid-paragraph or end of filled line: start a fresh prefixed block on the next line
        const replacement = `\n${prefix}`;
        const caret = start + replacement.length;
        return {
            replaceStart: start,
            replaceEnd: start,
            replacement,
            selectionStart: caret,
            selectionEnd: caret
        };
    }

    const effectiveEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
    const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const trailingNewline = value.indexOf('\n', effectiveEnd);
    const blockEnd = trailingNewline === -1 ? value.length : trailingNewline;

    const lines = value.slice(blockStart, blockEnd).split('\n');
    const nonEmptyLines = lines.filter((line) => line.trim().length > 0);

    if (nonEmptyLines.length === 0) {
        return {
            replaceStart: blockStart,
            replaceEnd: blockEnd,
            replacement: prefix,
            selectionStart: blockStart + prefix.length,
            selectionEnd: blockStart + prefix.length
        };
    }

    const allPrefixed = nonEmptyLines.every((line) => matchRegex.test(line));
    const transformedLines = lines.map((line) => {
        if (line.trim().length === 0) return line;
        if (allPrefixed) {
            return line.replace(matchRegex, '');
        }
        return matchRegex.test(line) ? line : `${prefix}${line}`;
    });

    const replacement = transformedLines.join('\n');
    return {
        replaceStart: blockStart,
        replaceEnd: blockEnd,
        replacement,
        selectionStart: blockStart,
        selectionEnd: blockStart + replacement.length
    };
}

/**
 * Applies an editing transform to `textareaEl` while guarding `maxLength`
 * so closing Markdown markers are never silently truncated.
 *
 * @param {HTMLTextAreaElement} textareaEl - Target comment textarea.
 * @param {string} actionId - One of `bold`, `italic`, `strikethrough`, `code`, `quote`, `list`.
 * @returns {boolean} True when the text was updated, false if ignored or blocked by `maxLength`.
 */
export function applyMarkdownAction(textareaEl, actionId) {
    if (!textareaEl || textareaEl.disabled || textareaEl.readOnly) return false;
    const action = ACTIONS_BY_ID.get(actionId);
    if (!action) return false;

    const start = textareaEl.selectionStart ?? textareaEl.value.length;
    const end = textareaEl.selectionEnd ?? textareaEl.value.length;
    const value = textareaEl.value;

    const edit =
        action.type === 'inline'
            ? computeInlineEdit(value, start, end, action)
            : computeBlockEdit(value, start, end, action);

    const maxLen = textareaEl.maxLength > 0 ? textareaEl.maxLength : Infinity;
    const nextLength =
        value.length - (edit.replaceEnd - edit.replaceStart) + edit.replacement.length;

    if (nextLength > maxLen) {
        textareaEl.focus();
        return false;
    }

    textareaEl.focus();
    if (typeof textareaEl.setRangeText === 'function') {
        textareaEl.setRangeText(edit.replacement, edit.replaceStart, edit.replaceEnd, 'select');
    } else {
        textareaEl.value =
            value.slice(0, edit.replaceStart) + edit.replacement + value.slice(edit.replaceEnd);
    }

    textareaEl.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    textareaEl.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

/* ==========================================================================
 * DOM Builder & Roving-Tabindex Controller
 * ========================================================================== */

/**
 * Builds an accessible decorative `<svg><use>` sprite icon referencing
 * `/img/icons.svg#icon-<name>` without `innerHTML`.
 *
 * @param {Document} doc - Owner document.
 * @param {string} iconName - Symbol suffix inside `public/img/icons.svg`.
 * @param {number} [size=18] - Square icon width/height in pixels.
 * @returns {SVGSVGElement}
 */
export function createToolbarIconSvg(doc, iconName, size = 18) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const use = doc.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `/img/icons.svg#icon-${iconName}`);
    svg.appendChild(use);
    return svg;
}

/**
 * Creates a complete WAI-ARIA `role="toolbar"` DOM subtree containing the
 * Markdown formatting groups and an optional trailing slot (e.g., emoji picker
 * group) so inline edit forms share the exact same markup structure as SSR.
 *
 * @param {object} [options] - Optional configuration.
 * @param {Document} [options.doc=document] - Owner document for element creation.
 * @param {string} [options.controlsId] - Target `<textarea>` id for `aria-controls`.
 * @param {HTMLElement | null} [options.trailingGroupEl] - Optional extra `role="group"` appended after a vertical separator.
 * @returns {HTMLDivElement} Accessible toolbar container element.
 */
export function createMarkdownToolbarElement({
    doc = document,
    controlsId = '',
    trailingGroupEl = null
} = {}) {
    const toolbar = doc.createElement('div');
    toolbar.className = 'comment-toolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('focusgroup', 'toolbar wrap');
    toolbar.setAttribute('aria-label', 'Formatação de comentário');
    if (controlsId) {
        toolbar.setAttribute('aria-controls', controlsId);
    }

    MARKDOWN_TOOLBAR_GROUPS.forEach((group, groupIndex) => {
        if (groupIndex > 0) {
            const sep = doc.createElement('span');
            sep.className = 'comment-toolbar-separator';
            sep.setAttribute('role', 'separator');
            sep.setAttribute('aria-orientation', 'vertical');
            toolbar.appendChild(sep);
        }

        const groupEl = doc.createElement('div');
        groupEl.className = 'comment-toolbar-group';
        groupEl.setAttribute('role', 'group');
        groupEl.setAttribute('aria-label', group.ariaLabel);

        group.actions.forEach((action) => {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'comment-tool-btn';
            btn.dataset.mdAction = action.id;
            btn.setAttribute('aria-label', action.label);
            btn.setAttribute('title', action.title);
            btn.appendChild(createToolbarIconSvg(doc, action.icon, 18));
            groupEl.appendChild(btn);
        });

        toolbar.appendChild(groupEl);
    });

    if (trailingGroupEl) {
        const sep = doc.createElement('span');
        sep.className = 'comment-toolbar-separator';
        sep.setAttribute('role', 'separator');
        sep.setAttribute('aria-orientation', 'vertical');
        toolbar.appendChild(sep);
        toolbar.appendChild(trailingGroupEl);
    }

    return toolbar;
}

/**
 * Installs a WAI-ARIA roving-tabindex keyboard controller when the browser lacks
 * native `focusgroup` support (`'focusGroup' in HTMLElement.prototype === false`).
 *
 * @param {HTMLElement} toolbarEl - Element with `role="toolbar"`.
 * @param {AbortSignal} signal - Cleanup signal for bound event listeners.
 */
function installRovingTabindexFallback(toolbarEl, signal) {
    const getItems = () =>
        Array.from(toolbarEl.querySelectorAll('button.comment-tool-btn')).filter(
            (btn) => !btn.disabled
        );

    const items = getItems();
    if (items.length === 0) return;

    items.forEach((btn, idx) => {
        btn.tabIndex = idx === 0 ? 0 : -1;
    });

    toolbarEl.addEventListener(
        'focusin',
        ({ target }) => {
            const currentItems = getItems();
            if (!currentItems.includes(target)) return;
            currentItems.forEach((btn) => {
                btn.tabIndex = btn === target ? 0 : -1;
            });
        },
        { signal }
    );

    toolbarEl.addEventListener(
        'keydown',
        (event) => {
            const currentItems = getItems();
            if (currentItems.length === 0) return;

            const doc = toolbarEl.ownerDocument || document;
            const activeIndex = currentItems.indexOf(doc.activeElement);
            if (activeIndex === -1) return;

            const isVertical = toolbarEl.getAttribute('aria-orientation') === 'vertical';
            const view = doc.defaultView;
            const isRtl =
                view && typeof view.getComputedStyle === 'function'
                    ? view.getComputedStyle(toolbarEl).direction === 'rtl'
                    : false;

            const stepMap = isVertical
                ? { ArrowDown: 1, ArrowUp: -1 }
                : { ArrowRight: isRtl ? -1 : 1, ArrowLeft: isRtl ? 1 : -1 };

            let nextIndex = null;
            if (event.key === 'Home') {
                nextIndex = 0;
            } else if (event.key === 'End') {
                nextIndex = currentItems.length - 1;
            } else if (Object.hasOwn(stepMap, event.key)) {
                const step = stepMap[event.key];
                nextIndex = (activeIndex + step + currentItems.length) % currentItems.length;
            }

            if (nextIndex === null) return;

            event.preventDefault();
            const targetBtn = currentItems[nextIndex];
            currentItems.forEach((btn) => {
                btn.tabIndex = btn === targetBtn ? 0 : -1;
            });
            targetBtn.focus();
        },
        { signal }
    );
}

/**
 * Binds click formatting handlers, keyboard shortcuts (`Ctrl/Cmd+B`, `Ctrl/Cmd+I`,
 * `Ctrl/Cmd+E`), and progressive `focusgroup` / roving-tabindex navigation on
 * a comment Markdown toolbar paired with its target `<textarea>`.
 *
 * @param {object} config - Controller DOM references.
 * @param {HTMLElement | null} config.toolbarEl - Toolbar container (`role="toolbar"`).
 * @param {HTMLTextAreaElement | null} config.textareaEl - Target comment textarea.
 * @returns {{ setDisabled: (disabled: boolean) => void, destroy: () => void }} State and cleanup handle.
 */
export function initMarkdownToolbar({ toolbarEl, textareaEl }) {
    if (!toolbarEl || !textareaEl) {
        return {
            setDisabled: () => {},
            destroy: () => {}
        };
    }

    const win =
        textareaEl.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const AbortControllerCtor = (win && win.AbortController) || AbortController;
    const controller = new AbortControllerCtor();
    const { signal } = controller;

    const setDisabled = (disabled) => {
        const nextDisabled = Boolean(disabled);
        toolbarEl.querySelectorAll('button.comment-tool-btn').forEach((btn) => {
            btn.disabled = nextDisabled;
        });
    };

    toolbarEl.addEventListener(
        'click',
        (event) => {
            const btn = event.target.closest?.('button[data-md-action]');
            if (!btn || !toolbarEl.contains(btn)) return;
            applyMarkdownAction(textareaEl, btn.dataset.mdAction);
        },
        { signal }
    );

    textareaEl.addEventListener(
        'keydown',
        (event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
            const actionId = SHORTCUT_TO_ACTION_ID.get(event.key.toLowerCase());
            if (!actionId) return;

            event.preventDefault();
            applyMarkdownAction(textareaEl, actionId);
        },
        { signal }
    );

    const supportsNativeFocusGroup =
        typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

    if (!supportsNativeFocusGroup) {
        installRovingTabindexFallback(toolbarEl, signal);
    }

    return {
        setDisabled,
        destroy: () => controller.abort()
    };
}
