/**
 * @file Unit tests for local editorial draft resolution, reading, and writing
 * (`src/utils/editorialDrafts.js`).
 */

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
    resolveDraftFilePath,
    readEditorialDraft,
    writeEditorialDraft
} = require('../../src/utils/editorialDrafts');

describe('editorialDrafts.js — Local Editorial Drafts (CWE-22 safe)', () => {
    let tempDir = null;

    afterEach(async () => {
        if (tempDir) {
            await fs.rm(tempDir, { recursive: true, force: true });
            tempDir = null;
        }
    });

    it('resolves valid slugs inside draftsDir and blocks path traversal or invalid slugs', () => {
        const baseDir = '/tmp/oob-drafts-test';
        const valid = resolveDraftFilePath('stack-e-heap-es01', baseDir);

        assert.deepEqual(valid, {
            slug: 'stack-e-heap-es01',
            filePath: path.resolve(baseDir, 'stack-e-heap-es01.html'),
            relativePath: 'drafts/stack-e-heap-es01.html'
        });

        assert.equal(resolveDraftFilePath('../etc/passwd', baseDir), null);
        assert.equal(resolveDraftFilePath('foo/bar', baseDir), null);
        assert.equal(resolveDraftFilePath('UPPERCASE', baseDir), null);
        assert.equal(resolveDraftFilePath('   ', baseDir), null);
        assert.equal(resolveDraftFilePath(null, baseDir), null);
    });

    it('writes and reads local HTML drafts cleanly and returns null when missing', async () => {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oob-drafts-'));

        const missing = await readEditorialDraft('nao-existe', tempDir);
        assert.equal(missing, null);

        const html = '<h2>Introdução</h2><p><underline-important>Memória</underline-important></p>';
        const written = await writeEditorialDraft('stack-e-heap', html, tempDir);
        assert.equal(written.relativePath, 'drafts/stack-e-heap.html');
        assert.equal(written.bytes, Buffer.byteLength(html, 'utf8'));

        const readBack = await readEditorialDraft('stack-e-heap', tempDir);
        assert.ok(readBack);
        assert.equal(readBack.content, html);
        assert.equal(readBack.relativePath, 'drafts/stack-e-heap.html');
    });
});
