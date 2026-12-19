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

const ICON_COPY_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

const ICON_LINES_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="10" y1="6" x2="21" y2="6"></line><line x1="10" y1="12" x2="21" y2="12"></line><line x1="10" y1="18" x2="21" y2="18"></line><path d="M4 6h1v4"></path><path d="M4 10h2"></path><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"></path></svg>';

const ICON_CHEVRON_LEFT_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6"></polyline></svg>';

const ICON_CHEVRON_RIGHT_SVG =
    '<svg class="code-ide-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="9 18 15 12 9 6"></polyline></svg>';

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
        typeof attrs['data-tab'] === 'string' && attrs['data-tab'].trim()
            ? attrs['data-tab'].trim()
            : typeof attrs['data-filename'] === 'string' && attrs['data-filename'].trim()
              ? attrs['data-filename'].trim()
              : '';
    const indentLabel =
        typeof attrs['data-indent'] === 'string' && attrs['data-indent'].trim()
            ? attrs['data-indent'].trim()
            : 'Spaces: 4';

    const lockedAttr = attrs['data-locked'];
    const isLocked =
        lockedAttr === true ||
        (typeof lockedAttr === 'string' && lockedAttr.trim().toLowerCase() !== 'false');

    return {
        langSpec,
        tabLabel: customLabel || langSpec.label,
        indentLabel,
        isLocked,
        rawCode
    };
}

/**
 * Generates deterministic blurred dummy lines so locked tabs preserve realistic
 * vertical rhythm without ever leaking a single byte of real code to the client.
 *
 * @param {number} realLineCount
 * @returns {string[]}
 */
