/**
 * @fileoverview Inline comment editing and accessible comment deletion modal
 * controller for article discussion threads.
 */

import { patchJson, deleteJson, getFriendlyErrorMessage } from '../core/http.js';
import { ARTICLE_EVENTS, matchesArticleSlugs } from '../core/article-events.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { createModalController } from '../ui/modal.js';
import { initEmojiPicker, createEmojiIconSvg } from './emoji-picker.js';
import { createMarkdownToolbarElement, initMarkdownToolbar } from './markdown-toolbar.js';

/**
 * Initializes event delegation for editing and deleting comments on the page,
 * including the accessible delete confirmation modal (`#deleteCommentModal`)
 * and SSR-consistent reload when a comment on the open article is deleted from
 * the account activity drawer.
 *
 * @param {object} [options] - Optional article routing context and reload hook.
 * @param {string} [options.categorySlug] - Active article category slug.
 * @param {string} [options.articleSlug] - Active article slug.
 * @param {() => void} [options.reloadPage] - Reload callback (defaults to `window.location.reload`).
 */
export function initCommentActions({
    categorySlug = '',
    articleSlug = '',
    reloadPage = () => window.location.reload()
} = {}) {
    document.addEventListener(ARTICLE_EVENTS.COMMENT_DELETED, (event) => {
        if (!matchesArticleSlugs(event.detail, categorySlug, articleSlug)) return;
        reloadPage();
    });

    const commentsList = document.querySelector('.comments-list');
    const deleteCommentModal = document.getElementById('deleteCommentModal');
    const deleteCommentCloseBtn = document.getElementById('deleteCommentCloseBtn');
    const deleteCommentCancelBtn = document.getElementById('deleteCommentCancelBtn');
    const deleteCommentConfirmBtn = document.getElementById('deleteCommentConfirmBtn');
    const deleteCommentFeedback = document.getElementById('deleteCommentFeedback');

    let pendingDeleteCommentId = null;
    let isDeletingComment = false;
    let activeEditCleanup = null;

    const deleteModalController = deleteCommentModal
        ? createModalController({
              modalEl: deleteCommentModal,
              openClass: 'is-open',
              // Focus Cancel first to prevent accidental deletions on Enter/Space
              initialFocusEl: deleteCommentCancelBtn,
              focusDelayMs: 40,
              canClose: () => !isDeletingComment,
              onClose: () => {
                  pendingDeleteCommentId = null;
                  if (deleteCommentFeedback) deleteCommentFeedback.textContent = '';
              }
          })
        : null;

    if (deleteCommentCloseBtn && deleteModalController) {
        deleteCommentCloseBtn.addEventListener('click', () => {
            if (!isDeletingComment) {
                deleteModalController.close({ restoreFocus: true });
            }
        });
    }

    if (deleteCommentCancelBtn && deleteModalController) {
        deleteCommentCancelBtn.addEventListener('click', () => {
            if (!isDeletingComment) {
                deleteModalController.close({ restoreFocus: true });
            }
        });
    }

    if (deleteCommentConfirmBtn && deleteModalController) {
        deleteCommentConfirmBtn.addEventListener('click', async () => {
            if (isDeletingComment || !pendingDeleteCommentId) return;

            if (deleteCommentFeedback) deleteCommentFeedback.textContent = '';

            const originalBtnHtml = setButtonLoading(deleteCommentConfirmBtn, 'Excluindo...');
            isDeletingComment = true;
            if (deleteCommentCancelBtn) deleteCommentCancelBtn.disabled = true;
            if (deleteCommentCloseBtn) deleteCommentCloseBtn.disabled = true;
            let deleteSucceeded = false;

            try {
                const { ok, data } = await deleteJson(`/api/comments/${pendingDeleteCommentId}`);
                if (ok) {
                    deleteSucceeded = true;
                    location.reload();
                } else if (deleteCommentFeedback) {
                    deleteCommentFeedback.textContent = `⚠️ ${data.messagePt || 'Não foi possível excluir o comentário.'}`;
                }
            } catch (error) {
                console.error('Error deleting comment:', error);
                if (deleteCommentFeedback) {
                    deleteCommentFeedback.textContent = `⚠️ ${getFriendlyErrorMessage(
                        error,
                        'Erro de conexão ao excluir o comentário. Tente novamente.'
                    )}`;
                }
            } finally {
                isDeletingComment = false;
                if (!deleteSucceeded) {
                    restoreButton(deleteCommentConfirmBtn, originalBtnHtml);
                    if (deleteCommentCancelBtn) deleteCommentCancelBtn.disabled = false;
                    if (deleteCommentCloseBtn) deleteCommentCloseBtn.disabled = false;
                }
            }
        });
    }

    /**
     * Opens an inline Markdown edit form inside a comment card, restoring the
     * original view cleanly on cancel or Escape.
     *
     * @param {HTMLElement} commentItem - The `.comment-item` article element.
     * @param {HTMLButtonElement} triggerBtn - The edit button that opened the editor.
     */
    const openInlineCommentEditor = (commentItem, triggerBtn) => {
        if (typeof activeEditCleanup === 'function') {
            activeEditCleanup(false);
        }

        const commentId = commentItem.dataset.commentId;
        const rawContent = commentItem.dataset.rawContent || '';
        const commentBody = commentItem.querySelector('.comment-body');
        const renderedContent = commentItem.querySelector('.comment-markdown');
        const actionsSlot = commentItem.querySelector('.comment-actions-slot');

        if (!commentId || !commentBody || !renderedContent) return;

        const editForm = document.createElement('form');
        editForm.className = 'comment-edit-form';
        editForm.noValidate = true;

        const textarea = document.createElement('textarea');
        textarea.id = `commentEditTextArea-${commentId}`;
        textarea.className = 'comment-edit-textarea';
        textarea.rows = 4;
        textarea.maxLength = 2000;
        textarea.required = true;
        textarea.value = rawContent;
        textarea.setAttribute('aria-label', 'Editar texto do comentário');

        const footer = document.createElement('div');
        footer.className = 'comment-edit-footer';

        const toolsDiv = document.createElement('div');
        toolsDiv.className = 'comment-edit-tools';

        const editEmojiWrapper = document.createElement('div');
        editEmojiWrapper.className = 'emoji-picker-wrapper';
        editEmojiWrapper.setAttribute('role', 'group');
        editEmojiWrapper.setAttribute('aria-label', 'Emoji');

        const editEmojiBtn = document.createElement('button');
        editEmojiBtn.type = 'button';
        editEmojiBtn.className = 'comment-tool-btn';
        editEmojiBtn.setAttribute('aria-label', 'Inserir emoji');
        editEmojiBtn.setAttribute('title', 'Inserir emoji');
        editEmojiBtn.setAttribute('aria-expanded', 'false');
        const editPopoverId = `editEmojiPopover-${commentId}`;
        editEmojiBtn.setAttribute('aria-controls', editPopoverId);
        editEmojiBtn.setAttribute('popovertarget', editPopoverId);
        editEmojiBtn.appendChild(createEmojiIconSvg());

        const editEmojiPopover = document.createElement('div');
        editEmojiPopover.id = editPopoverId;
        editEmojiPopover.className = 'emoji-popover';
        editEmojiPopover.setAttribute('popover', 'auto');
        editEmojiPopover.setAttribute('aria-label', 'Selecionar emoji');

        editEmojiWrapper.append(editEmojiBtn, editEmojiPopover);

        const editToolbar = createMarkdownToolbarElement({
            doc: document,
            controlsId: textarea.id,
            trailingGroupEl: editEmojiWrapper
        });

        const feedbackEl = document.createElement('p');
        feedbackEl.className = 'comment-edit-feedback';
        feedbackEl.setAttribute('role', 'alert');

        toolsDiv.appendChild(editToolbar);

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'comment-edit-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'comment-edit-cancel-btn';
        cancelBtn.textContent = 'Cancelar';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'comment-edit-save-btn';
        saveBtn.textContent = 'Salvar';

        actionsDiv.append(cancelBtn, saveBtn);
        footer.append(toolsDiv, actionsDiv);
        editForm.append(textarea, footer, feedbackEl);

        const editToolbarController = initMarkdownToolbar({
            toolbarEl: editToolbar,
            textareaEl: textarea
        });

        const destroyEditEmojiPicker = initEmojiPicker({
            buttonEl: editEmojiBtn,
            popoverEl: editEmojiPopover,
            textareaEl: textarea
        });

        renderedContent.classList.add('hidden');
        if (actionsSlot) actionsSlot.classList.add('hidden');
        commentBody.appendChild(editForm);

        let isSavingEdit = false;

        const closeEditor = (restoreFocus = true) => {
            editToolbarController.destroy();
            destroyEditEmojiPicker();
            editForm.remove();
            renderedContent.classList.remove('hidden');
            if (actionsSlot) actionsSlot.classList.remove('hidden');
            activeEditCleanup = null;
            if (restoreFocus && triggerBtn) {
                triggerBtn.focus();
            }
        };

        activeEditCleanup = closeEditor;

        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);

        textarea.addEventListener('input', () => {
            textarea.setCustomValidity('');
            feedbackEl.textContent = '';
        });

        textarea.addEventListener('keydown', (event) => {
            const isEmojiOpen =
                typeof editEmojiPopover.matches === 'function' &&
                editEmojiPopover.hasAttribute('popover') &&
                'showPopover' in HTMLElement.prototype
                    ? editEmojiPopover.matches(':popover-open')
                    : !editEmojiPopover.classList.contains('hidden');

            if (event.key === 'Escape' && !isSavingEdit && !isEmojiOpen) {
                event.preventDefault();
                closeEditor(true);
            }
        });

        cancelBtn.addEventListener('click', () => {
            if (!isSavingEdit) {
                closeEditor(true);
            }
        });

        editForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSavingEdit) return;

            const updatedContent = textarea.value.trim();
            if (!updatedContent) {
                textarea.setCustomValidity('O comentário não pode ficar vazio.');
                textarea.reportValidity();
                return;
            }

            if (updatedContent === rawContent.trim()) {
                closeEditor(true);
                return;
            }

            feedbackEl.textContent = '';
            const originalSaveHtml = setButtonLoading(saveBtn, 'Salvando...');
            isSavingEdit = true;
            cancelBtn.disabled = true;
            editToolbarController.setDisabled(true);
            textarea.disabled = true;
            let saveSucceeded = false;

            try {
                const { ok, data } = await patchJson(`/api/comments/${commentId}`, {
                    commentContent: updatedContent
                });

                if (ok) {
                    saveSucceeded = true;
                    location.reload();
                } else {
                    feedbackEl.textContent = `⚠️ ${data.messagePt || 'Não foi possível atualizar o comentário.'}`;
                }
            } catch (error) {
                console.error('Error updating comment:', error);
                feedbackEl.textContent = `⚠️ ${getFriendlyErrorMessage(
                    error,
                    'Erro de conexão ao salvar o comentário. Tente novamente.'
                )}`;
            } finally {
                isSavingEdit = false;
                if (!saveSucceeded) {
                    restoreButton(saveBtn, originalSaveHtml);
                    cancelBtn.disabled = false;
                    editToolbarController.setDisabled(false);
                    textarea.disabled = false;
                }
            }
        });
    };

    if (commentsList) {
        commentsList.addEventListener('click', (event) => {
            const editBtn = event.target.closest('.comment-edit-btn');
            if (editBtn) {
                const commentItem = editBtn.closest('.comment-item');
                if (commentItem) {
                    openInlineCommentEditor(commentItem, editBtn);
                }
                return;
            }

            const deleteBtn = event.target.closest('.comment-delete-btn');
            if (deleteBtn && deleteModalController) {
                const commentItem = deleteBtn.closest('.comment-item');
                if (commentItem?.dataset.commentId) {
                    pendingDeleteCommentId = commentItem.dataset.commentId;
                    deleteModalController.open(deleteBtn);
                }
            }
        });
    }
}
