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
 * Renders either an explicit-dimension avatar `<img>` or a decorative initial-letter
 * fallback inside `container` without using `innerHTML`.
 *
 * @param {HTMLElement | null} container - Target avatar wrapper element.
 * @param {{
 *   src: string | null,
 *   alt: string,
 *   imgClass: string,
 *   size: number,
 *   fallbackClass: string,
 *   initialLetter: string
 * }} options
 */
export function renderAvatarElement(
    container,
    { src, alt, imgClass, size, fallbackClass, initialLetter }
) {
    if (!container) return;

    const doc = container.ownerDocument || document;
    if (src) {
        const img = doc.createElement('img');
        img.src = src;
        img.alt = alt;
        img.className = imgClass;
        img.width = size;
        img.height = size;
        img.decoding = 'async';
        container.replaceChildren(img);
        return;
    }

    const fallback = doc.createElement('div');
    fallback.className = fallbackClass;
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = initialLetter;
    container.replaceChildren(fallback);
}

/**
 * Updates both the account page avatar preview and the global header profile
 * button avatar immediately without requiring a full page reload (zero `innerHTML`).
 *
 * @param {string | null} nextUrl - New avatar URL or null for initial-letter fallback.
 * @param {string} initialLetter - Single uppercase initial letter.
 */
export function syncAvatarPreviewEverywhere(nextUrl, initialLetter) {
    renderAvatarElement(document.getElementById('accountAvatarPreview'), {
        src: nextUrl,
        alt: 'Foto de perfil atual',
        imgClass: 'account-avatar-img',
        size: 104,
        fallbackClass: 'account-avatar-fallback',
        initialLetter
    });

    renderAvatarElement(document.getElementById('profileToggleBtn'), {
        src: nextUrl,
        alt: 'Foto de perfil',
        imgClass: 'profile-avatar',
        size: 42,
        fallbackClass: 'profile-avatar-fallback',
        initialLetter
    });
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
