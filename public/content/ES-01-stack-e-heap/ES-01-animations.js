/**
 * @fileoverview ES-01: Stack and Heap — Interactive Web Components (Shadow DOM).
 * Zero external dependencies (Vanilla JS + Constructable Stylesheets).
 * Uses `CSSStyleSheet` + `adoptedStyleSheets` for strict CSP (`style-src 'self'`)
 * compatibility without inline `<style>` tags.
 *
 * Registered custom elements:
 *   1. `<mem-stack-overflow></mem-stack-overflow>`       (Section 3.4 — Stack Overflow)
 *   2. `<mem-heap-fragmentacao></mem-heap-fragmentacao>` (Section 4.4.1 — GC Fragmentation & Compaction)
 *   3. `<mem-calculadora-pedido></mem-calculadora-pedido>` (Section 5 — Step-by-Step Execution)
 *
 * Optional host page CSS customization:
 *   :root { --accent: #1d5b68; }
 */

(() => {
    const SHARED_CSS = `
    :host {
      --oob-accent: var(--accent, #1d5b68);
      --oob-accent-dark: #133c45;
      --oob-accent-soft: #e7f1f3;
      --oob-bg: #fafaf8;
      --oob-surface: #ffffff;
      --oob-border: #d5dde0;
      --oob-text: #182328;
      --oob-muted: #52646b;
      --oob-green: #059669;
      --oob-green-soft: #e6f6ef;
      --oob-danger: #c83e2b;
      --oob-danger-soft: #fdeceb;
      --oob-amber: #b45309;
      --oob-amber-soft: #fef3c7;
      --oob-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      --oob-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: block;
      margin: 2rem 0;
      font-family: var(--oob-sans);
      color: var(--oob-text);
      line-height: 1.5;
      box-sizing: border-box;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .card {
      background: var(--oob-bg);
      border: 1px solid var(--oob-border);
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(24, 35, 40, 0.04);
    }

    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.9rem 1.2rem;
      background: var(--oob-surface);
      border-bottom: 1px solid var(--oob-border);
    }

    .title-group {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .badge {
      display: inline-block;
      width: fit-content;
      font-size: 0.7rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--oob-accent);
      background: var(--oob-accent-soft);
      padding: 0.15rem 0.5rem;
      border-radius: 4px;
    }

    .title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--oob-text);
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }

    button {
      font-family: var(--oob-sans);
      font-size: 0.84rem;
      font-weight: 600;
      padding: 0.48rem 0.9rem;
      border-radius: 6px;
      border: 1px solid var(--oob-border);
      background: var(--oob-surface);
      color: var(--oob-text);
      cursor: pointer;
      transition: background 0.18s ease, border-color 0.18s ease, transform 0.1s ease, opacity 0.18s ease;
    }

    button:hover:not(:disabled) {
      border-color: var(--oob-accent);
      background: var(--oob-accent-soft);
    }

    button:active:not(:disabled) {
      transform: translateY(1px);
    }

    button:focus-visible {
      outline: 2px solid var(--oob-accent);
      outline-offset: 2px;
    }

    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    button.primary {
      background: var(--oob-accent);
      border-color: var(--oob-accent);
      color: #ffffff;
    }

    button.primary:hover:not(:disabled) {
      background: var(--oob-accent-dark);
      border-color: var(--oob-accent-dark);
    }

    button.danger {
      background: var(--oob-danger);
      border-color: var(--oob-danger);
      color: #ffffff;
    }

    button.danger:hover:not(:disabled) {
      background: #a53121;
      border-color: #a53121;
    }

    .body {
      padding: 1.2rem;
    }

    .status-bar {
      margin-top: 1rem;
      padding: 0.75rem 1rem;
      border-radius: 8px;
      font-size: 0.88rem;
      border: 1px solid var(--oob-border);
      background: var(--oob-surface);
      color: var(--oob-text);
      transition: background 0.25s ease, border-color 0.25s ease, color 0.25s ease;
    }

    .status-bar.is-error {
      background: var(--oob-danger-soft);
      border-color: var(--oob-danger);
      color: #8f2214;
    }

    .status-bar.is-success {
      background: var(--oob-green-soft);
      border-color: var(--oob-green);
      color: #065f46;
    }

    .status-bar.is-info {
      background: var(--oob-accent-soft);
      border-color: var(--oob-accent);
      color: var(--oob-accent-dark);
    }

    .mono {
      font-family: var(--oob-mono);
      font-size: 0.85em;
    }

    @keyframes oob-shake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-6px); }
      40% { transform: translateX(6px); }
      60% { transform: translateX(-4px); }
      80% { transform: translateX(4px); }
    }

    .shake {
      animation: oob-shake 0.36s ease;
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }
  `;

    /**
     * Builds a Constructable Stylesheet compatible with strict CSP (`style-src 'self'`)
     * without injecting inline `<style>` tags into Shadow DOM roots.
     *
     * @param {string} cssText - Raw CSS rules.
     * @returns {CSSStyleSheet}
     */
    function createStyleSheet(cssText) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        return sheet;
    }

    const SHARED_SHEET = createStyleSheet(SHARED_CSS);

    const STACK_OVERFLOW_SHEET = createStyleSheet(`
    .grid {
      display: grid;
      grid-template-columns: 1fr 1.15fr;
      gap: 1.2rem;
      align-items: start;
    }
    @media (max-width: 700px) {
      .grid { grid-template-columns: 1fr; }
    }
    .code-box {
      background: #162126;
      color: #e6eef1;
      border-radius: 8px;
      padding: 1rem;
      font-family: var(--oob-mono);
      font-size: 0.82rem;
      overflow-x: auto;
      line-height: 1.65;
    }
    .code-line {
      display: block;
      padding: 0.1rem 0.4rem;
      border-radius: 4px;
      transition: background 0.15s ease;
    }
    .code-line.active {
      background: rgba(29, 91, 104, 0.55);
      box-shadow: inset 3px 0 0 #58b8c9;
    }
    .kw { color: #7dd3fc; }
    .fn { color: #fde68a; }
    .cm { color: #8da3ad; }
    .metrics {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.6rem;
      margin-top: 0.85rem;
    }
    .metric {
      background: var(--oob-surface);
      border: 1px solid var(--oob-border);
      border-radius: 6px;
      padding: 0.55rem 0.75rem;
    }
    .metric-label {
      font-size: 0.72rem;
      color: var(--oob-muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .metric-val {
      font-family: var(--oob-mono);
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--oob-accent-dark);
    }
    .stack-shell {
      background: var(--oob-surface);
      border: 1.5px solid var(--oob-text);
      border-radius: 8px;
      padding: 0.75rem;
      display: flex;
      flex-direction: column;
      min-height: 318px;
      justify-content: space-between;
      position: relative;
    }
    .stack-meta {
      display: flex;
      justify-content: space-between;
      font-size: 0.74rem;
      color: var(--oob-muted);
      font-family: var(--oob-mono);
      margin-bottom: 0.5rem;
    }
    .frames-list {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      flex: 1;
    }
    .frame {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding: 0.42rem 0.65rem;
      border-radius: 6px;
      background: var(--oob-accent-soft);
      border: 1px solid var(--oob-accent);
      font-family: var(--oob-mono);
      font-size: 0.76rem;
      animation: frame-in 0.2s ease-out;
    }
    .frame.is-top {
      background: var(--oob-accent);
      color: #ffffff;
    }
    .frame.is-top .sp-tag {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }
    .sp-tag {
      font-size: 0.68rem;
      font-weight: 700;
      padding: 0.1rem 0.35rem;
      border-radius: 4px;
      background: #ffffff;
      color: var(--oob-accent-dark);
    }
    .empty-hint {
      margin: auto;
      font-size: 0.84rem;
      color: var(--oob-muted);
      text-align: center;
      padding: 1.5rem 0.5rem;
    }
    .guard-page {
      margin-top: 0.6rem;
      padding: 0.45rem 0.7rem;
      border-radius: 6px;
      border: 1.5px dashed var(--oob-danger);
      background: var(--oob-danger-soft);
      color: var(--oob-danger);
      font-size: 0.76rem;
      font-weight: 700;
      text-align: center;
      letter-spacing: 0.03em;
      transition: background 0.2s ease, color 0.2s ease;
    }
    .guard-page.hit {
      background: var(--oob-danger);
      color: #ffffff;
      border-style: solid;
    }
    @keyframes frame-in {
      from { opacity: 0; transform: translateY(-8px); }
      to { opacity: 1; transform: translateY(0); }
    }
  `);

    const HEAP_FRAGMENTATION_SHEET = createStyleSheet(`
    .summary {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
      font-size: 0.86rem;
      font-weight: 600;
      color: var(--oob-text);
    }
    .summary span strong {
      color: var(--oob-accent);
    }
    .heap-track {
      position: relative;
      height: 76px;
      border: 2px solid var(--oob-text);
      border-radius: 8px;
      background: repeating-linear-gradient(
        -45deg,
        #eef9f3,
        #eef9f3 8px,
        #e2f5eb 8px,
        #e2f5eb 16px
      );
      overflow: hidden;
    }
    .block {
      position: absolute;
      top: 4px;
      bottom: 4px;
      border-radius: 5px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 0 4px;
      transition: left 0.65s cubic-bezier(0.22, 1, 0.36, 1), width 0.5s ease, opacity 0.3s ease;
      overflow: hidden;
    }
    .block.live {
      background: #dcebf0;
      border: 1.5px solid var(--oob-accent);
      color: var(--oob-accent-dark);
      z-index: 2;
    }
    .block.free-label {
      background: transparent;
      border: 1px dashed rgba(5, 150, 105, 0.55);
      color: var(--oob-green);
      z-index: 1;
    }
    .block.is-initially-hidden {
      opacity: 0;
    }
    .block.new-alloc {
      background: #d1fae5;
      border: 2px solid var(--oob-green);
      color: #065f46;
      z-index: 3;
      opacity: 0;
      pointer-events: none;
    }
    .block.new-alloc.visible {
      opacity: 1;
    }
    .block-title {
      font-size: 0.76rem;
      font-weight: 700;
      line-height: 1.15;
      white-space: nowrap;
    }
    .block-size {
      font-size: 0.7rem;
      font-family: var(--oob-mono);
      opacity: 0.85;
    }
    .probe-zone {
      position: relative;
      height: 54px;
      margin-top: 0.75rem;
    }
    .probe {
      position: absolute;
      top: 4px;
      width: 32.467%;
      height: 44px;
      border-radius: 7px;
      border: 2px dashed var(--oob-danger);
      background: var(--oob-danger-soft);
      color: var(--oob-danger);
      font-family: var(--oob-mono);
      font-size: 0.78rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      left: 33.76%;
      transition: left 0.4s ease, opacity 0.25s ease, background 0.25s ease, border-color 0.25s ease, color 0.25s ease;
    }
    .probe.hidden {
      opacity: 0;
      pointer-events: none;
    }
    @media (max-width: 560px) {
      .block-title { font-size: 0.66rem; }
      .block-size { font-size: 0.62rem; }
      .probe { font-size: 0.68rem; }
    }
  `);

    const CALCULADORA_PEDIDO_SHEET = createStyleSheet(`
    .layout {
      display: grid;
      grid-template-columns: 1.05fr 1.15fr;
      gap: 1rem;
      align-items: stretch;
    }
    @media (max-width: 820px) {
      .layout { grid-template-columns: 1fr; }
    }
    .code-panel {
      background: #162126;
      color: #e6eef1;
      border-radius: 8px;
      padding: 0.85rem 0.75rem;
      font-family: var(--oob-mono);
      font-size: 0.76rem;
      line-height: 1.62;
      overflow-x: auto;
    }
    .cl {
      display: flex;
      gap: 0.6rem;
      padding: 0.08rem 0.35rem;
      border-radius: 4px;
      white-space: pre;
      transition: background 0.2s ease;
    }
    .cl .ln {
      color: #6b818c;
      user-select: none;
      width: 1.4em;
      text-align: right;
      flex-shrink: 0;
    }
    .cl.active {
      background: rgba(29, 91, 104, 0.65);
      box-shadow: inset 3px 0 0 #58b8c9;
    }
    .mem-panels {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 0.75rem;
    }
    @media (max-width: 520px) {
      .mem-panels { grid-template-columns: 1fr; }
    }
    .mem-box {
      background: var(--oob-surface);
      border: 1.5px solid var(--oob-text);
      border-radius: 8px;
      padding: 0.65rem;
      display: flex;
      flex-direction: column;
      min-height: 235px;
    }
    .mem-title {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--oob-accent-dark);
      border-bottom: 1px solid var(--oob-border);
      padding-bottom: 0.35rem;
      margin-bottom: 0.55rem;
      text-align: center;
    }
    .stack-area {
      display: flex;
      flex-direction: column-reverse;
      gap: 0.45rem;
      flex: 1;
      justify-content: flex-start;
    }
    .s-frame {
      background: var(--oob-accent-soft);
      border: 1px solid var(--oob-accent);
      border-radius: 6px;
      padding: 0.45rem 0.55rem;
      font-size: 0.75rem;
      animation: pop-in 0.24s ease;
    }
    .s-frame.is-base {
      background: #f2f4f5;
      border-color: #8b9aa0;
    }
    .s-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.3rem;
      font-weight: 700;
      margin-bottom: 0.2rem;
    }
    .s-tag {
      font-size: 0.65rem;
      font-family: var(--oob-mono);
      color: var(--oob-muted);
    }
    .s-vars {
      font-family: var(--oob-mono);
      font-size: 0.72rem;
      color: var(--oob-text);
    }
    .heap-area {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      flex: 1;
      gap: 0.5rem;
    }
    .heap-obj {
      width: 100%;
      background: var(--oob-green-soft);
      border: 1.5px solid var(--oob-green);
      border-radius: 7px;
      padding: 0.65rem 0.55rem;
      text-align: center;
      animation: pop-in 0.28s ease;
    }
    .heap-obj-title {
      font-size: 0.8rem;
      font-weight: 700;
      color: #065f46;
    }
    .heap-obj-addr {
      font-family: var(--oob-mono);
      font-size: 0.72rem;
      color: var(--oob-muted);
      margin: 0.15rem 0 0.25rem;
    }
    .heap-obj-val {
      font-family: var(--oob-mono);
      font-size: 0.8rem;
      font-weight: 700;
      color: var(--oob-text);
    }
    .ref-pill {
      font-family: var(--oob-mono);
      font-size: 0.7rem;
      font-weight: 700;
      color: var(--oob-accent-dark);
      background: var(--oob-accent-soft);
      border: 1px solid var(--oob-accent);
      border-radius: 999px;
      padding: 0.2rem 0.55rem;
      text-align: center;
    }
    .empty-mem {
      font-size: 0.76rem;
      color: var(--oob-muted);
      text-align: center;
      margin: auto;
    }
    .bottom-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-top: 0.75rem;
      align-items: stretch;
    }
    .static-chip {
      background: var(--oob-amber-soft);
      border: 1px solid #d97706;
      color: #92400e;
      border-radius: 6px;
      padding: 0.45rem 0.75rem;
      font-family: var(--oob-mono);
      font-size: 0.75rem;
      flex: 1;
      min-width: 200px;
    }
    .console-chip {
      background: #162126;
      color: #6ee7b7;
      border-radius: 6px;
      padding: 0.45rem 0.75rem;
      font-family: var(--oob-mono);
      font-size: 0.75rem;
      flex: 1;
      min-width: 180px;
    }
    .step-counter {
      font-family: var(--oob-mono);
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--oob-muted);
      padding: 0 0.25rem;
    }
    @keyframes pop-in {
      from { opacity: 0; transform: scale(0.96); }
      to { opacity: 1; transform: scale(1); }
    }
  `);

    /* ==========================================================================
     * 1. <mem-stack-overflow> — Stack Overflow Simulator (Section 3.4)
     * ========================================================================== */
    class MemStackOverflow extends HTMLElement {
        constructor() {
            super();
            this.attachShadow({ mode: 'open' });
            this.shadowRoot.adoptedStyleSheets = [SHARED_SHEET, STACK_OVERFLOW_SHEET];
            this.maxVisualFrames = 7;
            this.frames = [];
            this.overflowed = false;
            this.timer = null;
            this.baseAddr = 0x7fff00;
        }

        connectedCallback() {
            this.render();
            this.bindEvents();
        }

        disconnectedCallback() {
            this.stopTimer();
        }

        stopTimer() {
            if (this.timer) {
                clearTimeout(this.timer);
                this.timer = null;
            }
        }

        render() {
            this.shadowRoot.innerHTML = `
        <div class="card">
          <div class="header">
            <div class="title-group">
              <span class="badge">Simulador Interativo · Seção 3.4</span>
              <h4 class="title">Estouro de Pilha (StackOverflowError)</h4>
            </div>
            <div class="controls">
              <button class="danger" id="btn-run">Estourar a Pilha</button>
              <button id="btn-step">+1 Chamada</button>
              <button id="btn-reset">Reiniciar</button>
            </div>
          </div>
          <div class="body">
            <div class="grid">
              <div>
                <div class="code-box" aria-label="Código recursivo sem condição de parada">
                  <span class="code-line" data-line="1"><span class="kw">public static void</span> <span class="fn">contarInfinito</span>(<span class="kw">int</span> n) {</span>
                  <span class="code-line" data-line="2">&nbsp;&nbsp;<span class="kw">int</span> local = n * 2; <span class="cm">// Novo Stack Frame</span></span>
                  <span class="code-line" data-line="3">&nbsp;&nbsp;<span class="fn">contarInfinito</span>(n + 1); <span class="cm">// Sem return!</span></span>
                  <span class="code-line" data-line="4">}</span>
                </div>
                <div class="metrics">
                  <div class="metric">
                    <div class="metric-label">Stack Pointer (SP)</div>
                    <div class="metric-val" id="sp-val">0x7FFF00</div>
                  </div>
                  <div class="metric">
                    <div class="metric-label">Frames Ativos</div>
                    <div class="metric-val" id="count-val">0 / 7 (sim.)</div>
                  </div>
                </div>
              </div>

              <div class="stack-shell" id="stack-shell">
                <div class="stack-meta">
                  <span>Endereços Altos (0xFFFF...)</span>
                  <span>↓ Cresce para baixo</span>
                </div>
                <div class="frames-list" id="frames-list">
                  <div class="empty-hint">Clique em <strong>Estourar a Pilha</strong> ou <strong>+1 Chamada</strong> para empilhar frames.</div>
                </div>
                <div class="guard-page" id="guard-page">GUARD PAGE — Limite da Stack da Thread</div>
              </div>
            </div>
            <div class="status-bar" id="status" aria-live="polite">
              Nenhum <code>return</code> é alcançado: cada invocação subtrai bytes do registrador <strong>Stack Pointer (SP)</strong> até invadir a <em>guard page</em>.
            </div>
          </div>
        </div>
      `;
        }

        bindEvents() {
            const $ = (id) => this.shadowRoot.getElementById(id);
            $('btn-run').addEventListener('click', () => this.runAuto());
            $('btn-step').addEventListener('click', () => {
                this.stopTimer();
                this.pushFrame();
            });
            $('btn-reset').addEventListener('click', () => this.reset());
        }

        runAuto() {
            if (this.overflowed) this.reset();
            this.stopTimer();
            const step = () => {
                if (this.overflowed) return;
                this.pushFrame();
                if (!this.overflowed) {
                    const delay = Math.max(120, 420 - this.frames.length * 45);
                    this.timer = setTimeout(step, delay);
                }
            };
            step();
        }

        pushFrame() {
            if (this.overflowed) return;
            const $ = (id) => this.shadowRoot.getElementById(id);

            if (this.frames.length >= this.maxVisualFrames) {
                this.overflowed = true;
                $('guard-page').classList.add('hit');
                const shell = $('stack-shell');
                shell.classList.remove('shake');
                void shell.offsetWidth;
                shell.classList.add('shake');

                $('btn-run').disabled = true;
                $('btn-step').disabled = true;
                this.highlightLine(3);

                const status = $('status');
                status.className = 'status-bar is-error';
                status.innerHTML = `<strong>Exception in thread "main" java.lang.StackOverflowError</strong> — O Stack Pointer atingiu a <em>guard page</em> após empilhar chamadas sem desempilhar nenhuma. O SO bloqueou o avanço e a JVM encerrou a execução.`;
                return;
            }

            const n = this.frames.length + 1;
            const addr = this.baseAddr - n * 0x20;
            this.frames.push({ n, local: n * 2, addr });
            this.highlightLine(n === 1 ? 2 : 3);
            this.updateView();
        }

        highlightLine(lineNum) {
            this.shadowRoot.querySelectorAll('.code-line').forEach((el) => {
                el.classList.toggle('active', Number(el.dataset.line) === lineNum);
            });
        }

        updateView() {
            const $ = (id) => this.shadowRoot.getElementById(id);
            const list = $('frames-list');
            const currentAddr = this.frames.length
                ? this.frames[this.frames.length - 1].addr
                : this.baseAddr;

            $('sp-val').textContent = '0x' + currentAddr.toString(16).toUpperCase();
            $('count-val').textContent = `${this.frames.length} / ${this.maxVisualFrames} (sim.)`;

            if (!this.frames.length) {
                list.innerHTML = `<div class="empty-hint">Clique em <strong>Estourar a Pilha</strong> ou <strong>+1 Chamada</strong> para empilhar frames.</div>`;
                return;
            }

            list.innerHTML = this.frames
                .map((f, idx) => {
                    const isTop = idx === this.frames.length - 1;
                    return `
            <div class="frame ${isTop ? 'is-top' : ''}">
              <span>Frame ${f.n}: contarInfinito(${f.n}) · local=${f.local}</span>
              <span class="sp-tag">${isTop ? 'SP → ' : ''}0x${f.addr.toString(16).toUpperCase()}</span>
            </div>
          `;
                })
                .join('');

            const status = $('status');
            status.className = 'status-bar is-info';
            status.innerHTML = `Frame <strong>#${this.frames.length}</strong> empilhado. Nenhum <code>return</code> foi executado, então todos os frames anteriores continuam ocupando a Stack.`;
        }

        reset() {
            this.stopTimer();
            this.frames = [];
            this.overflowed = false;
            const $ = (id) => this.shadowRoot.getElementById(id);
            $('guard-page').classList.remove('hit');
            $('stack-shell').classList.remove('shake');
            $('btn-run').disabled = false;
            $('btn-step').disabled = false;
            this.highlightLine(0);
            this.updateView();
            const status = $('status');
            status.className = 'status-bar';
            status.innerHTML = `Nenhum <code>return</code> é alcançado: cada invocação subtrai bytes do registrador <strong>Stack Pointer (SP)</strong> até invadir a <em>guard page</em>.`;
        }
    }

    /* ==========================================================================
     * 2. <mem-heap-fragmentacao> — GC Fragmentation & Compaction (Section 4.4.1)
     * ========================================================================== */
    class MemHeapFragmentacao extends HTMLElement {
        constructor() {
            super();
            this.attachShadow({ mode: 'open' });
            this.shadowRoot.adoptedStyleSheets = [SHARED_SHEET, HEAP_FRAGMENTATION_SHEET];
            this.totalMB = 616;
            this.compacted = false;
            this.allocated = false;
            this.busy = false;
        }

        connectedCallback() {
            this.render();
            this.bindEvents();
            this.applyLayout();
        }

        render() {
            this.shadowRoot.innerHTML = `
        <div class="card">
          <div class="header">
            <div class="title-group">
              <span class="badge">Simulador Interativo · Seção 4.4.1</span>
              <h4 class="title">Fragmentação Externa vs. Compactação do GC</h4>
            </div>
            <div class="controls">
              <button class="primary" id="btn-alloc">Alocar new byte[200 MB]</button>
              <button id="btn-compact">Compactar Heap (GC)</button>
              <button id="btn-reset">Reiniciar</button>
            </div>
          </div>
          <div class="body">
            <div class="summary">
              <span id="state-label">Estado: <strong>Heap Fragmentado</strong></span>
              <span>Total Livre: <strong id="free-total">300 MB</strong> &nbsp;|&nbsp; Maior Bloco Contíguo: <strong id="max-contig">100 MB</strong></span>
            </div>

            <div class="heap-track" id="heap-track" aria-label="Mapa horizontal da memória Heap">
              <!-- Reference free blocks -->
              <div class="block free-label" id="free-1"><span class="block-title">Livre</span><span class="block-size">100 MB</span></div>
              <div class="block free-label" id="free-2"><span class="block-title">Livre</span><span class="block-size">100 MB</span></div>
              <div class="block free-label" id="free-3"><span class="block-title">Livre</span><span class="block-size">100 MB</span></div>
              <div class="block free-label is-initially-hidden" id="free-merged"><span class="block-title">Livre (Contíguo)</span><span class="block-size">300 MB</span></div>

              <!-- Live objects -->
              <div class="block live" id="obj-a"><span class="block-title">Vivo A</span><span class="block-size">120 MB</span></div>
              <div class="block live" id="obj-b"><span class="block-title">Vivo B</span><span class="block-size">80 MB</span></div>
              <div class="block live" id="obj-c"><span class="block-title">Vivo C</span><span class="block-size">116 MB</span></div>

              <!-- Newly allocated array after compaction -->
              <div class="block new-alloc" id="obj-new"><span class="block-title">new byte[200 MB]</span><span class="block-size">Alocado!</span></div>
            </div>

            <div class="probe-zone">
              <div class="probe" id="probe">new byte[200 MB]</div>
            </div>

            <div class="status-bar" id="status" aria-live="polite">
              Tente alocar <code>new byte[200 MB]</code> agora para ver a falha por fragmentação externa, ou execute a <strong>Compactação do GC</strong> primeiro.
            </div>
          </div>
        </div>
      `;
        }

        pct(mb) {
            return `${(mb / this.totalMB) * 100}%`;
        }

        setRect(el, leftMB, widthMB) {
            el.style.left = `calc(${this.pct(leftMB)} + 2px)`;
            el.style.width = `calc(${this.pct(widthMB)} - 4px)`;
        }

        applyLayout() {
            const $ = (id) => this.shadowRoot.getElementById(id);

            if (!this.compacted) {
                // Fragmented layout: 120 | 100 | 80 | 100 | 116 | 100 = 616 MB
                this.setRect($('obj-a'), 0, 120);
                this.setRect($('free-1'), 120, 100);
                this.setRect($('obj-b'), 220, 80);
                this.setRect($('free-2'), 300, 100);
                this.setRect($('obj-c'), 400, 116);
                this.setRect($('free-3'), 516, 100);

                $('free-1').style.opacity = '1';
                $('free-2').style.opacity = '1';
                $('free-3').style.opacity = '1';
                $('free-merged').style.opacity = '0';
                $('obj-new').classList.remove('visible');

                $('state-label').innerHTML = `Estado: <strong>Heap Fragmentado</strong>`;
                $('free-total').textContent = '300 MB';
                $('max-contig').textContent = '100 MB';
            } else {
                // Compacted layout: A(120) + B(80) + C(116) = 316 MB live | 300 MB contiguous free
                this.setRect($('obj-a'), 0, 120);
                this.setRect($('obj-b'), 120, 80);
                this.setRect($('obj-c'), 200, 116);

                $('free-1').style.opacity = '0';
                $('free-2').style.opacity = '0';
                $('free-3').style.opacity = '0';

                if (!this.allocated) {
                    this.setRect($('free-merged'), 316, 300);
                    $('free-merged').innerHTML =
                        `<span class="block-title">Livre (Contíguo)</span><span class="block-size">300 MB</span>`;
                    $('free-merged').style.opacity = '1';
                    $('obj-new').classList.remove('visible');

                    $('state-label').innerHTML = `Estado: <strong>Heap Compactado</strong>`;
                    $('free-total').textContent = '300 MB';
                    $('max-contig').textContent = '300 MB';
                } else {
                    this.setRect($('obj-new'), 316, 200);
                    $('obj-new').classList.add('visible');
                    this.setRect($('free-merged'), 516, 100);
                    $('free-merged').innerHTML =
                        `<span class="block-title">Livre</span><span class="block-size">100 MB</span>`;
                    $('free-merged').style.opacity = '1';

                    $('state-label').innerHTML = `Estado: <strong>Alocação Concluída</strong>`;
                    $('free-total').textContent = '100 MB';
                    $('max-contig').textContent = '100 MB';
                }
            }
        }

        bindEvents() {
            const $ = (id) => this.shadowRoot.getElementById(id);
            $('btn-alloc').addEventListener('click', () => this.tryAllocate());
            $('btn-compact').addEventListener('click', () => this.compactHeap());
            $('btn-reset').addEventListener('click', () => this.reset());
        }

        async tryAllocate() {
            if (this.busy || this.allocated) return;
            const $ = (id) => this.shadowRoot.getElementById(id);
            const probe = $('probe');
            const status = $('status');

            if (!this.compacted) {
                this.busy = true;
                $('btn-alloc').disabled = true;
                $('btn-compact').disabled = true;

                probe.classList.remove('hidden', 'shake');
                const stops = [
                    {
                        left: this.pct(120),
                        msg: 'Testando lacuna 1 (100 MB)... insuficiente para 200 MB contíguos.'
                    },
                    {
                        left: this.pct(300),
                        msg: 'Testando lacuna 2 (100 MB)... Objeto Vivo B bloqueia o meio.'
                    },
                    { left: this.pct(416), msg: 'Testando lacuna 3 (100 MB)... também não cabe!' }
                ];

                for (const s of stops) {
                    probe.style.left = s.left;
                    status.className = 'status-bar is-info';
                    status.textContent = s.msg;
                    await new Promise((r) => setTimeout(r, 520));
                }

                probe.classList.add('shake');
                $('heap-track').classList.remove('shake');
                void $('heap-track').offsetWidth;
                $('heap-track').classList.add('shake');

                status.className = 'status-bar is-error';
                status.innerHTML = `<strong>OutOfMemoryError!</strong> Existem 300 MB livres no total, mas o maior bloco contíguo tem apenas 100 MB. Clique em <strong>Compactar Heap (GC)</strong> para reorganizar os objetos vivos.`;

                this.busy = false;
                $('btn-alloc').disabled = false;
                $('btn-compact').disabled = false;
                return;
            }

            // If already compacted, allocation succeeds!
            this.allocated = true;
            probe.classList.add('hidden');
            this.applyLayout();
            $('btn-alloc').disabled = true;
            status.className = 'status-bar is-success';
            status.innerHTML = `<strong>Alocação bem-sucedida!</strong> O array <code>new byte[200 MB]</code> foi acomodado no bloco contíguo de 300 MB, deixando ainda 100 MB livres ao final do Heap.`;
        }

        compactHeap() {
            if (this.busy || this.compacted) return;
            const $ = (id) => this.shadowRoot.getElementById(id);
            this.compacted = true;
            this.applyLayout();

            $('btn-compact').disabled = true;
            $('probe').style.left = this.pct(316);
            const status = $('status');
            status.className = 'status-bar is-info';
            status.innerHTML = `<strong>Compactação concluída:</strong> O GC moveu <em>Vivo B</em> e <em>Vivo C</em> para a esquerda, atualizou as referências na Stack/Heap e unificou os três buracos em um único bloco contíguo de <strong>300 MB</strong>. Agora tente alocar!`;
        }

        reset() {
            this.busy = false;
            this.compacted = false;
            this.allocated = false;
            const $ = (id) => this.shadowRoot.getElementById(id);
            $('btn-alloc').disabled = false;
            $('btn-compact').disabled = false;
            const probe = $('probe');
            probe.classList.remove('hidden', 'shake');
            probe.style.left = '33.76%';
            $('heap-track').classList.remove('shake');
            this.applyLayout();
            const status = $('status');
            status.className = 'status-bar';
            status.innerHTML = `Tente alocar <code>new byte[200 MB]</code> agora para ver a falha por fragmentação externa, ou execute a <strong>Compactação do GC</strong> primeiro.`;
        }
    }

    /* ==========================================================================
     * 3. <mem-calculadora-pedido> — Execution Stepper (Section 5)
     * ========================================================================== */
    class MemCalculadoraPedido extends HTMLElement {
        constructor() {
            super();
            this.attachShadow({ mode: 'open' });
            this.shadowRoot.adoptedStyleSheets = [SHARED_SHEET, CALCULADORA_PEDIDO_SHEET];
            this.step = 0;
            this.autoTimer = null;

            this.steps = [
                {
                    line: 2,
                    frames: [],
                    heap: null,
                    refFrom: null,
                    console: '',
                    text: '<strong>Passo 0 (Carregamento):</strong> A classe <code>CalculadoraDePedido</code> é carregada. O bytecode vai para a área de instruções e a constante estática <code>TAXA_PADRAO = 0.15</code> fica disponível para toda a aplicação.'
                },
                {
                    line: 11,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base',
                            vars: 'args = ref | resultado = ?'
                        }
                    ],
                    heap: null,
                    refFrom: null,
                    console: '',
                    text: '<strong>Passo 1 (Início):</strong> A JVM empilha o <strong>Frame 1</strong> para <code>main</code>, guardando o parâmetro <code>args</code> e reservando espaço na Stack para a variável local <code>resultado</code>.'
                },
                {
                    line: 6,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base',
                            vars: 'args = ref | resultado = ?'
                        },
                        {
                            id: 'f2',
                            title: 'Frame 2: calcularTotal()',
                            tag: 'Topo',
                            vars: 'precoBase = 100.0'
                        }
                    ],
                    heap: null,
                    refFrom: null,
                    console: '',
                    text: '<strong>Passo 2 (Chamada):</strong> <code>main</code> pausa e invoca <code>calcularTotal(100.0)</code>. A JVM empilha o <strong>Frame 2</strong> com o primitivo <code>precoBase = 100.0</code>.'
                },
                {
                    line: 3,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base',
                            vars: 'args = ref | resultado = ?'
                        },
                        {
                            id: 'f2',
                            title: 'Frame 2: calcularTotal()',
                            tag: '',
                            vars: 'precoBase = 100.0'
                        },
                        {
                            id: 'f3',
                            title: 'Frame 3: calcularImposto()',
                            tag: 'Topo',
                            vars: 'valor = 100.0 (primitivo)'
                        }
                    ],
                    heap: null,
                    refFrom: null,
                    console: '',
                    text: '<strong>Passo 3 (Empilhamento):</strong> <code>calcularTotal</code> chama <code>calcularImposto(100.0)</code>. O <strong>Frame 3</strong> é empilhado no topo da Stack com o parâmetro <code>valor = 100.0</code>.'
                },
                {
                    line: 7,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base',
                            vars: 'args = ref | resultado = ?'
                        },
                        {
                            id: 'f2',
                            title: 'Frame 2: calcularTotal()',
                            tag: 'Topo',
                            vars: 'precoBase = 100.0 | imposto = 15.0'
                        }
                    ],
                    heap: null,
                    refFrom: null,
                    console: '',
                    text: '<strong>Passo 4 (Retorno de primitivo):</strong> <code>calcularImposto</code> retorna <code>15.0</code>. O <strong>Frame 3 é destruído instantaneamente</strong> e o valor primitivo é copiado para <code>imposto</code> no Frame 2.'
                },
                {
                    line: 8,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base',
                            vars: 'args = ref | resultado = ?'
                        },
                        {
                            id: 'f2',
                            title: 'Frame 2: calcularTotal()',
                            tag: 'Topo',
                            vars: 'precoBase = 100.0 | imposto = 15.0<br><strong>recibo = ref (0x4A2F)</strong>'
                        }
                    ],
                    heap: { title: 'Instância: Recibo', addr: '0x4A2F', body: 'total = 115.0' },
                    refFrom: 'Frame 2 (recibo) ──▶ 0x4A2F',
                    console: '',
                    text: '<strong>Passo 5 (Alocação no Heap):</strong> <code>new Recibo(115.0)</code> cria o objeto no <strong>Heap</strong> (endereço <code>0x4A2F</code>). A variável <code>recibo</code> no Frame 2 guarda apenas a <strong>referência</strong>.'
                },
                {
                    line: 9,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base / Topo',
                            vars: 'args = ref<br><strong>resultado = ref (0x4A2F)</strong>'
                        }
                    ],
                    heap: { title: 'Instância: Recibo', addr: '0x4A2F', body: 'total = 115.0' },
                    refFrom: 'Frame 1 (resultado) ──▶ 0x4A2F',
                    console: '',
                    text: '<strong>Passo 6 (Sobrevivência no Heap):</strong> No <code>return recibo</code>, o endereço <code>0x4A2F</code> é copiado para <code>resultado</code> em <code>main</code> e o <strong>Frame 2 é destruído</strong>. O objeto <code>Recibo</code> permanece vivo no Heap!'
                },
                {
                    line: 13,
                    frames: [
                        {
                            id: 'f1',
                            title: 'Frame 1: main(String[] args)',
                            tag: 'Base / Topo',
                            vars: 'args = ref<br><strong>resultado = ref (0x4A2F)</strong>'
                        }
                    ],
                    heap: { title: 'Instância: Recibo', addr: '0x4A2F', body: 'total = 115.0' },
                    refFrom: 'Frame 1 (resultado) ──▶ 0x4A2F',
                    console: 'Total: 115.0',
                    text: '<strong>Passo 7 (Uso da referência):</strong> Mesmo sem os frames de <code>calcularTotal</code> e <code>calcularImposto</code> na RAM, <code>main</code> segue a referência <code>0x4A2F</code>, lê <code>115.0</code> no Heap e imprime o resultado.'
                }
            ];
        }

        connectedCallback() {
            this.render();
            this.bindEvents();
            this.updateView();
        }

        disconnectedCallback() {
            this.stopAuto();
        }

        stopAuto() {
            if (this.autoTimer) {
                clearInterval(this.autoTimer);
                this.autoTimer = null;
                const btn = this.shadowRoot.getElementById('btn-auto');
                if (btn) btn.textContent = 'Auto-play';
            }
        }

        render() {
            this.shadowRoot.innerHTML = `
        <div class="card">
          <div class="header">
            <div class="title-group">
              <span class="badge">Simulador Interativo · Seção 5</span>
              <h4 class="title">Execução Passo a Passo: CalculadoraDePedido</h4>
            </div>
            <div class="controls">
              <span class="step-counter" id="step-counter">Passo 0 / 7</span>
              <button id="btn-prev">← Anterior</button>
              <button class="primary" id="btn-next">Próximo →</button>
              <button id="btn-auto">Auto-play</button>
              <button id="btn-reset">Reiniciar</button>
            </div>
          </div>
          <div class="body">
            <div class="layout">
              <div class="code-panel" id="code-panel">
                <div class="cl" data-line="1"><span class="ln">1</span><span>public class CalculadoraDePedido {</span></div>
                <div class="cl" data-line="2"><span class="ln">2</span><span>  private static final double TAXA_PADRAO = 0.15;</span></div>
                <div class="cl" data-line="3"><span class="ln">3</span><span>  private static double calcularImposto(double valor) {</span></div>
                <div class="cl" data-line="4"><span class="ln">4</span><span>    return valor * TAXA_PADRAO;</span></div>
                <div class="cl" data-line="5"><span class="ln">5</span><span>  }</span></div>
                <div class="cl" data-line="6"><span class="ln">6</span><span>  public static Recibo calcularTotal(double precoBase) {</span></div>
                <div class="cl" data-line="7"><span class="ln">7</span><span>    double imposto = calcularImposto(precoBase);</span></div>
                <div class="cl" data-line="8"><span class="ln">8</span><span>    Recibo recibo = new Recibo(precoBase + imposto);</span></div>
                <div class="cl" data-line="9"><span class="ln">9</span><span>    return recibo;</span></div>
                <div class="cl" data-line="10"><span class="ln">10</span><span>  }</span></div>
                <div class="cl" data-line="11"><span class="ln">11</span><span>  public static void main(String[] args) {</span></div>
                <div class="cl" data-line="12"><span class="ln">12</span><span>    Recibo resultado = calcularTotal(100.0);</span></div>
                <div class="cl" data-line="13"><span class="ln">13</span><span>    System.out.println("Total: " + resultado.getTotal());</span></div>
                <div class="cl" data-line="14"><span class="ln">14</span><span>  }</span></div>
                <div class="cl" data-line="15"><span class="ln">15</span><span>}</span></div>
              </div>

              <div>
                <div class="mem-panels">
                  <div class="mem-box">
                    <div class="mem-title">Stack (Pilha)</div>
                    <div class="stack-area" id="stack-area"></div>
                  </div>
                  <div class="mem-box">
                    <div class="mem-title">Heap (Dinâmica)</div>
                    <div class="heap-area" id="heap-area"></div>
                  </div>
                </div>
                <div class="bottom-row">
                  <div class="static-chip">Static / Global: TAXA_PADRAO = 0.15</div>
                  <div class="console-chip" id="console-out">&gt; Console: (aguardando)</div>
                </div>
              </div>
            </div>

            <div class="status-bar is-info" id="status" aria-live="polite"></div>
          </div>
        </div>
      `;
        }

        bindEvents() {
            const $ = (id) => this.shadowRoot.getElementById(id);
            $('btn-prev').addEventListener('click', () => {
                this.stopAuto();
                if (this.step > 0) {
                    this.step--;
                    this.updateView();
                }
            });
            $('btn-next').addEventListener('click', () => {
                this.stopAuto();
                if (this.step < this.steps.length - 1) {
                    this.step++;
                    this.updateView();
                }
            });
            $('btn-auto').addEventListener('click', () => {
                if (this.autoTimer) {
                    this.stopAuto();
                    return;
                }
                if (this.step >= this.steps.length - 1) {
                    this.step = 0;
                    this.updateView();
                }
                $('btn-auto').textContent = 'Pausar';
                this.autoTimer = setInterval(() => {
                    if (this.step < this.steps.length - 1) {
                        this.step++;
                        this.updateView();
                    } else {
                        this.stopAuto();
                    }
                }, 1600);
            });
            $('btn-reset').addEventListener('click', () => {
                this.stopAuto();
                this.step = 0;
                this.updateView();
            });
        }

        updateView() {
            const $ = (id) => this.shadowRoot.getElementById(id);
            const s = this.steps[this.step];

            $('step-counter').textContent = `Passo ${this.step} / ${this.steps.length - 1}`;
            $('btn-prev').disabled = this.step === 0;
            $('btn-next').disabled = this.step === this.steps.length - 1;

            this.shadowRoot.querySelectorAll('.cl').forEach((el) => {
                el.classList.toggle('active', Number(el.dataset.line) === s.line);
            });

            const stackEl = $('stack-area');
            if (!s.frames.length) {
                stackEl.innerHTML = `<div class="empty-mem">Stack vazia (antes de main)</div>`;
            } else {
                stackEl.innerHTML = s.frames
                    .map(
                        (f) => `
            <div class="s-frame ${f.id === 'f1' ? 'is-base' : ''}">
              <div class="s-head">
                <span>${f.title}</span>
                <span class="s-tag">${f.tag}</span>
              </div>
              <div class="s-vars">${f.vars}</div>
            </div>
          `
                    )
                    .join('');
            }

            const heapEl = $('heap-area');
            if (!s.heap) {
                heapEl.innerHTML = `<div class="empty-mem">Nenhum objeto Recibo alocado ainda</div>`;
            } else {
                heapEl.innerHTML = `
          <div class="heap-obj">
            <div class="heap-obj-title">${s.heap.title}</div>
            <div class="heap-obj-addr">Endereço: ${s.heap.addr}</div>
            <div class="heap-obj-val">${s.heap.body}</div>
          </div>
          ${s.refFrom ? `<div class="ref-pill">${s.refFrom}</div>` : ''}
        `;
            }

            $('console-out').textContent = s.console
                ? `> Console: ${s.console}`
                : '> Console: (aguardando)';

            const status = $('status');
            status.className =
                this.step === this.steps.length - 1
                    ? 'status-bar is-success'
                    : 'status-bar is-info';
            status.innerHTML = s.text;
        }
    }

    /* Idempotent custom element registration */
    if (!customElements.get('mem-stack-overflow')) {
        customElements.define('mem-stack-overflow', MemStackOverflow);
    }
    if (!customElements.get('mem-heap-fragmentacao')) {
        customElements.define('mem-heap-fragmentacao', MemHeapFragmentacao);
    }
    if (!customElements.get('mem-calculadora-pedido')) {
        customElements.define('mem-calculadora-pedido', MemCalculadoraPedido);
    }
})();
