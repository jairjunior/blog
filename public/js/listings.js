/**
 * @fileoverview Progressive enhancement for combined Author & Sort filter bars.
 * Auto-submits `[data-auto-submit-filters]` GET forms when either select changes,
 * building a clean canonical query string (omitting empty author or default sort)
 * while preserving full functionality when JavaScript is disabled.
 */

/**
 * Navigates to the clean filtered URL derived from a filter form's current values.
 *
 * @param {HTMLFormElement} form - Filter bar `<form>` element.
 */
function submitCleanFilterForm(form) {
    const baseAction = form.getAttribute('action') || window.location.pathname;
    const formData = new FormData(form);
    const params = new URLSearchParams();

    const author = String(formData.get('autor') || '').trim();
    const sort = String(formData.get('ordenar') || '').trim();

    if (author) {
        params.set('autor', author);
    }
    if (sort && sort !== 'mais-recentes') {
        params.set('ordenar', sort);
    }

    const query = params.toString();
    window.location.assign(query ? `${baseAction}?${query}` : baseAction);
}

/**
 * Wires auto-submit and clean URL submission on all listing filter forms.
 */
function initListingFilters() {
    const filterForms = document.querySelectorAll('form[data-auto-submit-filters]');
    filterForms.forEach((form) => {
        const selects = form.querySelectorAll('select');
        selects.forEach((selectEl) => {
            selectEl.addEventListener('change', () => {
                submitCleanFilterForm(form);
            });
        });

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            submitCleanFilterForm(form);
        });
    });
}

document.addEventListener('DOMContentLoaded', initListingFilters);
