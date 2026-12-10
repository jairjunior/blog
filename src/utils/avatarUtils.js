/******************************************************************************
 * @fileoverview Secure Avatar Storage, Processing & URL Resolution Utilities
 *
 * Implements defense-in-depth avatar handling outside `public/` (CWE-434, CWE-22):
 * - Validates and re-encodes uploaded images in memory via `sharp` into
 *   sanitized 256x256 WebP files (stripping 100% of EXIF/GPS metadata and
 *   neutralizing image polyglots)
 * - Stores custom uploads in a private directory (`AVATARS_DIR`, default
 *   `storage/avatars/`) under unpredictable UUID v4 filenames
 * - Maintains an allowlisted catalog of 24 WebP preset avatars under
 *   `storage/avatars/presets/` (11 basic + 13 verified-only) protected from deletion
 * - Resolves avatar URLs consistently across views with legacy fallback support
 *****************************************************************************/

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const env = require('../config/env');

const PROJECT_ROOT = path.resolve(__dirname, '../..');

const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const AVATAR_DIMENSION = 256;
const AVATAR_MAX_INPUT_PIXELS = 25_000_000; // Anti-decompression-bomb ceiling (CWE-400)
const ALLOWED_UPLOAD_MIME_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp']);

const CUSTOM_AVATAR_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/i;
const LEGACY_AVATAR_REGEX = /^[a-zA-Z0-9._-]+\.(?:jpe?g|png|webp|gif)$/i;

/** Official catalog of built-in WebP preset avatars (256x256). */
const PRESET_AVATARS = Object.freeze([
    Object.freeze({
        id: 'default',
        filename: 'preset-default.webp',
        label: 'Padrão / Neutro',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'man',
        filename: 'preset-man.webp',
        label: 'Masculino',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'man-glasses',
        filename: 'preset-man-glasses.webp',
        label: 'Masculino com óculos',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'man-beard',
        filename: 'preset-man-beard.webp',
        label: 'Masculino com barba',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'man-black-power',
        filename: 'preset-man-black-power.webp',
        label: 'Masculino black power',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'man-8bit',
        filename: 'preset-man-8bit.webp',
        label: 'Masculino 8-bit',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'woman',
        filename: 'preset-woman.webp',
        label: 'Feminino',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'woman-glasses',
        filename: 'preset-woman-glasses.webp',
        label: 'Feminino com óculos',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'woman-afro',
        filename: 'preset-woman-afro.webp',
        label: 'Feminino afro',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'woman-ponytail',
        filename: 'preset-woman-ponytail.webp',
        label: 'Feminino rabo de cavalo',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'woman-8bit',
        filename: 'preset-woman-8bit.webp',
        label: 'Feminino 8-bit',
        requiresVerified: false
    }),
    Object.freeze({
        id: 'et',
        filename: 'preset-et.webp',
        label: 'Alienígena',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'robot-vintage',
        filename: 'preset-robot-vintage.webp',
        label: 'Robô vintage',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'robot-modern',
        filename: 'preset-robot-modern.webp',
        label: 'Robô moderno',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'astronaut',
        filename: 'preset-astronaut.webp',
        label: 'Astronauta',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'matrix',
        filename: 'preset-matrix.webp',
        label: 'Matrix',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'cat-glasses',
        filename: 'preset-cat-glasses.webp',
        label: 'Gato com óculos',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'dog-earphones',
        filename: 'preset-dog-earphones.webp',
        label: 'Cachorro com fone',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'anonymous',
        filename: 'preset-anonymous.webp',
        label: 'Anonimous',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'cute-creature',
        filename: 'preset-cute-creature.webp',
        label: 'Criatura fofa',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'dragon',
        filename: 'preset-dragon.webp',
        label: 'Dragão',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'linux',
        filename: 'preset-linux.webp',
        label: 'Linux',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'macaw',
        filename: 'preset-macaw.webp',
        label: 'Arara',
        requiresVerified: true
    }),
    Object.freeze({
        id: 'sloth',
        filename: 'preset-sloth.webp',
        label: 'Preguiça',
        requiresVerified: true
    })
]);

const PRESET_BY_FILENAME = new Map(PRESET_AVATARS.map((item) => [item.filename, item]));

/**
 * Returns the frozen metadata entry for an allowlisted preset avatar filename.
 *
 * @param {unknown} filename - Candidate avatar filename.
 * @returns {{ id: string, filename: string, label: string, requiresVerified: boolean } | null}
 */
function getPresetAvatar(filename) {
    if (typeof filename !== 'string') return null;
    return PRESET_BY_FILENAME.get(filename.trim()) || null;
}

/**
 * Checks whether a filename belongs to the allowlisted built-in preset avatars.
 *
 * @param {unknown} filename - Candidate avatar filename.
 * @returns {boolean}
 */
function isPresetAvatar(filename) {
    return getPresetAvatar(filename) !== null;
}

/**
 * Checks whether a filename matches the strict UUID v4 `.webp` pattern used for
 * user-uploaded custom avatars.
 *
 * @param {unknown} filename - Candidate avatar filename.
 * @returns {boolean}
 */
function isCustomAvatar(filename) {
    return typeof filename === 'string' && CUSTOM_AVATAR_REGEX.test(filename.trim());
}

/**
 * Checks whether a filename is served by the hardened `/media/avatars/:filename`
 * endpoint (either a custom UUID upload or a built-in preset).
 *
 * @param {unknown} filename - Candidate avatar filename.
 * @returns {boolean}
 */
function isManagedAvatar(filename) {
    return isPresetAvatar(filename) || isCustomAvatar(filename);
}

