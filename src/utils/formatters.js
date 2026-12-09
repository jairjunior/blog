/******************************************************************************
 * @fileoverview Localized Duration & Display Formatters
 *
 * Pure formatting helpers shared across backend controllers and services.
 * PT-BR wording mirrors `formatRemainingDurationPt` in `public/js/article.js`.
 *****************************************************************************/

/**
 * Formats a remaining cooldown duration in seconds into clear PT-BR and EN
 * human-readable phrases (e.g., `2 minutos`, `4 minutos e 30 segundos`, `45 segundos`).
 *
 * @param {number} totalSeconds - Positive number of seconds remaining.
 * @returns {{ pt: string, en: string }} Localized wait-time phrases.
 */
function formatRemainingDuration(totalSeconds) {
    const safeSeconds = Math.max(1, Math.ceil(totalSeconds));
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;

    if (minutes === 0) {
        return {
            pt: `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`,
            en: `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
        };
    }

    const minPt = `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    const minEn = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

    if (seconds === 0) {
        return { pt: minPt, en: minEn };
    }

    const secPt = `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`;
    const secEn = `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
    return {
        pt: `${minPt} e ${secPt}`,
        en: `${minEn} and ${secEn}`
    };
}

module.exports = {
    formatRemainingDuration
};
