/**
 * @fileoverview ES-01: Stack and Heap — Interactive Web Components (Shadow DOM).
 * Zero external dependencies (Vanilla JS + Constructable Stylesheets).
 * Uses `CSSStyleSheet` + `adoptedStyleSheets` for strict CSP (`style-src 'self'`)
 * compatibility without inline `<style>` tags.
 *
 * Registered custom elements:
 *   1. `<mem-heap-fragmentation></mem-heap-fragmentation>` (Section 4.4.1 — GC Fragmentation & Compaction)
 */

(() => {
    const SHARED_CSS = `
    :host {
      --oob-accent: var(--accent-primary, #1d5b68);
      --oob-accent-hover: var(--accent-primary-hover, #15454f);
      --oob-accent-soft: var(--accent-soft, #eef7f9);
      --oob-on-accent: var(--text-on-accent, #ffffff);
      --oob-bg: var(--surface-subtle, #f8fafc);
      --oob-surface: var(--surface-elevated, #ffffff);
      --oob-surface-hover: var(--surface-interactive-hover, #f1f5f9);
      --oob-border: var(--border-default, #cbd5e1);
      --oob-border-strong: var(--border-strong, #94a3b8);
      --oob-text: var(--text-primary, #111827);
      --oob-text-secondary: var(--text-secondary, #334155);
      --oob-muted: var(--text-muted, #4b5563);
      --oob-success-bg: var(--status-success-bg, #eff8f1);
      --oob-success-text: var(--status-success-text, #276738);
      --oob-success-border: var(--status-success-border, #b9dfc2);
      --oob-warning-bg: var(--status-warning-bg, #fffbeb);
      --oob-warning-text: var(--status-warning-text, #92400e);
      --oob-warning-border: var(--status-warning-border, #fde68a);
      --oob-warning-indicator: var(--status-warning-indicator, #d97706);
      --oob-danger-bg: var(--status-danger-bg, #fff1f2);
      --oob-danger-text: var(--status-danger-text, #9f1239);
      --oob-danger-border: var(--status-danger-border, #fecdd3);
      --oob-info-bg: var(--status-info-bg, #f0f7ff);
      --oob-info-text: var(--status-info-text, #1e40af);
      --oob-info-border: var(--status-info-border, #bfdbfe);
      --oob-shadow: var(--shadow-sm, 0 1px 2px rgb(15 23 42 / 0.06));
      --oob-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
      --oob-sans: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      --oob-display: var(--font-display, var(--oob-sans));
      display: block;
      margin: 2rem 0;
      font-family: var(--oob-sans);
      color: var(--oob-text);
      text-align: left;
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
      box-shadow: var(--oob-shadow);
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
      font-size: 0.64rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--oob-accent);
      background: var(--oob-accent-soft);
      padding: 0.12rem 0.45rem;
      border-radius: 4px;
    }

    .title {
      margin: 0;
      font-family: var(--oob-display);
      font-size: 1.02rem;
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

    @media (hover: hover) {
      button:hover:not(:disabled) {
        border-color: var(--oob-accent);
        background: var(--oob-accent-soft);
      }

      button.primary:hover:not(:disabled) {
        background: var(--oob-accent-hover);
        border-color: var(--oob-accent-hover);
      }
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
      color: var(--oob-on-accent);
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
      background: var(--oob-danger-bg);
      border-color: var(--oob-danger-border);
      color: var(--oob-danger-text);
    }

    .status-bar.is-success {
      background: var(--oob-success-bg);
      border-color: var(--oob-success-border);
      color: var(--oob-success-text);
    }

    .status-bar.is-warning {
      background: var(--oob-warning-bg);
      border-color: var(--oob-warning-border);
      color: var(--oob-warning-text);
    }

    .status-bar.is-info {
      background: var(--oob-info-bg);
      border-color: var(--oob-info-border);
      color: var(--oob-info-text);
    }

    @media (max-width: 600px) {
      .body {
        padding: 1rem 0.9rem;
      }
      .controls {
        width: 100%;
        flex-direction: column;
        align-items: stretch;
      }
      .controls button {
        width: 100%;
      }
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

    const HEAP_FRAGMENTATION_SHEET = createStyleSheet(`
    .header {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .title-group {
      align-items: center;
      width: 100%;
      gap: 0.35rem;
    }
    .badge {
      align-self: flex-start;
    }
    .title {
      text-align: center;
    }
    .controls {
      justify-content: center;
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem 0.85rem;
      margin-bottom: 0.85rem;
      font-size: 0.86rem;
      font-weight: 600;
      color: var(--oob-text);
    }
    .state-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.25rem 0.7rem;
      border-radius: 9999px;
      border: 1px solid var(--oob-border);
      background: var(--oob-surface);
      color: var(--oob-text);
      font-size: 0.82rem;
      line-height: 1.3;
      transition: background 0.25s ease, border-color 0.25s ease, color 0.25s ease;
    }
    .state-pill.is-warning {
      background: var(--oob-warning-bg);
      border-color: var(--oob-warning-border);
      color: var(--oob-warning-text);
    }
    .state-pill.is-success {
      background: var(--oob-success-bg);
      border-color: var(--oob-success-border);
      color: var(--oob-success-text);
    }
    .summary-metrics {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.35rem 0.65rem;
      color: var(--oob-text-secondary);
    }
    .summary-metrics strong {
      color: var(--oob-accent);
    }
    .summary-sep {
      color: var(--oob-border-strong);
    }
    .heap-track {
      position: relative;
      height: 78px;
      border: 2px solid var(--oob-border-strong);
      border-radius: 8px;
      background: repeating-linear-gradient(
        -45deg,
        var(--oob-surface),
        var(--oob-surface) 8px,
        var(--oob-success-bg) 8px,
        var(--oob-success-bg) 16px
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
      min-width: 0;
    }
    .block.live {
      background: var(--oob-accent-soft);
      border: 1.5px solid var(--oob-accent);
      color: var(--oob-text);
      z-index: 2;
    }
    .block.free-label {
      background: transparent;
      border: 1px dashed var(--oob-success-border);
      color: var(--oob-success-text);
      z-index: 1;
    }
    .block.is-initially-hidden {
      opacity: 0;
    }
    .block.new-alloc {
      background: var(--oob-success-bg);
      border: 2px solid var(--oob-success-border);
      color: var(--oob-success-text);
      z-index: 3;
      opacity: 0;
      pointer-events: none;
    }
    .block.new-alloc.visible {
      opacity: 1;
    }
    .block-title {
      max-width: 100%;
      font-size: 0.74rem;
      font-weight: 700;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .block-size {
      max-width: 100%;
      font-size: 0.68rem;
      font-family: var(--oob-mono);
      opacity: 0.9;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .probe-zone {
      position: relative;
      height: 54px;
      margin-top: 0.75rem;
      overflow: hidden;
    }
    .probe {
      position: absolute;
      top: 4px;
      height: 44px;
      padding: 0 6px;
      border-radius: 7px;
      border: 2px dashed var(--oob-danger-border);
      background: var(--oob-danger-bg);
      color: var(--oob-danger-text);
      font-family: var(--oob-mono);
      font-size: 0.78rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: left 0.4s ease, opacity 0.25s ease, background 0.25s ease, border-color 0.25s ease, color 0.25s ease;
    }
    .probe.hidden {
      opacity: 0;
      pointer-events: none;
    }
    @media (max-width: 600px) {
      .summary {
        flex-direction: column;
        align-items: flex-start;
      }
      .summary-sep {
        display: none;
      }
      .block {
        padding: 0 2px;
      }
      .block-title {
        font-size: 0.62rem;
      }
      .block-size {
        font-size: 0.58rem;
      }
      .probe {
        font-size: 0.68rem;
      }
    }
  `);

    /* ==========================================================================
     * 1. <mem-heap-fragmentation> — GC Fragmentation & Compaction (Section 4.4.1)
     * ========================================================================== */

    /**
     * Interactive Shadow DOM simulator demonstrating external Heap fragmentation,
     * contiguous allocation failure (`OutOfMemoryError`), and GC compaction.
     */
    class MemHeapFragmentation extends HTMLElement {
        /** Initializes Shadow DOM, stylesheets, and simulation state. */
        constructor() {
            super();
            this.attachShadow({ mode: 'open' });
            this.shadowRoot.adoptedStyleSheets = [SHARED_SHEET, HEAP_FRAGMENTATION_SHEET];
            this.totalMB = 561;
            this.compacted = false;
            this.allocated = false;
            this.busy = false;
            this.allocRunId = 0;
        }

        /** Mounts the simulator template, event listeners, and initial layout. */
        connectedCallback() {
            this.render();
            this.bindEvents();
            this.applyLayout();
        }

        /** Invalidates any in-flight allocation probe animation on detach. */
        disconnectedCallback() {
            this.allocRunId += 1;
            this.busy = false;
        }

        /**
         * Queries an element inside the component's Shadow DOM by ID.
         * @param {string} id - Element identifier.
         * @returns {HTMLElement | null}
         */
        $(id) {
            return this.shadowRoot.getElementById(id);
        }

        /** Renders the simulator DOM structure into the Shadow root. */
        render() {
            this.shadowRoot.innerHTML = `
        <div class="card">
          <div class="header">
            <div class="title-group">
              <span class="badge">Simulador Interativo</span>
              <h4 class="title">Fragmentação Externa e Compactação do GC</h4>
            </div>
            <div class="controls">
              <button type="button" class="primary" id="btn-alloc">Alocar new byte[200 MB]</button>
              <button type="button" id="btn-compact">Compactar Heap (GC)</button>
              <button type="button" id="btn-reset">Reiniciar</button>
            </div>
          </div>
          <div class="body">
            <div class="summary">
              <span class="state-pill is-warning" id="state-label">Estado: <strong id="state-text">Heap Fragmentado</strong></span>
              <div class="summary-metrics">
                <span>Total Livre: <strong id="free-total">245 MB</strong></span>
                <span class="summary-sep" aria-hidden="true">|</span>
                <span>Maior Bloco Contíguo: <strong id="max-contig">100 MB</strong></span>
              </div>
            </div>

            <div class="heap-track" id="heap-track" aria-label="Mapa horizontal da memória Heap">
              <!-- Reference free blocks -->
              <div class="block free-label" id="free-1"><span class="block-title">Livre</span><span class="block-size">80 MB</span></div>
              <div class="block free-label" id="free-2"><span class="block-title">Livre</span><span class="block-size">65 MB</span></div>
              <div class="block free-label" id="free-3"><span class="block-title">Livre</span><span class="block-size">100 MB</span></div>
              <div class="block free-label is-initially-hidden" id="free-merged"><span class="block-title" id="free-merged-title">Livre (Contíguo)</span><span class="block-size" id="free-merged-size">245 MB</span></div>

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

        /**
         * Converts a megabyte value into a percentage of `totalMB`.
         * @param {number} mb - Size or offset in megabytes.
         * @returns {string}
         */
        pct(mb) {
            return `${(mb / this.totalMB) * 100}%`;
        }

        /**
         * Positions and sizes a Heap track block proportionally in megabytes.
         * @param {HTMLElement} el - Target block element.
         * @param {number} leftMB - Left offset in megabytes.
         * @param {number} widthMB - Width in megabytes.
         */
        setRect(el, leftMB, widthMB) {
            el.style.left = `calc(${this.pct(leftMB)} + 2px)`;
            el.style.width = `calc(${this.pct(widthMB)} - 4px)`;
        }

        /** Synchronizes block positions, summary metrics, and status pill state. */
        applyLayout() {
            const probe = this.$('probe');
            probe.style.width = this.pct(200);

            if (!this.compacted) {
                // Fragmented layout: 120 | 80 | 80 | 65 | 116 | 100 = 561 MB
                this.setRect(this.$('obj-a'), 0, 120);
                this.setRect(this.$('free-1'), 120, 80);
                this.setRect(this.$('obj-b'), 200, 80);
                this.setRect(this.$('free-2'), 280, 65);
                this.setRect(this.$('obj-c'), 345, 116);
                this.setRect(this.$('free-3'), 461, 100);

                if (!this.busy) {
                    probe.style.left = this.pct((this.totalMB - 200) / 2);
                }

                this.$('free-1').style.opacity = '1';
                this.$('free-2').style.opacity = '1';
                this.$('free-3').style.opacity = '1';
                this.$('free-merged').style.opacity = '0';
                this.$('obj-new').classList.remove('visible');

                this.$('state-label').className = 'state-pill is-warning';
                this.$('state-text').textContent = 'Heap Fragmentado';
                this.$('free-total').textContent = '245 MB';
                this.$('max-contig').textContent = '100 MB';
            } else {
                // Compacted layout: A(120) + B(80) + C(116) = 316 MB live | 245 MB contiguous free
                this.setRect(this.$('obj-a'), 0, 120);
                this.setRect(this.$('obj-b'), 120, 80);
                this.setRect(this.$('obj-c'), 200, 116);

                this.$('free-1').style.opacity = '0';
                this.$('free-2').style.opacity = '0';
                this.$('free-3').style.opacity = '0';

                if (!this.allocated) {
                    this.setRect(this.$('free-merged'), 316, 245);
                    this.$('free-merged-title').textContent = 'Livre (Contíguo)';
                    this.$('free-merged-size').textContent = '245 MB';
                    this.$('free-merged').style.opacity = '1';
                    this.$('obj-new').classList.remove('visible');

                    this.$('state-label').className = 'state-pill is-success';
                    this.$('state-text').textContent = 'Heap Compactado';
                    this.$('free-total').textContent = '245 MB';
                    this.$('max-contig').textContent = '245 MB';
                } else {
                    this.setRect(this.$('obj-new'), 316, 200);
                    this.$('obj-new').classList.add('visible');
                    this.setRect(this.$('free-merged'), 516, 45);
                    this.$('free-merged-title').textContent = 'Livre';
                    this.$('free-merged-size').textContent = '45 MB';
                    this.$('free-merged').style.opacity = '1';

                    this.$('state-label').className = 'state-pill is-success';
                    this.$('state-text').textContent = 'Alocação Concluída';
                    this.$('free-total').textContent = '45 MB';
                    this.$('max-contig').textContent = '45 MB';
                }
            }
        }

        /** Binds action button click handlers. */
        bindEvents() {
            this.$('btn-alloc').addEventListener('click', () => this.tryAllocate());
            this.$('btn-compact').addEventListener('click', () => this.compactHeap());
            this.$('btn-reset').addEventListener('click', () => this.reset());
        }

        /**
         * Simulates allocating `new byte[200 MB]`, probing fragmented gaps before failing
         * unless the Heap has already been compacted.
         * @returns {Promise<void>}
         */
        async tryAllocate() {
            if (this.busy || this.allocated) return;
            const probe = this.$('probe');
            const status = this.$('status');

            if (!this.compacted) {
                const runId = ++this.allocRunId;
                this.busy = true;
                this.$('btn-alloc').disabled = true;
                this.$('btn-compact').disabled = true;

                probe.classList.remove('hidden', 'shake');
                const stops = [
                    {
                        left: this.pct(120),
                        msg: 'Testando lacuna 1 (80 MB)... insuficiente para 200 MB contíguos.'
                    },
                    {
                        left: this.pct(280),
                        msg: 'Testando lacuna 2 (65 MB)... Objeto Vivo B bloqueia o meio.'
                    },
                    { left: this.pct(361), msg: 'Testando lacuna 3 (100 MB)... também não cabe!' }
                ];

                for (const s of stops) {
                    probe.style.left = s.left;
                    status.className = 'status-bar is-info';
                    status.textContent = s.msg;
                    await new Promise((r) => setTimeout(r, 520));
                    if (runId !== this.allocRunId || !this.isConnected) return;
                }

                probe.classList.add('shake');
                const track = this.$('heap-track');
                track.classList.remove('shake');
                void track.offsetWidth;
                track.classList.add('shake');

                status.className = 'status-bar is-error';
                status.innerHTML = `<strong>OutOfMemoryError!</strong> Existem 245 MB livres no total, mas o maior bloco contíguo tem apenas 100 MB. Clique em <strong>Compactar Heap (GC)</strong> para reorganizar os objetos vivos.`;

                this.busy = false;
                this.$('btn-alloc').disabled = false;
                this.$('btn-compact').disabled = false;
                return;
            }

            // If already compacted, allocation succeeds!
            this.allocated = true;
            probe.classList.add('hidden');
            this.applyLayout();
            this.$('btn-alloc').disabled = true;
            status.className = 'status-bar is-success';
            status.innerHTML = `<strong>Alocação bem-sucedida!</strong> O array <code>new byte[200 MB]</code> foi acomodado no bloco contíguo de 245 MB, deixando ainda 45 MB livres ao final do Heap.`;
        }

        /** Compacts live objects to the left and merges free gaps into 245 MB contiguous space. */
        compactHeap() {
            if (this.busy || this.compacted) return;
            this.compacted = true;
            this.applyLayout();

            this.$('btn-compact').disabled = true;
            this.$('probe').style.left = this.pct(316);
            const status = this.$('status');
            status.className = 'status-bar is-info';
            status.innerHTML = `<strong>Compactação concluída:</strong> O GC moveu <em>Vivo B</em> e <em>Vivo C</em> para a esquerda, atualizou as referências na Stack/Heap e unificou os três buracos em um único bloco contíguo de <strong>245 MB</strong>. Agora tente alocar!`;
        }

        /** Resets the simulator to its initial fragmented state and cancels any active probe. */
        reset() {
            this.allocRunId += 1;
            this.busy = false;
            this.compacted = false;
            this.allocated = false;
            this.$('btn-alloc').disabled = false;
            this.$('btn-compact').disabled = false;
            const probe = this.$('probe');
            probe.classList.remove('hidden', 'shake');
            this.$('heap-track').classList.remove('shake');
            this.applyLayout();
            const status = this.$('status');
            status.className = 'status-bar';
            status.innerHTML = `Tente alocar <code>new byte[200 MB]</code> agora para ver a falha por fragmentação externa, ou execute a <strong>Compactação do GC</strong> primeiro.`;
        }
    }

    /* Idempotent custom element registration */
    if (!customElements.get('mem-heap-fragmentation')) {
        customElements.define('mem-heap-fragmentation', MemHeapFragmentation);
    }
})();
