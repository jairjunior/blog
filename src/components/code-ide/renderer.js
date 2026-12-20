/******************************************************************************
 * @fileoverview Portable Code-IDE Component — SSR HTML Renderer
 *
 * Transforms `<pre><code class="language-...">` blocks and `<code-tabs>`
 * multi-tab groups into accessible VS Code-inspired IDE frames with:
 * - Scrollable horizontal tab rail (with overflow arrow controls)
 * - Always-visible top-bar language badge, line-number toggle, and copy action
 * - Zero-Trust SSR locking (`data-locked`): real source code is stripped on
 *   the server for unauthenticated or unverified sessions and replaced with
 *   deterministic blurred placeholder lines + an accessible unlock CTA
 * - Subtle VS Code-style bottom status bar synced with the active tab
 *****************************************************************************/

const { resolveLanguageSpec } = require('./languages');
const { escapeHtml, highlightCodeLines } = require('./lexer');

const CODE_TABS_BLOCK_RE = /<code-tabs\b[^>]*>([\s\S]*?)<\/code-tabs>/gi;
const PRE_CODE_BLOCK_RE = /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const LANGUAGE_CLASS_RE = /\blanguage-([a-zA-Z0-9_+#-]+)/i;
const DEFAULT_DISPLAY_INDENT_SPACES = 2;

const DUMMY_LOCKED_LINES = Object.freeze([
    'public final class MemorySegmentController {',
    '    private final BufferPool pool = BufferPool.allocate(4096);',
    '    public SegmentHandle reserve(int frameSize, boolean pinned) {',
    '        if (frameSize <= 0 || !pool.hasCapacity(frameSize)) {',
    '            throw new IllegalStateException("Frame limit exceeded");',
    '        }',
    '        final long pointer = pool.advanceStackPointer(frameSize);',
    '        return new SegmentHandle(pointer, frameSize, pinned);',
    '    }',
    '    public void release(SegmentHandle handle) {',
    '        pool.reclaimContiguousBlock(handle.address(), handle.size());',
    '    }',
    '}'
]);

const ICON_LOCK_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';

const ICON_UNLOCK_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>';

const ICON_COPY_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

const ICON_LINES_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="10" y1="6" x2="21" y2="6"></line><line x1="10" y1="12" x2="21" y2="12"></line><line x1="10" y1="18" x2="21" y2="18"></line><path d="M4 6h1v4"></path><path d="M4 10h2"></path><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"></path></svg>';

const ICON_CHEVRON_LEFT_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6"></polyline></svg>';

const ICON_CHEVRON_RIGHT_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="9 18 15 12 9 6"></polyline></svg>';

const ICON_HELP_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

/**
 * Parses HTML attributes from a `<code ...>` opening tag.
 *
 * @param {string} attrString
 * @returns {Record<string, string | boolean>}
 */
function parseCodeAttributes(attrString) {
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    let match = ATTR_RE.exec(attrString);
    while (match !== null) {
        const name = match[1].toLowerCase();
        const value =
            match[2] !== undefined
                ? match[2]
                : match[3] !== undefined
                  ? match[3]
                  : match[4] !== undefined
                    ? match[4]
                    : true;
        attrs[name] = value;
        match = ATTR_RE.exec(attrString);
    }
    return attrs;
}

/**
 * Normalizes a safe internal href (relative path only, preventing open
 * redirects / javascript: URLs — CWE-601 / CWE-79).
 *
 * @param {string | undefined} rawUrl
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeInternalUrl(rawUrl, fallback) {
    if (typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
    return trimmed;
}

/**
 * Formats a PT-BR line count label (`1 linha` vs `12 linhas`).
 *
 * @param {number} count
 * @returns {string}
 */
function formatLineCountLabel(count) {
    return count === 1 ? '1 linha' : `${count} linhas`;
}

/**
 * Parses a single `<pre><code ...>...</code></pre>` match into a tab model.
 * Returns `null` when the `<code>` element does not declare a `language-*` class.
 *
 * @param {string} codeAttrString
 * @param {string} rawCode
 * @returns {object | null}
 */
function parseCodeBlockToTab(codeAttrString, rawCode) {
    const attrs = parseCodeAttributes(codeAttrString);
    const className = typeof attrs.class === 'string' ? attrs.class : '';
    const langMatch = LANGUAGE_CLASS_RE.exec(className);
    if (!langMatch) return null;

    const langSpec = resolveLanguageSpec(langMatch[1]);
    const customLabel =
        typeof attrs['data-tab-name'] === 'string' && attrs['data-tab-name'].trim()
            ? attrs['data-tab-name'].trim()
            : typeof attrs['data-filename'] === 'string' && attrs['data-filename'].trim()
              ? attrs['data-filename'].trim()
              : '';
    const explicitIndentMatch =
        typeof attrs['data-indent'] === 'string' ? /(\d+)/.exec(attrs['data-indent']) : null;
    const explicitBaseIndent = explicitIndentMatch
        ? Math.min(8, Math.max(1, Number.parseInt(explicitIndentMatch[1], 10)))
        : null;

    const lockedAttr = attrs['data-tab-locked'];
    const isLocked =
        lockedAttr === true ||
        (typeof lockedAttr === 'string' && lockedAttr.trim().toLowerCase() !== 'false');

    const normalizedRaw = String(rawCode || '')
        .replace(/\r\n?/g, '\n')
        .replace(/^\n/, '')
        .replace(/\n$/, '');
    const rawLines = normalizedRaw ? normalizedRaw.split('\n') : [''];
    const lineCount = Math.max(1, rawLines.length);
    const sourceIndent = detectBaseIndent(rawLines, explicitBaseIndent);

    return {
        langSpec,
        tabLabel: customLabel || langSpec.label,
        sourceIndent,
        displayIndent: DEFAULT_DISPLAY_INDENT_SPACES,
        isLocked,
        lineCount,
        rawCode
    };
}

/**
 * Greatest common divisor helper for inferring the source indentation step.
 *
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function gcd(a, b) {
    let x = Math.abs(a);
    let y = Math.abs(b);
    while (y !== 0) {
        const t = y;
        y = x % y;
        x = t;
    }
    return x;
}

/**
 * Detects the dominant indentation unit (commonly 2 or 4 spaces) in the raw
 * source snippet unless explicitly overridden via `data-indent`.
 *
 * @param {string[]} rawLines
 * @param {number | null} explicitBase
 * @returns {number}
 */
function detectBaseIndent(rawLines, explicitBase) {
    if (explicitBase) return explicitBase;

    const counts = [];
    for (const line of rawLines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('*')) continue;
        const m = /^([ \t]+)/.exec(line);
        if (!m) continue;
        let width = 0;
        for (const ch of m[1]) {
            width += ch === '\t' ? 4 : 1;
        }
        if (width >= 2) counts.push(width);
    }

    if (counts.length === 0) return 4;
    const divisor = counts.reduce((acc, n) => gcd(acc, n));
    if (divisor % 4 === 0) return 4;
    if (divisor % 2 === 0) return 2;
    return Math.min(8, Math.max(1, divisor >= 2 ? divisor : Math.min(...counts)));
}

/**
 * Separates leading indentation from each source line using `sourceIndent`,
 * normalizes rendered spacing to `displayIndent` (default 2 spaces), runs
 * syntax highlighting, and wraps leading whitespace in `.code-ide-indent` spans.
 *
 * @param {string} rawCode
 * @param {object} langSpec
 * @param {number} sourceIndent
 * @param {number} [displayIndent=DEFAULT_DISPLAY_INDENT_SPACES]
 * @returns {string[]}
 */
function buildHighlightedIndentedLines(
    rawCode,
    langSpec,
    sourceIndent,
    displayIndent = DEFAULT_DISPLAY_INDENT_SPACES
) {
    const normalized = String(rawCode || '')
        .replace(/\r\n?/g, '\n')
        .replace(/^\n/, '')
        .replace(/\n$/, '');

    if (!normalized) {
        return [''];
    }

    const rawLines = normalized.split('\n');
    const indentMeta = [];
    const strippedBodies = rawLines.map((line) => {
        if (!line.trim()) {
            indentMeta.push({ units: 0, rem: 0 });
            return '';
        }
        const m = /^([ \t]*)/.exec(line);
        const prefix = m ? m[1] : '';
        let spaceWidth = 0;
        for (const ch of prefix) {
            spaceWidth += ch === '\t' ? sourceIndent : 1;
        }
        const units = Math.floor(spaceWidth / sourceIndent);
        const rem = spaceWidth % sourceIndent;
        indentMeta.push({ units, rem });
        return line.slice(prefix.length);
    });

    const highlightedBodies = highlightCodeLines(strippedBodies.join('\n'), langSpec);
    return highlightedBodies.map((bodyHtml, idx) => {
        const meta = indentMeta[idx] || { units: 0, rem: 0 };
        if (meta.units === 0 && meta.rem === 0) {
            return bodyHtml;
        }
        const spaces = ' '.repeat(meta.units * displayIndent + meta.rem);
        return `<span class="code-ide-indent" data-indent-units="${meta.units}" data-indent-rem="${meta.rem}">${spaces}</span>${bodyHtml}`;
    });
}

/**
 * Generates deterministic blurred dummy lines so locked tabs preserve realistic
 * vertical rhythm (at least 12 lines so the unlock card never overflows) without
 * ever leaking a single byte of real code to the client.
 *
 * @param {number} targetLineCount
 * @returns {string[]}
 */
function buildBlurredDummyLines(targetLineCount) {
    const targetCount = Math.min(20, Math.max(12, targetLineCount));
    const dummy = [];
    for (let i = 0; i < targetCount; i += 1) {
        dummy.push(escapeHtml(DUMMY_LOCKED_LINES[i % DUMMY_LOCKED_LINES.length]));
    }
    return dummy;
}

/**
 * Renders numbered `.code-ide-line` rows from an array of safe HTML line strings.
 *
 * @param {string[]} htmlLines
 * @returns {string}
 */
function renderLineRows(htmlLines) {
    return htmlLines
        .map(
            (lineHtml, idx) =>
                `<span class="code-ide-line"><span class="code-ide-line-no" aria-hidden="true">${idx + 1}</span><span class="code-ide-line-code">${lineHtml || ' '}</span></span>`
        )
        .join('');
}

/**
 * Renders a complete VS Code-inspired `.code-ide` container for 1 or more tabs.
 *
 * @param {object[]} tabs - Parsed tab models from `parseCodeBlockToTab()`.
 * @param {{
 *   frameIndex: number,
 *   authState: 'guest' | 'unverified' | 'verified',
 *   loginUrl: string,
 *   verifyUrl: string
 * }} ctx
 * @returns {string}
 */
function renderCodeIdeFrame(tabs, ctx) {
    const { frameIndex, authState, loginUrl, verifyUrl } = ctx;
    const isVerified = authState === 'verified';
    const frameId = `code-ide-${frameIndex}`;
    const firstTab = tabs[0];
    const firstTabLockedForUser = firstTab.isLocked && !isVerified;
    const maxTabLines = tabs.reduce((max, t) => Math.max(max, t.lineCount), 1);
    const hasLockedTabForUser = tabs.some((t) => t.isLocked && !isVerified);
    const minFrameLines = hasLockedTabForUser ? 12 : 1;
    const targetFrameLines = Math.min(20, Math.max(minFrameLines, maxTabLines));
    const fixedFrameLines =
        tabs.length > 1 || hasLockedTabForUser || maxTabLines > 20 ? targetFrameLines : null;

    const tabButtonsHtml = tabs
        .map((tab, idx) => {
            const isActive = idx === 0;
            const lockedForUser = tab.isLocked && !isVerified;
            const unlockedForVerified = tab.isLocked && isVerified;
            const tabId = `${frameId}-tab-${idx}`;
            const panelId = `${frameId}-panel-${idx}`;

            const lockBadgeHtml = lockedForUser
                ? `<span class="code-ide-tab-lock" title="Conteúdo exclusivo para contas verificadas">${ICON_LOCK_SVG}</span>`
                : unlockedForVerified
                  ? `<span class="code-ide-tab-lock is-unlocked" title="Conteúdo exclusivo desbloqueado para sua conta verificada">${ICON_UNLOCK_SVG}</span>`
                  : '';

            return [
                `<button type="button" class="code-ide-tab${isActive ? ' is-active' : ''}${lockedForUser ? ' is-locked' : ''}"`,
                ` id="${tabId}"`,
                ` role="tab"`,
                ` aria-selected="${isActive ? 'true' : 'false'}"`,
                ` aria-controls="${panelId}"`,
                ` tabindex="${isActive ? '0' : '-1'}"`,
                ` title="${escapeHtml(tab.tabLabel)}"`,
                ` data-lang-label="${escapeHtml(tab.langSpec.label)}"`,
                ` data-line-count="${tab.lineCount}"`,
                ` data-indent-spaces="${tab.displayIndent}"`,
                ` data-tab-locked="${lockedForUser ? 'true' : 'false'}">`,
                `<span class="code-ide-tab-label">${escapeHtml(tab.tabLabel)}</span>`,
                lockBadgeHtml,
                `</button>`
            ].join('');
        })
        .join('');

    const panelsHtml = tabs
        .map((tab, idx) => {
            const isActive = idx === 0;
            const lockedForUser = tab.isLocked && !isVerified;
            const tabId = `${frameId}-tab-${idx}`;
            const panelId = `${frameId}-panel-${idx}`;

            if (lockedForUser) {
                const dummyRowsHtml = renderLineRows(
                    buildBlurredDummyLines(fixedFrameLines || tab.lineCount)
                );
                const ctaHref = authState === 'unverified' ? verifyUrl : loginUrl;
                const ctaLabel =
                    authState === 'unverified' ? 'Verificar minha conta' : 'Entrar ou criar conta';
                const lockMessage =
                    authState === 'unverified'
                        ? 'Confirme seu e-mail para desbloquear este trecho de código.'
                        : 'Faça login com uma conta verificada para desbloquear este trecho de código.';

                return [
                    `<div class="code-ide-panel is-locked" id="${panelId}" role="tabpanel" aria-labelledby="${tabId}" data-tab-locked="true"${isActive ? '' : ' hidden'}>`,
                    `<pre class="code-ide-pre code-ide-pre--blurred" aria-hidden="true"><code class="code-ide-code">${dummyRowsHtml}</code></pre>`,
                    `<div class="code-ide-lock-overlay" role="region" aria-label="Conteúdo restrito a contas verificadas">`,
                    `<div class="code-ide-lock-card">`,
                    `<span class="code-ide-lock-badge">${ICON_LOCK_SVG}</span>`,
                    `<p class="code-ide-lock-title">Código exclusivo para leitores verificados</p>`,
                    `<p class="code-ide-lock-text">${escapeHtml(lockMessage)}</p>`,
                    `<a class="code-ide-lock-cta" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel)}</a>`,
                    `</div>`,
                    `</div>`,
                    `</div>`
                ].join('');
            }

            const highlightedLines = buildHighlightedIndentedLines(
                tab.rawCode,
                tab.langSpec,
                tab.sourceIndent,
                tab.displayIndent
            );
            const rowsHtml = renderLineRows(highlightedLines);

            return [
                `<div class="code-ide-panel" id="${panelId}" role="tabpanel" aria-labelledby="${tabId}" data-tab-locked="false"${isActive ? '' : ' hidden'}>`,
                `<pre class="code-ide-pre" tabindex="0" role="region" aria-label="Código em ${escapeHtml(tab.langSpec.label)}"><code class="code-ide-code language-${escapeHtml(tab.langSpec.id)}">${rowsHtml}</code></pre>`,
                `</div>`
            ].join('');
        })
        .join('');

    const firstLineCount = firstTab.lineCount;
    const canEditIndent = isVerified && !firstTabLockedForUser;

    const linesBtnLabel = isVerified
        ? 'Ocultar numeração das linhas'
        : 'Numeração de linhas (exclusivo para contas verificadas)';
    const copyBtnLabel =
        isVerified && !firstTabLockedForUser
            ? 'Copiar código da aba ativa'
            : 'Copiar código (exclusivo para contas verificadas)';
    const indentInputLabel = canEditIndent
        ? 'Quantidade de espaços por nível de recuo'
        : 'Ajuste de espaços por recuo (exclusivo para contas verificadas)';

    return [
        `<div class="code-ide" id="${frameId}"`,
        ` data-auth-state="${escapeHtml(authState)}"`,
        ` data-login-url="${escapeHtml(loginUrl)}"`,
        ` data-verify-url="${escapeHtml(verifyUrl)}"`,
        ` data-tab-count="${tabs.length}"`,
        fixedFrameLines ? ` data-frame-lines="${fixedFrameLines}"` : '',
        `>`,
        `<div class="code-ide-header">`,
        `<div class="code-ide-tabs-shell">`,
        `<button type="button" class="code-ide-rail-btn code-ide-rail-btn--prev" aria-label="Rolar abas para a esquerda" hidden>${ICON_CHEVRON_LEFT_SVG}</button>`,
        `<div class="code-ide-tabs-viewport" role="tablist" aria-label="Arquivos de código">${tabButtonsHtml}</div>`,
        `<button type="button" class="code-ide-rail-btn code-ide-rail-btn--next" aria-label="Rolar abas para a direita" hidden>${ICON_CHEVRON_RIGHT_SVG}</button>`,
        `</div>`,
        `<div class="code-ide-actions">`,
        `<button type="button" class="code-ide-action-btn code-ide-btn-lines${isVerified ? '' : ' is-gated'}" aria-pressed="true" aria-label="${escapeHtml(linesBtnLabel)}" title="${escapeHtml(linesBtnLabel)}">${ICON_LINES_SVG}</button>`,
        `<button type="button" class="code-ide-action-btn code-ide-btn-copy${isVerified && !firstTabLockedForUser ? '' : ' is-gated'}" aria-label="${escapeHtml(copyBtnLabel)}" title="${escapeHtml(copyBtnLabel)}">${ICON_COPY_SVG}<span class="code-ide-copy-label">Copiar</span></button>`,
        `</div>`,
        `</div>`,
        `<div class="code-ide-body">${panelsHtml}</div>`,
        `<div class="code-ide-statusbar">`,
        `<div class="code-ide-status-left">`,
        `<span class="code-ide-lang-badge" aria-label="Linguagem: ${escapeHtml(firstTab.langSpec.label)}">${escapeHtml(firstTab.langSpec.label)}</span>`,
        `</div>`,
        `<div class="code-ide-status-right">`,
        `<span class="code-ide-status-lines">${formatLineCountLabel(firstLineCount)}</span>`,
        `<span class="code-ide-status-sep" aria-hidden="true">·</span>`,
        `<label class="code-ide-indent-control" for="${frameId}-indent" title="${escapeHtml(indentInputLabel)}">`,
        `<span class="code-ide-indent-label">Recuo:</span>`,
        `<input type="number" id="${frameId}-indent" class="code-ide-indent-input${canEditIndent ? '' : ' is-gated'}" min="1" max="8" step="1" value="${firstTab.displayIndent}" inputmode="numeric" aria-label="${escapeHtml(indentInputLabel)}"${canEditIndent ? '' : ' readonly aria-disabled="true"'}>`,
        `</label>`,
        `<button type="button" class="code-ide-help-btn" aria-label="Ajuda e atalhos do visualizador de código" title="Atalhos e recursos da IDE" aria-expanded="false">${ICON_HELP_SVG}</button>`,
        `</div>`,
        `</div>`,
        `<span class="sr-only code-ide-live-region" role="status" aria-live="polite"></span>`,
        `</div>`
    ].join('');
}

/**
 * Hydrates `<code-tabs>` multi-tab groups and standalone `<pre><code class="language-...">`
 * blocks inside article HTML into portable VS Code-style IDE frames.
 *
 * @param {string} html - Raw article HTML.
 * @param {{
 *   authState?: 'guest' | 'unverified' | 'verified',
 *   loginUrl?: string,
 *   verifyUrl?: string
 * }} [options]
 * @returns {string} Hydrated HTML.
 */
function hydrateCodeIdeHtml(html, options = {}) {
    if (typeof html !== 'string' || (!html.includes('<code') && !html.includes('<code-tabs'))) {
        return html;
    }

    const authState =
        options.authState === 'verified' || options.authState === 'unverified'
            ? options.authState
            : 'guest';
    const loginUrl = sanitizeInternalUrl(options.loginUrl, '/login');
    const verifyUrl = sanitizeInternalUrl(options.verifyUrl, '/informacoes-para-verificar-conta');

    let frameCounter = 0;
    const placeholders = [];

    // Pass 1: Transform multi-tab `<code-tabs>...</code-tabs>` containers first
    let working = html.replace(CODE_TABS_BLOCK_RE, (fullMatch, innerHtml) => {
        const tabs = [];
        PRE_CODE_BLOCK_RE.lastIndex = 0;
        let match = PRE_CODE_BLOCK_RE.exec(innerHtml);
        while (match !== null) {
            const tab = parseCodeBlockToTab(match[1], match[2]);
            if (tab) tabs.push(tab);
            match = PRE_CODE_BLOCK_RE.exec(innerHtml);
        }

        if (tabs.length === 0) {
            return fullMatch;
        }

        frameCounter += 1;
        const rendered = renderCodeIdeFrame(tabs, {
            frameIndex: frameCounter,
            authState,
            loginUrl,
            verifyUrl
        });
        const token = `\u0000CODE_IDE_SLOT_${placeholders.length}\u0000`;
        placeholders.push(rendered);
        return token;
    });

    // Pass 2: Transform standalone `<pre><code class="language-...">` blocks
    working = working.replace(PRE_CODE_BLOCK_RE, (fullMatch, codeAttrs, rawCode) => {
        const tab = parseCodeBlockToTab(codeAttrs, rawCode);
        if (!tab) return fullMatch;

        frameCounter += 1;
        return renderCodeIdeFrame([tab], {
            frameIndex: frameCounter,
            authState,
            loginUrl,
            verifyUrl
        });
    });

    // Restore multi-tab rendered frames
    for (let i = 0; i < placeholders.length; i += 1) {
        working = working.replace(`\u0000CODE_IDE_SLOT_${i}\u0000`, placeholders[i]);
    }

    return working;
}

module.exports = {
    hydrateCodeIdeHtml,
    renderCodeIdeFrame,
    parseCodeBlockToTab
};
