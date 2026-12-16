/**
 * @fileoverview 6-level password strength evaluator and accessible DOM meter.
 *
 * Evaluates candidate passwords against the exact backend complexity policy
 * (`PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_BYTES = 72`, 4 character classes,
 * no ASCII control characters) plus a Level-6 bonus for long (> 12 chars),
 * well-varied passwords. Updates segmented meter tracks (`role="meter"`),
 * semantic color tones (`danger` / `warning` / `success`), and concise dynamic
 * PT-BR guidance without relying on `innerHTML` (CWE-79).
 */

import {
    PASSWORD_MIN_LENGTH,
    PASSWORD_MAX_BYTES,
    hasControlChars,
    getUtf8ByteLength
} from '../core/validators.js';

const EXTRA_STRONG_MIN_LENGTH = 13;
const EXTRA_STRONG_MIN_UNIQUE_CHARS = 8;
const EXTRA_STRONG_MIN_VARIED_CLASSES = 3;

const LEVEL_META = Object.freeze({
    0: Object.freeze({ tone: 'none', label: '' }),
    1: Object.freeze({ tone: 'danger', label: 'Muito fraca' }),
    2: Object.freeze({ tone: 'danger', label: 'Fraca' }),
    3: Object.freeze({ tone: 'warning', label: 'Regular' }),
    4: Object.freeze({ tone: 'warning', label: 'Quase lá' }),
    5: Object.freeze({ tone: 'success', label: 'Forte' }),
    6: Object.freeze({ tone: 'success', label: 'Muito forte' })
});

/**
 * Joins a list of missing requirement labels into natural Portuguese prose
 * (e.g., `["maiúscula", "número", "símbolo"]` -> `"maiúscula, número e símbolo"`).
 *
 * @param {string[]} items - Non-empty list of missing criteria descriptions.
 * @returns {string} Human-readable PT-BR list.
 */