/**
 * Resolves the absolute directory path for private avatar storage.
 *
 * @returns {string} Absolute directory path.
 */
function getAvatarsBaseDir() {
    return path.resolve(PROJECT_ROOT, env.storage.avatarsDir);
}

/**
 * Resolves a validated managed avatar filename to its exact absolute path on
 * disk while enforcing directory containment against Path Traversal (CWE-22).
 *
 * @param {string} filename - Candidate avatar filename.
 * @returns {string | null} Safe absolute path or null if invalid.
 */
function getAvatarAbsolutePath(filename) {
    if (typeof filename !== 'string') return null;
    const trimmed = filename.trim();
    const baseDir = getAvatarsBaseDir();

    if (isPresetAvatar(trimmed)) {
        const presetsDir = path.join(baseDir, 'presets');
        const candidate = path.resolve(presetsDir, trimmed);
        return candidate.startsWith(`${presetsDir}${path.sep}`) ? candidate : null;
    }

    if (isCustomAvatar(trimmed)) {
        const candidate = path.resolve(baseDir, trimmed);
        return candidate.startsWith(`${baseDir}${path.sep}`) ? candidate : null;
    }

    return null;
}

/**
 * Resolves a stored `users.avatar_url` value to a safe browser image URL.
 * Supports managed avatars (`/media/avatars/...`), legacy filenames under
 * `/img/profiles/...`, and optional default fallback for comments/authors.
 *
 * @param {unknown} avatarValue - Stored avatar filename from DB or session.
 * @param {{ fallbackToDefault?: boolean }} [options] - Fallback configuration.
 * @returns {string | null} Safe relative image URL or null.
 */
function resolveAvatarUrl(avatarValue, { fallbackToDefault = false } = {}) {
    const defaultUrl = fallbackToDefault ? '/media/avatars/preset-default.webp' : null;
    if (typeof avatarValue !== 'string') {
        return defaultUrl;
    }

    const trimmed = avatarValue.trim();
    if (!trimmed) {
        return defaultUrl;
    }

    if (isManagedAvatar(trimmed)) {
        return `/media/avatars/${trimmed}`;
    }

    // Legacy compatibility for pre-Phase 4.4 DB filenames (never allow path traversal)
    if (!trimmed.includes('/') && !trimmed.includes('\\') && LEGACY_AVATAR_REGEX.test(trimmed)) {
        return `/img/profiles/${trimmed}`;
    }

    return defaultUrl;
}

/**
 * Decodes, validates, strips metadata, resizes (256x256), and re-encodes an
 * uploaded image buffer into a clean WebP file stored outside `public/`.
 *
 * @param {Buffer} fileBuffer - Raw uploaded bytes from `multer.memoryStorage()`.
 * @returns {Promise<{ filename: string, sizeBytes: number }>} Saved custom avatar details.
 */
async function processAndSaveCustomAvatar(fileBuffer) {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
        const error = new Error('Empty avatar image buffer.');
        error.code = 'INVALID_IMAGE';
        throw error;
    }

    let metadata;
    try {
        metadata = await sharp(fileBuffer, {
            limitInputPixels: AVATAR_MAX_INPUT_PIXELS
        }).metadata();
    } catch {
        const error = new Error('Uploaded file is not a valid image.');
        error.code = 'INVALID_IMAGE';
        throw error;
    }

    if (!metadata?.format || !ALLOWED_SHARP_FORMATS.has(metadata.format)) {
        const error = new Error('Unsupported image format.');
        error.code = 'INVALID_IMAGE';
        throw error;
    }

    // Re-encoding strips EXIF/GPS metadata and neutralizes embedded polyglot payloads
    const sanitizedBuffer = await sharp(fileBuffer, { limitInputPixels: AVATAR_MAX_INPUT_PIXELS })
        .rotate()
        .resize(AVATAR_DIMENSION, AVATAR_DIMENSION, {
            fit: 'cover',
            position: 'centre'
        })
        .webp({ quality: 82 })
        .toBuffer();

    const filename = `${crypto.randomUUID()}.webp`;
    const baseDir = getAvatarsBaseDir();
    await fs.mkdir(baseDir, { recursive: true });

    const targetPath = getAvatarAbsolutePath(filename);
    if (!targetPath) {
        throw new Error('Failed to resolve safe target path for avatar upload.');
    }

    await fs.writeFile(targetPath, sanitizedBuffer, { flag: 'wx' });

    return {
        filename,
        sizeBytes: sanitizedBuffer.length
    };
}

/**
 * Safely deletes a custom user-uploaded avatar file from disk.
 * Never touches preset avatars or legacy files outside the custom UUID pattern.
 *
 * @param {unknown} filename - Previous `avatar_url` filename.
 * @returns {Promise<boolean>} True if a custom file was removed.
 */
async function deleteCustomAvatarFile(filename) {
    if (!isCustomAvatar(filename)) {
        return false;
    }

    const targetPath = getAvatarAbsolutePath(filename);
    if (!targetPath) {
        return false;
    }

    try {
        await fs.unlink(targetPath);
        return true;
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            return false;
        }
        throw error;
    }
}

module.exports = {
    AVATAR_MAX_BYTES,
    AVATAR_DIMENSION,
    ALLOWED_UPLOAD_MIME_TYPES,
    PRESET_AVATARS,
    getPresetAvatar,
    isPresetAvatar,
    isCustomAvatar,
    isManagedAvatar,
    getAvatarsBaseDir,
    getAvatarAbsolutePath,
    resolveAvatarUrl,
    processAndSaveCustomAvatar,
    deleteCustomAvatarFile
};
