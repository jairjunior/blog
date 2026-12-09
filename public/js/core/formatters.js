/**
 * @fileoverview Shared frontend PT-BR date and duration formatters.
 * Centralizes local-timezone date formatting and cooldown wait-time wording
 * (matching backend `src/utils/formatters.js`).
 */

/**
 * Formats an ISO-8601 UTC timestamp into `DD/MM/YYYY às HH:mm` in the viewer's
 * local browser timezone.
 *
 * @param {string} isoValue - ISO-8601 timestamp string.
 * @returns {string | null} Formatted local date string, or null if invalid.
 */
export function formatLocalDateTimePt(isoValue) {
    if (!isoValue) return null;
    const date = new Date(isoValue);
    if (Number.isNaN(date.getTime())) return null;

    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    const hh = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

/**
 * Formats a remaining cooldown duration in seconds into clear PT-BR text
 * (e.g., `4 minutos e 58 segundos`, `1 minuto`, `45 segundos`).
 *
 * @param {number} totalSeconds - Positive number of seconds remaining.
 * @returns {string} Localized PT-BR duration phrase.
 */
export function formatRemainingDurationPt(totalSeconds) {
    const safeSeconds = Math.max(1, Math.ceil(totalSeconds));
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;

    if (minutes === 0) {
        return `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
    }

    const minText = `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    if (seconds === 0) {
        return minText;
    }

    const secText = `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
    return `${minText} e ${secText}`;
}