function buildBlurredDummyLines(realLineCount) {
    const targetCount = Math.min(12, Math.max(5, realLineCount));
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

    const tabButtonsHtml = tabs
        .map((tab, idx) => {
            const isActive = idx === 0;
            const lockedForUser = tab.isLocked && !isVerified;
            const tabId = `${frameId}-tab-${idx}`;
            const panelId = `${frameId}-panel-${idx}`;
            const realLines = tab.rawCode
                .replace(/\r\n?/g, '\n')
                .replace(/^\n/, '')
                .replace(/\n$/, '')
                .split('\n');
            const lineCount = Math.max(1, realLines.length);

            return [
                `<button type="button" class="code-ide-tab${isActive ? ' is-active' : ''}${lockedForUser ? ' is-locked' : ''}"`,
                ` id="${tabId}"`,
                ` role="tab"`,
                ` aria-selected="${isActive ? 'true' : 'false'}"`,
                ` aria-controls="${panelId}"`,
                ` tabindex="${isActive ? '0' : '-1'}"`,
                ` data-lang-badge="${escapeHtml(tab.langSpec.badge)}"`,
                ` data-lang-label="${escapeHtml(tab.langSpec.label)}"`,
                ` data-line-count="${lineCount}"`,
                ` data-indent="${escapeHtml(tab.indentLabel)}"`,
                ` data-locked="${lockedForUser ? 'true' : 'false'}">`,
                `<span class="code-ide-tab-label">${escapeHtml(tab.tabLabel)}</span>`,
                lockedForUser ? `<span class="code-ide-tab-lock">${ICON_LOCK_SVG}</span>` : '',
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
                const approxLineCount = tab.rawCode
                    .replace(/\r\n?/g, '\n')
                    .replace(/^\n/, '')
                    .replace(/\n$/, '')
                    .split('\n').length;
                const dummyRowsHtml = renderLineRows(buildBlurredDummyLines(approxLineCount));
                const ctaHref = authState === 'unverified' ? verifyUrl : loginUrl;
                const ctaLabel =
                    authState === 'unverified' ? 'Verificar minha conta' : 'Entrar ou criar conta';
                const lockMessage =
                    authState === 'unverified'
                        ? 'Confirme seu e-mail para desbloquear este trecho de código.'
                        : 'Faça login com uma conta verificada para desbloquear este trecho de código.';

                return [
                    `<div class="code-ide-panel is-locked" id="${panelId}" role="tabpanel" aria-labelledby="${tabId}" data-locked="true"${isActive ? '' : ' hidden'}>`,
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

            const highlightedLines = highlightCodeLines(tab.rawCode, tab.langSpec);
            const rowsHtml = renderLineRows(highlightedLines);

            return [
                `<div class="code-ide-panel" id="${panelId}" role="tabpanel" aria-labelledby="${tabId}" data-locked="false"${isActive ? '' : ' hidden'}>`,
                `<pre class="code-ide-pre" tabindex="0" role="region" aria-label="Código em ${escapeHtml(tab.langSpec.label)}"><code class="code-ide-code language-${escapeHtml(tab.langSpec.id)}">${rowsHtml}</code></pre>`,
                `</div>`
            ].join('');
        })
        .join('');

    const firstLineCount = Math.max(
        1,
        firstTab.rawCode.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n$/, '').split('\n')
            .length
    );

    const statusLeftText = firstTabLockedForUser ? 'Conteúdo bloqueado' : 'Somente leitura';
    const linesBtnLabel = isVerified
        ? 'Ocultar numeração das linhas'
        : 'Numeração de linhas (exclusivo para contas verificadas)';
    const copyBtnLabel =
        isVerified && !firstTabLockedForUser
            ? 'Copiar código da aba ativa'
            : 'Copiar código (exclusivo para contas verificadas)';

    return [
        `<div class="code-ide" id="${frameId}"`,
        ` data-auth-state="${escapeHtml(authState)}"`,
        ` data-login-url="${escapeHtml(loginUrl)}"`,
        ` data-verify-url="${escapeHtml(verifyUrl)}"`,
        ` data-tab-count="${tabs.length}">`,
        `<div class="code-ide-header">`,
        `<div class="code-ide-tabs-shell">`,
        `<button type="button" class="code-ide-rail-btn code-ide-rail-btn--prev" aria-label="Rolar abas para a esquerda" hidden>${ICON_CHEVRON_LEFT_SVG}</button>`,
        `<div class="code-ide-tabs-viewport" role="tablist" aria-label="Arquivos de código">${tabButtonsHtml}</div>`,
        `<button type="button" class="code-ide-rail-btn code-ide-rail-btn--next" aria-label="Rolar abas para a direita" hidden>${ICON_CHEVRON_RIGHT_SVG}</button>`,
        `</div>`,
        `<div class="code-ide-actions">`,
        `<span class="code-ide-lang-badge" aria-label="Linguagem: ${escapeHtml(firstTab.langSpec.label)}">${escapeHtml(firstTab.langSpec.badge)}</span>`,
        `<button type="button" class="code-ide-action-btn code-ide-btn-lines${isVerified ? '' : ' is-gated'}" aria-pressed="true" aria-label="${escapeHtml(linesBtnLabel)}" title="${escapeHtml(linesBtnLabel)}">${ICON_LINES_SVG}</button>`,
        `<button type="button" class="code-ide-action-btn code-ide-btn-copy${isVerified && !firstTabLockedForUser ? '' : ' is-gated'}" aria-label="${escapeHtml(copyBtnLabel)}" title="${escapeHtml(copyBtnLabel)}">${ICON_COPY_SVG}<span class="code-ide-copy-label">Copiar</span></button>`,
        `</div>`,
        `</div>`,
        `<div class="code-ide-body">${panelsHtml}</div>`,
        `<div class="code-ide-statusbar" aria-hidden="true">`,
        `<span class="code-ide-status-left"><span class="code-ide-status-dot${firstTabLockedForUser ? ' is-locked' : ''}"></span><span class="code-ide-status-mode">${statusLeftText}</span></span>`,
        `<span class="code-ide-status-right">`,
        `<span class="code-ide-status-lines">${formatLineCountLabel(firstLineCount)}</span>`,
        `<span class="code-ide-status-sep">·</span>`,
        `<span class="code-ide-status-indent">${escapeHtml(firstTab.indentLabel)}</span>`,
        `<span class="code-ide-status-sep">·</span>`,
        `<span>UTF-8</span>`,
        `</span>`,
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
