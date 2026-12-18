/******************************************************************************
 * @fileoverview Local Editorial HTML Drafts Utility (Dev-Only Preview)
 *
 * Provides path-traversal-safe resolution, reading, and writing of local HTML
 * article drafts stored under `drafts/<slug>.html` (gitignored). Used by
 * `npm run dev:editorial`, `npm run article:pull`, and `npm run article:push`.
 *****************************************************************************/

const fs = require('node:fs/promises');
const path = require('node:path');
const { slugSchema } = require('./validators');

const DRAFTS_DIR = path.resolve(__dirname, '../../drafts');

/**
 * Resolves a validated article slug to an absolute `.html` path strictly inside
 * `draftsDir`, rejecting path traversal and non-slug inputs (CWE-22).
 *
 * @param {string} rawSlug - Candidate article slug.
 * @param {string} [draftsDir=DRAFTS_DIR] - Root directory for local drafts.
 * @returns {{ slug: string, filePath: string, relativePath: string } | null}
 */
function resolveDraftFilePath(rawSlug, draftsDir = DRAFTS_DIR) {
    if (typeof rawSlug !== 'string') return null;
    const parsed = slugSchema.safeParse(rawSlug.trim());
    if (!parsed.success) return null;

    const safeSlug = parsed.data;
    const baseDir = path.resolve(draftsDir);
    const filePath = path.resolve(baseDir, `${safeSlug}.html`);

    // Defense-in-depth boundary check against directory escape (CWE-22)
    if (!filePath.startsWith(`${baseDir}${path.sep}`)) {
        return null;
    }

    return {
        slug: safeSlug,
        filePath,
        relativePath: `drafts/${safeSlug}.html`
    };
}

/**
 * Reads a local HTML draft for `slug` when present on disk; returns `null` if
 * the slug is invalid or the file does not exist (`ENOENT`).
 *
 * @param {string} slug - Article slug.
 * @param {string} [draftsDir=DRAFTS_DIR] - Root directory for local drafts.
 * @returns {Promise<{ slug: string, content: string, filePath: string, relativePath: string } | null>}
 */
async function readEditorialDraft(slug, draftsDir = DRAFTS_DIR) {
    const resolved = resolveDraftFilePath(slug, draftsDir);
    if (!resolved) return null;

    try {
        const content = await fs.readFile(resolved.filePath, 'utf8');
        return {
            ...resolved,
            content
        };
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            return null;
        }
        throw error;
    }
}

/**
 * Writes raw HTML article content to `drafts/<slug>.html`, creating the drafts
 * directory automatically when absent.
 *
 * @param {string} slug - Article slug.
 * @param {string} htmlContent - Raw HTML content to persist locally.
 * @param {string} [draftsDir=DRAFTS_DIR] - Root directory for local drafts.
 * @returns {Promise<{ slug: string, filePath: string, relativePath: string, bytes: number }>}
 */
async function writeEditorialDraft(slug, htmlContent, draftsDir = DRAFTS_DIR) {
    const resolved = resolveDraftFilePath(slug, draftsDir);
    if (!resolved) {
        throw new Error(`Invalid article slug for local draft: "${String(slug)}"`);
    }

    await fs.mkdir(path.resolve(draftsDir), { recursive: true });
    const safeHtml = typeof htmlContent === 'string' ? htmlContent : '';
    await fs.writeFile(resolved.filePath, safeHtml, 'utf8');

    return {
        ...resolved,
        bytes: Buffer.byteLength(safeHtml, 'utf8')
    };
}

module.exports = {
    DRAFTS_DIR,
    resolveDraftFilePath,
    readEditorialDraft,
    writeEditorialDraft
};
