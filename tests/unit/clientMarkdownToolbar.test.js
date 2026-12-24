/* ************************************************************************** */
/*                   CLIENT MARKDOWN TOOLBAR UNIT TESTS                       */
/* ************************************************************************** */
/* Tests public/js/article/markdown-toolbar.js using JSDOM.                   */
/* ************************************************************************** */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupJsdom } = require('../helpers/jsdomEnv');

const TOOLBAR_HTML = `
<!DOCTYPE html>
<html lang="pt-BR">
<body>
  <textarea id="commentTextArea" maxlength="2000"></textarea>
  <div id="toolbarMount"></div>
</body>
</html>
`;

describe('client comment Markdown toolbar (public/js/article/markdown-toolbar.js)', () => {
    let dom;
    let cleanupDom;
    let toolbarMod;
    let controller;

    beforeEach(async () => {
        const env = setupJsdom(TOOLBAR_HTML);
        dom = env.dom;
        cleanupDom = env.cleanup;
        toolbarMod = await import('../../public/js/article/markdown-toolbar.js');
    });

    afterEach(() => {
        if (controller) {
            controller.destroy();
            controller = null;
        }
        cleanupDom();
    });

    it('creates accessible toolbar markup, handles inline placeholders without selection, and toggles selection cleanly', () => {
        const doc = dom.window.document;
        const textarea = doc.getElementById('commentTextArea');
        const mount = doc.getElementById('toolbarMount');

        const toolbar = toolbarMod.createMarkdownToolbarElement({
            doc,
            controlsId: 'commentTextArea'
        });
        mount.appendChild(toolbar);

        assert.equal(toolbar.getAttribute('role'), 'toolbar');
        assert.equal(toolbar.getAttribute('focusgroup'), 'toolbar wrap');
        assert.equal(toolbar.getAttribute('aria-controls'), 'commentTextArea');

        const buttons = toolbar.querySelectorAll('button.comment-tool-btn');
        assert.equal(buttons.length, 6);
        assert.equal(buttons[0].getAttribute('title'), 'Negrito (Ctrl+B)');
        assert.equal(buttons[1].getAttribute('title'), 'Itálico (Ctrl+I)');
        assert.equal(buttons[3].getAttribute('title'), 'Código inline (Ctrl+E)');

        controller = toolbarMod.initMarkdownToolbar({ toolbarEl: toolbar, textareaEl: textarea });

        let inputCount = 0;
        textarea.addEventListener('input', () => {
            inputCount += 1;
        });

        // 1. Collapsed cursor: inserts placeholder and selects placeholder text
        textarea.value = 'Olá ';
        textarea.setSelectionRange(4, 4);
        buttons[0].click();

        assert.equal(textarea.value, 'Olá **texto em negrito**');
        assert.equal(textarea.selectionStart, 6);
        assert.equal(textarea.selectionEnd, 22);
        assert.equal(doc.activeElement, textarea);
        assert.equal(inputCount, 1);

        // 2. Selected text with surrounding spaces: spaces stay outside markers & toggle works
        textarea.value = 'Estude segurança hoje';
        textarea.setSelectionRange(6, 17); // " segurança "
        buttons[0].click();

        assert.equal(textarea.value, 'Estude **segurança** hoje');
        assert.equal(
            textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
            'segurança'
        );

        // Clicking Bold again unwraps outer markers cleanly
        buttons[0].click();
        assert.equal(textarea.value, 'Estude segurança hoje');
        assert.equal(
            textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
            'segurança'
        );
    });

    it('keeps *italic* distinct from **bold** and applies multi-line inline formatting per line', () => {
        const doc = dom.window.document;
        const textarea = doc.getElementById('commentTextArea');
        const toolbar = toolbarMod.createMarkdownToolbarElement({
            doc,
            controlsId: 'commentTextArea'
        });
        doc.getElementById('toolbarMount').appendChild(toolbar);
        controller = toolbarMod.initMarkdownToolbar({ toolbarEl: toolbar, textareaEl: textarea });

        // Applying Italic on already-Bold text yields ***word*** and clicking Italic again yields **word**
        textarea.value = '**forte**';
        textarea.setSelectionRange(2, 7);
        toolbar.querySelector('[data-md-action="italic"]').click();
        assert.equal(textarea.value, '***forte***');

        toolbar.querySelector('[data-md-action="italic"]').click();
        assert.equal(textarea.value, '**forte**');

        // Multi-line selection wraps and unwraps each non-empty line
        textarea.value = 'linha um\n\nlinha dois';
        textarea.setSelectionRange(0, textarea.value.length);
        toolbar.querySelector('[data-md-action="strikethrough"]').click();
        assert.equal(textarea.value, '~~linha um~~\n\n~~linha dois~~');

        toolbar.querySelector('[data-md-action="strikethrough"]').click();
        assert.equal(textarea.value, 'linha um\n\nlinha dois');
    });

    it('formats block quotes and bullet lists across multi-line selections and mid-paragraph carets', () => {
        const doc = dom.window.document;
        const textarea = doc.getElementById('commentTextArea');
        const toolbar = toolbarMod.createMarkdownToolbarElement({
            doc,
            controlsId: 'commentTextArea'
        });
        doc.getElementById('toolbarMount').appendChild(toolbar);
        controller = toolbarMod.initMarkdownToolbar({ toolbarEl: toolbar, textareaEl: textarea });

        const quoteBtn = toolbar.querySelector('[data-md-action="quote"]');
        const listBtn = toolbar.querySelector('[data-md-action="list"]');

        // Collapsed cursor at end of filled text inserts a newline before starting block prefix
        textarea.value = 'Veja isso:';
        textarea.setSelectionRange(10, 10);
        quoteBtn.click();
        assert.equal(textarea.value, 'Veja isso:\n> ');
        assert.equal(textarea.selectionStart, 13);

        // Multi-line list toggle
        textarea.value = 'item 1\nitem 2';
        textarea.setSelectionRange(0, textarea.value.length);
        listBtn.click();
        assert.equal(textarea.value, '- item 1\n- item 2');

        listBtn.click();
        assert.equal(textarea.value, 'item 1\nitem 2');
    });

    it('supports keyboard shortcuts, respects maxLength, and implements WAI-ARIA roving tabindex fallback', () => {
        const doc = dom.window.document;
        const textarea = doc.getElementById('commentTextArea');
        const toolbar = toolbarMod.createMarkdownToolbarElement({
            doc,
            controlsId: 'commentTextArea'
        });
        doc.getElementById('toolbarMount').appendChild(toolbar);
        controller = toolbarMod.initMarkdownToolbar({ toolbarEl: toolbar, textareaEl: textarea });

        // Shortcuts Ctrl+B, Ctrl+I, Ctrl+E
        textarea.value = 'code';
        textarea.setSelectionRange(0, 4);
        textarea.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'e', ctrlKey: true, cancelable: true })
        );
        assert.equal(textarea.value, '`code`');

        // Ignore Ctrl+Shift+B or Ctrl+Alt+B
        textarea.setSelectionRange(1, 5);
        textarea.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
                key: 'b',
                ctrlKey: true,
                shiftKey: true,
                cancelable: true
            })
        );
        assert.equal(textarea.value, '`code`');

        // maxLength guard prevents partial/broken wrapper truncation
        textarea.maxLength = 6;
        textarea.value = '12345';
        textarea.setSelectionRange(0, 5);
        const applied = toolbarMod.applyMarkdownAction(textarea, 'bold');
        assert.equal(applied, false);
        assert.equal(textarea.value, '12345');

        // Roving tabindex navigation (JSDOM lacks native focusGroup)
        const btns = Array.from(toolbar.querySelectorAll('button.comment-tool-btn'));
        assert.equal(btns[0].tabIndex, 0);
        assert.equal(btns[1].tabIndex, -1);

        btns[0].focus();
        toolbar.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
                key: 'ArrowRight',
                bubbles: true,
                cancelable: true
            })
        );
        assert.equal(doc.activeElement, btns[1]);
        assert.equal(btns[1].tabIndex, 0);
        assert.equal(btns[0].tabIndex, -1);

        toolbar.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
        );
        assert.equal(doc.activeElement, btns[btns.length - 1]);

        toolbar.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
                key: 'Home',
                bubbles: true,
                cancelable: true
            })
        );
        assert.equal(doc.activeElement, btns[0]);

        // Left arrow wraps to last button
        toolbar.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
                key: 'ArrowLeft',
                bubbles: true,
                cancelable: true
            })
        );
        assert.equal(doc.activeElement, btns[btns.length - 1]);

        // setDisabled toggles all toolbar buttons cleanly during async submit/save
        controller.setDisabled(true);
        assert.equal(
            btns.every((b) => b.disabled),
            true
        );
        controller.setDisabled(false);
        assert.equal(
            btns.every((b) => !b.disabled),
            true
        );
    });

    it('mounts inline comment editor toolbar cleanly and closes without error on Cancel or unchanged Save', async () => {
        cleanupDom();
        const editEnv = setupJsdom(
            `<!DOCTYPE html><html lang="pt-BR"><body>
                <div class="comments-list">
                    <article class="comment-item" data-comment-id="77" data-raw-content="Texto original">
                        <div class="comment-body">
                            <div class="comment-markdown"><p>Texto original</p></div>
                            <div class="comment-actions-slot">
                                <button type="button" class="comment-edit-btn">Editar</button>
                            </div>
                        </div>
                    </article>
                </div>
            </body></html>`,
            { url: 'http://localhost:3000/artigos/engenharia-de-software/stack-e-heap' }
        );
        dom = editEnv.dom;
        cleanupDom = editEnv.cleanup;

        const { initCommentActions } = await import('../../public/js/article/comment-actions.js');
        initCommentActions({
            categorySlug: 'engenharia-de-software',
            articleSlug: 'stack-e-heap'
        });

        const doc = dom.window.document;
        const editBtn = doc.querySelector('.comment-edit-btn');

        // 1. Open inline editor and click Cancelar
        editBtn.click();
        let editForm = doc.querySelector('.comment-edit-form');
        assert.ok(editForm);
        assert.equal(editForm.querySelectorAll('.comment-toolbar .comment-tool-btn').length, 7);

        editForm.querySelector('.comment-edit-cancel-btn').click();
        assert.equal(doc.querySelector('.comment-edit-form'), null);
        assert.equal(doc.querySelector('.comment-markdown').classList.contains('hidden'), false);
        assert.equal(
            doc.querySelector('.comment-actions-slot').classList.contains('hidden'),
            false
        );

        // 2. Re-open inline editor and submit unchanged text via Salvar
        editBtn.click();
        editForm = doc.querySelector('.comment-edit-form');
        assert.ok(editForm);

        editForm.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
        assert.equal(doc.querySelector('.comment-edit-form'), null);
        assert.equal(doc.querySelector('.comment-markdown').classList.contains('hidden'), false);
    });
});