function formatPtBrList(items) {
    if (items.length <= 1) return items[0] || '';
    if (items.length === 2) return `${items[0]} e ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/**
 * Counts how many of the 4 character classes appear at least twice in `password`,
 * preventing trivially padded passwords (e.g. `Aaaaaaaaaaaa1!`) from reaching Level 6.
 *
 * @param {string} password - Raw password string.
 * @returns {number} Number of character classes (0–4) with >= 2 occurrences.
 */
function countVariedCharacterClasses(password) {
    const classCounts = [
        (password.match(/[a-z]/g) || []).length,
        (password.match(/[A-Z]/g) || []).length,
        (password.match(/\d/g) || []).length,
        (password.match(/[^A-Za-z0-9\s]/g) || []).length
    ];
    return classCounts.filter((count) => count >= 2).length;
}

/**
 * Evaluates a password into a 6-level strength score aligned with backend rules:
 * - Level 0: empty input
 * - Level 1–2 (`danger`): fails minimum criteria (0–2 of 5 met, or invalid/oversized)
 * - Level 3–4 (`warning`): missing 2 or 1 minimum criteria respectively
 * - Level 5 (`success`): all 5 minimum criteria met (password accepted)
 * - Level 6 (`success`): Level 5 + length > 12 + strong character variety
 *
 * @param {unknown} rawPassword - Raw value from a password input.
 * @returns {{
 *   level: number,
 *   tone: 'none' | 'danger' | 'warning' | 'success',
 *   label: string,
 *   hint: string,
 *   isValid: boolean,
 *   criteria: object
 * }}
 */
export function evaluatePasswordStrength(rawPassword) {
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    if (password.length === 0) {
        return {
            level: 0,
            tone: 'none',
            label: '',
            hint: '',
            isValid: false,
            criteria: {
                minLength: false,
                hasLower: false,
                hasUpper: false,
                hasDigit: false,
                hasSymbol: false,
                withinMaxBytes: true,
                noControlChars: true,
                isExtraLong: false,
                hasRichVariety: false
            }
        };
    }

    const minLength = password.length >= PASSWORD_MIN_LENGTH;
    const hasLower = /[a-z]/.test(password);
    const hasUpper = /[A-Z]/.test(password);
    const hasDigit = /\d/.test(password);
    const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
    const withinMaxBytes = getUtf8ByteLength(password) <= PASSWORD_MAX_BYTES;
    const noControlChars = !hasControlChars(password);

    const uniqueChars = new Set(password).size;
    const isExtraLong = password.length >= EXTRA_STRONG_MIN_LENGTH;
    const hasRichVariety =
        uniqueChars >= EXTRA_STRONG_MIN_UNIQUE_CHARS &&
        countVariedCharacterClasses(password) >= EXTRA_STRONG_MIN_VARIED_CLASSES;

    const criteria = {
        minLength,
        hasLower,
        hasUpper,
        hasDigit,
        hasSymbol,
        withinMaxBytes,
        noControlChars,
        isExtraLong,
        hasRichVariety
    };

    if (!noControlChars) {
        return {
            level: 1,
            tone: LEVEL_META[1].tone,
            label: LEVEL_META[1].label,
            hint: 'Remova caracteres de controle inválidos.',
            isValid: false,
            criteria
        };
    }

    if (!withinMaxBytes) {
        return {
            level: 1,
            tone: LEVEL_META[1].tone,
            label: LEVEL_META[1].label,
            hint: `Excede o limite máximo de ${PASSWORD_MAX_BYTES} bytes.`,
            isValid: false,
            criteria
        };
    }

    const missing = [];
    if (!minLength) missing.push(`${PASSWORD_MIN_LENGTH}+ caracteres`);
    if (!hasUpper) missing.push('maiúscula');
    if (!hasLower) missing.push('minúscula');
    if (!hasDigit) missing.push('número');
    if (!hasSymbol) missing.push('símbolo');

    const metCount = 5 - missing.length;

    let level;
    if (metCount <= 1) {
        level = 1;
    } else if (metCount < 5) {
        level = metCount;
    } else if (isExtraLong && hasRichVariety) {
        level = 6;
    } else {
        level = 5;
    }

    const meta = LEVEL_META[level];
    let hint;
    if (level < 5) {
        hint = `Falta: ${formatPtBrList(missing)}.`;
    } else if (level === 5) {
        hint = 'Critérios mínimos atendidos.';
    } else {
        hint = 'Excelente variação e tamanho!';
    }

    return {
        level,
        tone: meta.tone,
        label: meta.label,
        hint,
        isValid: level >= 5,
        criteria
    };
}

/**
 * Updates a single `.password-strength` DOM widget to reflect the evaluated result.
 *
 * @param {HTMLElement} meterEl - Container element with `[data-password-strength-for]`.
 * @param {ReturnType<typeof evaluatePasswordStrength>} result - Evaluated strength payload.
 */
function renderStrengthMeter(meterEl, result) {
    const trackEl = meterEl.querySelector('.password-strength-track');
    const segments = meterEl.querySelectorAll('.password-strength-segment');
    const labelEl = meterEl.querySelector('.password-strength-label');
    const hintEl = meterEl.querySelector('.password-strength-hint');

    const isVisible = result.level > 0;
    meterEl.classList.toggle('hidden', !isVisible);
    meterEl.setAttribute('aria-hidden', isVisible ? 'false' : 'true');
    meterEl.dataset.level = String(result.level);
    meterEl.dataset.tone = result.tone;

    if (trackEl) {
        trackEl.setAttribute('aria-valuenow', String(result.level));
        trackEl.setAttribute(
            'aria-valuetext',
            isVisible ? `Nível ${result.level} de 6: ${result.label}` : ''
        );
    }

    segments.forEach((segment, index) => {
        segment.dataset.filled = index < result.level ? 'true' : 'false';
    });

    if (labelEl) {
        labelEl.textContent = result.label;
    }
    if (hintEl) {
        hintEl.textContent = result.hint;
    }
}

/**
 * Initializes all password strength meters within `root` (matching
 * `[data-password-strength-for="<inputId>"]`), binding live `input` updates and
 * clean collapse on parent `<form>` `reset`.
 *
 * @param {Document | HTMLElement} [root=document] - Scope containing password forms.
 */
export function initPasswordStrengthMeters(root = document) {
    const meters = root.querySelectorAll('[data-password-strength-for]');

    meters.forEach((meterEl) => {
        if (meterEl.dataset.strengthBound === 'true') return;

        const targetId = meterEl.dataset.passwordStrengthFor;
        if (!targetId) return;

        const input = document.getElementById(targetId);
        if (!input) return;

        meterEl.dataset.strengthBound = 'true';

        const sync = () => {
            renderStrengthMeter(meterEl, evaluatePasswordStrength(input.value));
        };

        input.addEventListener('input', sync);

        const parentForm = input.closest('form');
        if (parentForm) {
            parentForm.addEventListener('reset', () => {
                renderStrengthMeter(meterEl, evaluatePasswordStrength(''));
            });
        }

        // Sync initial value (e.g., browser autofill or back-forward cache)
        sync();
    });
}

/**
 * Updates a single confirmation-match indicator and its input border state.
 * Hidden when the confirmation field is empty to avoid premature errors.
 *
 * @param {HTMLInputElement} primaryInput - First password field.
 * @param {HTMLInputElement} confirmInput - Confirmation password field.
 * @param {HTMLElement} feedbackEl - Match feedback `<p>` element.
 */
function renderMatchIndicator(primaryInput, confirmInput, feedbackEl) {
    const confirmValue = confirmInput.value;

    if (confirmValue.length === 0) {
        feedbackEl.textContent = '';
        feedbackEl.classList.add('hidden');
        feedbackEl.setAttribute('aria-hidden', 'true');
        feedbackEl.dataset.state = 'empty';
        confirmInput.classList.remove('is-match-valid', 'is-match-invalid');
        return;
    }

    const isMatch = confirmValue === primaryInput.value;
    feedbackEl.classList.remove('hidden');
    feedbackEl.setAttribute('aria-hidden', 'false');
    feedbackEl.dataset.state = isMatch ? 'valid' : 'invalid';
    feedbackEl.textContent = isMatch ? 'As senhas coincidem.' : 'As senhas não coincidem.';

    confirmInput.classList.toggle('is-match-valid', isMatch);
    confirmInput.classList.toggle('is-match-invalid', !isMatch);
}

/**
 * Initializes live password confirmation match indicators within `root`
 * (`[data-password-match-for][data-password-match-target]`), updating on edits
 * to either password field and collapsing cleanly on `form.reset()`.
 *
 * @param {Document | HTMLElement} [root=document] - Scope containing password forms.
 */
export function initPasswordMatchIndicators(root = document) {
    const indicators = root.querySelectorAll('[data-password-match-for]');

    indicators.forEach((feedbackEl) => {
        if (feedbackEl.dataset.matchBound === 'true') return;

        const confirmId = feedbackEl.dataset.passwordMatchFor;
        const primaryId = feedbackEl.dataset.passwordMatchTarget;
        if (!confirmId || !primaryId) return;

        const confirmInput = document.getElementById(confirmId);
        const primaryInput = document.getElementById(primaryId);
        if (!confirmInput || !primaryInput) return;

        feedbackEl.dataset.matchBound = 'true';

        const sync = () => {
            renderMatchIndicator(primaryInput, confirmInput, feedbackEl);
        };

        primaryInput.addEventListener('input', sync);
        confirmInput.addEventListener('input', sync);

        const parentForm = confirmInput.closest('form');
        if (parentForm) {
            parentForm.addEventListener('reset', () => {
                feedbackEl.textContent = '';
                feedbackEl.classList.add('hidden');
                feedbackEl.setAttribute('aria-hidden', 'true');
                feedbackEl.dataset.state = 'empty';
                confirmInput.classList.remove('is-match-valid', 'is-match-invalid');
            });
        }

        sync();
    });
}

/**
 * Prompts Chromium-based password managers to save/update credentials immediately
 * after an AJAX password change or reset via the standard Credential Management
 * API (progressive enhancement; no-op in unsupported browsers).
 *
 * @param {string} username - Account email / username identifier.
 * @param {string} password - Newly confirmed password.
 * @returns {Promise<void>}
 */
export async function storePasswordCredential(username, password) {
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    if (!cleanUsername || typeof password !== 'string' || !password) return;

    if (
        typeof window !== 'undefined' &&
        typeof window.PasswordCredential === 'function' &&
        typeof navigator !== 'undefined' &&
        navigator.credentials &&
        typeof navigator.credentials.store === 'function'
    ) {
        try {
            const credential = new window.PasswordCredential({
                id: cleanUsername,
                password
            });
            await navigator.credentials.store(credential);
        } catch {
            // Non-critical browser enhancement; never disrupt form completion
        }
    }
}
