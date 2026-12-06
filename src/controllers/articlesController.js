/******************************************************************************
 * @fileoverview Articles API HTTP Controller (`/api/articles`)
 *
 * Placeholder editorial controller protected by RBAC (`admin`, `editor`, `author`).
 * Returns HTTP 501 until editorial submission/publishing is implemented in Phase 5.
 *****************************************************************************/

/**
 * Handles `POST /api/articles`.
 * Returns `501 Not Implemented` until the editorial publishing workflow is built.
 *
 * @param {import('express').Request} _req - Express request object.
 * @param {import('express').Response} res - Express response object.
 */
async function createArticle(_req, res) {
    return res.status(501).json({
        success: false,
        messageEn: 'Article publishing API is not implemented yet.',
        messagePt: 'A API de publicação de artigos ainda não foi implementada.'
    });
}

module.exports = {
    createArticle
};
