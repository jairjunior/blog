/**
 * @fileoverview Avatar management controller for `/conta/informacoes`.
 * Handles CSP-safe local FileReader preview + multipart upload (`POST /api/account/avatar`),
 * built-in preset selection with verified-only lock preservation (`PUT /api/account/avatar/preset`),
 * and avatar removal returning to the initial-letter circle (`DELETE /api/account/avatar`).
 */

import { putJson, postFormData, deleteJson, getFriendlyErrorMessage } from '../core/http.js';
import { setButtonLoading, restoreButton } from '../ui/feedback.js';
import { setAccountFeedback, syncAvatarPreviewEverywhere, renderAvatarElement } from './shared.js';

const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Initializes avatar upload, preset gallery, and removal controls.
 */
export function initAvatarManager() {
    const previewEl = document.getElementById('accountAvatarPreview');
    const fileInput = document.getElementById('avatarFileInput');
    const saveUploadBtn = document.getElementById('avatarSaveUploadBtn');
    const cancelUploadBtn = document.getElementById('avatarCancelUploadBtn');
    const removeBtn = document.getElementById('avatarRemoveBtn');
    const presetsGrid = document.getElementById('avatarPresetsGrid');
    const feedbackEl = document.getElementById('avatarFeedback');

    if (!previewEl || !fileInput) return;

    const getInitialLetter = () => previewEl.dataset.initial || 'U';
    let currentCommittedUrl = previewEl.dataset.currentUrl || null;
    let stagedFile = null;
    let isBusy = false;

    const presetButtons = presetsGrid
        ? Array.from(presetsGrid.querySelectorAll('.avatar-preset-btn'))
        : [];

    const setPresetSelection = (activeFilename) => {
        presetButtons.forEach((btn) => {
            const isMatch =
                Boolean(activeFilename) && btn.dataset.presetFilename === activeFilename;
            btn.classList.toggle('is-selected', isMatch);
            btn.setAttribute('aria-pressed', String(isMatch));
        });
    };

    const setBusyState = (busy) => {
        isBusy = busy;
        fileInput.disabled = busy;
        if (saveUploadBtn) saveUploadBtn.disabled = busy;
        if (cancelUploadBtn) cancelUploadBtn.disabled = busy;
        if (removeBtn) removeBtn.disabled = busy;
        presetButtons.forEach((btn) => {
            btn.disabled = busy || btn.dataset.locked === 'true';
        });
    };

    const commitAvatarChange = ({ avatarUrl, activePreset, feedbackMessage }) => {
        currentCommittedUrl = avatarUrl || null;
        previewEl.dataset.currentUrl = currentCommittedUrl || '';
        stagedFile = null;
        fileInput.value = '';
        saveUploadBtn?.classList.add('hidden');
        cancelUploadBtn?.classList.add('hidden');
        removeBtn?.classList.toggle('hidden', !currentCommittedUrl);
        setPresetSelection(activePreset);
        syncAvatarPreviewEverywhere(currentCommittedUrl, getInitialLetter());
        setAccountFeedback(feedbackEl, 'success', feedbackMessage);
    };

    const resetStagedUpload = () => {
        stagedFile = null;
        fileInput.value = '';
        saveUploadBtn?.classList.add('hidden');
        cancelUploadBtn?.classList.add('hidden');
        syncAvatarPreviewEverywhere(currentCommittedUrl, getInitialLetter());
    };

    fileInput.addEventListener('change', () => {
        setAccountFeedback(feedbackEl, '', '');
        const file = fileInput.files?.[0];
        if (!file) {
            resetStagedUpload();
            return;
        }

        if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
            fileInput.value = '';
            setAccountFeedback(
                feedbackEl,
                'error',
                'Envie apenas imagens nos formatos JPEG, PNG ou WebP.'
            );
            return;
        }

        if (file.size > AVATAR_MAX_BYTES) {
            fileInput.value = '';
            setAccountFeedback(
                feedbackEl,
                'error',
                'A imagem selecionada excede o limite máximo de 2 MB.'
            );
            return;
        }

        stagedFile = file;
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                renderAvatarElement(previewEl, {
                    src: reader.result,
                    alt: 'Pré-visualização da nova foto de perfil',
                    imgClass: 'account-avatar-img',
                    size: 104,
                    fallbackClass: 'account-avatar-fallback',
                    initialLetter: getInitialLetter()
                });
            }
        };
        reader.readAsDataURL(file);

        saveUploadBtn?.classList.remove('hidden');
        cancelUploadBtn?.classList.remove('hidden');
    });

    cancelUploadBtn?.addEventListener('click', () => {
        if (isBusy) return;
        setAccountFeedback(feedbackEl, '', '');
        resetStagedUpload();
    });

    saveUploadBtn?.addEventListener('click', async () => {
        if (isBusy || !stagedFile) return;

        setAccountFeedback(feedbackEl, '', '');
        const originalHtml = setButtonLoading(saveUploadBtn, 'Salvando...');
        setBusyState(true);

        try {
            const formData = new FormData();
            formData.append('avatar', stagedFile);

            const { ok, data } = await postFormData('/api/account/avatar', formData);
            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível salvar a foto de perfil.'
                );
                return;
            }

            commitAvatarChange({
                avatarUrl: data.avatarUrl || null,
                activePreset: null,
                feedbackMessage: data.messagePt || 'Foto de perfil atualizada com sucesso!'
            });
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao enviar sua foto.')
            );
        } finally {
            setBusyState(false);
            restoreButton(saveUploadBtn, originalHtml);
        }
    });

    presetsGrid?.addEventListener('click', async (event) => {
        const btn = event.target.closest('.avatar-preset-btn');
        if (!btn || isBusy || btn.disabled || btn.dataset.locked === 'true') return;

        const presetFilename = btn.dataset.presetFilename;
        if (!presetFilename) return;

        setAccountFeedback(feedbackEl, '', '');
        setBusyState(true);

        try {
            const { ok, data } = await putJson('/api/account/avatar/preset', { presetFilename });
            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível aplicar o avatar selecionado.'
                );
                return;
            }

            commitAvatarChange({
                avatarUrl: data.avatarUrl || null,
                activePreset: presetFilename,
                feedbackMessage: data.messagePt || 'Avatar pré-definido aplicado com sucesso!'
            });
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao selecionar o avatar.')
            );
        } finally {
            setBusyState(false);
        }
    });

    removeBtn?.addEventListener('click', async () => {
        if (isBusy) return;

        setAccountFeedback(feedbackEl, '', '');
        const originalHtml = setButtonLoading(removeBtn, 'Removendo...');
        setBusyState(true);

        try {
            const { ok, data } = await deleteJson('/api/account/avatar');
            if (!ok) {
                setAccountFeedback(
                    feedbackEl,
                    'error',
                    data.messagePt || 'Não foi possível remover sua foto.'
                );
                return;
            }

            commitAvatarChange({
                avatarUrl: null,
                activePreset: null,
                feedbackMessage: data.messagePt || 'Foto de perfil removida com sucesso.'
            });
        } catch (error) {
            setAccountFeedback(
                feedbackEl,
                'error',
                getFriendlyErrorMessage(error, 'Erro de conexão ao remover a foto.')
            );
        } finally {
            setBusyState(false);
            restoreButton(removeBtn, originalHtml);
        }
    });
}
