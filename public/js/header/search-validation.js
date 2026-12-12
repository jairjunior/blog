/**
 * @fileoverview Client-side validation guard for all site search forms.
 * Mirrors the backend 20-character continuous word ceiling on every
 * `form[action="/artigos/busca"]` (`#searchModalForm`, `#menuSearchForm`, and
 * `.inline-search-form`) so oversized tokens never break page layout.
 */

const MAX_SEARCH_WORD_LENGTH = 20;
const OVERSIZED_WORD_MESSAGE =
    'Cada palavra da busca deve ter no máximo 20 caracteres contínuos sem espaço.';

/**
 * Checks whether a search string contains any whitespace-delimited token
 * exceeding `MAX_SEARCH_WORD_LENGTH` characters.
 *
 * @param {string} rawQuery - User-entered search string.
 * @returns {boolean} True when at least one continuous word exceeds 20 chars.
 */
export function hasOversizedSearchWord(rawQuery) {
    const normalized = String(rawQuery || '').trim();
    if (!normalized) {
        return false;
    }
    return normalized.split(/\s+/).some((word) => word.length > MAX_SEARCH_WORD_LENGTH);
}

/**
 * Attaches client-side word-length validation to every site search form.
 */
export function initSearchFormValidation() {
    const searchForms = document.querySelectorAll('form[action="/artigos/busca"]');
    searchForms.forEach((form) => {
        const input = form.querySelector('input[name="q"]');
        if (!input) {
            return;
        }

        input.addEventListener('input', () => {
            if (hasOversizedSearchWord(input.value)) {
                input.setCustomValidity(OVERSIZED_WORD_MESSAGE);
            } else {
                input.setCustomValidity('');
            }
        });

        form.addEventListener('submit', (event) => {
            const trimmed = input.value.trim();
            input.value = trimmed;

            if (hasOversizedSearchWord(trimmed)) {
                event.preventDefault();
                input.setCustomValidity(OVERSIZED_WORD_MESSAGE);
                input.reportValidity();
                return;
            }
            input.setCustomValidity('');
        });
    });
}
