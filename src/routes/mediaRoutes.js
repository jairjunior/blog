/******************************************************************************
 * @fileoverview Hardened Private Media Delivery Routes (`/media/*`)
 *
 * Serves sanitized user-uploaded and preset WebP avatars stored outside
 * `public/` (`storage/avatars/`) with strict filename allowlisting (CWE-22),
 * `nosniff`, `CSP: default-src 'none'`, and immutable caching.
 *****************************************************************************/

const fs = require('fs/promises');
const express = require('express');
const router = express.Router();
const { isManagedAvatar, isCustomAvatar, getAvatarAbsolutePath } = require('../utils/avatarUtils');

/**
 * Serves a validated WebP avatar image (`GET /media/avatars/:filename`).
 * Uses 1-year immutable caching for content-addressed UUID custom uploads and
 * 1-day revalidated caching for static preset filenames.
 */
router.get('/avatars/:filename', async (req, res) => {
    const { filename } = req.params;
    if (!isManagedAvatar(filename)) {
        return res.status(404).end();
    }

    const absolutePath = getAvatarAbsolutePath(filename);
    if (!absolutePath) {
        return res.status(404).end();
    }

    try {
        await fs.access(absolutePath);
    } catch {
        return res.status(404).end();
    }

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader(
        'Cache-Control',
        isCustomAvatar(filename)
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=86400, must-revalidate'
    );

    return res.sendFile(absolutePath);
});

module.exports = router;
