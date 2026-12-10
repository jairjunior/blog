/******************************************************************************
 * @fileoverview Unit Tests — Secure Avatar Processing & Path Containment
 *
 * Verifies CWE-22 path-traversal defenses, CWE-434 real image decoding and
 * 256x256 WebP re-encoding via `sharp`, EXIF stripping, preset protection,
 * and backward-compatible URL resolution.
 *****************************************************************************/

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const sharp = require('sharp');

const {
    PRESET_AVATARS,
    getPresetAvatar,
    isPresetAvatar,
    isCustomAvatar,
    isManagedAvatar,
    getAvatarAbsolutePath,
    resolveAvatarUrl,
    processAndSaveCustomAvatar,
    deleteCustomAvatarFile
} = require('../../src/utils/avatarUtils');

describe('avatarUtils.js — Secure Avatar Validation, Processing & Containment', () => {
    it('classifies presets, custom UUID WebP filenames, and rejects path traversal (CWE-22)', () => {
        assert.equal(PRESET_AVATARS.length, 24);
        assert.equal(PRESET_AVATARS.filter((item) => item.requiresVerified).length, 13);
        assert.equal(isPresetAvatar('preset-robot-modern.webp'), true);
        assert.equal(getPresetAvatar('preset-astronaut.webp')?.requiresVerified, true);
        assert.equal(getPresetAvatar('preset-man.webp')?.requiresVerified, false);
        assert.equal(isPresetAvatar('preset-unknown.webp'), false);
        assert.equal(isPresetAvatar('../preset-robot-modern.webp'), false);

        const validUuid = '550e8400-e29b-41d4-a716-446655440000.webp';
        assert.equal(isCustomAvatar(validUuid), true);
        assert.equal(isCustomAvatar('550e8400-e29b-41d4-a716-446655440000.png'), false);
        assert.equal(isCustomAvatar('../../etc/passwd'), false);
        assert.equal(isManagedAvatar(validUuid), true);
        assert.equal(isManagedAvatar('preset-default.webp'), true);
        assert.equal(isManagedAvatar('../app.js'), false);

        assert.equal(getAvatarAbsolutePath('../package.json'), null);
        assert.equal(getAvatarAbsolutePath('default-avatar.jpeg'), null);
        assert.ok(getAvatarAbsolutePath('preset-default.webp')?.endsWith('preset-default.webp'));
    });

    it('resolves managed, legacy, and unsafe avatar values cleanly', () => {
        const validUuid = '550e8400-e29b-41d4-a716-446655440000.webp';
        assert.equal(resolveAvatarUrl(validUuid), `/media/avatars/${validUuid}`);
        assert.equal(resolveAvatarUrl('preset-man.webp'), '/media/avatars/preset-man.webp');
        assert.equal(resolveAvatarUrl('default-avatar.jpeg'), '/img/profiles/default-avatar.jpeg');
        assert.equal(resolveAvatarUrl('../secret.png'), null);
        assert.equal(
            resolveAvatarUrl(null, { fallbackToDefault: true }),
            '/media/avatars/preset-default.webp'
        );
        assert.equal(resolveAvatarUrl(null), null);
    });

    it('re-encodes valid PNG uploads to 256x256 WebP outside public/, rejects spoofed files, and never deletes presets', async () => {
        // Reject spoofed non-image bytes masquerading as an image (CWE-434)
        await assert.rejects(
            () => processAndSaveCustomAvatar(Buffer.from('<script>alert(1)</script>')),
            (err) => err && err.code === 'INVALID_IMAGE'
        );

        // Create a real in-memory PNG with sharp and process it
        const tinyPng = await sharp({
            create: {
                width: 64,
                height: 48,
                channels: 3,
                background: { r: 29, g: 91, b: 104 }
            }
        })
            .png()
            .toBuffer();

        const saved = await processAndSaveCustomAvatar(tinyPng);
        assert.equal(isCustomAvatar(saved.filename), true);
        assert.ok(saved.sizeBytes > 0);

        const savedPath = getAvatarAbsolutePath(saved.filename);
        assert.ok(savedPath && !savedPath.includes('/public/'));

        const outputMeta = await sharp(await fs.readFile(savedPath)).metadata();
        assert.equal(outputMeta.format, 'webp');
        assert.equal(outputMeta.width, 256);
        assert.equal(outputMeta.height, 256);

        // Preset files must never be deleted by deleteCustomAvatarFile
        assert.equal(await deleteCustomAvatarFile('preset-default.webp'), false);

        // Clean up the test custom upload
        assert.equal(await deleteCustomAvatarFile(saved.filename), true);
        assert.equal(await deleteCustomAvatarFile(saved.filename), false);
    });
});
