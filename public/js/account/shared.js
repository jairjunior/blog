/**
 * @fileoverview Shared DOM feedback & avatar preview synchronization helpers
 * for the `/conta/informacoes` reader account settings modules.
 */

/**
 * Displays a styled inline feedback message on an account section banner.
 *
 * @param {HTMLElement | null} el - Feedback paragraph element.
 * @param {'success' | 'error' | 'warning' | ''} state - Visual status class.
 * @param {string} message - PT-BR message text.
 */
export function setAccountFeedback(el, state, message) {
    if (!el) return;
    el.classList.remove('is-success', 'is-error', 'is-warning');
    el.textContent = message || '';
    if (state && message) {
        el.classList.add(`is-${state}`);
        el.setAttribute('role', state === 'error' ? 'alert' : 'status');
    }
}

/**
 * Updates both the account page avatar preview and the global header profile
 * button avatar immediately without requiring a full page reload (zero `innerHTML`).
 *
 * @param {string | null} nextUrl - New avatar URL or null for initial-letter fallback.
 * @param {string} initialLetter - Single uppercase initial letter.
 */
export function syncAvatarPreviewEverywhere(nextUrl, initialLetter) {
    const previewContainer = document.getElementById('accountAvatarPreview');
    if (previewContainer) {
        previewContainer.textContent = '';
        if (nextUrl) {
            const img = document.createElement('img');
            img.src = nextUrl;
            img.alt = 'Foto de perfil atual';
            img.className = 'account-avatar-img';
            previewContainer.appendChild(img);
        } else {
            const fallback = document.createElement('div');
            fallback.className = 'account-avatar-fallback';
            fallback.setAttribute('aria-hidden', 'true');
            fallback.textContent = initialLetter;
            previewContainer.appendChild(fallback);
        }
    }

    const headerBtn = document.getElementById('profileToggleBtn');
    if (headerBtn) {
        headerBtn.textContent = '';
        if (nextUrl) {
            const img = document.createElement('img');
            img.src = nextUrl;
            img.alt = 'Foto de perfil';
            img.className = 'profile-avatar';
            headerBtn.appendChild(img);
        } else {
            const fallback = document.createElement('div');
            fallback.className = 'profile-avatar-fallback';
            fallback.setAttribute('aria-hidden', 'true');
            fallback.textContent = initialLetter;
            headerBtn.appendChild(fallback);
        }
    }
}

/**
 * Updates the cached initial-letter avatar fallback after the user edits their
 * first name, keeping both `#accountAvatarPreview` and the global header button
 * consistent when no custom/preset avatar image is active.
 *
 * @param {string} firstName - Trimmed updated first name.
 */
export function syncAvatarInitialFromName(firstName) {
    const nextInitial = firstName ? firstName.charAt(0).toUpperCase() : 'U';
    const previewContainer = document.getElementById('accountAvatarPreview');

    if (previewContainer) {
        previewContainer.dataset.initial = nextInitial;
        if (!previewContainer.dataset.currentUrl) {
            syncAvatarPreviewEverywhere(null, nextInitial);
        }
    }
}
