/**
 * @fileoverview Reader account settings entrypoint (`/conta/informacoes`).
 * Coordinates modular sub-controllers for avatar management, profile & email
 * updates, password changes, and the LGPD Danger Zone deletion modal.
 */

import { initPasswordVisibilityToggles } from './ui/password-toggle.js';
import { initAvatarManager } from './account/avatar-manager.js';
import { initProfileForm } from './account/profile-form.js';
import { initPasswordForm } from './account/password-form.js';
import { initDeleteAccountModal } from './account/delete-modal.js';

document.addEventListener('DOMContentLoaded', () => {
    initPasswordVisibilityToggles(document);
    initAvatarManager();
    initProfileForm();
    initPasswordForm();
    initDeleteAccountModal();
});
